// Capturas de tela de "Conhecendo a espécie" com os perfis REAIS gravados por evidencias-fichas.mjs, servidos ao
// navegador no lugar da API (o servidor local roda sem banco). As fotos vêm das próprias fontes (Commons, iNaturalist):
// a captura confere também se cada miniatura carrega. Também troca de espécie na mesma página e confere que a foto e o
// nome mudam juntos. Requer `npm run build` antes.
//
// Uso: node scripts/enriquecimento/capturas.mjs <pasta-das-evidencias> [id ...]
import { spawn } from "node:child_process";
import { readdir, readFile, writeFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "@playwright/test";

const [pasta, ...pedidos] = process.argv.slice(2);
if (!pasta) throw new Error("uso: node scripts/enriquecimento/capturas.mjs <pasta-das-evidencias> [id ...]");
const PORTA = 3201;
const ids = pedidos.length ? pedidos : (await readdir(join(pasta, "perfis"))).map((f) => f.replace(".json", ""));
await mkdir(join(pasta, "capturas"), { recursive: true });

const servidor = spawn("npx", ["next", "start", "--hostname", "127.0.0.1", "--port", String(PORTA)], { shell: true, env: { ...process.env, BANCO_LEITURA_URL: "", NEXT_TELEMETRY_DISABLED: "1" } });
const pronto = new Promise((ok) => servidor.stdout.on("data", (d) => /Ready|started|Local:/i.test(String(d)) && ok()));
await Promise.race([pronto, new Promise((ok) => setTimeout(ok, 20000))]);

const navegador = await chromium.launch();
const resultado = [];
try {
  for (const [largura, altura, sufixo] of [[1366, 900, "computador"], [390, 844, "celular"]]) {
    const pagina = await navegador.newPage({ viewport: { width: largura, height: altura }, reducedMotion: "reduce" });
    await pagina.route(/\/api\/v1\/especies\/(\d+)$/, async (rota) => {
      const id = rota.request().url().match(/(\d+)$/)[1];
      try { await rota.fulfill({ contentType: "application/json", body: await readFile(join(pasta, "perfis", `${id}.json`), "utf8") }); } catch { await rota.fulfill({ status: 404, json: { erro: { mensagem: "sem evidência" } } }); }
    });
    // Busca: devolve as espécies das evidências (para a troca de espécie pela lista de resultados).
    await pagina.route(/\/api\/v1\/especies\?/, async (rota) => {
      const especies = await Promise.all(ids.map(async (id) => {
        const { dados: { especie: e, referencia: r } } = JSON.parse(await readFile(join(pasta, "perfis", `${id}.json`), "utf8"));
        return { id: e.id, nome: e.nome, familia: e.classificacao.familia, grupo: e.grupo, referencia: r.codigo, sensivel: e.sensivel, ocorrencias_publicas: e.ocorrencias_publicas,
          nome_encontrado: e.nome, tipo_encontrado: "cientifico", autoria: e.nomes_cientificos.find((n) => n.status === "aceito")?.autoria ?? null, correspondencia: "inicio", nome_popular: null, origem_nome: { fonte: r.codigo, versao: r.versao } };
      }));
      await rota.fulfill({ json: { dados: { termo: "evidencias", total: especies.length, especies }, metadados: { natureza: [], descricao: "", fontes: [], licencas: [], aviso: "", gerado_em: "" }, paginacao: { limite: 20, proximo: null } } });
    });
    for (const id of ids) {
      await pagina.goto(`http://127.0.0.1:${PORTA}/?especie=${id}#exploracao`);
      const secao = pagina.locator("#conhecer-especie article");
      await secao.waitFor({ timeout: 30000 });
      const foto = secao.locator("img[data-foto-especie]");
      let carregou = null;
      if (await foto.count()) {
        await foto.evaluate((img) => (img.complete ? null : new Promise((ok) => { img.onload = ok; img.onerror = ok; setTimeout(ok, 15000); })));
        carregou = await foto.evaluate((img) => img.naturalWidth > 0);
      }
      const nome = await secao.locator("h2").first().innerText();
      await secao.screenshot({ path: join(pasta, "capturas", `${id}-${sufixo}.png`) });
      resultado.push({ id, largura, nome, foto: (await foto.count()) ? await foto.getAttribute("src") : null, foto_carregou: carregou });
    }
    // Troca de espécie na mesma página (sem recarregar): a foto e o nome mudam juntos.
    if (ids.length >= 2) {
      await pagina.goto(`http://127.0.0.1:${PORTA}/?q=evidencias&especie=${ids[0]}#exploracao`);
      await pagina.locator("#conhecer-especie article").waitFor();
      const antes = await pagina.locator("#conhecer-especie img[data-foto-especie]").getAttribute("src", { timeout: 5000 }).catch(() => null);
      const segundo = JSON.parse(await readFile(join(pasta, "perfis", `${ids[1]}.json`), "utf8")).dados.especie.nome;
      await pagina.getByRole("button", { name: new RegExp(segundo) }).first().click();
      await pagina.locator(`#conhecer-especie article[data-especie-conhecer="${ids[1]}"]`).waitFor({ timeout: 30000 });
      const depois = await pagina.locator("#conhecer-especie img[data-foto-especie]").getAttribute("src", { timeout: 5000 }).catch(() => null);
      resultado.push({ troca: `${ids[0]} → ${ids[1]}`, largura, foto_antes: antes, foto_depois: depois, mudou: antes !== depois });
    }
    await pagina.close();
  }
} finally {
  await navegador.close();
  servidor.kill();
  if (process.platform === "win32") spawn("taskkill", ["/pid", String(servidor.pid), "/T", "/F"]);
}
await writeFile(join(pasta, "capturas", "resultado.json"), JSON.stringify(resultado, null, 1));
console.log(JSON.stringify(resultado, null, 1));
