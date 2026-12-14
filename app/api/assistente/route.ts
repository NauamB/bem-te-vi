// POST /api/assistente — Assistente Bem-te-vi conversacional. Lógica em lib/api/assistente.ts.
// O provedor generativo (Google Gemini) só é usado com GEMINI_API_KEY definida no servidor; sem ela, respostas por regras.
import { rotaAssistente } from "@/lib/api/assistente";
import { provedorGeminiDoAmbiente } from "@/lib/assistente/gemini";
import { criarLimitador } from "@/lib/assistente/limite";
import { consultarPublico } from "@/lib/banco/leitura";

const permitir = criarLimitador();

export async function POST(requisicao: Request) {
  return rotaAssistente(requisicao, {
    consultar: consultarPublico,
    permitir,
    config: {
      generativo: provedorGeminiDoAmbiente(),
      // Categoria global da IUCN no contexto do modelo: só com decisão sobre a licença de redistribuição.
      incluirIucn: process.env.ASSISTENTE_IUCN_NO_MODELO === "sim",
      // Dados sob CC BY-NC no contexto do modelo: só com autorização registrada (docs/operacao/ASSISTENTE.md).
      incluirCcByNc: process.env.ASSISTENTE_CC_BY_NC_NO_MODELO === "sim",
      // Só o motivo técnico (sem pergunta, sem chave).
      registrarFalha: (motivo) => console.warn("Assistente: provedor generativo não usado —", motivo),
    },
  });
}
