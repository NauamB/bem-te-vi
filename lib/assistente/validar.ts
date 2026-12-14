// Verificação da resposta de um provedor generativo ANTES de mostrá-la ao visitante. A resposta só passa se cada
// trecho citar fatos existentes e se tudo o que for verificável no texto estiver nos fatos citados:
//   - categorias (CR, EN, VU…) atribuídas à espécie precisam estar no fato do nível correspondente;
//   - números e datas precisam aparecer nos fatos citados;
//   - termos de ameaça precisam aparecer nos fatos citados e não podem ser atribuídos à espécie;
//   - nenhum endereço (URL) no texto: as referências vêm dos fatos;
//   - nenhum risco em Mato Grosso deduzido de avaliação global ou nacional;
//   - NE e DD nunca apresentados como risco baixo ou ausência de ameaça; "não ameaçada" só com LC ou NT nos fatos.
// Qualquer falha descarta a resposta inteira (o serviço passa para o provedor por regras).
import type { Fato } from "./fatos.ts";
import type { NivelAvaliacao, Resposta } from "./tipos.ts";

export type RespostaModelo = { trechos: { nivel?: NivelAvaliacao | null; texto: string; fatos: string[] }[]; limites: string[] };

const CODIGOS = /\b(EX|EW|RE|CR|EN|VU|NT|LC|DD|NE)\b/g;
const NUMEROS = /\d+(?:[.,/]\d+)*/g;
const TERMOS_AMEACA = [
  "desmat", "caça", "caca", "tráfico", "trafico", "queimad", "incêndio", "incendio", "mineração", "mineracao", "garimpo", "barrage", "hidrelétric",
  "poluição", "poluicao", "agrotóxic", "agrotoxic", "expansão agrícola", "agropecuári", "pecuári", "urbaniza", "fragmenta", "perda de hábitat",
  "perda de habitat", "comércio", "comercio", "sobrepesca", "pesca predatória", "mudança climática", "mudanças climáticas", "espécies invasoras",
];
const ATRIBUICAO_ESPECIE = /\b(esta espécie|a espécie|ela)\b|está (classificada|listada|avaliada|na categoria)|categoria (global|nacional|estadual)/i;
const ATRIBUICAO_AMEACA = /ameaçad[ao]s? (por|pela|pelo|pelas|pelos)|(sofre|afetad[ao]|pressionad[ao]|prejudicad[ao]).{0,40}(por|pela|pelo|com)|principa(l|is) ameaça/i;
const RISCO_LOCAL = /(está|é considerada|é|corre|encontra-se) (em risco|ameaçada|vulnerável|em perigo)( de extinção)? (em|no estado de) Mato Grosso/i;
// Risco baixo ou ausência de ameaça. Só pode ser dito de espécie com LC ou NT nos fatos, e nunca junto de NE ou DD.
const RISCO_BAIXO =
  /risco (é |e )?(baixo|pequeno|reduzido|menor|mínimo|minimo)|(baixo|pouco|nenhum|sem) risco|não (está|esta|é|e|corre|parece) (ameaçad|em risco|risco|em perigo)|(não (há|ha|existe|existem)|sem|ausência de) (risco|ameaças?)\b(?!s? (documentad|registrad|integrad|descrit|nos fatos|nas fontes|no Bem-te-vi))|fora de perigo|livre de ameaça|(está|esta|é|e) segura|não preocupa/i;
// Ressalvas que negam a conclusão ("não significa risco baixo", "nem ausência de ameaça") saem antes do teste.
const RESSALVA = /(n[ãa]o (significa|indica|quer dizer|implica|permite (concluir|dizer|afirmar)|é (uma )?avalia[çc][ãa]o de)|n[ãa]o é possível (dizer|concluir|afirmar)|\bnem\b)[^.;:!?]*/gi;
const SEM_CONCLUSAO = /\b(NE|DD)\b|não avaliad|dados insuficientes/i;
const normalizar = (t: string) => t.replace(/\./g, "").replace(/,/g, ".").toLowerCase();
const frases = (t: string) => t.split(/(?<=[.!?;])\s+/);

export function validarResposta(r: RespostaModelo, fatos: Fato[]): { ok: true; resposta: Resposta } | { ok: false; motivo: string } {
  const porId = new Map(fatos.map((f) => [f.id, f]));
  if (!Array.isArray(r?.trechos) || !r.trechos.length || r.trechos.length > 8) return { ok: false, motivo: "trechos ausentes ou em excesso" };
  // Categorias da espécie por nível, segundo os fatos de avaliação.
  const codigosDoNivel = (nivel: NivelAvaliacao) => new Set(fatos.filter((f) => f.nivel === nivel && f.tema.startsWith("avaliação")).flatMap((f) => f.texto.match(CODIGOS) ?? []));
  const codigosDaEspecie = new Set([...codigosDoNivel("Global"), ...codigosDoNivel("Nacional"), ...codigosDoNivel("Mato Grosso")]);
  // "Não ameaçada" só tem base com LC ou NT (avaliada e fora das categorias de ameaça) nos fatos de avaliação.
  const temAvaliacaoNaoAmeacada = codigosDaEspecie.has("LC") || codigosDaEspecie.has("NT");

  // Ids de fatos escritos no texto ("[F5]") saem antes da verificação: as citações vêm do campo `fatos`.
  const trechos = r.trechos.map((t) => ({ ...t, texto: typeof t?.texto === "string" ? t.texto.replace(/\s*\[F\d+(?:\s*,\s*F\d+)*\]/g, "") : t?.texto }));
  for (const [i, t] of trechos.entries()) {
    const onde = `trecho ${i + 1}`;
    if (typeof t.texto !== "string" || !t.texto.trim() || t.texto.length > 1500) return { ok: false, motivo: `${onde}: texto vazio ou longo demais` };
    if (!Array.isArray(t.fatos) || !t.fatos.length) return { ok: false, motivo: `${onde}: sem fato citado` };
    const citados = t.fatos.map((id) => porId.get(id));
    if (citados.some((f) => !f)) return { ok: false, motivo: `${onde}: cita fato inexistente (${t.fatos.join(", ")})` };
    if (t.nivel && !["Global", "Nacional", "Mato Grosso"].includes(t.nivel)) return { ok: false, motivo: `${onde}: nível inválido` };
    // Base de conferência: o texto dos fatos citados, com a fonte e a licença que vão junto no envio.
    const base = citados.map((f) => `${f!.texto} ${f!.fonte.titulo} ${f!.fonte.licenca ?? ""}`).join(" ");
    if (/https?:\/\/|www\./i.test(t.texto)) return { ok: false, motivo: `${onde}: endereço no texto` };
    if (RISCO_LOCAL.test(t.texto)) return { ok: false, motivo: `${onde}: risco em Mato Grosso afirmado sem avaliação estadual` };

    const codigosCitados: string[] = base.match(CODIGOS) ?? [];
    for (const c of t.texto.match(CODIGOS) ?? []) if (!codigosCitados.includes(c)) return { ok: false, motivo: `${onde}: categoria ${c} fora dos fatos citados` };
    if (t.nivel) {
      for (const c of t.texto.match(CODIGOS) ?? []) {
        if (!codigosDoNivel(t.nivel).has(c) && !citados.some((f) => f!.tema === "significado das categorias")) return { ok: false, motivo: `${onde}: categoria ${c} não pertence ao nível ${t.nivel}` };
      }
    }
    for (const frase of frases(t.texto)) {
      const alheias = (frase.match(CODIGOS) ?? []).filter((c) => !codigosDaEspecie.has(c));
      if (alheias.length && ATRIBUICAO_ESPECIE.test(frase)) return { ok: false, motivo: `${onde}: atribui à espécie categoria que ela não tem (${alheias.join(", ")})` };
      if (ATRIBUICAO_AMEACA.test(frase)) return { ok: false, motivo: `${onde}: atribui ameaça à espécie sem fonte de ameaças` };
      if (RISCO_BAIXO.test(frase.replace(RESSALVA, ""))) {
        if (SEM_CONCLUSAO.test(frase)) return { ok: false, motivo: `${onde}: trata NE ou DD como risco baixo ou ausência de ameaça` };
        if (!temAvaliacaoNaoAmeacada) return { ok: false, motivo: `${onde}: afirma risco baixo ou ausência de ameaça sem avaliação LC ou NT nos fatos` };
      }
    }

    const baseNormal = normalizar(base);
    for (const n of t.texto.match(NUMEROS) ?? []) if (!baseNormal.includes(normalizar(n))) return { ok: false, motivo: `${onde}: número ${n} fora dos fatos citados` };
    const textoMin = t.texto.toLowerCase();
    for (const termo of TERMOS_AMEACA) if (textoMin.includes(termo) && !base.toLowerCase().includes(termo)) return { ok: false, motivo: `${onde}: termo de ameaça "${termo}" fora dos fatos citados` };
  }
  const limites = Array.isArray(r.limites) ? r.limites.filter((l) => typeof l === "string" && l.trim()).slice(0, 6) : [];
  for (const l of limites) {
    if (/https?:\/\//i.test(l) || (l.match(NUMEROS) ?? []).some((n) => !normalizar(fatos.map((f) => f.texto).join(" ")).includes(normalizar(n)))) return { ok: false, motivo: "limite com número ou endereço fora dos fatos" };
  }

  const usados = [...new Set(trechos.flatMap((t) => t.fatos))];
  const referencias = usados.map((id) => porId.get(id)!).map((f) => ({ id: f.id, titulo: f.fonte.titulo, url: f.fonte.url, licenca: f.fonte.licenca, natureza: f.fonte.natureza }));
  return {
    ok: true,
    resposta: {
      trechos: trechos.map((t) => ({ ...(t.nivel ? { nivel: t.nivel } : {}), texto: t.texto.trim(), fatos: t.fatos })),
      fontes: [...new Set(referencias.map((x) => x.titulo))],
      limites: limites.length ? limites : ["Resposta gerada a partir dos dados publicados no Bem-te-vi; confira as referências."],
      referencias,
    },
  };
}
