// Nome científico com autoria, sem repetir a autoria. A Flora e Funga do Brasil e o CTFB gravam o nome completo em
// nome_cientifico.nome (ex.: "Panthera onca (Linnaeus, 1758)", com a autoria também em .autoria); o GBIF grava só o
// nome canônico. Juntar sempre nome + autoria duplicava a autoria em ~80 mil nomes aceitos (verificado em 14/12/2026).
const espacos = (t: string) => t.replace(/\s+/g, " ").trim();

export function nomeComAutoria(nome: string, autoria: string | null | undefined): string {
  const n = espacos(nome);
  const a = autoria ? espacos(autoria) : "";
  if (!a || n.endsWith(a)) return n;
  return `${n} ${a}`;
}

// A autoria que ainda falta exibir depois do nome (vazia se o nome já a inclui).
export function autoriaQueFalta(nome: string, autoria: string | null | undefined): string {
  const a = autoria ? espacos(autoria) : "";
  return a && !espacos(nome).endsWith(a) ? a : "";
}
