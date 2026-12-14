import type { Page } from "@playwright/test";
import { expect, test } from "../support/fixtures";

// Nome acessível simplificado do elemento em foco (aria-label ou texto visível) e se o foco é perceptível.
async function emFoco(page: Page) {
  return page.evaluate(() => {
    const e = document.activeElement as HTMLElement | null;
    if (!e || e === document.body) return { nome: "(body)", contornoVisivel: false, naTela: false };
    const cs = getComputedStyle(e);
    const r = e.getBoundingClientRect();
    return {
      nome: (e.getAttribute("aria-label") || e.innerText || "").trim().split("\n")[0],
      contornoVisivel: cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth) > 0,
      naTela: r.width > 1 && r.height > 1 && r.bottom > 0 && r.top < innerHeight,
    };
  });
}

// Página única: depois do cabeçalho, a abertura (busca, sugestões, botão para a exploração, crédito da fotografia) e,
// em seguida, a exploração (pesquisa, grupo, filtros e mapa).
const ABERTURA = ["Buscar", "pequi", "ipê-roxo", "Astyanax bimaculatus", "Explorar espécies"];

// A exploração (página inicial) consulta a API do mapa ao carregar: sem banco nos testes, 503 esperado.
test.use({ respostasPermitidas: [/\/api\/v1\//] });

for (const [descricao, viewport, celular] of [
  ["computador (1366 px)", { width: 1366, height: 900 }, false],
  ["celular (390 px)", { width: 390, height: 844 }, true],
] as const) {
  test.describe(`teclado no ${descricao}`, () => {
    test.use({ viewport, isMobile: celular, hasTouch: celular });

    test("ordem de Tab: cabeçalho, abertura e exploração, sempre com foco visível", async ({ page }) => {
      await page.goto("/");
      // Só a versão interativa tem a exploração: antes dela, a abertura estática é trocada e o foco se perderia.
      await expect(page.getByRole("searchbox", { name: "Pesquisar espécie" })).toBeAttached();
      for (const nome of ["Ir para o conteúdo", "Bem-te-vi — página inicial"]) {
        await page.keyboard.press("Tab");
        const foco = await emFoco(page);
        expect(foco.nome).toBe(nome);
        expect(foco.contornoVisivel, `contorno de foco em "${nome}"`).toBe(true);
        expect(foco.naTela, `"${nome}" visível ao receber foco`).toBe(true);
      }
      // A primeira parada do conteúdo é a busca da abertura, seguida do botão, das sugestões e do atalho.
      await page.keyboard.press("Tab");
      await expect(page.getByRole("searchbox", { name: "Buscar espécie" })).toBeFocused();
      for (const nome of ABERTURA) {
        await page.keyboard.press("Tab");
        const foco = await emFoco(page);
        expect(foco.nome).toBe(nome);
        expect(foco.contornoVisivel, `contorno de foco em "${nome}"`).toBe(true);
      }
      // Crédito da fotografia (obra e licença) e, então, a pesquisa da exploração, o botão e o grupo.
      await page.keyboard.press("Tab");
      expect((await emFoco(page)).nome).toContain("PARNA da Chapada dos Guimarães");
      await page.keyboard.press("Tab");
      expect((await emFoco(page)).nome).toBe("CC BY-SA 4.0");
      await page.keyboard.press("Tab");
      await expect(page.getByRole("searchbox", { name: "Pesquisar espécie" })).toBeFocused();
      await page.keyboard.press("Tab");
      expect((await emFoco(page)).nome).toBe("Pesquisar");
      expect((await emFoco(page)).contornoVisivel).toBe(true);
      await page.keyboard.press("Tab");
      await expect(page.getByRole("radio", { name: "Todos" })).toBeFocused();
      // Setas trocam o grupo dentro do mesmo grupo de opções.
      await page.keyboard.press("ArrowRight");
      await expect(page.getByRole("radio", { name: "Flora" })).toBeChecked();
      await expect(page).toHaveURL(/\/\?grupo=flora$/);
    });

    test("Shift+Tab volta pela mesma ordem e não há armadilha de foco", async ({ page }) => {
      await page.goto("/");
      await page.getByRole("searchbox", { name: "Buscar espécie" }).focus();
      await page.keyboard.press("Shift+Tab");
      expect((await emFoco(page)).nome).toBe("Bem-te-vi — página inicial");
      await page.keyboard.press("Shift+Tab");
      expect((await emFoco(page)).nome).toBe("Ir para o conteúdo");
    });
  });
}

test.describe("teclado no computador (1366 px): atalhos e envio", () => {
  test.use({ viewport: { width: 1366, height: 900 } });

  test("link para o conteúdo aparece ao receber foco e pula o cabeçalho", async ({ page }) => {
    await page.goto("/");
    await page.keyboard.press("Tab");
    const pular = page.getByRole("link", { name: "Ir para o conteúdo" });
    await expect(pular).toBeFocused();
    await expect(pular).toBeInViewport();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/#conteudo$/);
    await page.keyboard.press("Tab");
    await expect(page.getByRole("searchbox", { name: "Buscar espécie" })).toBeFocused();
  });

  test("Enter no atalho da abertura leva à exploração na mesma página", async ({ page }) => {
    await page.goto("/");
    // Só a versão interativa tem a exploração: antes dela, a abertura estática é trocada e o foco se perderia.
    await expect(page.getByRole("searchbox", { name: "Pesquisar espécie" })).toBeAttached();
    // Marca, busca, botão Buscar, três sugestões e o atalho.
    for (let i = 0; i < 8; i++) await page.keyboard.press("Tab");
    expect((await emFoco(page)).nome).toBe("Explorar espécies");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/#exploracao$/);
    await expect(page.getByRole("searchbox", { name: "Pesquisar espécie" })).toBeInViewport();
  });

  test("pesquisa pelo teclado: Enter no campo da exploração envia a pesquisa", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("searchbox", { name: "Pesquisar espécie" }).focus();
    await page.keyboard.type("jatoba");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/\?q=jatoba$/);
  });

  test("busca da abertura pelo teclado: Enter pesquisa e leva à exploração", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("searchbox", { name: "Buscar espécie" }).focus();
    await page.keyboard.type("jatoba");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/\?q=jatoba$/);
    await expect(page.getByRole("searchbox", { name: "Pesquisar espécie" })).toHaveValue("jatoba");
    await expect(page.getByRole("searchbox", { name: "Pesquisar espécie" })).toBeInViewport();
  });
});

test.describe("teclado na página 404", () => {
  test.use({ respostasPermitidas: [/\/inexistente-teclado$|\/api\/v1\//] });

  test("Tab chega ao retorno e Enter leva ao início", async ({ page }) => {
    await page.goto("/inexistente-teclado");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    expect((await emFoco(page)).nome).toBe("Voltar à exploração");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("A biodiversidade de Mato Grosso, espécie por espécie.");
  });
});
