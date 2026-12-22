// Download dos arquivos oficiais (scripts/ingestao/manifesto.mjs): limites de tempo (inatividade e total), novas
// tentativas com a causa registrada, e nada gravado sem tamanho e SHA-256 iguais aos do manifesto. A CI dependia de um
// único fetch sem limite ao servidor do IBGE. Sem rede: o fetch é simulado; os arquivos vão para uma pasta temporária.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { baixarArquivos, conferir, obter } from "../../scripts/ingestao/manifesto.mjs";

const resposta = (status, corpo = "ok", tipo = "application/zip") => new Response(corpo, { status, headers: { "content-type": tipo } });
const rapido = { espera: 1, inatividade: 1_000, total: 5_000 };
const sha = (t) => createHash("sha256").update(t).digest("hex");

test("falha passageira (503, rede) e depois sucesso: devolve os bytes na 3ª tentativa, cada uma com sinal de tempo", async () => {
  const chamadas = [];
  const roteiro = [() => resposta(503, "", "text/html"), () => Promise.reject(new TypeError("fetch failed", { cause: { code: "ECONNRESET" } })), () => resposta(200, "dados")];
  const dados = await obter("https://exemplo.invalid/a.zip", { ...rapido, buscar: (url, opcoes) => (chamadas.push(opcoes), roteiro[chamadas.length - 1]()) });
  assert.equal(dados.toString(), "dados");
  assert.equal(chamadas.length, 3);
  assert.ok(chamadas.every((o) => o.signal instanceof AbortSignal), "cada tentativa tem limite de tempo");
});

test("todas as tentativas falham: erro com a URL, o número de tentativas e a última causa", async () => {
  let n = 0;
  await assert.rejects(
    obter("https://exemplo.invalid/b.zip", { ...rapido, nome: "b.zip", buscar: async () => (n++, resposta(403, "bloqueado", "text/html")) }),
    /b\.zip: não foi possível baixar https:\/\/exemplo\.invalid\/b\.zip em 3 tentativas \(última: HTTP 403 \(text\/html\)/,
  );
  assert.equal(n, 3, "exatamente três tentativas");
});

test("conexão parada (nenhum byte): o limite de inatividade encerra a tentativa", async () => {
  const parado = (url, { signal }) => new Promise((_, recusar) => signal.addEventListener("abort", () => recusar(signal.reason)));
  await assert.rejects(obter("https://exemplo.invalid/c.zip", { espera: 1, inatividade: 30, total: 5_000, tentativas: 2, buscar: parado }), /em 2 tentativas \(última: tempo esgotado \(nenhum dado por 0\.03 s\)/);
});

test("download lento mas contínuo não é interrompido pela inatividade; parado no meio do corpo, é", async () => {
  // Corpo em 5 pedaços com 20 ms entre eles: a inatividade (60 ms) nunca vence, embora o total (100 ms) seja maior que um pedaço.
  const continuo = () => new Response(new ReadableStream({
    async start(c) { for (let i = 0; i < 5; i++) { await new Promise((ok) => setTimeout(ok, 20)); c.enqueue(new TextEncoder().encode(`p${i}`)); } c.close(); },
  }));
  assert.equal((await obter("https://exemplo.invalid/d.zip", { espera: 1, inatividade: 60, total: 2_000, buscar: async () => continuo() })).toString(), "p0p1p2p3p4");
  // Um pedaço e depois silêncio: falha por inatividade, sem devolver o arquivo pela metade.
  const metade = (url, { signal }) => resposta(200, new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode("p0")); signal.addEventListener("abort", () => c.error(signal.reason)); } }));
  await assert.rejects(obter("https://exemplo.invalid/e.zip", { espera: 1, inatividade: 40, total: 5_000, tentativas: 1, buscar: async (u, o) => metade(u, o) }), /tempo esgotado \(nenhum dado/);
});

test("teto total: mesmo recebendo dados, a tentativa termina quando o tempo total acaba", async () => {
  const semFim = (url, { signal }) => resposta(200, new ReadableStream({
    start(c) { const t = setInterval(() => c.enqueue(new Uint8Array([1])), 5); signal.addEventListener("abort", () => { clearInterval(t); c.error(signal.reason); }); },
  }));
  await assert.rejects(obter("https://exemplo.invalid/f.zip", { espera: 1, inatividade: 1_000, total: 60, tentativas: 1, buscar: async (u, o) => semFim(u, o) }), /tempo esgotado/);
});

let pasta;
before(async () => { pasta = await mkdtemp(join(tmpdir(), "bemtevi-manifesto-")); });
after(async () => { await rm(pasta, { recursive: true, force: true }); });
const manifesto = (nome, conteudo) => ({ arquivos: [{ nome, url: `https://exemplo.invalid/${nome}`, caminho_local: nome, tamanho_bytes: Buffer.byteLength(conteudo), sha256: sha(conteudo) }] });
const opcoes = (buscar) => ({ buscar, espera: 1, destinoDe: (a) => join(pasta, a.caminho_local) });

test("conferir: tamanho e SHA-256 do manifesto", () => {
  const m = manifesto("x.zip", "conteudo").arquivos[0];
  assert.equal(conferir(m, Buffer.from("conteudo")), null);
  assert.match(conferir(m, Buffer.from("conteudX")), /SHA-256 .* difere/);
  assert.match(conferir(m, Buffer.from("curto")), /tamanho 5 bytes difere/);
});

test("download que não confere (página de bloqueio com HTTP 200): erro e NADA gravado", async () => {
  await assert.rejects(baixarArquivos(manifesto("g.zip", "conteudo certo"), opcoes(async () => resposta(200, "<html>bloqueado</html>", "text/html"))), /g\.zip \(fonte oficial\): .*difere.*nada foi gravado/);
  assert.deepEqual((await readdir(pasta)).filter((f) => f.startsWith("g.zip")), []);
});

// Espelho (cópia idêntica registrada no manifesto): só quando a fonte oficial não responde; nunca dispensa a conferência.
const comEspelho = (nome, conteudo) => {
  const m = manifesto(nome, conteudo);
  m.arquivos[0].espelho = { url: `https://espelho.invalid/${nome}` };
  return m;
};
const roteador = (porHost) => async (url) => porHost[new URL(url).host]();
const semConexao = () => Promise.reject(new TypeError("fetch failed", { cause: { code: "UND_ERR_CONNECT_TIMEOUT" } }));

test("fonte oficial sem conexão: usa o espelho, confere tamanho e SHA-256 e grava", async () => {
  const hosts = [];
  await baixarArquivos(comEspelho("i.zip", "conteudo oficial"), {
    ...opcoes(async (url) => (hosts.push(new URL(url).host), roteador({ "exemplo.invalid": semConexao, "espelho.invalid": async () => resposta(200, "conteudo oficial") })(url))),
  });
  assert.equal(await readFile(join(pasta, "i.zip"), "utf8"), "conteudo oficial");
  assert.deepEqual([...new Set(hosts)], ["exemplo.invalid", "espelho.invalid"], "oficial primeiro, espelho depois");
});

test("fonte oficial respondendo: o espelho não é usado", async () => {
  const hosts = [];
  await baixarArquivos(comEspelho("j.zip", "conteudo oficial"), opcoes(async (url) => (hosts.push(new URL(url).host), resposta(200, "conteudo oficial"))));
  assert.deepEqual(hosts, ["exemplo.invalid"]);
});

test("fonte oficial entrega arquivo diferente: erro, sem cair no espelho (a fonte mudou e precisa de revisão)", async () => {
  const hosts = [];
  await assert.rejects(
    baixarArquivos(comEspelho("k.zip", "conteudo oficial"), opcoes(async (url) => (hosts.push(new URL(url).host), resposta(200, "versao nova!!!!")))),
    /k\.zip \(fonte oficial\): .*difere.*nada foi gravado/,
  );
  assert.deepEqual(hosts, ["exemplo.invalid"]);
  assert.deepEqual((await readdir(pasta)).filter((f) => f.startsWith("k.zip")), []);
});

test("espelho com arquivo divergente: recusado e nada gravado; os dois fora do ar: erro com as duas causas", async () => {
  await assert.rejects(
    baixarArquivos(comEspelho("l.zip", "conteudo oficial"), opcoes(roteador({ "exemplo.invalid": semConexao, "espelho.invalid": async () => resposta(200, "outra coisa") }))),
    /l\.zip \(espelho\): .*difere.*nada foi gravado/,
  );
  assert.deepEqual((await readdir(pasta)).filter((f) => f.startsWith("l.zip")), []);
  await assert.rejects(
    baixarArquivos(comEspelho("n.zip", "conteudo oficial"), opcoes(roteador({ "exemplo.invalid": semConexao, "espelho.invalid": async () => resposta(404, "", "text/html") }))),
    /n\.zip: não foi possível baixar https:\/\/exemplo\.invalid\/n\.zip .*UND_ERR_CONNECT_TIMEOUT.*; espelho: n\.zip \(espelho\): não foi possível baixar .*HTTP 404/,
  );
});

test("arquivo local (cache) que confere: não baixa; corrompido: baixa de novo e grava o certo", async () => {
  const m = manifesto("h.zip", "conteudo certo");
  await writeFile(join(pasta, "h.zip"), "conteudo certo");
  let chamadas = 0;
  await baixarArquivos(m, opcoes(async () => (chamadas++, resposta(200, "conteudo certo"))));
  assert.equal(chamadas, 0, "arquivo conferido não é baixado de novo");
  await writeFile(join(pasta, "h.zip"), "conteudo errad");
  await baixarArquivos(m, opcoes(async () => (chamadas++, resposta(200, "conteudo certo"))));
  assert.equal(chamadas, 1);
  assert.equal(await readFile(join(pasta, "h.zip"), "utf8"), "conteudo certo");
  assert.deepEqual((await readdir(pasta)).filter((f) => f.endsWith(".parcial")), [], "nenhum temporário deixado para trás");
});
