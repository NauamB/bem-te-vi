import type { Page } from "@playwright/test";
import { apiSintetica } from "../support/api-sintetica";
import { expect, test } from "../support/fixtures";

// "Conhecendo a espécie" na página única e no perfil: foto em destaque com crédito completo, nome popular e científico,
// características, hábitat, distribuição, descrição e fontes; ausências ditas com clareza; troca de espécie sem restos da
// anterior. Respostas SINTÉTICAS da API ([SINTÉTICO]); as fotos são data: URI (nenhuma requisição externa).

const secao = (page: Page) => page.locator("#conhecer-especie");
const cartao = (page: Page, titulo: string) => secao(page).locator("section", { has: page.getByRole("heading", { name: titulo, exact: true }) });
const foto = (page: Page) => secao(page).locator("img[data-foto-especie]");
const cor = (hex: string) => encodeURIComponent(hex);

async function pesquisar(page: Page, termo: string) {
  await page.goto("/");
  await page.getByRole("searchbox", { name: "Buscar espécie" }).fill(termo);
  await page.getByRole("button", { name: "Buscar", exact: true }).click();
}

for (const [descricao, opcoes] of [
  ["computador (1366 px)", { viewport: { width: 1366, height: 900 } }],
  ["celular (390 px)", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }],
] as const) {
  test.describe(`Conhecendo a espécie — ${descricao}`, () => {
    test.use({ ...opcoes, respostasPermitidas: [/\/api\/assistente$/] });
    test.beforeEach(({ page }) => apiSintetica(page));

    test("fauna: foto com crédito, nomes, modo de vida e hábitat do CTFB, descrição e fontes", async ({ page }) => {
      await pesquisar(page, "bicho de teste");
      await page.getByRole("button", { name: /\[SINTÉTICO\] Bicho-de-teste/ }).click();
      await expect(secao(page)).toBeInViewport();
      await expect(foto(page)).toHaveAttribute("src", new RegExp(cor("#2e8350")));
      await expect(foto(page)).toHaveAttribute("alt", /Sinteticus communis|Bicho-de-teste/);
      const credito = secao(page).locator("[data-credito-foto]");
      await expect(credito).toContainText("[SINTÉTICO] Autora A");
      await expect(credito).toContainText("via Wikimedia Commons");
      await expect(credito).toContainText("Licença: CC BY 4.0");
      await expect(credito.getByRole("link", { name: "CC BY 4.0" })).toHaveAttribute("href", "https://creativecommons.org/licenses/by/4.0/deed.pt-br");
      await expect(secao(page).getByRole("heading", { name: "[SINTÉTICO] Bicho-de-teste", level: 2 })).toBeVisible();
      await expect(secao(page)).toContainText("Sinteticus communis");
      await expect(cartao(page, "Características")).toContainText("Predador, Vida livre");
      await expect(cartao(page, "Características")).toContainText("Catálogo Taxonômico da Fauna do Brasil (JBRJ), v1.59 (CC BY 4.0");
      await expect(cartao(page, "Hábitat")).toContainText("Água doce");
      await expect(cartao(page, "Descrição")).toContainText("[SINTÉTICO] Descrição enciclopédica");
      await expect(cartao(page, "Descrição")).toContainText("não é referência científica revisada");
      await expect(cartao(page, "Distribuição")).toContainText("9 registros públicos em 2 municípios");
      await expect(cartao(page, "Fontes")).toContainText("Wikimedia Commons: fotografias (CC BY 4.0");
      // Outra imagem da mesma espécie: a miniatura troca a foto principal e o crédito.
      await secao(page).getByRole("button", { name: "Imagem 2 de 2" }).click();
      await expect(foto(page)).toHaveAttribute("src", new RegExp(cor("#247c9b")));
      await expect(credito).toContainText("[SINTÉTICO] Autora A2");
      // Foto inteira, sem recorte (nenhuma adaptação da obra), e o crédito diz isso.
      expect(await foto(page).evaluate((i) => getComputedStyle(i).objectFit)).toBe("contain");
      await expect(credito).toContainText("Exibida inteira, sem cortes nem outras alterações");
      await expect(credito).toContainText("feita automaticamente, sem revisão individual");
    });

    test("foto aprovada pela curadoria: cativeiro e aprovação humana no crédito, licença CC BY-SA com link", async ({ page }) => {
      await pesquisar(page, "onça-de-teste");
      await page.getByRole("button", { name: /Sinteticus pardus/ }).click();
      await expect(foto(page)).toHaveAttribute("src", new RegExp(cor("#a16207")));
      const credito = secao(page).locator("[data-credito-foto]");
      await expect(credito.locator("[data-cativeiro]")).toHaveText("Animal em cativeiro ([SINTÉTICO] Zoológico de teste): a foto não indica onde a espécie vive na natureza.");
      await expect(credito).toContainText("aprovada individualmente por revisão humana em 22/12/2026");
      await expect(credito).not.toContainText("feita automaticamente");
      await expect(credito.getByRole("link", { name: "CC BY-SA 4.0" })).toHaveAttribute("href", "https://creativecommons.org/licenses/by-sa/4.0/deed.pt-br");
      await expect(credito.getByRole("link", { name: /Foto de Autoria C/ })).toHaveAttribute("href", "https://example.org/sintetico/foto");
      expect(await foto(page).evaluate((i) => getComputedStyle(i).objectFit)).toBe("contain");
    });

    test("trocar de espécie troca foto, nomes e características, sem restos da anterior", async ({ page }) => {
      await pesquisar(page, "sint");
      await page.getByRole("button", { name: /Sinteticus communis/ }).click();
      await expect(foto(page)).toHaveAttribute("src", new RegExp(cor("#2e8350")));
      await page.getByRole("button", { name: "Mostrar mais resultados" }).click();
      await page.getByRole("button", { name: /Sinteticus rarus/ }).click();
      await expect(page).toHaveURL(/especie=2/);
      await expect(foto(page)).toHaveAttribute("src", new RegExp(cor("#c2410c")));
      await expect(secao(page)).not.toContainText("Autora A");
      await expect(secao(page)).not.toContainText("Água doce");
      await expect(secao(page)).not.toContainText("Descrição enciclopédica do peixe");
      await expect(secao(page)).toContainText("Sinteticus rarus");
      await expect(cartao(page, "Características")).toContainText("Árvore");
      await expect(cartao(page, "Características")).toContainText("Terrícola");
      await expect(cartao(page, "Características")).toContainText("Não endêmica do Brasil");
      await expect(cartao(page, "Hábitat")).toContainText("Cerrado (lato sensu)");
      await expect(cartao(page, "Hábitat")).toContainText("Paisagem ilustrativa");
      await expect(cartao(page, "Hábitat")).toContainText("não registro da espécie");
      await expect(cartao(page, "Distribuição")).toContainText("Declarada para Mato Grosso (fonte: [SINTÉTICO] Referência, versão 1).");
      await expect(cartao(page, "Distribuição")).not.toContainText(" pela ");
      // Sem descrição: a ausência é explicada, sem texto inventado.
      await expect(cartao(page, "Descrição")).toContainText("Descrição ainda não disponível nas fontes consultadas");
    });

    test("espécie sem fotografia e sem características: ausências explicadas, foto anterior some", async ({ page }) => {
      await pesquisar(page, "sint");
      await page.getByRole("button", { name: /Sinteticus communis/ }).click();
      await expect(foto(page)).toBeVisible();
      await pesquisar(page, "Sinteticus antiquatus");
      await page.getByRole("button", { name: /Novogenus antiquatus/ }).click();
      await expect(secao(page)).toContainText("Novogenus antiquatus");
      await expect(foto(page)).toHaveCount(0);
      await expect(secao(page).locator("[data-sem-foto]")).toContainText("Nenhuma fotografia com licença aberta");
      await expect(cartao(page, "Características")).toContainText("não informa forma de vida");
      await expect(cartao(page, "Hábitat")).toContainText("não informa domínios");
    });

    test("mapa: trocar de espécie tira o município selecionado para a anterior", async ({ page }) => {
      await page.goto("/?q=sint&especie=1&municipio=9900001#exploracao");
      await expect(page).toHaveURL(/municipio=9900001/);
      await expect(foto(page)).toHaveAttribute("src", new RegExp(cor("#2e8350")));
      await page.getByRole("button", { name: "Mostrar mais resultados" }).click();
      await page.getByRole("button", { name: /Sinteticus rarus/ }).click();
      await expect(page).toHaveURL(/especie=2/);
      await expect(page).not.toHaveURL(/municipio=/);
    });

    test("espécie sensível sem foto conferida: o motivo é dito", async ({ page }) => {
      await page.goto("/?especie=3#exploracao");
      await expect(secao(page).locator("[data-sem-foto]")).toContainText("localização protegida");
      await expect(foto(page)).toHaveCount(0);
    });

    test("perfil completo: foto no cabeçalho e os mesmos blocos de características", async ({ page }) => {
      await page.goto("/especies/2");
      await expect(page.locator("img[data-foto-especie]")).toHaveAttribute("src", new RegExp(cor("#c2410c")));
      await expect(page.locator("[data-credito-foto]")).toContainText("[SINTÉTICO] Autor B");
      await expect(page.getByRole("heading", { name: "Características", exact: true })).toBeVisible();
      await expect(page.getByText("Árvore", { exact: true })).toBeVisible();
    });
  });
}
