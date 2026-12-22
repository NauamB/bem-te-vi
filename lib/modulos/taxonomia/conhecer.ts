// "Conhecendo a espécie": fotografias, descrição enciclopédica e modo de vida da fauna, reunidos de fontes abertas por
// scripts/enriquecimento/enriquecer.mjs e gravados em lib/conteudo/enriquecimento/especies.json (versionado; nada disso
// fica no banco). A ligação com a espécie é pela referência taxonômica + identificador do táxon (iguais no banco local e
// no publicado) e o nome científico precisa coincidir; sem isso, nada é mostrado. Método e cobertura:
// docs/dados/COBERTURA_ENRIQUECIMENTO.md.
//
// lib/conteudo/enriquecimento/curadoria.json: imagens aprovadas uma a uma por revisão humana (fora da regra automática),
// mostradas antes das automáticas e com o local e a condição de cativeiro informados.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { Conhecer, DescricaoEnciclopedica, ImagemEspecie, PerfilFauna } from "../../../types/conhecer.ts";

export type { Conhecer, DescricaoEnciclopedica, ImagemEspecie, PerfilFauna };
type Entrada = { nome: string; gbif: string | null; wikidata: string | null; imagens: Omit<ImagemEspecie, "vinculo">[]; descricao: DescricaoEnciclopedica | null; fauna: PerfilFauna | null };

// Como cada fonte de imagem foi ligada à espécie (scripts/enriquecimento/enriquecer.mjs).
export const VINCULO: Record<ImagemEspecie["fonte"], string> = {
  "wikimedia-commons": "imagem (P18) do item do Wikidata com o mesmo identificador do GBIF (P846) e o mesmo nome científico (P225)",
  inaturalist: "observação do iNaturalist com grau de pesquisa, identificada com o mesmo identificador do GBIF e o mesmo nome científico",
};
type Arquivo = { gerado_em: string; especies: Record<string, Entrada> };
type Curada = Omit<ImagemEspecie, "vinculo" | "curadoria"> & {
  especie: { referencia: string; taxon_id: string; nome: string };
  cativeiro: boolean; local: string | null; identificacao: string; aprovacao: { em: string; por: string };
};
type Curadoria = { imagens: Curada[] };

export const ARQUIVO_ENRIQUECIMENTO = join(process.cwd(), "lib", "conteudo", "enriquecimento", "especies.json");
export const ARQUIVO_CURADORIA = join(process.cwd(), "lib", "conteudo", "enriquecimento", "curadoria.json");

let carregado: Promise<Arquivo | null> | null = null;
function arquivo(caminho = ARQUIVO_ENRIQUECIMENTO) {
  carregado ??= readFile(caminho, "utf8").then((t) => JSON.parse(t) as Arquivo).catch(() => null);
  return carregado;
}
let curadoria: Promise<Curadoria | null> | null = null;
function arquivoCuradoria(caminho = ARQUIVO_CURADORIA) {
  curadoria ??= readFile(caminho, "utf8").then((t) => JSON.parse(t) as Curadoria).catch(() => null);
  return curadoria;
}

const data = (iso: string) => iso.split("-").reverse().join("/");
function imagemCurada(c: Curada): ImagemEspecie {
  const { cativeiro, local, identificacao, aprovacao } = c;
  const i = { url: c.url, largura: c.largura, altura: c.altura, pagina: c.pagina, titulo: c.titulo, autor: c.autor, licenca: c.licenca, licenca_url: c.licenca_url, fonte: c.fonte, tipo: c.tipo };
  return { ...i, vinculo: `aprovada individualmente por revisão humana em ${data(aprovacao.em)} (${identificacao})`, curadoria: { cativeiro, local, aprovada_em: aprovacao.em } };
}

// Espécie com localização protegida: nunca foto de observação (iNaturalist), cuja página traz o local; do Commons, só os
// arquivos que o enriquecimento conferiu (sem coordenadas e sem lugar citado) ou que a curadoria aprovou um a um.
export async function conhecerEspecie(
  e: { referencia: string; taxon_id: string | null; nome: string; sensivel: boolean },
  fonte: Promise<Arquivo | null> = arquivo(),
  curadas: Promise<Curadoria | null> = arquivoCuradoria(),
): Promise<Conhecer> {
  const a = await fonte;
  // Curadas: mesma referência, identificador e nome; só do Commons (a regra das sensíveis vale também aqui).
  const aprovadas = ((await curadas)?.imagens ?? [])
    .filter((c) => c.especie.referencia === e.referencia && c.especie.taxon_id === e.taxon_id && c.especie.nome === e.nome && c.fonte === "wikimedia-commons")
    .map(imagemCurada);
  const vazio: Conhecer = { disponivel: Boolean(a), consultado_em: a?.gerado_em ?? null, gbif: null, wikidata: null, imagens: [], descricao: null, fauna: null };
  const entrada = a && e.taxon_id ? a.especies[`${e.referencia}:${e.taxon_id}`] : undefined;
  if (!entrada || entrada.nome !== e.nome) return { ...vazio, imagens: aprovadas };
  return {
    ...vazio, gbif: entrada.gbif, wikidata: entrada.wikidata,
    imagens: [
      ...aprovadas,
      ...entrada.imagens
        .filter((i) => (!e.sensivel || i.fonte === "wikimedia-commons") && !aprovadas.some((c) => c.url === i.url))
        .map((i) => ({ ...i, vinculo: VINCULO[i.fonte] })),
    ],
    descricao: entrada.descricao, fauna: entrada.fauna,
  };
}
