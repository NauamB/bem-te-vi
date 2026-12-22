import type { Locator, Page } from "@playwright/test";
import { apiSintetica, PERFIL } from "../support/api-sintetica";
import { expect, test } from "../support/fixtures";

// Página única: pesquisa → espécie escolhida → ficha taxonômica (no painel) → mapa → Assistente (abaixo do mapa), sem
// sair de "/". Respostas SINTÉTICAS da API ([SINTÉTICO]). O Assistente do servidor responde 503 (sem banco): a
// resposta vem das regras no navegador, com o mesmo contexto da espécie.

// Valor de um item da classificação (dt → dd).
const valor = (ficha: Locator, rotulo: string) => ficha.locator("dt", { hasText: new RegExp(`^${rotulo}$`) }).locator("xpath=following-sibling::dd[1]");

async function escolherSinteticus(page: Page) {
  await page.goto("/");
  await page.getByRole("searchbox", { name: "Buscar espécie" }).fill("sint");
  await page.getByRole("button", { name: "Buscar", exact: true }).click();
  await page.getByRole("button", { name: /Sinteticus communis/ }).click();
  await expect(page).toHaveURL(/127\.0\.0\.1:\d+\/\?q=sint&especie=1$/);
}

for (const [descricao, opcoes] of [
  ["computador (1366 px)", { viewport: { width: 1366, height: 900 } }],
  ["celular (390 px)", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }],
] as const) {
  test.describe(`ficha taxonômica e Assistente na página única — ${descricao}`, () => {
    test.use({ ...opcoes, respostasPermitidas: [/\/api\/assistente$/] });
    test.beforeEach(({ page }) => apiSintetica(page));

    test("a espécie escolhida mostra a ficha completa, com ausências explícitas e a fonte da classificação", async ({ page }) => {
      await escolherSinteticus(page);
      const ficha = page.getByRole("region", { name: "Ficha taxonômica" });
      await expect(ficha).toBeVisible();
      await expect(valor(ficha, "Nome aceito")).toHaveText("Sinteticus communis Teste, 2000");
      await expect(valor(ficha, "Reino")).toHaveText("Animalia");
      await expect(valor(ficha, "Filo")).toHaveText("não informado");
      await expect(valor(ficha, "Classe")).toHaveText("[SINTÉTICO] Classe");
      await expect(valor(ficha, "Ordem")).toHaveText("não informado");
      await expect(valor(ficha, "Família")).toHaveText("Sinteticaceae");
      await expect(valor(ficha, "Gênero")).toHaveText("Sinteticus");
      await expect(valor(ficha, "Espécie")).toHaveText("Sinteticus communis");
      await expect(valor(ficha, "Identificador")).toContainText("000 (gbif-taxonomia)");
      // O identificador leva ao registro do táxon na própria referência (GBIF: speciesKey).
      await expect(ficha.getByRole("link", { name: "Página da espécie no GBIF (000)" })).toHaveAttribute("href", "https://www.gbif.org/species/000");
      await expect(ficha).toContainText("Sinônimos e nomes científicos alternativos: Sinteticus vetus");
      // Blocos separados (classificação, nomes, distribuição, conservação), cada um com fonte e natureza.
      await expect(ficha).toContainText(
        "Fonte: [SINTÉTICO] Referência, versão 1 · CC-BY-4.0. Natureza: nomes científicos como recebidos da referência (dado original); classificação padronizada pelo Bem-te-vi, sem completar campos vazios (dado tratado).",
      );
      await expect(ficha).toContainText("Classificação provisória (GBIF) Esta espécie ainda não tem correspondência exata no Catálogo Taxonômico da Fauna do Brasil");
      await expect(ficha).toContainText("Nenhum nome popular nas fontes carregadas. Isso não significa que a espécie não tenha nome popular.");
      await expect(ficha).toContainText("9 registros públicos em 2 municípios de Mato Grosso, no mapa.");
      await expect(ficha).toContainText(
        "Fonte: registros de ocorrência do GBIF (downloads com DOI, só conjuntos de dados aprovados) e Malha Municipal Digital do IBGE. Natureza: contagem dos registros públicos (dado derivado).",
      );
      await expect(ficha).toContainText("Global: Sem categoria nos registros publicados");
      await expect(ficha).toContainText("Nacional: Não consta nas listas nacionais de 2026");
      await expect(ficha).toContainText("Mato Grosso: Sem lista estadual oficial localizada");
      await expect(ficha).toContainText("Fonte: Listas Nacionais Oficiais de Espécies Ameaçadas de Extinção (Ministério do Meio Ambiente e Mudança do Clima), portarias de 2026;");
      await expect(ficha).toContainText("Mato Grosso: nenhuma lista estadual oficial localizada.");
      await expect(ficha).toContainText("os resumos acima são interpretação por regras.");
      // O perfil completo continua como aprofundamento, com volta à mesma exploração.
      await expect(ficha.getByRole("link", { name: "Ver perfil completo" })).toHaveAttribute("href", "/especies/1?volta=%2F%3Fq%3Dsint%26especie%3D1%23exploracao");
    });

    test("critério de aceite: busca por nome popular → identificação com fonte → mapa → Assistente com a espécie", async ({ page }) => {
      await page.goto("/");
      await page.getByRole("searchbox", { name: "Buscar espécie" }).fill("bicho de teste");
      await page.getByRole("button", { name: "Buscar", exact: true }).click();
      await page.getByRole("button", { name: /\[SINTÉTICO\] Bicho-de-teste/ }).click();
      await expect(page).toHaveURL(/127\.0\.0\.1:\d+\/\?q=bicho\+de\+teste&especie=1$/);
      const cartao = page.locator("#especie-escolhida");
      await expect(page.locator("#conhecer-especie")).toBeInViewport();
      await expect(cartao).toContainText("[SINTÉTICO] Bicho-de-teste");
      await expect(cartao).toContainText("Sinteticus communis");
      const ficha = page.getByRole("region", { name: "Ficha taxonômica" });
      await expect(valor(ficha, "Família")).toHaveText("Sinteticaceae");
      await expect(ficha).toContainText("Fonte: [SINTÉTICO] Referência, versão 1");
      await expect(page.getByRole("heading", { name: "Registros públicos de Sinteticus communis" })).toBeVisible();
      const assistente = page.locator("#assistente-exploracao");
      await expect(assistente).toContainText("Pergunte sobre Sinteticus communis");
      await assistente.getByRole("button", { name: "Onde existem registros dessa espécie no estado?" }).click();
      const resposta = assistente.getByRole("article").last();
      await expect(resposta).toContainText("Há 9 registros públicos em 2 municípios.");
      await expect(page).toHaveURL(/127\.0\.0\.1:\d+\/\?/);
    });

    test("ordem da experiência: ficha, mapa da espécie e, abaixo, o Assistente com o contexto dela", async ({ page }) => {
      await escolherSinteticus(page);
      // Depois da escolha, a seção "Conhecendo a espécie" (foto, nomes, características) fica à vista.
      await expect(page.locator("#conhecer-especie")).toBeInViewport();
      const ficha = page.getByRole("region", { name: "Ficha taxonômica" });
      const mapa = page.locator("svg[role='img']").first();
      const assistente = page.locator("#assistente-exploracao");
      await expect(page.getByRole("heading", { name: "Registros públicos de Sinteticus communis" })).toBeVisible();
      await expect(mapa).toBeVisible();
      await expect(assistente.getByRole("heading", { name: "Assistente Bem-te-vi" })).toBeVisible();
      await expect(assistente).toContainText("Pergunte sobre Sinteticus communis");
      const [f, m, a] = await Promise.all([ficha, mapa, assistente].map((l) => l.boundingBox()));
      expect(a!.y, "Assistente abaixo do mapa").toBeGreaterThan(m!.y + m!.height - 1);
      if (descricao.startsWith("celular")) expect(m!.y, "no celular, a ficha vem antes do mapa").toBeGreaterThan(f!.y);
      else expect(f!.x + f!.width, "no computador, a ficha fica no painel ao lado do mapa").toBeLessThanOrEqual(m!.x + 1);
    });

    test("o atalho do cartão leva ao Assistente sem sair da página; perguntas sobre classificação e características usam a espécie escolhida", async ({ page }) => {
      await escolherSinteticus(page);
      await page.getByRole("link", { name: "Perguntar ao Assistente" }).click();
      await expect(page).toHaveURL(/127\.0\.0\.1:\d+\/\?q=sint&especie=1#assistente-exploracao$/);
      const assistente = page.locator("#assistente-exploracao");
      await expect(assistente.getByRole("heading", { name: "Assistente Bem-te-vi" })).toBeInViewport();

      await assistente.getByRole("button", { name: "Qual é a classificação taxonômica?" }).click();
      const resposta = assistente.getByRole("article").last();
      await expect(resposta).toContainText("Nome científico aceito: Sinteticus communis Teste, 2000.");
      await expect(resposta).toContainText("Reino: Animalia; Filo: não informado; Classe: [SINTÉTICO] Classe; Ordem: não informado; Família: Sinteticaceae; Gênero: Sinteticus");
      await expect(resposta).toContainText("Sinteticus vetus");
      await expect(resposta).toContainText("referência provisória");
      // Fonte externa identificada para complementar, sem conteúdo dela na resposta.
      await expect(resposta).toContainText("Para complementar fora do Bem-te-vi");
      await expect(resposta.getByRole("link", { name: "Página da espécie no GBIF (000)" })).toHaveAttribute("href", "https://www.gbif.org/species/000");
      await expect(resposta).toContainText("o Assistente não leu essa página e nada desta resposta vem dela");
      // O resumo de conservação não indica página externa.
      await expect(assistente.getByRole("article").first()).not.toContainText("Para complementar fora do Bem-te-vi");

      await assistente.getByRole("button", { name: "Quais são suas características e seu hábitat?" }).click();
      const caracteristicas = assistente.getByRole("article").last();
      await expect(caracteristicas).toContainText("não traz forma de vida, hábitat nem vegetação para esta espécie, e o Bem-te-vi não tem essa informação de outra fonte");
      await expect(caracteristicas).toContainText("Há 9 registros públicos em 2 municípios.");
      await expect(page).toHaveURL(/127\.0\.0\.1:\d+\//);
    });
  });
}

test.describe("ficha e Assistente: troca de espécie e nomes do CTFB", () => {
  test.use({ viewport: { width: 1366, height: 900 }, respostasPermitidas: [/\/api\/assistente$/] });
  test.beforeEach(({ page }) => apiSintetica(page));

  test("trocar de espécie troca a ficha e o contexto do Assistente", async ({ page }) => {
    await escolherSinteticus(page);
    await page.getByRole("button", { name: "Mostrar mais resultados" }).click();
    await page.getByRole("button", { name: /Sinteticus rarus/ }).click();
    await expect(page).toHaveURL(/especie=2$/);
    const ficha = page.getByRole("region", { name: "Ficha taxonômica" });
    await expect(valor(ficha, "Nome aceito")).toContainText("Sinteticus rarus");
    await expect(ficha).toContainText("[SINTÉTICO] nome-original");
    await expect(page.locator("#assistente-exploracao")).toContainText("Pergunte sobre Sinteticus rarus");
  });

  test("nomes populares do CTFB: fonte por extenso e associação derivada na ficha e no Assistente", async ({ page }) => {
    const proveniencia = { lote: 10, fonte: "ctfb", versao: "v1.59", licenca: "CC-BY-4.0", citacao: "[SINTÉTICO] Citação", taxon_id_fonte: "000", metodo_associacao: "binomio_identico_aceito_unico" };
    const nome = { nome: "[SINTÉTICO] Bicho-de-teste", idioma: "Portuguese", regiao_do_nome: "Brazil", idioma_iso: "pt", nome_recebido: "[SINTÉTICO] Bicho-de-teste", natureza: "original", tratamento: null, proveniencia };
    const dados = { ...PERFIL, especie: { ...PERFIL.especie, nomes_populares: [nome] } };
    await page.route(/\/api\/v1\/especies\/1$/, (rota) =>
      rota.fulfill({ json: { dados, metadados: { natureza: [], descricao: "", fontes: [], licencas: [], aviso: "", gerado_em: "2026-01-01T00:00:00Z" } } }),
    );
    await page.goto("/?especie=1");
    const ficha = page.getByRole("region", { name: "Ficha taxonômica" });
    await expect(ficha).toContainText("[SINTÉTICO] Bicho-de-teste");
    await expect(ficha).toContainText(
      "Fonte: Catálogo Taxonômico da Fauna do Brasil (JBRJ) v1.59 (CC-BY-4.0). Natureza: nomes como recebidos da fonte (dado original); ligação com esta espécie feita pelo nome científico (dado derivado).",
    );
    await expect(ficha).toContainText("Associação derivada: o nome científico desta espécie é idêntico ao de um único táxon aceito do catálogo");
    const assistente = page.locator("#assistente-exploracao");
    await assistente.getByRole("textbox", { name: "Sua pergunta sobre Sinteticus communis" }).fill("Quais são os nomes populares?");
    await assistente.getByRole("button", { name: "Perguntar" }).click();
    const resposta = assistente.getByRole("article").last();
    await expect(resposta).toContainText("[SINTÉTICO] Bicho-de-teste (Portuguese, Brazil)");
    await expect(resposta).toContainText("Catálogo Taxonômico da Fauna do Brasil (JBRJ)");
  });

  test("referência Flora e Funga: o identificador leva à ficha do táxon na fonte (endereço da coluna references)", async ({ page }) => {
    const dados = { ...PERFIL, especie: { ...PERFIL.especie, taxon_id: "4924", classificacao_vigente: null }, referencia: { ...PERFIL.referencia, codigo: "flora-funga-brasil", nome: "[SINTÉTICO] Flora e Funga", versao: "393.433" } };
    await page.route(/\/api\/v1\/especies\/1$/, (rota) =>
      rota.fulfill({ json: { dados, metadados: { natureza: [], descricao: "", fontes: [], licencas: [], aviso: "", gerado_em: "2026-01-01T00:00:00Z" } } }),
    );
    await page.goto("/?especie=1");
    const ficha = page.getByRole("region", { name: "Ficha taxonômica" });
    await expect(ficha.getByRole("link", { name: "Ficha do táxon na Flora e Funga do Brasil (FB4924)" })).toHaveAttribute(
      "href",
      "http://reflora.jbrj.gov.br/reflora/listaBrasil/FichaPublicaTaxonUC/FichaPublicaTaxonUC.do?id=FB4924",
    );
    await expect(ficha).not.toContainText("Classificação provisória");
  });

  test("referência sem endereço documentado por táxon: identificador sem link, nada inventado", async ({ page }) => {
    const dados = { ...PERFIL, especie: { ...PERFIL.especie, classificacao_vigente: null }, referencia: { ...PERFIL.referencia, codigo: "sintetica" } };
    await page.route(/\/api\/v1\/especies\/1$/, (rota) =>
      rota.fulfill({ json: { dados, metadados: { natureza: [], descricao: "", fontes: [], licencas: [], aviso: "", gerado_em: "2026-01-01T00:00:00Z" } } }),
    );
    await page.goto("/?especie=1");
    const ficha = page.getByRole("region", { name: "Ficha taxonômica" });
    await expect(valor(ficha, "Identificador")).toHaveText("000 (sintetica)");
    await expect(ficha.getByRole("link", { name: /Ficha do táxon|Página da espécie/ })).toHaveCount(0);
    const assistente = page.locator("#assistente-exploracao");
    await assistente.getByRole("button", { name: "Qual é a classificação taxonômica?" }).click();
    await expect(assistente.getByRole("article").last()).toContainText("Família: Sinteticaceae");
    await expect(assistente.getByRole("article").last()).not.toContainText("Para complementar fora do Bem-te-vi");
  });

  test("sem espécie escolhida, não há ficha nem Assistente; o mapa mostra todas as espécies", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Registros públicos em Mato Grosso" })).toBeVisible();
    await expect(page.getByRole("region", { name: "Ficha taxonômica" })).toHaveCount(0);
    await expect(page.locator("#assistente-exploracao")).toHaveCount(0);
  });
});
