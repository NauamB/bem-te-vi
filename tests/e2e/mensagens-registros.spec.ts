import type { Page } from "@playwright/test";
import { apiSintetica } from "../support/api-sintetica";
import { expect, test } from "../support/fixtures";

// Correção funcional 1 (14/12/2026): com zero registros na base, a
// interface não pode sugerir registros ocultos. Respostas SINTÉTICAS da API, uma espécie por situação real conferida
// no diagnóstico pós-publicação de 14/12/2026:
//   7  Sinteticus pardus     — fauna sensível sem registros      (como Panthera onca)
//   3  Sinteticus protegidus — sensível com registros            (como Paratrygon aiereba)
//   1  Sinteticus communis   — fauna não sensível com registros  (como Astyanax bimaculatus)
//   8  Sinteticus antiquatus — flora sem registros (a cobertura da fauna não vale para ela)

const RESTRICAO = "Esta espécie possui restrição de divulgação geográfica conforme sua classificação de conservação.";
const CONDICIONAL = "Caso existam registros aprovados, eles serão apresentados somente por município. Atualmente, não há registros desta espécie na base do Bem-te-vi.";
const SEM_REGISTROS = "Nenhum registro público desta espécie foi encontrado na base de dados do Bem-te-vi.";
const COBERTURA_FAUNA = "A cobertura atual da fauna considera exemplares de coleções zoológicas coletados a partir de 2000.";
const AUSENCIA = "A ausência de registros não significa ausência da espécie em Mato Grosso.";
const OCULTOS = /aparecem só por município|registros públicos aparecem/;

const ficha = (page: Page) => page.getByRole("region", { name: "Ficha taxonômica" });
const avisoMapa = (page: Page) => page.locator("[data-aviso=sem-registros]");
const visualizacaoLimitada = (page: Page) => page.getByRole("note").filter({ hasText: "Visualização limitada ao município." });

test.describe("mensagens de ausência de registros", () => {
  test.use({ viewport: { width: 1366, height: 900 }, respostasPermitidas: [/\/api\/assistente$/] });
  test.beforeEach(({ page }) => apiSintetica(page));

  test("fauna sensível sem registros (como Panthera onca): restrição no condicional, cobertura da fauna com fonte, nada sugere registros ocultos", async ({ page }) => {
    await page.goto("/?especie=7");
    await expect(page.getByRole("heading", { name: "Registros públicos de Sinteticus pardus" })).toBeVisible();
    // Mapa: um aviso só, sem o de "visualização limitada" e sem o de filtros.
    const aviso = avisoMapa(page);
    await expect(aviso).toContainText(`${RESTRICAO} ${CONDICIONAL} ${COBERTURA_FAUNA} ${AUSENCIA}`);
    await expect(aviso).toContainText("Fonte da cobertura: download do GBIF que alimenta os registros da fauna (DOI 10.15468/dl.msfnuh)");
    await expect(visualizacaoLimitada(page)).toHaveCount(0);
    await expect(page.getByText("Nenhum registro público com estes filtros.")).toHaveCount(0);
    // Cartão da exploração: ausência no bloco de registros; restrição no condicional no bloco de localização.
    await expect(ficha(page)).toContainText(`${SEM_REGISTROS} ${COBERTURA_FAUNA} ${AUSENCIA}`);
    await expect(ficha(page)).toContainText("Caso existam registros aprovados desta espécie, eles serão apresentados somente por município");
    await expect(page.locator("#exploracao")).not.toContainText(OCULTOS);

    // Ficha completa: cabeçalho, motivo e aviso de ausência coerentes.
    await page.goto("/especies/7");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Sinteticus pardus");
    const main = page.locator("main");
    await expect(main).toContainText(`${RESTRICAO} ${CONDICIONAL} Classificação: VU na Lista Nacional Oficial`);
    await expect(page.locator("[data-bloco='protecao']")).toContainText("Caso existam registros aprovados desta espécie");
    await expect(main).toContainText(SEM_REGISTROS);
    await expect(main).toContainText(`${COBERTURA_FAUNA} ${AUSENCIA} Fonte da cobertura:`);
    await expect(main).not.toContainText(OCULTOS);
  });

  test("sensível com registros (como Paratrygon aiereba): mantém a visualização limitada ao município e não usa o texto de ausência", async ({ page }) => {
    await page.goto("/?especie=3");
    await expect(page.getByRole("heading", { name: "Registros públicos de Sinteticus protegidus" })).toBeVisible();
    await expect(visualizacaoLimitada(page)).toContainText("Os registros de Sinteticus protegidus aparecem só por município, sem célula, sem data exata e sem link");
    await expect(page.getByRole("term").filter({ hasText: "só por município" })).toBeVisible();
    await expect(avisoMapa(page)).toHaveCount(0);
    await expect(page.locator("#exploracao")).not.toContainText(CONDICIONAL);
    await expect(page.locator("#exploracao")).not.toContainText(COBERTURA_FAUNA);

    await page.goto("/especies/3");
    await expect(page.locator("main")).toContainText("Espécie sensível: os registros públicos aparecem só por município");
    await expect(page.locator("main")).not.toContainText(CONDICIONAL);
    await expect(page.locator("main")).not.toContainText(SEM_REGISTROS);
  });

  test("fauna não sensível com registros (como Astyanax bimaculatus): células de 0,1°, sem aviso de restrição nem de ausência", async ({ page }) => {
    await page.goto("/?especie=1");
    await expect(page.getByRole("heading", { name: "Registros públicos de Sinteticus communis" })).toBeVisible();
    await page.getByText("Células de 0,1°", { exact: true }).click();
    await expect(page.locator("#exploracao svg[role='img'] path").first()).toBeVisible();
    await expect(visualizacaoLimitada(page)).toHaveCount(0);
    await expect(avisoMapa(page)).toHaveCount(0);
    await expect(page.locator("#exploracao")).not.toContainText(RESTRICAO);
    await expect(page.locator("#exploracao")).not.toContainText(SEM_REGISTROS);
    await expect(ficha(page)).toContainText("9 registros públicos em 2 municípios de Mato Grosso, no mapa.");
  });

  test("flora sem registros: ausência sem a cobertura da fauna", async ({ page }) => {
    await page.goto("/?especie=8");
    await expect(avisoMapa(page)).toContainText(`${SEM_REGISTROS} ${AUSENCIA}`);
    await expect(page.locator("#exploracao")).not.toContainText(COBERTURA_FAUNA);
    await expect(page.locator("#exploracao")).not.toContainText("10.15468/dl.msfnuh");
    await page.goto("/especies/8");
    await expect(page.locator("main")).toContainText(SEM_REGISTROS);
    await expect(page.locator("main")).toContainText(AUSENCIA);
    await expect(page.locator("main")).not.toContainText(COBERTURA_FAUNA);
  });
});
