import { apiSintetica } from "../support/api-sintetica";
import { expect, test } from "../support/fixtures";

// Páginas de dados (busca, perfil, mapa, indicadores).
// 1. Sem banco (playwright.config.ts): a API responde 503 e cada página diz que os dados estão indisponíveis.
// 2. Com respostas SINTÉTICAS da API interceptadas no navegador ([SINTÉTICO], geometrias de teste): confere a
//    renderização, a paginação e a seleção. Nenhum dado real; estas respostas só existem neste arquivo.

test.describe("páginas de dados sem banco", () => {
  test.use({ respostasPermitidas: [/\/api\/v1\//] });

  test("mapa informa indisponibilidade e não desenha contagens", async ({ page }) => {
    await page.goto("/mapa");
    await expect(page.getByText("Mapa temporariamente indisponível.")).toBeVisible();
    await expect(page.locator("svg[role='img']")).toHaveCount(0);
  });

  test("indicadores informam indisponibilidade, sem números", async ({ page }) => {
    await page.goto("/indicadores");
    await expect(page.getByText("Indicadores temporariamente indisponíveis.")).toBeVisible();
    await expect(page.locator("dl")).toHaveCount(0);
  });

  test("perfil de espécie informa indisponibilidade", async ({ page }) => {
    await page.goto("/especies/1");
    await expect(page.getByText("Perfil temporariamente indisponível.")).toBeVisible();
    await expect(page.getByRole("link", { name: "← Voltar à busca de espécies" })).toHaveAttribute("href", "/explorar");
  });
});

test.describe("páginas de dados com API sintética", () => {
  test.beforeEach(({ page }) => apiSintetica(page));

  test("busca mostra o total, pagina e leva ao perfil", async ({ page }) => {
    await page.goto("/explorar?q=sint");
    await expect(page.getByText("2 espécies encontradas · mostrando 1")).toBeVisible();
    await page.getByRole("button", { name: "Mostrar mais resultados" }).click();
    await expect(page.getByRole("link", { name: /Sinteticus rarus/ })).toBeVisible();
    await expect(page.getByRole("button", { name: "Mostrar mais resultados" })).toHaveCount(0);
    await page.getByRole("link", { name: /Sinteticus communis/ }).click();
    await expect(page).toHaveURL(/\/especies\/1$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Sinteticus communis");
  });

  test("perfil mostra classificação, sinônimos, ausência de nome popular, registros e limitações", async ({ page }) => {
    await page.goto("/especies/1");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Sinteticus communis");
    await expect(page.getByText("Nome popular não disponível na referência taxonômica")).toBeVisible();
    await expect(page.getByText("Sinteticus vetus")).toBeVisible();
    await expect(page.getByText("não informado").first()).toBeVisible();
    await expect(page.getByRole("heading", { name: "Municípios com registros" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Registros públicos", exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Limitações destes dados" })).toBeVisible();
    await expect(page.locator("svg[role='img'] path")).not.toHaveCount(0);
  });

  test("mapa desenha os municípios, troca de camada e seleciona município pela lista", async ({ page }) => {
    await page.goto("/mapa");
    const mapa = page.locator("svg[role='img']");
    await expect(mapa).toBeVisible();
    await expect(mapa.locator("path")).toHaveCount(2);
    await expect(page.getByText("Legenda · registros por município")).toBeVisible();
    await page.getByRole("radio", { name: "Células de 0,1°" }).check({ force: true });
    await expect(mapa.locator("path")).toHaveCount(3);
    await page.getByRole("combobox", { name: "Município" }).selectOption("9900001");
    await expect(page.getByText("código IBGE 9900001")).toBeVisible();
    await expect(page.getByText("desses registros são sensíveis")).toBeVisible();
    await expect(page.getByText("[SINTÉTICO] Download").first()).toBeVisible();
  });

  test("mapa recusa ano inicial maior que o final sem consultar a API", async ({ page }) => {
    await page.goto("/mapa");
    await expect(page.locator("svg[role='img']")).toBeVisible();
    await page.getByRole("spinbutton", { name: "Ano de" }).fill("2020");
    await page.getByRole("spinbutton", { name: "Ano até" }).fill("2010");
    await page.getByRole("button", { name: "Aplicar filtros" }).click();
    await expect(page.getByText("O ano inicial não pode ser maior que o final.")).toBeVisible();
  });

  test("indicadores mostram totais, grupos, evolução por ano e limitações", async ({ page }) => {
    await page.goto("/indicadores");
    await expect(page.getByText("Registros públicos", { exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Registros por ano do evento" })).toBeVisible();
    await page.getByText("Ver como tabela").click();
    await expect(page.getByRole("table")).toContainText("2020");
    await expect(page.getByRole("heading", { name: "Limitações metodológicas" })).toBeVisible();
    await expect(page.getByText("não estão ligados a uma espécie")).toBeVisible();
  });
});
