import { apiSintetica } from "../support/api-sintetica";
import { expect, test } from "../support/fixtures";

// Páginas de dados (exploração com pesquisa e mapa, perfil).
// 1. Sem banco (playwright.config.ts): a API responde 503 e cada página diz que os dados estão indisponíveis.
// 2. Com respostas SINTÉTICAS da API interceptadas no navegador ([SINTÉTICO], geometrias de teste): confere a
//    renderização, a paginação e a seleção. Nenhum dado real; estas respostas só existem neste arquivo.

test.describe("páginas de dados sem banco", () => {
  test.use({ respostasPermitidas: [/\/api\/v1\//] });

  test("mapa informa indisponibilidade e não desenha contagens", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByText("Mapa temporariamente indisponível.")).toBeVisible();
    await expect(page.locator("svg[role='img']")).toHaveCount(0);
  });

  test("perfil de espécie informa indisponibilidade", async ({ page }) => {
    await page.goto("/especies/1");
    await expect(page.getByText("Perfil temporariamente indisponível.")).toBeVisible();
    await expect(page.getByRole("link", { name: "← Voltar à exploração" })).toHaveAttribute("href", "/#exploracao");
  });
});

test.describe("páginas de dados com API sintética", () => {
  test.use({ respostasPermitidas: [/\/api\/assistente$/] });
  test.beforeEach(({ page }) => apiSintetica(page));

  test("pesquisa mostra o total, pagina e leva ao perfil, que volta à mesma pesquisa", async ({ page }) => {
    await page.goto("/?q=sint");
    await expect(page.getByText("2 espécies encontradas · mostrando 1")).toBeVisible();
    await page.getByRole("button", { name: "Mostrar mais resultados" }).click();
    await expect(page.getByRole("button", { name: /Sinteticus rarus/ })).toBeVisible();
    await expect(page.getByRole("button", { name: "Mostrar mais resultados" })).toHaveCount(0);
    await page.getByRole("link", { name: "Perfil de Sinteticus communis" }).click();
    await expect(page).toHaveURL(/\/especies\/1\?volta=%2F%3Fq%3Dsint%23exploracao$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Sinteticus communis");
    await page.getByRole("link", { name: "← Voltar aos resultados de “sint”" }).click();
    await expect(page).toHaveURL(/\/\?q=sint#exploracao$/);
    await expect(page.getByRole("searchbox", { name: "Pesquisar espécie" })).toHaveValue("sint");
  });

  test("a busca da abertura é a mesma da exploração: os resultados aparecem logo abaixo, na mesma página", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("searchbox", { name: "Buscar espécie" }).fill("sint");
    await page.getByRole("button", { name: "Buscar", exact: true }).click();
    await expect(page).toHaveURL(/\/\?q=sint$/);
    const exploracao = page.getByRole("region", { name: "Exploração: espécies e mapa" });
    await expect(exploracao.getByRole("searchbox", { name: "Pesquisar espécie" })).toHaveValue("sint");
    await expect(exploracao.getByText("2 espécies encontradas · mostrando 1")).toBeInViewport();
    // Termo curto: aviso junto da caixa usada, sem consultar a API.
    await page.getByRole("searchbox", { name: "Buscar espécie" }).fill("ab");
    await page.getByRole("button", { name: "Buscar", exact: true }).click();
    await expect(page.getByRole("region", { name: "A biodiversidade de Mato Grosso, espécie por espécie." }).getByRole("alert")).toHaveText("Digite pelo menos 3 letras do nome.");
  });

  test("escolher um resultado atualiza o mapa na mesma página; o cartão leva ao perfil e volta a todas as espécies", async ({ page }) => {
    const distribuicao: string[] = [];
    page.on("request", (r) => {
      if (r.url().includes("/api/v1/distribuicao/municipios")) distribuicao.push(new URL(r.url()).search);
    });
    await page.goto("/?q=sint");
    await expect(page.getByRole("heading", { level: 2, name: "Registros públicos em Mato Grosso" })).toBeVisible();
    await page.getByRole("button", { name: /Sinteticus communis/ }).click();
    await expect(page).toHaveURL(/\/\?q=sint&especie=1$/);
    await expect(page.getByRole("heading", { level: 2, name: "Registros públicos de Sinteticus communis" })).toBeVisible();
    await expect.poll(() => distribuicao).toContain("?especie=1");
    await expect(page.getByRole("button", { name: /Sinteticus communis/ })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByText("Espécie no mapa")).toBeVisible();
    await expect(page.getByRole("link", { name: "Ver perfil completo" })).toHaveAttribute("href", "/especies/1?volta=%2F%3Fq%3Dsint%26especie%3D1%23exploracao");
    await page.getByRole("button", { name: "Mostrar todas as espécies" }).click();
    await expect(page).toHaveURL(/\/\?q=sint$/);
    await expect(page.getByRole("heading", { level: 2, name: "Registros públicos em Mato Grosso" })).toBeVisible();
  });

  test("resultado mostra o nome popular documentado: o que casou com a pesquisa ou o da espécie encontrada pelo nome científico", async ({ page }) => {
    await page.goto("/?q=bicho%20de%20teste");
    const fauna = page.getByRole("button", { name: /Sinteticus communis/ });
    await expect(fauna).toContainText("[SINTÉTICO] Bicho-de-teste");
    await expect(fauna.locator("xpath=ancestor::li")).toContainText("Fauna");
    await page.goto("/?q=sint");
    await page.getByRole("button", { name: "Mostrar mais resultados" }).click();
    await expect(page.getByRole("button", { name: /Sinteticus rarus/ })).toContainText("[SINTÉTICO] nome-original");
    // Sem nome popular na referência, nenhum é mostrado (nunca por semelhança).
    await expect(page.getByRole("button", { name: /Sinteticus communis/ })).not.toContainText("[SINTÉTICO]");
  });

  test("sem correspondência: diz que não encontrou e, pelo dado da API, que a fauna não tem nomes populares na base", async ({ page }) => {
    await page.goto("/?q=semnome");
    await expect(page.getByText("Nenhuma espécie encontrada para “semnome”.")).toBeVisible();
    await expect(page.getByText("A base ainda não tem nomes populares de animais", { exact: false })).toBeVisible();
    await expect(page.getByRole("region", { name: "Exploração: espécies e mapa" }).getByText("Astyanax bimaculatus")).toBeVisible();
    await page.getByRole("radio", { name: "Fauna" }).check({ force: true });
    await expect(page.getByText("Nenhuma espécie encontrada para “semnome” em fauna.")).toBeVisible();
  });

  test("perfil mostra classificação, sinônimos, ausência de nome popular, registros e limitações", async ({ page }) => {
    await page.goto("/especies/1");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Sinteticus communis");
    await expect(page.getByText("Nome popular não disponível na referência taxonômica")).toBeVisible();
    await expect(page.getByText("Sinteticus vetus")).toBeVisible();
    await expect(page.getByText("não informado").first()).toBeVisible();
    await expect(page.getByRole("heading", { name: "Municípios com registros" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Registros públicos", exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Limitações destes dados" })).toBeVisible();
    await expect(page.locator("svg[role='img'] path")).not.toHaveCount(0);
  });

  test("perfil indica o nome popular tratado, com o nome recebido, o espécime-testemunho e a fonte", async ({ page }) => {
    await page.goto("/especies/2");
    // Os nomes populares aparecem como selos; o tratado leva o asterisco que remete à nota.
    const cabecalho = page.locator("article header");
    await expect(cabecalho.getByText("[SINTÉTICO] nome-original", { exact: true })).toBeVisible();
    await expect(cabecalho.getByText("[SINTÉTICO] nome-tratado *", { exact: true })).toBeVisible();
    const nota = page.getByRole("listitem").filter({ hasText: "Nome tratado:" });
    await expect(nota).toHaveCount(1);
    await expect(nota).toContainText("recebido da referência como [SINTÉTICO] nome-tratado (Coletor 1) (espécime-testemunho: Coletor 1). Fonte: [SINTÉTICO] Obra de descrição");
    await expect(nota.getByRole("link", { name: "ver documento" })).toHaveAttribute("href", "https://example.org/sintetico");
  });

  test("Assistente: responde só com os dados publicados, separando global, nacional e Mato Grosso, com fontes e limites", async ({ page }) => {
    await page.goto("/especies/1");
    const assistente = page.locator("#assistente");
    await expect(assistente.getByRole("heading", { name: "Assistente Bem-te-vi" })).toBeVisible();
    await expect(assistente.getByText("respostas com fontes · sem dados inventados")).toBeVisible();
    // Resumo inicial, montado na hora com os dados do perfil (por regras).
    await expect(assistente.getByText("Resumo da situação de conservação ·")).toBeVisible();
    for (const nivel of ["Global", "Nacional", "Mato Grosso"]) await expect(assistente.getByText(nivel, { exact: true })).toBeVisible();
    await expect(assistente).toContainText("Nenhum registro publicado do GBIF traz categoria da Lista Vermelha da IUCN para esta espécie.");
    await expect(assistente).toContainText("A espécie não consta nas Listas Nacionais Oficiais de Espécies Ameaçadas vigentes");
    // Em Mato Grosso, a conservação diz só que não há avaliação estadual; os registros ficam na pergunta própria.
    await expect(assistente).toContainText("Nenhuma lista oficial de espécies ameaçadas de Mato Grosso foi localizada");
    await expect(assistente.getByText("Fontes desta resposta")).toBeVisible();
    // Servidor sem banco (503): a pergunta é respondida no navegador, por regras, e a interface avisa.
    await assistente.getByRole("button", { name: "Onde existem registros dessa espécie no estado?" }).click();
    await expect(assistente.getByText("O Assistente conversacional está indisponível agora.", { exact: false })).toBeVisible();
    await expect(assistente).toContainText("Há 9 registros públicos em 2 municípios. Os municípios com mais registros são [SINTÉTICO] Município A (7), [SINTÉTICO] Município B (2).");
    await assistente.getByRole("button", { name: "Por que ela está ameaçada?" }).click();
    await expect(assistente).toContainText("Nenhuma fonte que descreva ameaças");
    await expect(assistente.getByRole("article").last().getByText("Nenhuma: não há fonte carregada sobre isso.")).toBeVisible();
    // O botão do topo do perfil leva ao Assistente.
    await page.getByRole("link", { name: "Perguntar ao Assistente" }).click();
    await expect(page).toHaveURL(/#assistente$/);
  });

  test("perfil leva à exploração já filtrada pela espécie, que volta a todas as espécies", async ({ page }) => {
    await page.goto("/especies/1");
    await page.getByRole("link", { name: "Ver no mapa" }).click();
    await expect(page).toHaveURL(/\/\?especie=1#exploracao$/);
    await expect(page.getByRole("heading", { name: "Registros públicos de Sinteticus communis" })).toBeVisible();
    await page.getByRole("button", { name: "Mostrar todas as espécies" }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole("heading", { name: "Registros públicos em Mato Grosso" })).toBeVisible();
  });

  test("com espécie escolhida, o grupo não filtra o mapa (a espécie já define o grupo)", async ({ page }) => {
    const distribuicao: string[] = [];
    page.on("request", (r) => {
      if (r.url().includes("/api/v1/distribuicao/municipios")) distribuicao.push(new URL(r.url()).search);
    });
    await page.goto("/?especie=1&grupo=flora");
    await expect(page.getByRole("heading", { name: "Registros públicos de Sinteticus communis" })).toBeVisible();
    await expect.poll(() => distribuicao).toContain("?especie=1");
    expect(distribuicao.some((s) => s.includes("grupo="))).toBe(false);
  });

  test("mapa desenha os municípios, troca de camada e seleciona município pela lista", async ({ page }) => {
    await page.goto("/");
    const mapa = page.locator("svg[role='img']");
    await expect(mapa).toBeVisible();
    await expect(mapa.locator("path")).toHaveCount(2);
    await expect(page.getByText("Legenda · registros por município")).toBeVisible();
    await page.getByRole("radio", { name: "Células de 0,1°" }).check({ force: true });
    await expect(mapa.locator("path")).toHaveCount(3);
    await page.getByRole("combobox", { name: "Município" }).selectOption("9900001");
    await expect(page.getByText("código IBGE 9900001")).toBeVisible();
    await expect(page.getByText("desses registros são sensíveis")).toBeVisible();
    await expect(page.getByText("[SINTÉTICO] Download").first()).toBeVisible();
  });

  test("mapa recusa ano inicial maior que o final sem consultar a API", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("svg[role='img']")).toBeVisible();
    await page.getByRole("spinbutton", { name: "Ano de" }).fill("2020");
    await page.getByRole("spinbutton", { name: "Ano até" }).fill("2010");
    await page.getByRole("button", { name: "Aplicar período" }).click();
    await expect(page.getByText("O ano inicial não pode ser maior que o final.")).toBeVisible();
  });
});
