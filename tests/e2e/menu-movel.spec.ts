import { expect, test } from "../support/fixtures";

// Página única: o cabeçalho só tem a marca. Sem menu móvel nem links de navegação; a exploração é alcançada pelo
// atalho da abertura ou rolando a página.
test.describe("cabeçalho no celular (390 px)", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  // A exploração (página inicial) consulta a API do mapa ao carregar: sem banco nos testes, 503 esperado.
  test.use({ respostasPermitidas: [/\/api\/v1\//] });

  test("só a marca: sem botão de menu e sem navegação", async ({ page }) => {
    await page.goto("/");
    const cabecalho = page.getByRole("banner");
    await expect(cabecalho.locator("button")).toHaveCount(0);
    await expect(cabecalho.getByRole("navigation")).toHaveCount(0);
    await expect(cabecalho.getByRole("link")).toHaveCount(1);
    await expect(cabecalho.getByRole("link", { name: "Bem-te-vi — página inicial" })).toBeVisible();
  });

  test("o atalho da abertura leva à exploração na mesma página", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("region", { name: "A biodiversidade de Mato Grosso, espécie por espécie." }).getByRole("link", { name: "Explorar espécies" }).click();
    await expect(page).toHaveURL(/127\.0\.0\.1:\d+\/#exploracao$/);
    await expect(page.getByRole("searchbox", { name: "Pesquisar espécie" })).toBeInViewport();
  });
});
