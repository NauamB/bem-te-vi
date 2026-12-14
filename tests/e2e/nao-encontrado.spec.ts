import { expect, test } from "../support/fixtures";

test.describe("página não encontrada", () => {
  // O 404 do documento é o próprio objeto do teste; ao voltar, a exploração consulta a API (503 sem banco).
  test.use({ respostasPermitidas: [/\/rota-inexistente-e2e$|\/api\/v1\//] });

  test("responde 404 real, com título próprio e uma única meta robots", async ({ page }) => {
    const resposta = await page.goto("/rota-inexistente-e2e");
    expect(resposta?.status()).toBe(404);
    await expect(page).toHaveTitle("Página não encontrada · Bem-te-vi");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Página não encontrada");
    await expect(page.locator("meta[name='robots']")).toHaveCount(1);
    await expect(page.locator("meta[name='robots']")).toHaveAttribute("content", "noindex");
    await expect(page.locator("meta[name='description']")).toHaveAttribute("content", "O endereço solicitado não corresponde a nenhuma página do Bem-te-vi.");
  });

  test("oferece retorno à página inicial", async ({ page }) => {
    await page.goto("/rota-inexistente-e2e");
    await page.getByRole("link", { name: "Voltar à exploração" }).click();
    await expect(page).toHaveURL(/127\.0\.0\.1:\d+\/$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("A biodiversidade de Mato Grosso, espécie por espécie.");
  });

  test("outros caminhos inexistentes também respondem 404", async ({ request }) => {
    // /acesso (login) e /indicadores (painel) saíram do projeto na Fase 14; /dados (página institucional), com a página única.
    for (const caminho of ["/explorar/inexistente", "/acesso", "/acesso/painel", "/indicadores", "/dados", "/especies"]) {
      expect((await request.get(caminho)).status(), caminho).toBe(404);
    }
  });
});
