import { site } from "@/lib/config/site";
import { expect, extrairNumeros, NUMEROS_PERMITIDOS, test } from "../support/fixtures";

const H1_INICIO = "A biodiversidade de Mato Grosso, espécie por espécie.";

// Página única: abertura (fotografia, título, busca e sugestões) e, logo abaixo, a exploração (pesquisa, filtros e
// mapa). Sem banco nos testes, a API responde 503 ao mapa e à pesquisa: resposta esperada, que a interface comunica
// sem simular nada.
test.use({ respostasPermitidas: [/\/api\/v1\//] });

test.describe("abertura da página única", () => {
  test("título, H1, assinatura e apresentação curta", async ({ page }) => {
    await page.goto("/");
    await expect(page).toHaveTitle(site.titulo);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(H1_INICIO);
    await expect(page.getByRole("main").getByText(site.assinatura, { exact: true })).toBeVisible();
    await expect(page.getByRole("main").getByText("Busque uma planta, um animal ou um fungo pelo nome científico ou popular", { exact: false })).toBeVisible();
  });

  test("busca, sugestões e botão para descer até a exploração", async ({ page }) => {
    await page.goto("/");
    const abertura = page.getByRole("region", { name: H1_INICIO });
    await expect(abertura.getByRole("searchbox", { name: "Buscar espécie" })).toBeInViewport();
    await expect(abertura.getByRole("button", { name: "Buscar", exact: true })).toBeVisible();
    for (const sugestao of ["pequi", "ipê-roxo", "Astyanax bimaculatus"]) await expect(abertura.getByRole("button", { name: sugestao })).toBeVisible();
    await expect(abertura.getByRole("link", { name: "Explorar espécies" })).toHaveAttribute("href", "#exploracao");
  });

  test("a exploração com o mapa vem logo abaixo da abertura, na mesma página", async ({ page }) => {
    await page.goto("/");
    const exploracao = page.getByRole("region", { name: "Exploração: espécies e mapa" });
    await expect(exploracao).toHaveAttribute("id", "exploracao");
    // Nada entre a abertura e a exploração.
    const ordem = await page.locator("main > section").evaluateAll((s) => s.map((e) => e.id || e.getAttribute("aria-labelledby")));
    expect(ordem).toEqual(["inicio-titulo", "exploracao"]);
    await exploracao.scrollIntoViewIfNeeded();
    await expect(exploracao.getByRole("searchbox", { name: "Pesquisar espécie" })).toBeVisible();
    await expect(exploracao.getByRole("heading", { level: 2, name: "Registros públicos em Mato Grosso" })).toBeVisible();
    for (const g of ["Todos", "Flora", "Fauna"]) await expect(exploracao.getByRole("radio", { name: g })).toBeVisible();
    await expect(exploracao.getByRole("radio", { name: "Municípios" })).toBeVisible();
    await expect(exploracao.getByRole("radio", { name: "Células de 0,1°" })).toBeVisible();
  });

  test("sem seções institucionais nem link para página de dados", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "De onde vêm os dados" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: /sobre os dados/i })).toHaveCount(0);
    await expect(page.locator("a[href='/dados'], a[href^='/dados?'], a[href^='/dados#']")).toHaveCount(0);
  });

  test("aviso institucional e versão no rodapé", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("contentinfo").getByText(site.aviso, { exact: true })).toBeVisible();
    await expect(page.getByRole("contentinfo").getByText(`v${site.versao} · ${site.fase}`)).toBeVisible();
  });

  test("não apresenta números ambientais inventados", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByText("Mapa temporariamente indisponível.")).toBeVisible();
    const texto = await page.locator("body").innerText();
    const numeros = extrairNumeros(texto);
    expect(numeros.filter((n) => !NUMEROS_PERMITIDOS.has(n)), `números fora da lista permitida: ${numeros.join(", ")}`).toEqual([]);
    expect(texto).not.toMatch(/\d[\d.,]*\s*(%|km²|km2|hectares?|ha\b|espécies|registros|ocorrências|focos)/i);
  });

  test("fotografia da abertura vem do próprio site, com descrição e crédito de licença", async ({ page }) => {
    const externas: string[] = [];
    page.on("request", (r) => {
      if (!r.url().startsWith("http://127.0.0.1:")) externas.push(r.url());
    });
    await page.goto("/");
    const imagens = page.locator("main img");
    await expect(imagens).toHaveCount(1);
    expect(await imagens.getAttribute("alt")).toBeTruthy();
    expect(decodeURIComponent((await imagens.getAttribute("src")) ?? "")).toContain("/imagens/paisagens/chapada-dos-guimaraes.webp");
    await expect(page.getByText(/^Imagem ilustrativa de paisagem/)).toHaveCount(1);
    // Atribuição CC BY-SA: obra (link para a fonte original no Commons), autor, licença (link) e alterações.
    await expect(page.locator("main a[href^='https://commons.wikimedia.org/wiki/File:']", { hasText: "PARNA da Chapada dos Guimarães" })).toHaveCount(1);
    await expect(page.getByText("de RodrigoDZ, via Wikimedia Commons, licença")).toHaveCount(1);
    await expect(page.getByRole("link", { name: "CC BY-SA 4.0" })).toHaveCount(1);
    await expect(page.getByText(/^Alterações: /)).toHaveCount(1);
    expect(externas).toEqual([]);
  });
});

test.describe("endereços removidos e antigos", () => {
  test.use({ respostasPermitidas: [/\/dados$|\/api\/v1\//] });

  test("a página institucional /dados não existe mais (404)", async ({ page }) => {
    const resposta = await page.goto("/dados");
    expect(resposta?.status()).toBe(404);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Página não encontrada");
  });

  test("/explorar e /mapa levam à exploração com os mesmos parâmetros", async ({ page }) => {
    await page.goto("/explorar?q=jatoba&grupo=flora");
    await expect(page).toHaveURL(/\/\?q=jatoba&grupo=flora$/);
    await expect(page.getByRole("searchbox", { name: "Pesquisar espécie" })).toHaveValue("jatoba");
    await expect(page.getByRole("searchbox", { name: "Buscar espécie" })).toHaveValue("jatoba");
    await page.goto("/mapa?camada=celulas");
    await expect(page).toHaveURL(/\/\?camada=celulas$/);
    await expect(page.getByRole("radio", { name: "Células de 0,1°" })).toBeChecked();
  });
});
