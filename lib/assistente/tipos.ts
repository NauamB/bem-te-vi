// Contrato do Assistente Bem-te-vi. A interface recebe a espécie (dados já publicados pela API) e uma pergunta, e
// um PROVEDOR devolve a resposta. Hoje há só o provedor por regras (regras.ts), sem modelo de linguagem.
// Um provedor futuro (por exemplo, com um modelo generativo) deve implementar o mesmo contrato e respeitar as mesmas
// garantias, conferidas pelos testes de tests/banco/assistente.test.mjs:
//   - usar só o ContextoEspecie (nada de fontes externas sem registro de proveniência);
//   - separar os níveis global, nacional e estadual, e nunca deduzir risco local de uma avaliação global ou nacional;
//   - citar só as categorias, datas e atos presentes no contexto; não criar ameaça que não esteja documentada;
//   - não tratar espécie avaliada como ameaçada (só CR, EN e VU, e CR (PE), são categorias de ameaça);
//   - nunca tratar NE (Não Avaliada) nem DD (Dados Insuficientes) como risco baixo ou ausência de ameaça;
//   - devolver as fontes usadas e os limites da resposta.

import type { Fato } from "./fatos.ts";

export type NivelAvaliacao = "Global" | "Nacional" | "Mato Grosso";

// Bloco `conservacao` do perfil da espécie na API (/api/v1/especies/{id}).
export type ConservacaoPublicada = {
  fontes_carregadas: { global: boolean; nacional: boolean; estadual: boolean; ameacas: boolean };
  global: { categoria: string; categoria_nome: string | null; avaliada: boolean; ameacada: boolean; registros: number; concordancia: "unica" | "divergente" }[];
  nacional: {
    categoria: string;
    categoria_nome: string | null;
    ameacada: boolean;
    taxon_avaliado: string;
    metodo_associacao: string;
    nova_inclusao: boolean;
    ato_normativo: string;
    ato_publicado_em: string;
    versao_fonte: string | null;
  }[];
};

// Situação de conservação em um nível. Categoria, fonte, data e ato só existem quando documentados.
export type AvaliacaoConservacao = {
  nivel: NivelAvaliacao;
  situacao: "categoria_documentada" | "nao_avaliada" | "dados_insuficientes" | "divergente" | "sem_categoria_publicada" | "nao_consta" | "fonte_nao_carregada";
  resumo: string;
  categorias: { codigo: string; nome: string | null; detalhe: string }[];
  fonte: string | null;
  versao: string | null;
  data: string | null;
  ato: string | null;
  texto: string;
};

export type ContextoEspecie = {
  nome: string;
  grupo: string;
  sensivel: boolean;
  ocorrencias: number;
  municipios: number;
  // Contagens por município (/api/v1/distribuicao/municipios?especie=); null enquanto carrega ou se falhou.
  porMunicipio: { nome: string | null; registros: number; registros_so_por_municipio: number }[] | null;
  dominios: string[];
  // registro: página do táxon na própria referência (taxonomia.ts, registroDoTaxon); ausente quando não documentada.
  referencia: { nome: string | null; versao: string | null; termos: string | null; registro?: { titulo: string; url: string } | null };
  conservacao: ConservacaoPublicada;
  // Identificação, nomes e características, como publicados no perfil (taxonomia.ts). Ausente: o Assistente diz que
  // esses dados não estão disponíveis nesta conversa, sem deduzir nada.
  taxonomia?: TaxonomiaContexto;
  // Etapa 3 (migração 20261207120000). Ausentes numa API sem a migração: o Assistente não os menciona.
  // vigente: referência da classificação mostrada e se é provisória (GBIF sem correspondência no CTFB).
  vigente?: { referencia: string; referenciaNome: string; versao: string | null; provisoria: boolean; familiaAnterior: string | null } | null;
  // Distribuição DECLARADA pelo catálogo (UF), nunca registro de ocorrência.
  declarada?: { ufs: string[]; fonte: string; versao: string | null; licenca: string | null }[];
  // Motivo da divulgação geográfica limitada: escopo e, só na nacional, categoria e ato. A categoria global não vem.
  protecao?: { escopo: "global" | "nacional"; categoria: string | null; ato: string | null; data: string | null }[];
};

export type RankClassificacao = "reino" | "filo" | "classe" | "ordem" | "familia" | "genero";
export type TaxonomiaContexto = {
  // Valores como vieram da referência; null = não informado (inclusive "NA" da referência).
  classificacao: Record<RankClassificacao, string | null>;
  autoria: string | null;
  sinonimos: string[];
  nomesPopulares: { nome: string; idioma: string | null; regiao: string | null; fonte: string; associacao: string; natureza: string }[];
  // Formas de vida, hábitats e vegetação declarados pela referência; null quando ela não traz.
  perfil: { formas_de_vida: string[]; habitats: string[]; vegetacao: string[] } | null;
};

export const PERGUNTAS = [
  { id: "conservacao", texto: "Qual é a situação de conservação desta espécie?" },
  { id: "significado", texto: "O que significa a categoria?" },
  { id: "datas", texto: "Quando e por quem foi avaliada?" },
  { id: "risco-local", texto: "Ela está em risco em Mato Grosso?" },
  { id: "ameacas", texto: "Há ameaças documentadas para ela?" },
  { id: "mato-grosso", texto: "Como ela aparece em Mato Grosso?" },
  { id: "protecao", texto: "Por que a localização dos registros é protegida?" },
  { id: "fontes", texto: "De onde vêm estas informações?" },
  { id: "identificacao", texto: "Qual é a classificação taxonômica desta espécie?" },
  { id: "nomes", texto: "Quais são os nomes populares desta espécie?" },
  { id: "caracteristicas", texto: "Quais são as características e o hábitat desta espécie?" },
] as const;
export type IdPergunta = (typeof PERGUNTAS)[number]["id"];

// fatos: ids dos fatos (lib/assistente/fatos.ts) que sustentam o trecho; referencias: as fontes desses fatos, com
// título e endereço montados pelo servidor (nunca escritos pelo modelo).
export type Trecho = { nivel?: NivelAvaliacao; texto: string; fatos?: string[] };
export type Referencia = { id: string; titulo: string; url: string | null; licenca?: string | null; natureza?: string };
// consultar: fontes externas identificadas onde o visitante pode complementar a resposta (o Assistente não as lê).
export type Resposta = { trechos: Trecho[]; fontes: string[]; limites: string[]; referencias?: Referencia[]; consultar?: { titulo: string; url: string }[] };

// Uma mensagem anterior da conversa (só texto; o histórico é limitado pelo serviço).
export type Mensagem = { papel: "visitante" | "assistente"; texto: string };

// Conversa em texto livre: a pergunta (não confiável), o histórico curto e os fatos montados pelo servidor.
export type EntradaConversa = { pergunta: string; historico: Mensagem[]; contexto: ContextoEspecie; fatos: Fato[] };

export interface ProvedorAssistente {
  id: string;
  // Como o provedor produz as respostas, mostrado ao visitante junto do Assistente.
  descricao: string;
  // Pergunta fixa (botões sugeridos).
  responder(pergunta: IdPergunta, contexto: ContextoEspecie): Promise<Resposta>;
  // Pergunta em texto livre. O provedor por regras classifica a pergunta num tema fixo; o generativo usa os fatos.
  conversar(entrada: EntradaConversa): Promise<Resposta>;
}
