import { expect, test } from "../support/fixtures";

const H1_INICIO = "A biodiversidade de Mato Grosso, espécie por espécie.";

// A exploração (página inicial) consulta a API do mapa ao carregar: sem banco nos testes, 503 esperado.
test.use({ respostasPermitidas: [/\/api\/v1\//] });

test.describe("navegação da página única (computador)", () => {
  test.use({ viewport: { width: 1366, height: 900 } });

  test("cabeçalho só com a marca, que volta ao início", async ({ page }) => {
    await page.goto("/#exploracao");
    const cabecalho = page.getByRole("banner");
    await expect(cabecalho.getByRole("navigation")).toHaveCount(0);
    await expect(cabecalho.getByRole("link")).toHaveCount(1);
    await expect(cabecalho.getByRole("link", { name: "Explorar espécies" })).toHaveCount(0);
    await page.getByRole("link", { name: "Bem-te-vi — página inicial" }).click();
    await expect(page).toHaveURL(/127\.0\.0\.1:\d+\/$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(H1_INICIO);
  });

  test("o botão da abertura desce até a exploração", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("region", { name: H1_INICIO }).getByRole("link", { name: "Explorar espécies" }).click();
    await expect(page).toHaveURL(/#exploracao$/);
    await expect(page.getByRole("searchbox", { name: "Pesquisar espécie" })).toBeInViewport();
  });

  test("não há acesso interno, login, indicadores nem página de dados na navegação", async ({ page }) => {
    await page.goto("/");
    for (const nome of [/acesso interno/i, /entrar/i, /login/i, /indicadores/i, /sobre os dados/i]) {
      await expect(page.getByRole("banner").getByRole("link", { name: nome })).toHaveCount(0);
      await expect(page.getByRole("contentinfo").getByRole("link", { name: nome })).toHaveCount(0);
    }
    await expect(page.locator("a[href='/dados'], a[href^='/dados?'], a[href^='/dados#']")).toHaveCount(0);
  });

  test("endereços antigos do mapa e da busca chegam à página única", async ({ page }) => {
    await page.goto("/mapa");
    await expect(page).toHaveURL(/127\.0\.0\.1:\d+\/$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(H1_INICIO);
    await page.goto("/explorar");
    await expect(page).toHaveURL(/127\.0\.0\.1:\d+\/$/);
  });
});
