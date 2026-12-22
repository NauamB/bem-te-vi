// Nome popular para EXIBIÇÃO. O dado da fonte não muda: a API e o perfil continuam mostrando o nome como a referência
// o registra. Três tratamentos, todos só na tela e sem inventar grafia:
//  1. O Catálogo Taxonômico da Fauna do Brasil guarda vários nomes num só campo ("Caxinguelê, serelepe, esquilo"):
//     mostra-se a parte que casou com a pesquisa ou, sem pesquisa, a primeira.
//  2. Se a MESMA fonte traz o nome com e sem acento ("ipe-roxo" e "ipê-roxo"), mostra-se a variante acentuada.
//  3. Inicial maiúscula ("jatobá" → "Jatobá"); o resto fica como na fonte.

export const semAcento = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "");
const comparavel = (t: string) => semAcento(t).toLowerCase().replace(/[-\s]+/g, " ").trim();
const acentos = (t: string) => t.normalize("NFD").length - t.length;

export function partesDoNome(nome: string): string[] {
  return nome.split(/\s*[,;]\s*/).map((p) => p.trim()).filter(Boolean);
}

// Alguma palavra desta parte começa com o termo (mesmas regras da pesquisa: sem acento, maiúscula ou hífen)?
export function comecaCom(parte: string, termo: string) {
  const t = comparavel(termo);
  if (!t) return false;
  const p = comparavel(parte);
  return p.startsWith(t) || p.split(" ").some((_, i, palavras) => palavras.slice(i).join(" ").startsWith(t));
}

export function capitalizar(t: string) {
  return t ? t.charAt(0).toLocaleUpperCase("pt-BR") + t.slice(1) : t;
}

// alternativas: os demais nomes populares da MESMA espécie (de onde pode vir a variante acentuada).
export function nomeParaExibir(nome: string, { termo, alternativas = [] }: { termo?: string | null; alternativas?: string[] } = {}) {
  const partes = partesDoNome(nome);
  const parte = (termo ? partes.find((p) => comecaCom(p, termo)) : undefined) ?? partes[0] ?? nome;
  const variantes = alternativas.flatMap(partesDoNome).filter((a) => comparavel(a) === comparavel(parte) && acentos(a) > acentos(parte));
  const melhor = variantes.sort((a, b) => acentos(b) - acentos(a))[0] ?? parte;
  return capitalizar(melhor);
}

// A pesquisa achou o termo no início de alguma parte da lista (e não só no meio de outro nome)?
export function algumaParteComeca(nome: string, termo: string) {
  return partesDoNome(nome).some((p) => comparavel(p).startsWith(comparavel(termo)));
}
