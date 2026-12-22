import type { Page } from "@playwright/test";
import { apiSintetica, PERFIL_CTFB_SEM_REGISTRO } from "../support/api-sintetica";
import { expect, test } from "../support/fixtures";

// Etapa 3 — ficha taxonômica na página única: os 12 critérios de docs/produto/PROPOSTA_FICHA_ETAPA3.md, com respostas
// SINTÉTICAS da API ([SINTÉTICO]). A normalização real da busca (acentos, hífens, caixa) e os dados reais (Panthera onca)
// são testados no banco (tests/banco/ctfb-referencia.test.mjs, etapa22.test.mjs) e registrados em
// docs/dados/EVIDENCIAS_ETAPA3.json. Aqui: o que a interface mostra e o que ela NÃO mistura.

const ficha = (page: Page) => page.getByRole("region", { name: "Ficha taxonômica" });
const bloco = (page: Page, titulo: string) => ficha(page).locator("div.border-t", { has: page.getByRole("heading", { name: titulo, exact: true }) });

async function pesquisar(page: Page, termo: string) {
  await page.goto("/");
  await page.getByRole("searchbox", { name: "Buscar espécie" }).fill(termo);
  await page.getByRole("button", { name: "Buscar", exact: true }).click();
}

for (const [descricao, opcoes] of [
  ["computador (1366 px)", { viewport: { width: 1366, height: 900 } }],
  ["celular (390 px)", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }],
] as const) {
  test.describe(`Etapa 3: ficha taxonômica — ${descricao}`, () => {
    test.use({ ...opcoes, respostasPermitidas: [/\/api\/assistente$/] });
    test.beforeEach(({ page }) => apiSintetica(page));

    test("A1/A2: nome popular com acento leva à espécie do CTFB; distribuição declarada em texto, nenhum registro, mapa vazio", async ({ page }) => {
      await pesquisar(page, "onça-de-teste");
      const resultado = page.getByRole("button", { name: /Sinteticus pardus/ });
      await expect(resultado).toContainText("[SINTÉTICO] onça-de-teste");
      await expect(page.getByText("nome popular segundo Catálogo Taxonômico da Fauna do Brasil (JBRJ) v1.59")).toBeVisible();
      await resultado.click();
      await expect(page.locator("#conhecer-especie")).toBeInViewport();
      const registros = bloco(page, "Registros em Mato Grosso");
      await expect(registros).toContainText("Nenhum registro público desta espécie foi encontrado na base de dados do Bem-te-vi. A cobertura atual da fauna considera exemplares de coleções zoológicas coletados a partir de 2000.");
      const declarada = bloco(page, "Distribuição declarada");
      await expect(declarada).toContainText("O Catálogo Taxonômico da Fauna do Brasil (JBRJ) (v1.59) declara a espécie em Mato Grosso.");
      await expect(declarada).toContainText("Não é registro de ocorrência e não aparece no mapa.");
      // A2: a declaração nunca é dita como ocorrência ("ocorre", "registrada", "presente").
      await expect(declarada).not.toContainText(/\b(ocorre|registrada|presente)\b/i);
      // Mapa: nenhum registro, nenhuma célula, nenhum município com contagem.
      await expect(page.getByRole("heading", { name: "Registros públicos de Sinteticus pardus" })).toBeVisible();
      // Espécie sensível sem registros: um só aviso, com a restrição no condicional (correção de 14/12/2026).
      await expect(page.locator("[data-aviso=sem-registros]")).toContainText("Caso existam registros aprovados, eles serão apresentados somente por município.");
      await expect(page.getByText("Nenhum registro público com estes filtros.")).toHaveCount(0);
    });

    test("busca sem acento encontra o mesmo nome popular", async ({ page }) => {
      await pesquisar(page, "onca de teste");
      await expect(page.getByRole("button", { name: /Sinteticus pardus/ })).toContainText("[SINTÉTICO] onça-de-teste");
    });

    test("A6: proteção pela lista nacional explicada na ficha e no mapa, com portaria, data e versão da regra", async ({ page }) => {
      await page.goto("/?especie=7");
      const protecao = bloco(page, "Localização protegida");
      // Sem registros (espécie 7): a restrição é dita no condicional e o mapa não mostra "Visualização limitada".
      await expect(protecao).toContainText("Caso existam registros aprovados desta espécie, eles serão apresentados somente por município, sem célula, sem data exata e sem link");
      await expect(protecao).not.toContainText("aparecem só por município");
      await expect(protecao).toContainText("VU na Lista Nacional Oficial de Espécies Ameaçadas ([SINTÉTICO] Portaria nº 1/2026, publicada em 02/01/2026)");
      await expect(protecao).toContainText("Regra de divulgação geográfica v1");
      await expect(page.getByRole("note").filter({ hasText: "Visualização limitada ao município." })).toHaveCount(0);
      // Com registros (espécie 3), o mapa explica a visualização limitada, com o motivo.
      await page.goto("/?especie=3");
      await expect(page.getByRole("note").filter({ hasText: "Visualização limitada ao município." })).toContainText("VU na Lista Nacional Oficial");
      await page.goto("/?especie=7");
      // Protegida só pela lista nacional: nem a ficha nem o Assistente atribuem a proteção a registros com categoria IUCN.
      await expect(bloco(page, "Conservação")).not.toContainText("informa categoria CR, EN ou VU");
      await expect(page.locator("#assistente-exploracao").getByRole("article").first()).not.toContainText("informa categoria CR, EN ou VU");
    });

    test("proteção por avaliação de subespécie: o motivo diz que a categoria é do táxon infraespecífico, não da espécie", async ({ page }) => {
      const base = PERFIL_CTFB_SEM_REGISTRO;
      const nacional = [{ ...base.especie.conservacao.nacional[0], taxon_avaliado: "Sinteticus pardus subsp. teste", metodo_associacao: "nome_exato_infraespecifico" }];
      const dados = { ...base, especie: { ...base.especie, conservacao: { ...base.especie.conservacao, nacional } } };
      await page.route(/\/api\/v1\/especies\/7$/, (rota) => rota.fulfill({ json: { dados, metadados: { natureza: [], descricao: "", fontes: [], licencas: [], aviso: "", gerado_em: "2026-01-01T00:00:00Z" } } }));
      await page.goto("/?especie=7");
      await expect(bloco(page, "Localização protegida")).toContainText("VU para o táxon infraespecífico Sinteticus pardus subsp. teste (a espécie inteira não é avaliada; restrição preventiva da localização) na Lista Nacional Oficial");
      // Sem registros: o motivo fica na ficha; o mapa traz o aviso de ausência, não o de visualização limitada.
      await expect(page.getByRole("note").filter({ hasText: "Visualização limitada ao município." })).toHaveCount(0);
      // Decisão 1: a espécie inteira não é apresentada como ameaçada.
      const conservacao = bloco(page, "Conservação");
      await expect(conservacao).toContainText("Nacional: A espécie não é avaliada; Sinteticus pardus subsp. teste: VU — Vulnerável (táxon infraespecífico)");
      await expect(conservacao).not.toContainText("Nacional: VU");
    });

    test("A3: classificação provisória do GBIF identificada no topo da ficha", async ({ page }) => {
      await page.goto("/?especie=1");
      await expect(page.getByRole("note").filter({ hasText: "Nome anteriormente aceito" })).toHaveCount(0);
      await expect(ficha(page)).toContainText("Classificação provisória (GBIF) Esta espécie ainda não tem correspondência exata no Catálogo Taxonômico da Fauna do Brasil");
    });

    test("A4: família trocada pela correspondência exata, com as duas famílias e as fontes", async ({ page }) => {
      await page.goto("/?especie=10");
      const c = bloco(page, "Classificação");
      await expect(c.locator("dt", { hasText: /^Família$/ }).locator("xpath=following-sibling::dd[1]")).toHaveText("Acestrorhamphidae");
      await expect(c).toContainText("Família segundo o Catálogo Taxonômico da Fauna do Brasil (JBRJ): Acestrorhamphidae (antes: Characidae, classificação do GBIF).");
      await expect(c).toContainText("Fonte: Catálogo Taxonômico da Fauna do Brasil (JBRJ), versão v1.59 (correspondência exata pelo nome científico)");
      await expect(ficha(page)).not.toContainText("Classificação provisória");
    });

    test("A5: nome substituído — aviso com link para a espécie atual; a busca pelo nome antigo leva a ela, como sinônimo", async ({ page }) => {
      await page.goto("/?especie=8");
      const aviso = page.getByRole("note").filter({ hasText: "Nome substituído" });
      await expect(aviso).toContainText("Sinteticus antiquatus passou a sinônimo de Novogenus antiquatus na Flora e Funga do Brasil (JBRJ) (v-sintetica-2)");
      // Flora sem declaração do CTFB nem domínios: nenhum bloco vazio de distribuição declarada.
      await expect(ficha(page).getByRole("heading", { name: "Distribuição declarada" })).toHaveCount(0);
      await aviso.getByRole("link", { name: /Ver\s+Novogenus antiquatus/ }).click();
      await expect(page).toHaveURL(/especie=9/);
      await expect(bloco(page, "Classificação")).toContainText("Sinteticus antiquatus Velho");
      // Decisão 3: na espécie atual, o aviso "Nome anteriormente aceito" com o nome anterior, o atual e a fonte.
      await expect(page.getByRole("note").filter({ hasText: "Nome anteriormente aceito" })).toContainText(
        "Sinteticus antiquatus era o nome aceito na Flora e Funga do Brasil (JBRJ) até a versão v-sintetica-1; na versão v-sintetica-2, o nome aceito é Novogenus antiquatus, e Sinteticus antiquatus passou a sinônimo.",
      );
      await pesquisar(page, "Sinteticus antiquatus");
      const r = page.getByRole("button", { name: /Novogenus antiquatus/ });
      await expect(r).toContainText("encontrado como sinônimo: Sinteticus antiquatus (Flora e Funga do Brasil)");
    });

    test("A7: proteção pela avaliação global aparece sem a categoria da IUCN", async ({ page }) => {
      await page.goto("/?especie=3");
      const protecao = bloco(page, "Localização protegida");
      const motivos = protecao.locator("li");
      await expect(motivos).toHaveCount(2);
      // A linha do motivo global não traz categoria; a nacional traz a sua (VU), com o ato.
      await expect(motivos.first()).toHaveText("avaliação global com categoria de ameaça (Lista Vermelha da IUCN; a categoria não é publicada pelo Bem-te-vi)");
      await expect(motivos.nth(1)).toContainText("VU na Lista Nacional Oficial");
    });

    test("A8: cada bloco tem fonte e natureza", async ({ page }) => {
      await page.goto("/?especie=7");
      for (const titulo of ["Classificação", "Nomes populares", "Registros em Mato Grosso", "Conservação"]) {
        await expect(bloco(page, titulo)).toContainText("Fonte:");
        await expect(bloco(page, titulo)).toContainText("Natureza:");
      }
      await expect(bloco(page, "Distribuição declarada")).toContainText("Natureza: distribuição declarada pelo catálogo (dado original, licença CC-BY-4.0)");
    });

    test("espécie com sinônimo: nomes científicos alternativos com autoria", async ({ page }) => {
      await page.goto("/?especie=7");
      await expect(bloco(page, "Classificação")).toContainText("Sinônimos e nomes científicos alternativos: Felis sintetica Antigo, 1800");
    });

    test("espécie com registros reais e sem avaliação de conservação", async ({ page }) => {
      await page.goto("/?especie=1");
      await expect(bloco(page, "Registros em Mato Grosso")).toContainText("9 registros públicos em 2 municípios de Mato Grosso, no mapa.");
      await expect(bloco(page, "Conservação")).toContainText("Global: Sem categoria nos registros publicados");
      await expect(bloco(page, "Conservação")).toContainText("Mato Grosso: Sem lista estadual oficial localizada");
      await expect(ficha(page).getByRole("heading", { name: "Localização protegida" })).toHaveCount(0);
      await expect(page.getByRole("note").filter({ hasText: "Visualização limitada ao município." })).toHaveCount(0);
    });

    test("A12: o Assistente separa registros de distribuição declarada", async ({ page }) => {
      await page.goto("/?especie=7");
      const assistente = page.locator("#assistente-exploracao");
      await assistente.getByRole("button", { name: "Onde existem registros dessa espécie no estado?" }).click();
      const resposta = assistente.getByRole("article").last();
      await expect(resposta).toContainText("Registros de ocorrência: Não há registro público desta espécie");
      await expect(resposta).toContainText("Distribuição declarada: o Catálogo Taxonômico da Fauna do Brasil (JBRJ) (v1.59) declara a espécie em Mato Grosso. É declaração do catálogo, não registro de ocorrência");
    });

    test("A11: ficha legível sem rolagem horizontal", async ({ page }) => {
      for (const id of [1, 7, 8, 10]) {
        await page.goto(`/?especie=${id}`);
        await expect(ficha(page)).toBeVisible();
        const larguras = await page.evaluate(() => ({ conteudo: document.documentElement.scrollWidth, janela: document.documentElement.clientWidth }));
        expect(larguras.conteudo, `especie=${id}`).toBeLessThanOrEqual(larguras.janela);
      }
    });
  });
}

test.describe("Etapa 3: perfil completo usa os mesmos blocos", () => {
  test.use({ viewport: { width: 1366, height: 900 } });
  test.beforeEach(({ page }) => apiSintetica(page));

  test("perfil da espécie do CTFB: distribuição declarada separada do mapa; motivo da proteção", async ({ page }) => {
    await page.goto("/especies/7");
    await expect(page.getByText("Distribuição declarada (não é registro)")).toBeVisible();
    await expect(page.getByText("O Catálogo Taxonômico da Fauna do Brasil (JBRJ) (v1.59) declara a espécie em Mato Grosso.").first()).toBeVisible();
    await expect(page.getByText("Nenhum registro público desta espécie foi encontrado na base de dados do Bem-te-vi.")).toBeVisible();
    await expect(page.locator("[data-bloco='protecao']")).toContainText("VU na Lista Nacional Oficial");
    // Regressão (14/12/2026): referência que grava a autoria no nome (CTFB, Flora) não repete a autoria.
    const nomes = page.locator("#nomes");
    await expect(nomes).toContainText("Nome aceito: Sinteticus pardus (Teste, 1758)");
    await expect(nomes).not.toContainText("(Teste, 1758) (Teste, 1758)");
  });

  test("perfil com nome canônico (GBIF): a autoria aparece uma vez depois do nome", async ({ page }) => {
    await page.goto("/especies/1");
    await expect(page.locator("#nomes")).toContainText("Nome aceito: Sinteticus communis Teste, 2000");
    await expect(page.locator("#nomes")).not.toContainText("Teste, 2000 Teste, 2000");
  });

  test("perfil da espécie substituída e da provisória", async ({ page }) => {
    await page.goto("/especies/8");
    await expect(page.getByRole("note").filter({ hasText: "Nome substituído" })).toBeVisible();
    await page.goto("/especies/1");
    await expect(page.getByText("Classificação provisória (GBIF)").first()).toBeVisible();
  });
});
