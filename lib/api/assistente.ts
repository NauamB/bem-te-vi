// POST /api/assistente — conversa com o Assistente Bem-te-vi sobre uma espécie. Lógica testável (a rota em
// app/api/assistente/route.ts só injeta o banco, o provedor e o limitador). Corpo:
//   { "especie": 123, "pergunta": "Esta espécie está ameaçada?", "historico": [{ "papel": "visitante", "texto": "…" }] }
// Respostas: 200 { dados: { especie, provedor, aviso, resposta } } · 400 entrada inválida · 404 espécie inexistente
// · 413 corpo grande demais · 429 limite de requisições · 503 banco indisponível. Nunca guardada em cache.
import { ErroBancoIndisponivel, type Consultar } from "../banco/tipos.ts";
import { ErroEntrada, responderAssistente, validarEntrada, type Configuracao } from "../assistente/servico.ts";

export const CORPO_MAXIMO = 32_000;
const CABECALHOS = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };
const json = (status: number, corpo: object, extra: Record<string, string> = {}) => new Response(JSON.stringify(corpo), { status, headers: { ...CABECALHOS, ...extra } });
const erro = (status: number, codigo: string, mensagem: string, extra: Record<string, string> = {}) => json(status, { erro: { codigo, mensagem } }, extra);

export type Dependencias = {
  consultar: Consultar;
  config: Configuracao;
  permitir: (origem: string) => { permitido: true } | { permitido: false; tenteEmSegundos: number };
};

// Origem para o limite de requisições: primeiro endereço de x-forwarded-for (definido pela plataforma de hospedagem).
export const origemDa = (r: Request) => r.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || r.headers.get("x-real-ip") || "desconhecida";

export async function rotaAssistente(requisicao: Request, d: Dependencias): Promise<Response> {
  const limite = d.permitir(origemDa(requisicao));
  if (!limite.permitido) {
    return erro(429, "limite_de_requisicoes", `Muitas perguntas em pouco tempo. Tente de novo em ${limite.tenteEmSegundos} segundos.`, { "retry-after": String(limite.tenteEmSegundos) });
  }
  const texto = await requisicao.text();
  if (texto.length > CORPO_MAXIMO) return erro(413, "corpo_grande_demais", "A mensagem é grande demais.");
  let corpo: unknown;
  try {
    corpo = JSON.parse(texto);
  } catch {
    return erro(400, "json_invalido", "O corpo da requisição deve ser JSON.");
  }
  try {
    const entrada = validarEntrada(corpo);
    const resultado = await responderAssistente(d.consultar, entrada, d.config);
    if (!resultado) return erro(404, "nao_encontrado", "Espécie não encontrada na base pública.");
    return json(200, { dados: resultado });
  } catch (e) {
    if (e instanceof ErroEntrada) return json(400, { erro: { codigo: "parametro_invalido", mensagem: e.message, parametro: e.campo } });
    if (e instanceof ErroBancoIndisponivel) return erro(503, "banco_indisponivel", "Os dados estão temporariamente indisponíveis.");
    console.error("Assistente: erro inesperado", e instanceof Error ? e.name : "desconhecido");
    return erro(500, "erro_interno", "Erro interno do Assistente.");
  }
}
