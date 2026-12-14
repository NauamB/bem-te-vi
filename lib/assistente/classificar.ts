// Pergunta em texto livre → pergunta fixa do provedor por regras. Usado quando o provedor generativo não está
// configurado ou falhou: o visitante continua recebendo uma resposta, sempre de um dos temas fixos (e a resposta diz qual).
import type { IdPergunta } from "./tipos.ts";

const semAcento = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

// Ordem importa: o primeiro tema que casar vence (perguntas sobre Mato Grosso + risco vão para "risco-local").
const REGRAS: [IdPergunta, RegExp][] = [
  ["risco-local", /(mato grosso|\bmt\b|estad|regiao|local).*(risco|ameac|avaliac|categoria|lista)|(risco|ameac|avaliac|categoria|lista).*(mato grosso|\bmt\b|estad|regiao|local)/],
  ["ameacas", /por ?que.*ameac|motivo|causa|ameacas|o que ameaca|perigo.*(por|causa)|desmat|\bcac(a|ad)|queimad|trafico/],
  ["nomes", /nomes? (popular|populares|comum|comuns|vulgar)|como (e|ela e) (chamad|conhecid)|chamad[ao]s?\b|conhecid[ao] como|apelido/],
  ["identificacao", /classifica|taxonom|famil|genero|\bordem\b|\bclasse\b|\bfilo\b|\breino\b|sinonim|nome cientific|identifica/],
  ["caracteristicas", /caracter|habitat|habita|\bvive\b|forma de vida|\bporte\b|arvore|arbust|\berva\b|trepadeira|vegetac|ambiente|aparencia|descri|aliment|tamanho/],
  ["significado", /signific|o que (e|quer dizer)|\b(cr|en|vu|nt|lc|dd|ne)\b|criticamente|vulneravel|quase ameac|(pouco|menos) preocupante|dados insuficientes|nao avaliada/],
  ["datas", /quando|data|\bano\b|portaria|quem avali|atualiz|versao/],
  ["protecao", /protegid|sensivel|coordenad|localizacao exata|onde exatamente/],
  ["mato-grosso", /onde|municipi|registro|ocorr|aparece|distribui|bioma|dominio/],
  ["fontes", /fonte|referenc|de onde|licenc|cita/],
  ["conservacao", /ameacad|risco|extinc|conserva|categoria|lista|brasil|nacional|global|iucn|avaliad|status|situacao|diferen/],
];

export function classificarPergunta(texto: string): { id: IdPergunta; reconhecida: boolean } {
  const t = semAcento(texto);
  for (const [id, padrao] of REGRAS) if (padrao.test(t)) return { id, reconhecida: true };
  return { id: "conservacao", reconhecida: false };
}
