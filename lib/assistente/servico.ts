// Serviço do Assistente conversacional (POST /api/assistente). Fluxo:
//   1. valida a entrada (espécie, pergunta, histórico curto);
//   2. lê os dados PUBLICADOS da espécie pelos mesmos módulos da API pública (o modelo nunca acessa o banco);
//   3. monta os fatos numerados (lib/assistente/fatos.ts);
//   4. pergunta ao provedor generativo, se configurado; a resposta só é mostrada se passar na verificação
//      (lib/assistente/validar.ts). Sem provedor, com falha ou com resposta reprovada: provedor por regras, com aviso.
import { perfilEspecie } from "../modulos/taxonomia/especie.ts";
import { distribuicaoPorMunicipio } from "../modulos/mapa/distribuicao.ts";
import type { Consultar } from "../banco/tipos.ts";
import { contextoDoPerfil, LICENCA_NC, LICENCAS_PARA_O_MODELO, montarFatos, type PerfilParaFatos } from "./fatos.ts";
import { provedorPorRegras } from "./regras.ts";
import type { Mensagem, ProvedorAssistente, Resposta } from "./tipos.ts";

export const PERGUNTA_MAXIMA = 500;
export const HISTORICO_MAXIMO = 8;
const MENSAGEM_MAXIMA = 2000;

export class ErroEntrada extends Error {
  campo: string;
  constructor(campo: string, mensagem: string) {
    super(mensagem);
    this.name = "ErroEntrada";
    this.campo = campo;
  }
}

export type Entrada = { especie: number; pergunta: string; historico: Mensagem[] };

export function validarEntrada(corpo: unknown): Entrada {
  if (!corpo || typeof corpo !== "object") throw new ErroEntrada("corpo", "Envie um objeto JSON com especie e pergunta.");
  const c = corpo as Record<string, unknown>;
  const especie = Number(c.especie);
  if (!Number.isSafeInteger(especie) || especie <= 0) throw new ErroEntrada("especie", "especie deve ser o identificador numérico da espécie.");
  if (typeof c.pergunta !== "string") throw new ErroEntrada("pergunta", "pergunta deve ser um texto.");
  const pergunta = c.pergunta.replace(/\s+/g, " ").trim();
  if (pergunta.length < 3) throw new ErroEntrada("pergunta", "Escreva uma pergunta com pelo menos 3 caracteres.");
  if (pergunta.length > PERGUNTA_MAXIMA) throw new ErroEntrada("pergunta", `A pergunta pode ter no máximo ${PERGUNTA_MAXIMA} caracteres.`);
  const historicoBruto = c.historico ?? [];
  if (!Array.isArray(historicoBruto)) throw new ErroEntrada("historico", "historico deve ser uma lista.");
  const historico: Mensagem[] = historicoBruto.slice(-HISTORICO_MAXIMO).map((m, i) => {
    const x = m as Record<string, unknown>;
    if (!x || (x.papel !== "visitante" && x.papel !== "assistente") || typeof x.texto !== "string") throw new ErroEntrada("historico", `Mensagem ${i + 1} do histórico inválida.`);
    return { papel: x.papel, texto: x.texto.slice(0, MENSAGEM_MAXIMA) };
  });
  return { especie, pergunta, historico };
}

export type ResultadoAssistente = {
  especie: { id: number; nome: string };
  provedor: string;
  aviso: string | null;
  resposta: Resposta;
};

export type Configuracao = {
  // Provedor generativo (ex.: Gemini); null quando não configurado.
  generativo: ProvedorAssistente | null;
  // Registro de falhas no servidor (sem conteúdo da pergunta e sem chave).
  registrarFalha?: (motivo: string) => void;
  // Fatos sobre a IUCN no contexto do modelo (pendente de decisão sobre licença).
  incluirIucn?: boolean;
  // Dados sob CC BY-NC no contexto do modelo: só com autorização registrada (ver docs/operacao/ASSISTENTE.md).
  incluirCcByNc?: boolean;
};

export async function responderAssistente(consultar: Consultar, entrada: Entrada, config: Configuracao): Promise<ResultadoAssistente | null> {
  const perfil = (await perfilEspecie(consultar, entrada.especie)) as PerfilParaFatos | null;
  if (!perfil) return null;
  const municipios = perfil.especie.ocorrencias_publicas > 0 ? (await distribuicaoPorMunicipio(consultar, { especie: entrada.especie })).municipios : [];
  const contexto = contextoDoPerfil(perfil, municipios);
  const especie = { id: perfil.especie.id, nome: perfil.especie.nome };

  if (config.generativo) {
    // Só os fatos de fontes com licença autorizada saem do servidor; as contagens de registros são refeitas no banco
    // filtrando pela licença de cada registro.
    const licencas = config.incluirCcByNc ? [...LICENCAS_PARA_O_MODELO, LICENCA_NC] : [...LICENCAS_PARA_O_MODELO];
    const autorizados = perfil.especie.ocorrencias_publicas > 0 ? await distribuicaoPorMunicipio(consultar, { especie: entrada.especie, licencas }) : { municipios: [], registros_sem_municipio: 0 };
    const fatos = montarFatos(perfil, municipios, {
      incluirIucn: config.incluirIucn ?? false,
      licencas,
      registros: { municipios: autorizados.municipios, semMunicipio: autorizados.registros_sem_municipio },
    });
    try {
      const resposta = await config.generativo.conversar({ pergunta: entrada.pergunta, historico: entrada.historico, contexto, fatos });
      // O registro do táxon na referência vai como indicação ao visitante, nunca como fato para o modelo.
      const registro = contexto.referencia.registro;
      return { especie, provedor: config.generativo.id, aviso: null, resposta: registro ? { ...resposta, consultar: [registro] } : resposta };
    } catch (erro) {
      config.registrarFalha?.(erro instanceof Error ? erro.message : "falha desconhecida");
      const reprovada = erro instanceof Error && erro.name === "RespostaReprovada";
      return {
        especie,
        provedor: provedorPorRegras.id,
        aviso: reprovada
          ? "A resposta do modelo de linguagem não passou na verificação com os dados do Bem-te-vi e foi descartada. Abaixo, a resposta por regras."
          : "O modelo de linguagem está indisponível agora. Abaixo, a resposta por regras, montada só com os dados publicados.",
        resposta: await provedorPorRegras.conversar({ pergunta: entrada.pergunta, historico: entrada.historico, contexto, fatos }),
      };
    }
  }
  return {
    especie,
    provedor: provedorPorRegras.id,
    aviso: "O modo conversacional (modelo de linguagem) não está configurado neste servidor. Resposta por regras, montada só com os dados publicados.",
    // O provedor por regras não usa os fatos (responde pelo contexto, sem sair do servidor).
    resposta: await provedorPorRegras.conversar({ pergunta: entrada.pergunta, historico: entrada.historico, contexto, fatos: [] }),
  };
}
