import { apiSintetica, PERFIL } from "../support/api-sintetica";
import { expect, test } from "../support/fixtures";

// Fase 19: categoria global da IUCN não publicada (padrão do servidor), com respostas SINTÉTICAS da API.
test.describe("Fase 19 — categoria IUCN não publicada", () => {
  test.use({ respostasPermitidas: [/\/api\/assistente$/] });
  test.beforeEach(({ page }) => apiSintetica(page));

  test("perfil e Assistente dizem que a categoria global não é publicada, sem tratá-la como ausência de avaliação", async ({ page }) => {
    const conservacao = { ...PERFIL.especie.conservacao, fontes_carregadas: { ...PERFIL.especie.conservacao.fontes_carregadas, global: false } };
    const dados = { ...PERFIL, especie: { ...PERFIL.especie, conservacao } };
    await page.route(/\/api\/v1\/especies\/1$/, (rota) =>
      rota.fulfill({ json: { dados, metadados: { natureza: [], descricao: "", fontes: [], licencas: [], aviso: "", gerado_em: "2026-01-01T00:00:00Z" } } }),
    );
    await page.goto("/especies/1");
    const secao = page.locator("#conservacao");
    const global = secao.getByRole("row", { name: /Global/ });
    await expect(global).toContainText("Não publicada");
    await expect(global).toContainText("não é publicada pelo Bem-te-vi enquanto a autorização de redistribuição dos dados da IUCN não for confirmada");
    await expect(secao).not.toContainText("Nenhum registro publicado do GBIF traz categoria");
  });
});
