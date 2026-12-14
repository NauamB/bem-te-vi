import { apiSintetica } from "../support/api-sintetica";
import { expect, test } from "../support/fixtures";

// Fluxo principal com respostas SINTÉTICAS da API ([SINTÉTICO]): pesquisa → mapa → perfil → Assistente, com a espécie
// preservada na URL em cada passo, e as seções do perfil e os filtros do mapa que dependem da URL.
test.describe("fluxo da espécie", () => {
  test.use({ respostasPermitidas: [/\/api\/assistente$/] });
  test.beforeEach(({ page }) => apiSintetica(page));

  test("pesquisa → mapa → perfil → mapa → Assistente na página única, preservando a espécie e a pesquisa", async ({ page }) => {
    // 1. Pesquisa na própria exploração
    await page.goto("/");
    await page.getByRole("searchbox", { name: "Pesquisar espécie" }).fill("sint");
    await page.getByRole("button", { name: "Pesquisar", exact: true }).click();
    await expect(page).toHaveURL(/\/\?q=sint$/);
    // 2. O resultado atualiza o mapa sem sair da página
    await page.getByRole("button", { name: /Sinteticus communis/ }).click();
    await expect(page).toHaveURL(/\/\?q=sint&especie=1$/);
    await expect(page.getByRole("heading", { name: "Registros públicos de Sinteticus communis" })).toBeVisible();
    await expect(page.locator("svg[role='img'] path").first()).toBeVisible();
    // 3. Perfil completo como aprofundamento, com a trilha de volta à mesma exploração
    await page.getByRole("link", { name: "Ver perfil completo" }).click();
    await expect(page).toHaveURL(/\/especies\/1\?volta=%2F%3Fq%3Dsint%26especie%3D1%23exploracao$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Sinteticus communis");
    await expect(page.getByRole("link", { name: "← Voltar aos resultados de “sint”" })).toHaveAttribute("href", "/?q=sint&especie=1#exploracao");
    await expect(page.getByRole("heading", { name: "Classificação taxonômica" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Nomes da espécie" })).toBeVisible();
    // 4. Do perfil de volta ao mapa da espécie
    await page.getByRole("link", { name: "Ver no mapa" }).click();
    await expect(page).toHaveURL(/\/\?especie=1#exploracao$/);
    await expect(page.getByRole("heading", { name: "Registros públicos de Sinteticus communis" })).toBeVisible();
    // 5. Da exploração ao Assistente da mesma espécie, logo abaixo do mapa, na mesma página
    await page.getByRole("link", { name: "Perguntar ao Assistente" }).click();
    await expect(page).toHaveURL(/\/\?especie=1#assistente-exploracao$/);
    const assistente = page.locator("#assistente-exploracao");
    await expect(assistente.getByRole("heading", { name: "Assistente Bem-te-vi" })).toBeInViewport();
    await expect(assistente).toContainText("Pergunte sobre Sinteticus communis");
    await assistente.getByRole("button", { name: "Existe avaliação específica para Mato Grosso?" }).click();
    await expect(assistente).toContainText("o Bem-te-vi não atribui risco à espécie em Mato Grosso");
  });

  test("voltar aos resultados restaura a pesquisa e o grupo (links antigos com ?q= e ?grupo=)", async ({ page }) => {
    await page.goto("/especies/1?q=sint&grupo=flora");
    await page.getByRole("link", { name: "← Voltar aos resultados de “sint”" }).click();
    await expect(page).toHaveURL(/\/\?q=sint&grupo=flora#exploracao$/);
    await expect(page.getByRole("searchbox", { name: "Pesquisar espécie" })).toHaveValue("sint");
    await expect(page.getByRole("radio", { name: "Flora" })).toBeChecked();
  });

  test("navegação externa manda no estado: voltar e avançar do navegador e links do perfil restauram a exploração da URL", async ({ page }) => {
    await page.goto("/?q=sint");
    await page.getByRole("button", { name: /Sinteticus communis/ }).click();
    await expect(page).toHaveURL(/\/\?q=sint&especie=1$/);
    await page.getByRole("link", { name: "Ver perfil completo" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Sinteticus communis");
    await page.goBack();
    await expect(page).toHaveURL(/\/\?q=sint&especie=1$/);
    await expect(page.getByRole("heading", { name: "Registros públicos de Sinteticus communis" })).toBeVisible();
    // Do perfil, um link com outro estado (só a espécie e um município) substitui a pesquisa anterior.
    await page.goto("/especies/1");
    await page.getByRole("region", { name: "Municípios com registros" }).getByRole("link", { name: /\[SINTÉTICO\] Município A/ }).click();
    await expect(page).toHaveURL(/\/\?especie=1&municipio=9900001#exploracao$/);
    await expect(page.getByRole("searchbox", { name: "Pesquisar espécie" })).toHaveValue("");
    await expect(page.getByRole("combobox", { name: "Município" })).toHaveValue("9900001");
  });

  test("a volta só aceita endereço local da exploração", async ({ page }) => {
    await page.goto("/especies/1?volta=" + encodeURIComponent("//exemplo.invalid/?q=x"));
    await expect(page.getByRole("link", { name: "← Voltar à exploração" })).toHaveAttribute("href", "/#exploracao");
  });

  test("perfil sem pesquisa de origem volta à exploração vazia", async ({ page }) => {
    await page.goto("/especies/1");
    await expect(page.getByRole("link", { name: "← Voltar à exploração" })).toHaveAttribute("href", "/#exploracao");
  });

  test("município do perfil abre o mapa já filtrado pela espécie e pelo município", async ({ page }) => {
    await page.goto("/especies/1");
    await page.getByRole("region", { name: "Municípios com registros" }).getByRole("link", { name: /\[SINTÉTICO\] Município A/ }).click();
    await expect(page).toHaveURL(/\/\?especie=1&municipio=9900001#exploracao$/);
    await expect(page.getByText("código IBGE 9900001")).toBeVisible();
    await expect(page.getByRole("combobox", { name: "Município" })).toHaveValue("9900001");
  });

  test("exploração lê grupo, período e camada da URL e grava as mudanças nela", async ({ page }) => {
    await page.goto("/?grupo=flora&de=2010&ate=2020&camada=celulas");
    await expect(page.getByRole("radio", { name: "Flora" })).toBeChecked();
    await expect(page.getByRole("spinbutton", { name: "Ano de" })).toHaveValue("2010");
    await expect(page.getByRole("spinbutton", { name: "Ano até" })).toHaveValue("2020");
    await expect(page.getByRole("radio", { name: "Células de 0,1°" })).toBeChecked();
    await page.getByRole("radio", { name: "Municípios" }).check({ force: true });
    await expect(page).toHaveURL(/\/\?grupo=flora&de=2010&ate=2020$/);
    // Valores inválidos são ignorados.
    await page.goto("/?grupo=xyz&de=12&municipio=abc");
    await expect(page.getByRole("radio", { name: "Todos" })).toBeChecked();
    await expect(page.getByRole("spinbutton", { name: "Ano de" })).toHaveValue("");
    await expect(page).toHaveURL(/\/$/);
  });

  test("mapa: ranking de municípios seleciona o município e leva às espécies registradas nele", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByText("Municípios com mais registros")).toBeVisible();
    await page.getByRole("button", { name: /\[SINTÉTICO\] Município A/ }).click();
    await expect(page).toHaveURL(/\/\?municipio=9900001$/);
    await page.getByRole("link", { name: "Sinteticus communis" }).first().click();
    await expect(page).toHaveURL(/\/especies\/1$/);
  });

  test("mapa explica que cor é concentração de registros, não abundância, e que a comparação por bioma não está disponível", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByText("não a abundância da espécie", { exact: false })).toBeVisible();
    await expect(page.getByText("Comparação entre Amazônia, Cerrado e Pantanal: indisponível")).toBeVisible();
  });

  test("conservação sem categoria: ausência explícita em cada nível, sem nada inventado", async ({ page }) => {
    await page.goto("/especies/1");
    const tabela = page.getByRole("table", { name: "Situação de conservação por nível de avaliação" });
    await expect(tabela.getByRole("row", { name: /^Global/ })).toContainText("Sem categoria nos registros publicados");
    await expect(tabela.getByRole("row", { name: /^Nacional/ })).toContainText("Não consta nas listas nacionais de 2026");
    await expect(tabela.getByRole("row", { name: /^Mato Grosso/ })).toContainText("Sem lista estadual oficial localizada");
    await expect(tabela.getByRole("row", { name: /^Ameaças/ })).toContainText("Nenhuma fonte que descreva ameaças por espécie");
    await expect(page.getByText("Ter categoria não é o mesmo que estar ameaçada", { exact: false })).toBeVisible();
    await expect(page.locator("article header").getByText(/IUCN global:|Brasil:/)).toHaveCount(0);
  });

  test("conservação com categoria global e nacional: códigos, nomes, ato e data do DOU, em linhas separadas", async ({ page }) => {
    await page.goto("/especies/3");
    const cabecalho = page.locator("article header");
    await expect(cabecalho.getByText("Brasil: VU")).toBeVisible();
    await expect(cabecalho.getByText("IUCN global: EN")).toBeVisible();
    const tabela = page.getByRole("table", { name: "Situação de conservação por nível de avaliação" });
    const global = tabela.getByRole("row", { name: /^Global/ });
    await expect(global).toContainText("EN · Em Perigo");
    await expect(global).toContainText("não informada");
    const nacional = tabela.getByRole("row", { name: /^Nacional/ });
    await expect(nacional).toContainText("VU · Vulnerável");
    await expect(nacional).toContainText("[SINTÉTICO] Portaria nº 1/2026");
    await expect(nacional).toContainText("DOU de 02/01/2026");
    await expect(tabela.getByRole("row", { name: /^Mato Grosso/ })).toContainText("Sem lista estadual oficial localizada");
    const assistente = page.locator("#assistente");
    await assistente.getByRole("button", { name: "Existe avaliação específica para Mato Grosso?" }).click();
    await expect(assistente).toContainText("não diz, sozinha, qual é o risco em Mato Grosso");
    await expect(assistente).toContainText("não diz qual é o risco especificamente em Mato Grosso");
    await assistente.getByRole("textbox", { name: "Sua pergunta sobre Sinteticus protegidus" }).fill("Quando foi feita a avaliação?");
    await assistente.getByRole("button", { name: "Perguntar" }).click();
    await expect(assistente).toContainText("não informa o ano nem o identificador da avaliação");
    await expect(assistente).toContainText("publicada no Diário Oficial da União em 02/01/2026");
  });

  test("conservação global divergente: todas as categorias, nenhuma escolhida, sem selo no cabeçalho", async ({ page }) => {
    await page.goto("/especies/2");
    const global = page.getByRole("table", { name: "Situação de conservação por nível de avaliação" }).getByRole("row", { name: /^Global/ });
    await expect(global).toContainText("LC · Pouco Preocupante");
    await expect(global).toContainText("NE · Não Avaliada");
    await expect(global).toContainText("nenhuma é escolhida");
    await expect(page.locator("article header").getByText(/IUCN global:/)).toHaveCount(0);
    const assistente = page.locator("#assistente");
    await assistente.getByRole("textbox", { name: "Sua pergunta sobre Sinteticus rarus" }).fill("O que significa NE?");
    await assistente.getByRole("button", { name: "Perguntar" }).click();
    await expect(assistente).toContainText("NE (Não Avaliada): ainda não foi avaliada pelos critérios da IUCN; não significa risco baixo nem ausência de ameaça.");
  });

  test("nomes populares com natureza e proveniência; tratado com nome recebido e documento", async ({ page }) => {
    await page.goto("/especies/2");
    const nomes = page.locator("#nomes");
    await expect(nomes.getByRole("heading", { name: "Nomes populares (2)" })).toBeVisible();
    await expect(nomes.getByText("dado original")).toHaveCount(1);
    await expect(nomes.getByText("dado tratado")).toHaveCount(1);
    await expect(nomes).toContainText("Recebido da fonte como [SINTÉTICO] nome-tratado (Coletor 1); separação de citação de espécime; espécime-testemunho: Coletor 1.");
    await expect(nomes.getByRole("link", { name: "ver documento" })).toHaveAttribute("href", "https://example.org/sintetico");
    await expect(nomes).toContainText("Fonte dos nomes populares: sintetica 1 (CC-BY-4.0).");
  });

  test("domínios declarados e registros ficam em seções separadas, com o aviso de que não são a mesma coisa", async ({ page }) => {
    await page.goto("/especies/1");
    await expect(page.locator("#distribuicao")).toContainText("não os domínios declarados pela referência");
  });
});
