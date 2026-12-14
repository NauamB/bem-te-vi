// Leitura da API pública (/api/v1) pelo NAVEGADOR. Só GET, sem credenciais: as páginas públicas usam exatamente o
// que qualquer reutilizador dos dados recebe. Banco indisponível (503) vira um estado próprio, para a interface
// dizer isso claramente em vez de mostrar resultados vazios ou simulados.
import { chaveBusca } from "../../scripts/ingestao/texto.mjs";

export type FonteCitada = {
  tipo: "download-gbif" | "conjunto-de-dados" | "referencia";
  titulo: string;
  publicador?: string | null;
  licenca?: string | null;
  citacao?: string | null;
  doi?: string | null;
  url?: string | null;
};
export type Metadados = { natureza: string[]; descricao: string; fontes: FonteCitada[]; licencas: string[]; aviso: string; gerado_em: string };
export type RespostaApi<T> = { dados: T; metadados: Metadados; paginacao?: { limite: number; proximo: string | null } };

export type Resultado<T> =
  | { tipo: "ok"; resposta: RespostaApi<T> }
  | { tipo: "indisponivel" }
  | { tipo: "nao_encontrado"; mensagem: string }
  | { tipo: "erro"; mensagem: string };

export async function obterApi<T>(caminho: string, sinal?: AbortSignal): Promise<Resultado<T>> {
  try {
    const r = await fetch(caminho, { headers: { accept: "application/json" }, signal: sinal });
    const corpo = await r.json().catch(() => null);
    if (r.ok && corpo) return { tipo: "ok", resposta: corpo as RespostaApi<T> };
    if (r.status === 503) return { tipo: "indisponivel" };
    const mensagem = corpo?.erro?.mensagem ?? "Não foi possível consultar os dados.";
    return r.status === 404 ? { tipo: "nao_encontrado", mensagem } : { tipo: "erro", mensagem };
  } catch (erro) {
    if ((erro as Error)?.name === "AbortError") throw erro;
    return { tipo: "erro", mensagem: "Sem conexão com o servidor. Verifique a internet e tente de novo." };
  }
}

export const MENSAGEM_INDISPONIVEL =
  "Não foi possível consultar o banco do Bem-te-vi agora. Nenhum resultado é simulado: tente de novo em alguns minutos.";

// Parâmetros de filtro aceitos pelas rotas de ocorrências e de distribuição.
export type FiltroPublico = { especie?: number; grupo?: string; municipio?: string; ano_de?: number; ano_ate?: number };

export function consultaDoFiltro(f: FiltroPublico, extra: Record<string, string> = {}) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(f)) if (v !== undefined && v !== "") p.set(k, String(v));
  for (const [k, v] of Object.entries(extra)) p.set(k, v);
  const s = p.toString();
  return s ? `?${s}` : "";
}

export const ROTULO_GRUPO: Record<string, string> = { flora: "Flora", fauna: "Fauna", fungos: "Fungos", outros: "Outros" };
export const formatoNumero = new Intl.NumberFormat("pt-BR");

// Letras do termo de busca contadas como a API conta (sem acento e sem separadores: "i-p" tem 2), para o aviso de
// "pelo menos 3 letras" coincidir com a resposta do servidor.
export const letrasDaBusca = (termo: string) => chaveBusca(termo).replace(/ /g, "").length;

// A Flora e Funga traz "NA" em campos de classificação sem valor (5.558 espécies com família "NA" no banco local em
// 02/12/2026). A API devolve o valor como recebido; a interface mostra que ele não foi informado.
export const valorInformado = (v: string | null | undefined) => (v && v.trim().toUpperCase() !== "NA" ? v : null);
