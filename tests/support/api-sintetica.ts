import type { Page } from "@playwright/test";

// Respostas SINTÉTICAS da API pública, interceptadas no navegador, para testar a renderização das páginas de dados
// sem banco. Nomes marcados com [SINTÉTICO] e geometrias de teste; nada aqui é dado real.

const META = { natureza: ["derivado"], descricao: "[SINTÉTICO]", fontes: [{ tipo: "download-gbif", titulo: "[SINTÉTICO] Download", doi: "10.0000/sintetico" }], licencas: ["CC-BY-4.0"], aviso: "", gerado_em: "2026-01-01T00:00:00Z" };
const quadrado = (x: number, y: number, t = 1) => [[[x, y], [x + t, y], [x + t, y + t], [x, y + t], [x, y]]];
const MALHA = {
  type: "FeatureCollection",
  features: [
    { type: "Feature", id: "9900001", geometry: { type: "Polygon", coordinates: quadrado(-56, -15) }, properties: { codigo: "9900001", nome: "[SINTÉTICO] Município A", uf: "MT", edicao_malha: null } },
    { type: "Feature", id: "9900002", geometry: { type: "Polygon", coordinates: quadrado(-55, -15) }, properties: { codigo: "9900002", nome: "[SINTÉTICO] Município B", uf: "MT", edicao_malha: null } },
  ],
};
const MUNICIPIOS = {
  municipios: [
    { codigo: "9900001", nome: "[SINTÉTICO] Município A", registros: 7, especies: 2, registros_so_por_municipio: 1 },
    { codigo: "9900002", nome: "[SINTÉTICO] Município B", registros: 2, especies: 1, registros_so_por_municipio: 0 },
  ],
  registros_sem_municipio: 0,
};
const CELULAS = { type: "FeatureCollection", features: [{ type: "Feature", id: "-560_-150", geometry: { type: "Polygon", coordinates: quadrado(-56, -15, 0.1) }, properties: { registros: 6, especies: 2 } }], registros_so_por_municipio: 1 };
const ESPECIE = { id: 1, nome: "Sinteticus communis", familia: "Sinteticaceae", grupo: "fauna", referencia: "gbif-taxonomia", sensivel: false, ocorrencias_publicas: 9, nome_encontrado: "Sinteticus communis", tipo_encontrado: "cientifico" };
const PERFIL = {
  especie: {
    id: 1, nome: "Sinteticus communis", taxon_id: "000", grupo: "fauna",
    classificacao: { reino: "Animalia", filo: null, classe: "[SINTÉTICO] Classe", ordem: null, familia: "Sinteticaceae", genero: "Sinteticus" },
    sensivel: false, ocorrencias_publicas: 9, municipios_com_registro: 2,
    nomes_cientificos: [{ nome: "Sinteticus communis", autoria: "Teste, 2000", rank: "species", status: "aceito" }, { nome: "Sinteticus vetus", autoria: null, rank: "species", status: "sinonimo" }],
    nomes_populares: [], distribuicao: [], perfil: null,
  },
  referencia: { codigo: "gbif-taxonomia", nome: "[SINTÉTICO] Referência", versao: "1", nota: null, url: null, termos_de_uso: "CC-BY-4.0", doi: null, citacao: null },
};
const OCORRENCIA = (id: number) => ({
  id, especie: { id: 1, nome: "Sinteticus communis" }, nome_recebido: "Sinteticus communis", ano: 2020, data_evento: "2020-01-01",
  municipio: { codigo: "9900001", nome: "[SINTÉTICO] Município A" }, protecao: "celula_0_1_grau", base_do_registro: "HUMAN_OBSERVATION",
  licenca: "CC-BY-4.0", conjunto: { id: 1, titulo: "[SINTÉTICO] Conjunto", publicador: null }, url_origem: null,
});
const INDICADORES = {
  registros: 9, especies: 2, municipios: 2, conjuntos: 1, registros_so_por_municipio: 1, registros_sem_especie: 3, registros_sem_ano: 0,
  anos: { minimo: 2019, maximo: 2021 },
  por_grupo: [{ grupo: "flora", registros: 4, especies: 1 }, { grupo: "fauna", registros: 5, especies: 1 }],
  por_ano: [{ ano: 2019, grupo: "flora", registros: 4 }, { ano: 2021, grupo: "fauna", registros: 5 }],
  por_licenca: [{ licenca: "CC-BY-4.0", registros: 9 }],
};

export async function apiSintetica(page: Page) {
  await page.route(/\/api\/v1\//, async (rota) => {
    const url = new URL(rota.request().url());
    const p = url.pathname;
    const json = (dados: unknown, paginacao?: unknown) => rota.fulfill({ json: { dados, metadados: META, ...(paginacao ? { paginacao } : {}) } });
    if (p === "/api/v1/especies") {
      return url.searchParams.get("apos")
        ? json({ termo: "sint", total: null, especies: [{ ...ESPECIE, id: 2, nome: "Sinteticus rarus" }] }, { limite: 1, proximo: null })
        : json({ termo: "sint", total: 2, especies: [ESPECIE] }, { limite: 1, proximo: "cursor" });
    }
    if (p === "/api/v1/especies/1") return json(PERFIL);
    if (p === "/api/v1/territorio/municipios") return json(MALHA);
    if (p === "/api/v1/distribuicao/municipios") return json(MUNICIPIOS);
    if (p === "/api/v1/distribuicao/celulas") return json(CELULAS);
    if (p === "/api/v1/ocorrencias") return json({ ocorrencias: [OCORRENCIA(1), OCORRENCIA(2)] }, { limite: 10, proximo: null });
    if (p === "/api/v1/indicadores") return json(INDICADORES);
    return rota.fulfill({ status: 404, json: { erro: { codigo: "nao_encontrado", mensagem: "x" } } });
  });
}

