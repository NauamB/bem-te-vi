// Provedor por regras do Assistente Bem-te-vi: cada resposta é montada com o ContextoEspecie (dados publicados pela
// API) e com o registro das fontes de conservação carregadas. Sem modelo de linguagem e sem consulta externa.
import { sensivelPelaGlobal, situacaoConservacao } from "./conservacao.ts";
import { avisoSemConclusao, CATEGORIAS_AMEACADAS, CATEGORIAS_SEM_CONCLUSAO, CONSERVACAO, nomeDaCategoria, SIGNIFICADO_CATEGORIA } from "./fontes-de-conservacao.ts";
import { classificarPergunta } from "./classificar.ts";
import { ASSOCIACAO_POR_NOME, nomeDaFonte, RANKS, TEXTO_ASSOCIACAO_POR_NOME } from "./taxonomia.ts";
import { type ContextoEspecie, type IdPergunta, PERGUNTAS, type ProvedorAssistente, type Resposta } from "./tipos.ts";

const numero = new Intl.NumberFormat("pt-BR");
const dataBr = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");
// Fecha a frase com ponto, sem duplicar o de uma abreviatura (autoria "Cambess.").
const frase = (texto: string) => (texto.endsWith(".") ? texto : `${texto}.`);

// Distribuição DECLARADA pelo catálogo (Etapa 3): sempre separada dos registros, nunca contada como ocorrência.
const NOME_UF: Record<string, string> = { "BR-MT": "Mato Grosso" };
const rotuloDeclarada = (x: NonNullable<ContextoEspecie["declarada"]>[number]) => `${x.fonte}${x.versao ? `, ${x.versao}` : ""}`;
function declaradaEmTrechos(d: ContextoEspecie) {
  if (d.declarada?.length) {
    const partes = d.declarada.map((x) => `o ${x.fonte}${x.versao ? ` (${x.versao})` : ""} declara a espécie em ${x.ufs.map((u) => NOME_UF[u] ?? u).join(", ")}`);
    return [{ texto: `Distribuição declarada: ${partes.join("; ")}. É declaração do catálogo, não registro de ocorrência: não entra nas contagens nem no mapa.` }];
  }
  if (d.declarada && d.grupo === "fauna") {
    return [{ texto: "Distribuição declarada: o Catálogo Taxonômico da Fauna do Brasil carregado não declara a espécie em Mato Grosso (ou ela não tem correspondência nele). Isso não indica ausência." }];
  }
  return [];
}

// Motivo da divulgação geográfica limitada. A categoria global (IUCN) não é publicada: só o escopo.
function motivoDaProtecao(d: ContextoEspecie) {
  if (!d.protecao?.length) return "";
  const motivos = d.protecao.map((x) => {
    if (x.escopo !== "nacional") return "avaliação global com categoria de ameaça (a categoria da IUCN não é publicada pelo Bem-te-vi)";
    // A lista pode avaliar só uma subespécie ou variedade: isso é dito, para não atribuir a categoria à espécie inteira.
    const linhas = d.conservacao.nacional.filter((n) => n.categoria === x.categoria);
    const infra = linhas.length > 0 && linhas.every((n) => n.metodo_associacao === "nome_exato_infraespecifico");
    const quem = infra ? ` para o táxon infraespecífico ${[...new Set(linhas.map((n) => n.taxon_avaliado))].join(", ")} (a espécie inteira não é avaliada; restrição preventiva da localização)` : "";
    return `${x.categoria ?? "categoria de ameaça"}${quem} na lista nacional oficial${x.ato ? ` (${x.ato})` : ""}`;
  });
  return ` Motivo: ${motivos.join("; ")}. Regra de divulgação v1: CR, EN ou VU na avaliação global ou nacional.`;
}

export function presencaEmMatoGrosso(d: ContextoEspecie): string {
  if (!d.ocorrencias) return "Não há registro público desta espécie nos conjuntos de dados aprovados. Ausência de registro não significa ausência da espécie no estado.";
  const base = `Há ${numero.format(d.ocorrencias)} ${d.ocorrencias === 1 ? "registro público" : "registros públicos"} em ${numero.format(d.municipios)} ${d.municipios === 1 ? "município" : "municípios"}.`;
  if (!d.porMunicipio?.length) return base;
  const principais = [...d.porMunicipio].sort((a, b) => b.registros - a.registros).slice(0, 3).filter((m) => m.nome);
  if (!principais.length) return base;
  if (d.porMunicipio.length === 1) return `${base} O município é ${principais[0].nome}.`;
  return `${base} Os municípios com mais registros são ${principais.map((m) => `${m.nome} (${numero.format(m.registros)})`).join(", ")}.`;
}

// Temas que a referência taxonômica cobre: a resposta indica também o registro do táxon na própria referência, quando
// documentado, para o visitante complementar fora do Bem-te-vi (o Assistente não lê essa página).
const TEMAS_DA_REFERENCIA = new Set<IdPergunta>(["identificacao", "nomes", "caracteristicas", "fontes"]);

export function responderPorRegras(id: IdPergunta, d: ContextoEspecie): Resposta {
  const r = montarResposta(id, d);
  return TEMAS_DA_REFERENCIA.has(id) && d.referencia.registro ? { ...r, consultar: [d.referencia.registro] } : r;
}

function montarResposta(id: IdPergunta, d: ContextoEspecie): Resposta {
  const soMunicipio = d.porMunicipio?.reduce((s, m) => s + m.registros_so_por_municipio, 0) ?? 0;
  const fonteRegistros = "Registros de ocorrência do GBIF, conjuntos aprovados (ver Fontes do perfil)";
  const fonteReferencia = `${d.referencia.nome ?? "Referência taxonômica"}${d.referencia.versao ? `, versão ${d.referencia.versao}` : ""}`;
  const situacao = situacaoConservacao(sensivelPelaGlobal(d.sensivel, d.protecao), d.conservacao);
  const fontesNacionais = [...new Set(d.conservacao.nacional.map((n) => `${CONSERVACAO.nacional.fonte}: ${n.ato_normativo}`))];
  const fonteGlobal = d.conservacao.global.length ? [CONSERVACAO.global.fonte] : [];
  // Ameaça nacional DA ESPÉCIE: avaliação de subespécie ou variedade não conta (decisão de 07/12/2026); é dita à parte.
  const ameacadaNacional = d.conservacao.nacional.some((n) => n.ameacada && n.metodo_associacao !== "nome_exato_infraespecifico");
  const infraAmeacados = d.conservacao.nacional.filter((n) => n.ameacada && n.metodo_associacao === "nome_exato_infraespecifico");
  const ameacadaGlobal = d.conservacao.global.some((g) => g.ameacada);
  // Global sem categoria, só NE ou com DD: nada a concluir sobre o risco (nunca "não ameaçada").
  const semConclusaoGlobal = !d.conservacao.fontes_carregadas.global
    ? "a categoria global da IUCN não é publicada pelo Bem-te-vi (autorização de redistribuição pendente)"
    : !d.conservacao.global.length
    ? "os registros publicados não trazem categoria da Lista Vermelha da IUCN"
    : d.conservacao.global.some((g) => CATEGORIAS_SEM_CONCLUSAO.has(g.categoria))
      ? d.conservacao.global.filter((g) => CATEGORIAS_SEM_CONCLUSAO.has(g.categoria)).map((g) => (g.categoria === "NE" ? "NE significa Não Avaliada" : "DD significa Dados Insuficientes")).join(" e ")
      : null;
  const avisoGlobal = avisoSemConclusao(d.conservacao.global.map((g) => g.categoria));
  switch (id) {
    case "conservacao":
      return {
        trechos: situacao.map((s) => ({ nivel: s.nivel, texto: s.texto })),
        fontes: [...fonteGlobal, ...fontesNacionais],
        limites: [
          "Avaliações global, nacional e estadual são feitas por instituições e com dados diferentes, e podem discordar; nenhuma substitui a outra.",
          "Ter uma categoria não significa estar ameaçada: só CR, EN e VU (e CR (PE)) são categorias de ameaça.",
          ...(avisoGlobal ? [avisoGlobal] : []),
          CONSERVACAO.nacional.limiteAssociacao,
        ],
      };
    case "significado": {
      const codigos = [...new Set([...d.conservacao.global, ...d.conservacao.nacional].map((c) => c.categoria))];
      return {
        trechos: codigos.length
          ? codigos.map((c) => ({ texto: `${c}${nomeDaCategoria(c) ? ` (${nomeDaCategoria(c)})` : ""}: ${SIGNIFICADO_CATEGORIA[c] ?? "significado não registrado"}.${CATEGORIAS_AMEACADAS.has(c) ? " É uma categoria de ameaça." : ""}` }))
          : [{ texto: "Nenhuma categoria está publicada para esta espécie no Bem-te-vi, então não há significado a explicar." }],
        fontes: codigos.length ? ["Categorias e Critérios da Lista Vermelha da IUCN", ...(d.conservacao.nacional.some((n) => n.categoria === "CR (PE)") ? ["Dicionário de dados das listas do MMA (CR (PE))"] : [])] : [],
        limites: ["A categoria resume o risco de extinção avaliado; não descreve as causas nem a situação em cada região."],
      };
    }
    case "datas":
      return {
        trechos: [
          {
            nivel: "Global",
            texto: d.conservacao.global.length
              ? `O registro do GBIF não informa o ano nem o identificador da avaliação da IUCN. A checklist da IUCN no GBIF estava na versão 2026-1 na consulta de ${CONSERVACAO.verificadoEm}, mas o download não registra qual versão foi usada em cada registro.`
              : d.conservacao.fontes_carregadas.global ? "Não há categoria global publicada para esta espécie." : CONSERVACAO.global.naoPublicada,
          },
          {
            nivel: "Nacional",
            texto: d.conservacao.nacional.length
              ? d.conservacao.nacional.map((n) => `${n.taxon_avaliado}: ${n.ato_normativo}, publicada no Diário Oficial da União em ${dataBr(n.ato_publicado_em)}, pelo Ministério do Meio Ambiente e Mudança do Clima.`).join(" ")
              : d.conservacao.fontes_carregadas.nacional ? CONSERVACAO.nacional.naoConsta : CONSERVACAO.nacional.naoCarregada,
          },
          { nivel: "Mato Grosso", texto: CONSERVACAO.estadual },
        ],
        fontes: [...fonteGlobal, ...fontesNacionais],
        limites: ["A data da portaria é a da publicação oficial da lista, não a da reunião em que a espécie foi avaliada."],
      };
    case "risco-local":
      return {
        trechos: [
          { nivel: "Mato Grosso", texto: `Não há como responder com as fontes carregadas. ${CONSERVACAO.estadual} Sem uma avaliação estadual ou regional, o Bem-te-vi não atribui risco à espécie em Mato Grosso.` },
          ameacadaGlobal
            ? { nivel: "Global", texto: "A espécie tem categoria de ameaça na avaliação global da IUCN. Uma categoria global descreve o risco em toda a distribuição da espécie; ela não diz, sozinha, qual é o risco em Mato Grosso, que pode ser maior ou menor." }
            : semConclusaoGlobal
              ? { nivel: "Global", texto: `A avaliação global não permite concluir sobre o risco: ${semConclusaoGlobal}. Isso não indica risco baixo nem ausência de ameaça, nem no mundo nem em Mato Grosso.` }
              : { nivel: "Global", texto: "A categoria global publicada não é de ameaça. Ela descreve a espécie em toda a sua distribuição e não permite concluir nada sobre o risco em Mato Grosso." },
          ameacadaNacional
            ? { nivel: "Nacional", texto: "A lista nacional oficial reconhece a espécie como ameaçada no Brasil. Isso também não diz qual é o risco especificamente em Mato Grosso." }
            : infraAmeacados.length
              ? { nivel: "Nacional", texto: `A lista nacional avalia como ameaçado só o táxon infraespecífico ${infraAmeacados.map((n) => `${n.taxon_avaliado} (${n.categoria})`).join(", ")}; a espécie inteira não é avaliada e não é apresentada como ameaçada. A localização dos registros dela é restringida ao município por precaução.` }
              : d.conservacao.fontes_carregadas.nacional
              ? { nivel: "Nacional", texto: "A espécie não consta como ameaçada na lista nacional; isso não é uma avaliação de risco em Mato Grosso." }
              : { nivel: "Nacional", texto: `${CONSERVACAO.nacional.naoCarregada} Sem ela, nada se conclui sobre o risco no Brasil nem em Mato Grosso.` },
          { texto: `O que existe para o estado são registros: ${presencaEmMatoGrosso(d)} Quantidade de registros reflete o esforço de coleta e observação publicado, não o tamanho da população.` },
        ],
        fontes: [...fonteGlobal, ...fontesNacionais, fonteRegistros],
        limites: ["Risco local exige avaliação estadual ou regional documentada, que não existe nas fontes localizadas."],
      };
    case "ameacas":
      return {
        trechos: [
          { texto: CONSERVACAO.ameacas },
          ...(ameacadaGlobal || ameacadaNacional
            ? [{ texto: "A categoria de ameaça indica risco de extinção, mas não diz quais são as ameaças nem como elas atuam em Mato Grosso. As ameaças de um bioma também não são atribuídas automaticamente a cada espécie." }]
            : []),
        ],
        fontes: [],
        limites: ["Sem fonte de ameaças integrada, nenhuma ameaça é inferida a partir das categorias, dos registros ou do território."],
      };
    case "mato-grosso":
      return {
        trechos: [
          { nivel: "Mato Grosso", texto: `Registros de ocorrência: ${presencaEmMatoGrosso(d)}` },
          ...declaradaEmTrechos(d),
          ...(d.dominios.length
            ? [{ texto: `A ${d.referencia.nome ?? "referência taxonômica"} declara a espécie nos domínios fitogeográficos: ${d.dominios.join(", ")}. É a distribuição declarada para o Brasil, não uma contagem de registros em Mato Grosso.` }]
            : []),
        ],
        fontes: [fonteRegistros, ...(d.dominios.length ? [fonteReferencia] : []), ...(d.declarada ?? []).map(rotuloDeclarada), "Malha Municipal Digital do IBGE"],
        limites: [
          "Só entram registros de conjuntos de dados aprovados; registros com nome não conciliado com a referência não são contados aqui.",
          "Os biomas oficiais do IBGE não são usados no mapa: os termos de uso da edição 2025 não foram localizados.",
        ],
      };
    case "protecao":
      return {
        trechos: [
          { texto: "Coordenadas exatas nunca são publicadas. Cada registro aparece numa célula de 0,1° (cerca de 11 km) e no município." },
          d.sensivel
            ? { texto: `Como a espécie está marcada como sensível, todos os seus registros aparecem só pelo município, sem célula, sem data exata e sem link para o registro de origem. Isso reduz o risco de a localização ajudar a coleta ou a caça.${motivoDaProtecao(d)}` }
            : soMunicipio > 0
              ? { texto: `${numero.format(soMunicipio)} ${soMunicipio === 1 ? "registro aparece" : "registros aparecem"} só pelo município: a fonte generalizou ou reteve a localização, ou o próprio registro informa categoria ameaçada.` }
              : { texto: "Nenhum registro desta espécie precisou de proteção adicional: todos aparecem em células de 0,1°." },
        ],
        fontes: [fonteRegistros],
        limites: ["A proteção é conservadora: na dúvida, a localização é mostrada de forma mais geral."],
      };
    case "fontes":
      return {
        trechos: [
          { texto: `Nomes, classificação, formas de vida, hábitats e distribuição declarada: ${fonteReferencia}${d.referencia.termos ? ` (${d.referencia.termos})` : ""}.` },
          { texto: "Registros de ocorrência: downloads do GBIF com DOI, só de conjuntos de dados aprovados na conferência de licença. Municípios: Malha Municipal Digital do IBGE." },
          { texto: `Conservação global: ${CONSERVACAO.global.fonte} (${CONSERVACAO.global.versao}). Nacional: ${CONSERVACAO.nacional.fonte}, portarias de 2026, portal de dados abertos do MMA (licença Creative Commons Atribuição).` },
          { texto: "As respostas deste Assistente são montadas a partir desses dados, sem modelo de linguagem e sem consulta a outras fontes." },
        ],
        fontes: [fonteReferencia, "GBIF", "IBGE", "MMA", "/api/v1/fontes"],
        limites: [`Situação das fontes de conservação conferida em ${CONSERVACAO.verificadoEm}.`],
      };
    case "identificacao": {
      const t = d.taxonomia;
      if (!t) return semTaxonomia("A classificação");
      // Classificação vigente do CTFB (correspondência exata ou espécie da própria referência), quando houver.
      const vigenteCtfb = Boolean(d.vigente && !d.vigente.provisoria && d.vigente.referencia === "ctfb");
      const rotuloVigente = d.vigente ? `${d.vigente.referenciaNome}${d.vigente.versao ? `, versão ${d.vigente.versao}` : ""}` : fonteReferencia;
      const ranks = RANKS.map(([r, rotulo]) => `${rotulo}: ${t.classificacao[r] ?? "não informado"}`).join("; ");
      return {
        trechos: [
          { texto: frase(`Nome científico aceito: ${d.nome}${t.autoria ? ` ${t.autoria}` : " (autoria não informada pela referência)"}`) },
          { texto: `Classificação segundo ${vigenteCtfb ? `o ${rotuloVigente}` : `a ${fonteReferencia}`}: ${ranks}.` },
          {
            texto: t.sinonimos.length
              ? frase(`Sinônimos registrados na referência (${numero.format(t.sinonimos.length)}): ${t.sinonimos.slice(0, 10).join(", ")}${t.sinonimos.length > 10 ? ` e mais ${numero.format(t.sinonimos.length - 10)}` : ""}`)
              : "Nenhum sinônimo registrado na referência.",
          },
        ],
        fontes: [vigenteCtfb ? rotuloVigente : fonteReferencia],
        limites: [
          "A classificação é a da referência taxonômica usada pelo Bem-te-vi; outras referências podem classificar a espécie de outro modo.",
          ...(d.vigente?.provisoria || (d.vigente === undefined && d.grupo === "fauna")
            ? ["Classificação provisória: a referência desta espécie é a classificação atribuída pelo GBIF às ocorrências, usada como referência provisória (sem correspondência exata no Catálogo Taxonômico da Fauna do Brasil)."]
            : []),
          ...(vigenteCtfb && d.vigente?.familiaAnterior ? [`A classificação anterior (GBIF) indicava a família ${d.vigente.familiaAnterior}.`] : []),
        ],
      };
    }
    case "nomes": {
      const t = d.taxonomia;
      if (!t) return semTaxonomia("Os nomes populares");
      const fontes = [...new Set(t.nomesPopulares.map((n) => nomeDaFonte(n.fonte)))];
      const porNome = t.nomesPopulares.some((n) => n.associacao === ASSOCIACAO_POR_NOME);
      return {
        trechos: t.nomesPopulares.length
          ? [
              {
                texto: `Nomes populares registrados (${numero.format(t.nomesPopulares.length)}): ${t.nomesPopulares
                  .slice(0, 15)
                  .map((n) => `${n.nome}${n.idioma ? ` (${n.idioma}${n.regiao ? `, ${n.regiao}` : ""})` : ""}`)
                  .join("; ")}${t.nomesPopulares.length > 15 ? `; e mais ${numero.format(t.nomesPopulares.length - 15)}` : ""}.`,
              },
              ...(porNome ? [{ texto: TEXTO_ASSOCIACAO_POR_NOME }] : []),
            ]
          : [{ texto: "Nenhum nome popular está registrado para esta espécie nas fontes carregadas. Isso não significa que ela não tenha nome popular." }],
        fontes,
        limites: ["Nomes populares variam por região e podem ser compartilhados por várias espécies; aparecem como registrados na fonte, sem correção."],
      };
    }
    case "caracteristicas": {
      const t = d.taxonomia;
      if (!t) return semTaxonomia("As características");
      const lista = (v: string[], vazio: string) => (v.length ? v.join(", ") : vazio);
      return {
        trechos: [
          t.perfil
            ? {
                texto: `Segundo a ${fonteReferencia}: formas de vida: ${lista(t.perfil.formas_de_vida, "não informadas")}; hábitats: ${lista(t.perfil.habitats, "não informados")}; vegetação: ${lista(t.perfil.vegetacao, "não informada")}.`,
              }
            : {
                texto: `A ${fonteReferencia} não traz forma de vida, hábitat nem vegetação para esta espécie, e o Bem-te-vi não tem essa informação de outra fonte.${d.grupo === "fauna" ? " Para a fauna, nenhuma fonte de características foi carregada." : ""}`,
              },
          ...(d.dominios.length ? [{ texto: `Domínios fitogeográficos declarados pela referência: ${d.dominios.join(", ")}. É a distribuição declarada para o Brasil, não uma contagem de registros.` }] : []),
          { nivel: "Mato Grosso" as const, texto: presencaEmMatoGrosso(d) },
        ],
        fontes: [fonteReferencia, ...(d.ocorrencias ? [fonteRegistros] : [])],
        limites: ["Formas de vida, hábitats e domínios são os declarados pela referência para a espécie no Brasil, não observações em Mato Grosso."],
      };
    }
  }
}

// Pergunta sobre um dado que não veio no contexto da conversa: diz isso, sem deduzir.
const semTaxonomia = (oQue: string): Resposta => ({
  trechos: [{ texto: `${oQue} desta espécie não está disponível nesta conversa. Consulte a ficha taxonômica da espécie.` }],
  fontes: [],
  limites: ["O Assistente só usa os dados publicados que recebeu com a espécie."],
});

// Texto livre → tema fixo. Quando a pergunta não é reconhecida, a resposta diz isso antes da situação de conservação.
export function conversarPorRegras(pergunta: string, contexto: ContextoEspecie): Resposta {
  const { id, reconhecida } = classificarPergunta(pergunta);
  const r = responderPorRegras(id, contexto);
  const tema = PERGUNTAS.find((p) => p.id === id)!.texto;
  return {
    ...r,
    trechos: [
      {
        texto: reconhecida
          ? `Respondendo pelo tema mais próximo entre as perguntas fixas: "${tema}"`
          : `O modo por regras só responde a temas fixos e não reconheceu a pergunta. Abaixo, o tema "${tema}"; escolha uma das perguntas sugeridas para outros temas.`,
      },
      ...r.trechos,
    ],
  };
}

export const provedorPorRegras: ProvedorAssistente = {
  id: "regras",
  descricao: "sem IA generativa · só dados publicados",
  responder: async (pergunta, contexto) => responderPorRegras(pergunta, contexto),
  conversar: async ({ pergunta, contexto }) => conversarPorRegras(pergunta, contexto),
};
