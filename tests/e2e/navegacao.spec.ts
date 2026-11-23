import { expect, test } from "../support/fixtures";

test.describe("navegação entre páginas (computador)", () => {
  test.use({ viewport: { width: 1366, height: 900 } });

  test("cabeçalho leva a Explorar e volta ao início pela marca", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("banner").getByRole("link", { name: "Explorar biodiversidade" }).click();
    await expect(page).toHaveURL(/\/explorar$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Explorar biodiversidade");
    await page.getByRole("link", { name: "Bem-te-vi — página inicial" }).click();
    await expect(page).toHaveURL(/127\.0\.0\.1:\d+\/$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Conhecer a biodiversidade é compreender o território.");
  });

  test("hero leva a Explorar e o histórico do navegador volta ao início", async ({ page }) => {
    await page.goto("/");
    await page.locator("section[aria-labelledby='hero-titulo']").getByRole("link", { name: "Explorar biodiversidade" }).click();
    await expect(page).toHaveURL(/\/explorar$/);
    await page.goBack();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Conhecer a biodiversidade é compreender o território.");
  });

  test("cabeçalho leva ao acesso interno", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("banner").getByRole("link", { name: "Acesso interno" }).click();
    await expect(page).toHaveURL(/\/acesso$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Em construção");
  });

  test("âncoras da navegação principal levam às seções", async ({ page }) => {
    await page.goto("/");
    const nav = page.getByRole("navigation", { name: "Navegação principal" });
    for (const [rotulo, id] of [["A plataforma", "plataforma"], ["Princípios", "principios"]]) {
      await nav.getByRole("link", { name: rotulo }).click();
      await expect(page).toHaveURL(new RegExp(`#${id}$`));
      await expect(page.locator(`#${id}`)).toBeInViewport();
    }
  });

  test("rodapé leva às seções Mato Grosso e Estado do projeto", async ({ page }) => {
    await page.goto("/");
    const rodape = page.getByRole("navigation", { name: "Links do rodapé" });
    for (const [rotulo, id] of [["Mato Grosso", "mato-grosso"], ["Estado do projeto", "estado"]]) {
      await rodape.getByRole("link", { name: rotulo }).click();
      await expect(page).toHaveURL(new RegExp(`#${id}$`));
      await expect(page.locator(`#${id}`)).toBeInViewport();
    }
  });

  test.describe("páginas de dados (sem banco, a API responde 503)", () => {
    test.use({ respostasPermitidas: [/\/api\/v1\//] });

    test("cabeçalho leva ao mapa e aos indicadores", async ({ page }) => {
      await page.goto("/");
      await page.getByRole("navigation", { name: "Navegação principal" }).getByRole("link", { name: "Mapa" }).click();
      await expect(page).toHaveURL(/\/mapa$/);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("Mapa da biodiversidade");
      await page.getByRole("navigation", { name: "Navegação principal" }).getByRole("link", { name: "Indicadores" }).click();
      await expect(page).toHaveURL(/\/indicadores$/);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("Indicadores");
    });

    test("Explorar: módulos disponíveis e previstos, e link para o mapa", async ({ page }) => {
      await page.goto("/explorar");
      await expect(page.getByText("Disponível", { exact: true })).toHaveCount(4);
      await expect(page.getByText("Previsto", { exact: true })).toHaveCount(1);
      await page.getByRole("main").getByRole("link", { name: "Abrir o mapa" }).click();
      await expect(page).toHaveURL(/\/mapa$/);
    });
  });

  test("Conhecer a plataforma leva à seção correspondente", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("link", { name: "Conhecer a plataforma" }).click();
    await expect(page).toHaveURL(/#plataforma$/);
    await expect(page.getByRole("heading", { level: 2, name: "Biodiversidade integrada" })).toBeInViewport();
  });

  test("rodapé leva a Explorar e ao acesso interno", async ({ page }) => {
    await page.goto("/");
    const rodape = page.getByRole("navigation", { name: "Links do rodapé" });
    await rodape.getByRole("link", { name: "Explorar biodiversidade" }).click();
    await expect(page).toHaveURL(/\/explorar$/);
    await page.goto("/");
    await page.getByRole("navigation", { name: "Links do rodapé" }).getByRole("link", { name: "Acesso interno" }).click();
    await expect(page).toHaveURL(/\/acesso$/);
  });

  test("Acesso: marca e botão voltam ao início", async ({ page }) => {
    await page.goto("/acesso");
    await page.getByRole("main").getByRole("link", { name: "Voltar à apresentação" }).click();
    await expect(page).toHaveURL(/127\.0\.0\.1:\d+\/$/);
    await page.goto("/acesso");
    await page.getByRole("link", { name: "Bem-te-vi — página inicial" }).click();
    await expect(page).toHaveURL(/127\.0\.0\.1:\d+\/$/);
  });
});
