// Limite de requisições do Assistente por origem (endereço IP), em memória: janelas deslizantes de 1 minuto e de 1 hora.
// Numa plataforma serverless, cada instância tem a sua contagem: é uma proteção contra abuso e custo, não uma cota exata.

export type Limites = { porMinuto: number; porHora: number };
export const LIMITES_PADRAO: Limites = { porMinuto: 6, porHora: 40 };

export function criarLimitador(limites: Limites = LIMITES_PADRAO, agora: () => number = Date.now) {
  const historico = new Map<string, number[]>();
  return function permitir(origem: string): { permitido: true } | { permitido: false; tenteEmSegundos: number } {
    const t = agora();
    const recentes = (historico.get(origem) ?? []).filter((x) => t - x < 3_600_000);
    const ultimoMinuto = recentes.filter((x) => t - x < 60_000);
    if (ultimoMinuto.length >= limites.porMinuto) return { permitido: false, tenteEmSegundos: Math.ceil((60_000 - (t - ultimoMinuto[0])) / 1000) };
    if (recentes.length >= limites.porHora) return { permitido: false, tenteEmSegundos: Math.ceil((3_600_000 - (t - recentes[0])) / 1000) };
    recentes.push(t);
    historico.set(origem, recentes);
    // Limpeza simples para a memória não crescer sem limite.
    if (historico.size > 10_000) for (const [k, v] of historico) if (!v.some((x) => t - x < 3_600_000)) historico.delete(k);
    return { permitido: true };
  };
}
