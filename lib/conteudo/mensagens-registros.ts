// Textos da interface sobre a presença ou ausência de registros públicos de uma espécie, num só lugar, para a
// exploração, o mapa e a ficha dizerem a mesma coisa. Regra: com zero registros, nada pode sugerir que existam
// registros ocultos; a restrição de divulgação geográfica só limita COMO os registros aparecem, nunca SE aparecem.
//
// Cobertura da fauna conferida em 14/12/2026 no diagnóstico pós-publicação da base: os registros de animais vêm
// de um único download do GBIF (lote 4, DOI 10.15468/dl.msfnuh), com os filtros registrados no próprio lote (tabela interna de lotes):
// Mato Grosso (GADM BRA.12_1), Animalia, BASIS_OF_RECORD = PRESERVED_SPECIMEN, ano ≥ 2000, com coordenada, sem
// problema geoespacial. Vale só para a fauna (a flora vem do lote 3, exemplares de herbário). Quando entrar outro
// lote de fauna, este texto precisa mudar junto.

export const COBERTURA_FAUNA = {
  verificadoEm: "14/12/2026",
  texto: "A cobertura atual da fauna considera exemplares de coleções zoológicas coletados a partir de 2000.",
  procedencia:
    "download do GBIF que alimenta os registros da fauna (DOI 10.15468/dl.msfnuh): só exemplares preservados em coleções (PRESERVED_SPECIMEN), coletados a partir de 2000 em Mato Grosso",
};

export const SEM_REGISTROS = "Nenhum registro público desta espécie foi encontrado na base de dados do Bem-te-vi.";
export const AUSENCIA_NAO_E_AUSENCIA = "A ausência de registros não significa ausência da espécie em Mato Grosso.";
export const RESTRICAO_SEM_REGISTROS =
  "Esta espécie possui restrição de divulgação geográfica conforme sua classificação de conservação. Caso existam registros aprovados, eles serão apresentados somente por município. Atualmente, não há registros desta espécie na base do Bem-te-vi.";

export const ehFauna = (grupo: string | null | undefined) => grupo === "fauna";

// Ausência de registros de uma espécie (com zero registros na base, não só com os filtros atuais). A espécie sensível
// recebe a restrição no lugar da frase de ausência, para a mesma informação não aparecer duas vezes.
export function textoSemRegistros({ grupo, sensivel }: { grupo: string | null | undefined; sensivel: boolean }) {
  return [sensivel ? RESTRICAO_SEM_REGISTROS : SEM_REGISTROS, ehFauna(grupo) ? COBERTURA_FAUNA.texto : null, AUSENCIA_NAO_E_AUSENCIA]
    .filter(Boolean)
    .join(" ");
}

// Espécie sensível COM registros: como eles aparecem (o motivo vem à parte, de textoProtecao).
export const RESTRICAO_COM_REGISTROS = "aparecem só por município, sem célula, sem data exata e sem link";
