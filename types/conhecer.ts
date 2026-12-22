// Tipos de "Conhecendo a espécie" (dados.conhecer no perfil da API), compartilhados pelo servidor
// (lib/modulos/taxonomia/conhecer.ts) e pelos componentes de cliente, que não importam módulos de dados.
export type ImagemEspecie = {
  url: string; // miniatura servida pela própria fonte (Commons: tamanho padrão; iNaturalist: "large")
  largura: number | null;
  altura: number | null;
  pagina: string; // página da obra na fonte (arquivo do Commons ou foto do iNaturalist)
  titulo: string | null;
  autor: string;
  licenca: string;
  licenca_url: string;
  fonte: "wikimedia-commons" | "inaturalist";
  tipo: "fotografia" | "ilustracao";
  vinculo: string; // como a imagem foi ligada à espécie
  observacao?: string | null; // observação de origem (iNaturalist)
  curadoria?: { cativeiro: boolean; local: string | null; aprovada_em: string }; // aprovada individualmente (curadoria.json)
};
export type DescricaoEnciclopedica = { texto: string; titulo: string; url: string; revisao: string | null; data: string | null; licenca: string; licenca_url: string };
export type PerfilFauna = { habitats: string[]; modos_de_vida: string[]; taxon_id: string; fonte: string; versao: string; licenca: string; doi: string; citacao: string };
export type Conhecer = {
  disponivel: boolean; // false: arquivo de enriquecimento ausente (nada foi consultado)
  consultado_em: string | null;
  gbif: string | null;
  wikidata: string | null;
  imagens: ImagemEspecie[];
  descricao: DescricaoEnciclopedica | null;
  fauna: PerfilFauna | null;
};
