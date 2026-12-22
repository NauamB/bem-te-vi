// Verificação de disponibilidade (scripts/operacao/verificar-disponibilidade.mjs): passa com o site respondendo,
// falha e aponta o banco quando a API dá erro de servidor, e muda termo e limite a cada dia (fora do cache da CDN).
// Sem rede: as respostas são simuladas.
import assert from "node:assert/strict";
import { test } from "node:test";
import { TERMOS, termoDoDia, verificar } from "../../scripts/operacao/verificar-disponibilidade.mjs";

const json = (dados, status = 200) => new Response(JSON.stringify(dados), { status, headers: { "content-type": "application/json", "x-vercel-cache": "MISS" } });
const site = (sobrescrever = {}) => async (url) => {
  const { pathname } = new URL(url);
  if (sobrescrever[pathname]) return sobrescrever[pathname]();
  if (pathname === "/") return new Response("<html></html>", { status: 200 });
  if (pathname === "/api/v1/especies") return json({ dados: { especies: [{ id: 7, nome: "Hymenaea courbaril" }] } });
  if (pathname === "/api/v1/especies/7") return json({ dados: { especie: { nome: "Hymenaea courbaril" } } });
  if (pathname === "/api/v1/indicadores") return json({ dados: { registros: 37959 } });
  return new Response("", { status: 404 });
};

test("site respondendo: todas as verificações passam, com pesquisa, perfil e indicadores", async () => {
  const r = await verificar("https://exemplo.invalid", { buscar: site() });
  assert.equal(r.ok, true);
  assert.deepEqual(r.resultados.map((x) => x.ok), [true, true, true, true]);
});

test("API com erro 500 (banco pausado): falha e diz para conferir o Supabase", async () => {
  const erro = () => json({ erro: { codigo: "erro_interno" } }, 500);
  const r = await verificar("https://exemplo.invalid", { buscar: site({ "/api/v1/especies": erro, "/api/v1/indicadores": erro }) });
  assert.equal(r.ok, false);
  const busca = r.resultados.find((x) => x.nome.startsWith("Pesquisa"));
  assert.equal(busca.ok, false);
  assert.match(busca.detalhe, /HTTP 500.*banco pode estar pausado.*Supabase/);
});

test("sem resposta: falha com a causa, sem lançar exceção", async () => {
  const r = await verificar("https://exemplo.invalid", { buscar: async () => Promise.reject(new TypeError("fetch failed", { cause: { code: "ENOTFOUND" } })) });
  assert.equal(r.ok, false);
  assert.match(r.resultados[0].detalhe, /sem resposta \(ENOTFOUND\)/);
});

test("termo e limite mudam de um dia para o outro e são termos da lista", () => {
  const hoje = termoDoDia(new Date("2026-12-22T10:00:00Z"));
  const amanha = termoDoDia(new Date("2026-12-23T10:00:00Z"));
  assert.notDeepEqual(hoje, amanha);
  assert.ok(TERMOS.includes(hoje.termo) && hoje.limite >= 3 && hoje.limite <= 12);
});
