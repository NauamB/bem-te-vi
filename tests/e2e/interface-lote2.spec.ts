import type { Page } from "@playwright/test";
import { apiSintetica } from "../support/api-sintetica";
import { expect, test } from "../support/fixtures";

// Lote 2 da auditoria de 22/12/2026 (docs/produto/AUDITORIA_GERAL_2026-12-22.md), com respostas SINTÉTICAS da API:
//  - perfil no celular sem passar da largura da tela: o texto "Ausência de registro não é ausência da espécie" aparecia
//    cortado (sem o "não") porque os termos de uso longos alargavam a grade; o registro da conferência fica recolhido;
//  - lista de nomes do CTFB num só campo: lista e ficha mostram a parte que casou com a pesquisa, sem o aviso falso de
//    que nenhum nome começa com o termo;
//  - crédito da foto com cada link numa linha própria; fontes sem repetição; concordância sem artigo antes da fonte.

const secao = (page: Page) => page.locator("#conhecer-especie");
const cartao = (page: Page, titulo: string) => secao(page).locator("section", { has: page.getByRole("heading", { name: titulo, exact: true }) });

for (const largura of [320, 390]) {
  test.describe(`perfil a ${largura} px`, () => {
    test.use({ viewport: { width: largura, height: 900 }, isMobile: true, hasTouch: true, respostasPermitidas: [/\/api\/assistente$/] });
    test.beforeEach(({ page }) => apiSintetica(page));

    test("sem rolagem horizontal; limitações inteiras na tela; licença curta e conferência recolhida", async ({ page }) => {
      await page.goto("/especies/21");
      const fontes = page.locator("#fontes-especie");
      await expect(fontes).toContainText("licença CC-BY-4.0.");
      await expect(fontes).not.toContainText("4.0..");
      const m = await page.evaluate(() => {
        const li = [...document.querySelectorAll("li")].find((l) => l.textContent?.includes("Ausência de registro"))!;
        return { rolagem: document.documentElement.scrollWidth, janela: document.documentElement.clientWidth, direita: li.getBoundingClientRect().right, texto: li.textContent };
      });
      expect(m.rolagem, "rolagem horizontal").toBeLessThanOrEqual(m.janela);
      expect(m.direita, "texto das limitações dentro da tela").toBeLessThanOrEqual(m.janela);
      expect(m.texto).toContain("Ausência de registro não é ausência da espécie.");
      // O registro de como a licença foi conferida continua disponível, recolhido (não some da página).
      const detalhe = fontes.locator("details");
      await expect(detalhe.locator("p")).toBeHidden();
      await detalhe.getByText("Como a licença foi conferida").click();
      await expect(detalhe).toContainText("eml.xml do pacote v1.59");
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    });
  });
}

for (const [descricao, opcoes] of [
  ["computador (1366 px)", { viewport: { width: 1366, height: 900 } }],
  ["celular (390 px)", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }],
] as const) {
  test.describe(`ficha — ${descricao}`, () => {
    test.use({ ...opcoes, respostasPermitidas: [/\/api\/assistente$/] });
    test.beforeEach(({ page }) => apiSintetica(page));

    test("lista do CTFB: mostra a parte que casou, sem o aviso de que nenhum nome começa com o termo", async ({ page }) => {
      await page.goto("/");
      await page.getByRole("searchbox", { name: "Buscar espécie" }).fill("esquilo de teste");
      await page.getByRole("button", { name: "Buscar", exact: true }).click();
      const item = page.getByRole("button", { name: /Sinteticus sciurus/ });
      await expect(item).toContainText("Esquilo-de-teste");
      await expect(item).not.toContainText("serelepe");
      await expect(page.getByText(/Nenhum nome começa com/)).toHaveCount(0);
      await item.click();
      await expect(secao(page).getByRole("heading", { level: 2 })).toHaveText("Esquilo-de-teste");
    });

    test("pesquisa pelo nome científico: ficha com o nome principal (o do perfil), não o 1º em ordem alfabética", async ({ page }) => {
      await page.goto("/");
      await page.getByRole("searchbox", { name: "Buscar espécie" }).fill("Sinteticus sciurus");
      await page.getByRole("button", { name: "Buscar", exact: true }).click();
      await page.getByRole("button", { name: /Sinteticus sciurus/ }).click();
      await expect(secao(page).getByRole("heading", { level: 2 })).toHaveText("Esquilo-de-teste");
      await expect(secao(page)).not.toContainText("Caxinguelê");
    });

    test("crédito em linhas (obra; autoria e fonte; licença), fontes sem repetição do CTFB e fonte da distribuição sem artigo", async ({ page }) => {
      await page.goto("/?especie=21");
      const credito = secao(page).locator("[data-credito-foto]");
      await expect(credito.locator("p").nth(0).getByRole("link")).toHaveText(/Foto de Autoria D/);
      await expect(credito.locator("p").nth(1)).toContainText("de [SINTÉTICO] Autoria D, via Wikimedia Commons");
      await expect(credito.locator("p").nth(2).getByRole("link", { name: "CC BY 4.0" })).toBeVisible();
      // As três linhas de dados do crédito têm a mesma altura (alvo de toque de 44 px), sem espaços irregulares.
      const alturas = await credito.locator("p").evaluateAll((ps) => ps.slice(0, 3).map((p) => Math.round(p.getBoundingClientRect().height)));
      expect(new Set(alturas).size, `alturas ${alturas}`).toBe(1);
      const itens = cartao(page, "Fontes").locator("li");
      await expect(itens.filter({ hasText: "Catálogo Taxonômico da Fauna do Brasil" })).toHaveCount(1);
      await expect(itens.filter({ hasText: "Catálogo Taxonômico da Fauna do Brasil" })).toContainText("hábitat, modo de vida");
      await expect(cartao(page, "Distribuição")).toContainText("Declarada para Mato Grosso (fonte: Catálogo Taxonômico da Fauna do Brasil (JBRJ)).");
      await expect(cartao(page, "Distribuição")).not.toContainText("pela Catálogo");
    });
  });
}
