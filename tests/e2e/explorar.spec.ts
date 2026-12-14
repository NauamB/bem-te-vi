import { expect, test } from "../support/fixtures";

// Pesquisa da exploração (página inicial) sem banco configurado (playwright.config.ts): a API responde 503 e a
// interface precisa dizer que a base não está disponível, sem simular resultados nem mapa.
test.describe("pesquisa de espécies na exploração (sem dados publicados)", () => {
  test.use({ respostasPermitidas: [/\/api\/v1\//] });

  test("pesquisa informa que a base pública não está disponível e não mostra resultados", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByText("Pesquise uma espécie para ver onde ela foi registrada.", { exact: false })).toBeVisible();
    await page.getByRole("searchbox", { name: "Pesquisar espécie" }).fill("jatoba");
    await page.getByRole("radio", { name: "Flora" }).check({ force: true });
    await page.getByRole("button", { name: "Pesquisar", exact: true }).click();
    await expect(page).toHaveURL(/\/\?q=jatoba&grupo=flora$/);
    await expect(page.getByText("A pesquisa está temporariamente indisponível.")).toBeVisible();
    await expect(page.getByText("Mapa temporariamente indisponível.")).toBeVisible();
    await expect(page.locator("main li button")).toHaveCount(0);
  });

  test("termo curto é recusado antes de consultar a API de espécies", async ({ page }) => {
    const consultas: string[] = [];
    page.on("request", (r) => {
      if (r.url().includes("/api/v1/especies")) consultas.push(r.url());
    });
    await page.goto("/");
    await page.getByRole("searchbox", { name: "Pesquisar espécie" }).fill("ja");
    await page.getByRole("button", { name: "Pesquisar", exact: true }).click();
    await expect(page.getByText("Digite pelo menos 3 letras do nome.")).toBeVisible();
    expect(consultas).toEqual([]);
  });

  test("pesquisa no endereço já consulta a API pelo termo da URL", async ({ page }) => {
    await page.goto("/?q=hymenaea");
    await expect(page.getByRole("searchbox", { name: "Pesquisar espécie" })).toHaveValue("hymenaea");
    await expect(page.getByText("A pesquisa está temporariamente indisponível.")).toBeVisible();
  });

  test("trocar o grupo refaz a pesquisa atual na hora, sem enviar o formulário de novo", async ({ page }) => {
    await page.goto("/?q=hymenaea");
    await expect(page.getByText("A pesquisa está temporariamente indisponível.")).toBeVisible();
    await page.getByRole("radio", { name: "Fauna" }).check({ force: true });
    await expect(page).toHaveURL(/\/\?q=hymenaea&grupo=fauna$/);
    await page.getByRole("radio", { name: "Todos" }).check({ force: true });
    await expect(page).toHaveURL(/\/\?q=hymenaea$/);
  });

  test("o grupo vale também para o mapa: o título e a consulta de distribuição mudam", async ({ page }) => {
    const distribuicao: string[] = [];
    page.on("request", (r) => {
      if (r.url().includes("/api/v1/distribuicao/municipios")) distribuicao.push(new URL(r.url()).search);
    });
    await page.goto("/");
    await page.getByRole("radio", { name: "Fauna" }).check({ force: true });
    await expect(page.getByRole("heading", { level: 2, name: "Registros públicos de fauna em Mato Grosso" })).toBeVisible();
    await expect.poll(() => distribuicao).toContain("?grupo=fauna");
  });
});
