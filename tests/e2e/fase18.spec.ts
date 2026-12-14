import { apiSintetica, PERFIL, VIGENTE_PADRAO } from "../support/api-sintetica";
import { expect, test } from "../support/fixtures";

// Fase 18: correções da experiência pública, com respostas SINTÉTICAS da API ([SINTÉTICO]).
test.describe("Fase 18 — busca, perfil e mapa", () => {
  // Um único padrão: com dois elementos, o Playwright leria o segundo como opções da fixture.
  test.use({ respostasPermitidas: [/\/api\/(assistente|v1\/especies\/999)$/] });
  test.beforeEach(({ page }) => apiSintetica(page));

  test("busca: autoria no cartão, aviso de homônimos e de correspondência só dentro de outro nome", async ({ page }) => {
    await page.goto("/?q=homonimo");
    const resultados = page.getByRole("list").filter({ hasText: "Sinteticus duplex" });
    await expect(resultados.getByRole("listitem")).toHaveCount(2);
    await expect(resultados).toContainText("Autor A");
    await expect(resultados.getByText(/Há outra espécie com este nome na referência/)).toHaveCount(2);
    await expect(resultados).toContainText("(autoria não informada)");
    await expect(page.getByText("Nenhum nome começa com “homonimo”")).toBeVisible();
    // Correspondência pelo início do nome: sem o aviso.
    await page.goto("/?q=sint");
    await expect(page.getByRole("button", { name: /Sinteticus communis/ })).toContainText("Teste, 2000");
    await expect(page.getByText(/Nenhum nome começa com/)).toHaveCount(0);
  });

  test("busca: termo com menos de 3 letras depois da normalização é recusado no navegador, como na API", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("searchbox", { name: "Pesquisar espécie" }).fill("i-p");
    await page.getByRole("button", { name: "Pesquisar", exact: true }).click();
    await expect(page.getByRole("alert").filter({ hasText: "letras" })).toHaveText("Digite pelo menos 3 letras do nome.");
    await expect(page).toHaveURL(/\/$/);
  });

  test("perfil: selos com o nome da categoria, licenças dos registros e termos de uso ausentes declarados", async ({ page }) => {
    await page.goto("/especies/3");
    const cabecalho = page.locator("header").filter({ has: page.getByRole("heading", { level: 1 }) });
    await expect(cabecalho).toContainText("Brasil: VU · Vulnerável");
    await expect(cabecalho).toContainText("IUCN global: EN · Em Perigo");
    await expect(page.locator("#fontes-especie")).toContainText("Licenças dos registros desta espécie: CC-BY-4.0, CC0-1.0.");
  });

  test("perfil: referência sem termos de uso registrados diz isso", async ({ page }) => {
    const dados = { ...PERFIL, referencia: { ...PERFIL.referencia, termos_de_uso: null } };
    await page.route(/\/api\/v1\/especies\/1$/, (rota) =>
      rota.fulfill({ json: { dados, metadados: { natureza: [], descricao: "", fontes: [], licencas: [], aviso: "", gerado_em: "2026-01-01T00:00:00Z" } } }),
    );
    await page.goto("/especies/1");
    await expect(page.locator("#fontes-especie")).toContainText("termos de uso não registrados no Bem-te-vi");
  });

  test("perfil: nome popular do CTFB associado por nome científico mostra a fonte por extenso e a associação derivada", async ({ page }) => {
    const proveniencia = { lote: 10, fonte: "ctfb", versao: "v1.59", licenca: "CC-BY-4.0", citacao: "[SINTÉTICO] Citação", taxon_id_fonte: "000", metodo_associacao: "binomio_identico_aceito_unico" };
    const nome = { nome: "[SINTÉTICO] Bicho-de-teste", idioma: "Portuguese", regiao_do_nome: "Brazil", idioma_iso: "pt", nome_recebido: "[SINTÉTICO] Bicho-de-teste", natureza: "original", tratamento: null, proveniencia };
    const dados = { ...PERFIL, especie: { ...PERFIL.especie, nomes_populares: [nome] } };
    await page.route(/\/api\/v1\/especies\/1$/, (rota) =>
      rota.fulfill({ json: { dados, metadados: { natureza: [], descricao: "", fontes: [], licencas: [], aviso: "", gerado_em: "2026-01-01T00:00:00Z" } } }),
    );
    await page.goto("/especies/1");
    const nomes = page.locator("#nomes");
    await expect(nomes.getByText("[SINTÉTICO] Bicho-de-teste", { exact: true })).toBeVisible();
    await expect(nomes).toContainText("português · Brazil");
    await expect(nomes).toContainText("Fonte dos nomes populares: Catálogo Taxonômico da Fauna do Brasil (JBRJ) v1.59 (CC-BY-4.0).");
    await expect(nomes).toContainText("Associação derivada: o nome científico desta espécie é idêntico ao de um único táxon aceito do catálogo");
  });

  test("mapa: espécie da URL inexistente sai do endereço e o mapa avisa", async ({ page }) => {
    await page.goto("/?especie=999&de=2000");
    await expect(page.getByText("A espécie indicada no endereço (nº 999) não existe na base pública.")).toBeVisible();
    await expect(page).toHaveURL(/\/\?de=2000$/);
    await expect(page.getByRole("heading", { name: "Registros públicos em Mato Grosso" })).toBeVisible();
  });

  test("mapa: enquanto o nome da espécie carrega, as contagens já são filtradas pela espécie da URL", async ({ page }) => {
    const consultas: string[] = [];
    page.on("request", (r) => {
      if (r.url().includes("/api/v1/distribuicao/")) consultas.push(new URL(r.url()).search);
    });
    // O perfil demora: o mapa não pode consultar todas as espécies nesse meio tempo.
    await page.route(/\/api\/v1\/especies\/1$/, async (rota) => {
      await new Promise((resolver) => setTimeout(resolver, 800));
      await rota.fallback();
    });
    await page.goto("/?especie=1");
    await expect(page.getByRole("heading", { name: "Registros públicos da espécie escolhida" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Registros públicos de Sinteticus communis" })).toBeVisible();
    expect(consultas.length).toBeGreaterThan(0);
    for (const c of consultas) expect(c).toContain("especie=1");
  });

  test("mapa: sem resultados no período, mensagem clara; município sem registro explica a ausência", async ({ page }) => {
    await page.goto("/?ate=1990");
    await expect(page.getByRole("status").filter({ hasText: "Nenhum registro público com estes filtros." })).toContainText("Amplie ou retire o período");
    await expect(page.getByRole("heading", { name: "Registros públicos em Mato Grosso" })).toBeVisible();
    await expect(page.getByText(/^0\s+registros em\s+0\s+municípios$/)).toBeVisible();
    await page.getByRole("combobox").selectOption({ label: "[SINTÉTICO] Município B" });
    await expect(page.getByText("Nenhum registro público neste município com os filtros atuais.")).toBeVisible();
  });

  test("mapa: plural correto com um registro", async ({ page }) => {
    await page.route(/\/api\/v1\/distribuicao\/municipios/, (rota) =>
      rota.fulfill({
        json: {
          dados: { municipios: [{ codigo: "9900001", nome: "[SINTÉTICO] Município A", registros: 1, especies: 1, registros_so_por_municipio: 0 }], registros_sem_municipio: 0 },
          metadados: { natureza: [], descricao: "", fontes: [], licencas: [], aviso: "", gerado_em: "2026-01-01T00:00:00Z" },
        },
      }),
    );
    await page.goto("/");
    await expect(page.getByText(/^1\s+registro em\s+1\s+município$/)).toBeVisible();
  });
});

test.describe("Fase 18 — classificação sem valor", () => {
  test.beforeEach(({ page }) => apiSintetica(page));

  test("família \"NA\" da referência aparece como não informada na busca e no perfil", async ({ page }) => {
    await page.route(/\/api\/v1\/especies\?/, (rota) =>
      rota.fulfill({
        json: {
          dados: { termo: "sint", total: 1, especies: [{ id: 1, nome: "Sinteticus communis", autoria: null, familia: "NA", grupo: "flora", referencia: "x", sensivel: false, ocorrencias_publicas: 0, nome_encontrado: "Sinteticus communis", tipo_encontrado: "cientifico", correspondencia: "inicio" }] },
          metadados: { natureza: [], descricao: "", fontes: [], licencas: [], aviso: "", gerado_em: "2026-01-01T00:00:00Z" },
          paginacao: { limite: 20, proximo: null },
        },
      }),
    );
    await page.goto("/?q=sint");
    const cartao = page.getByRole("button", { name: /Sinteticus communis/ });
    await expect(cartao).toContainText("Família não informada");
    await expect(cartao).not.toContainText(/\bNA\b/);
    const classificacao = { ...PERFIL.especie.classificacao, familia: "NA" };
    const dados = { ...PERFIL, especie: { ...PERFIL.especie, classificacao, classificacao_vigente: { ...VIGENTE_PADRAO, classificacao } } };
    await page.route(/\/api\/v1\/especies\/1$/, (rota) =>
      rota.fulfill({ json: { dados, metadados: { natureza: [], descricao: "", fontes: [], licencas: [], aviso: "", gerado_em: "2026-01-01T00:00:00Z" } } }),
    );
    await page.goto("/especies/1");
    await expect(page.locator("section").filter({ has: page.getByRole("heading", { name: "Classificação taxonômica" }) })).toContainText("não informado (“NA” na referência)");
    await expect(page.locator("header").filter({ has: page.getByRole("heading", { level: 1 }) }).getByText("NA", { exact: true })).toHaveCount(0);
  });
});
