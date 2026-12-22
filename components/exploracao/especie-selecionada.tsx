"use client";

// Espécie escolhida na exploração (página única): ficha taxonômica (no painel, ao lado do mapa) e Assistente Bem-te-vi
// (logo abaixo do mapa), com o perfil publicado pela API. Classificação, nomes populares, distribuição e conservação
// ficam em blocos separados, cada um com a sua fonte; o que a fonte não traz aparece como "não informado".
import Link from "next/link";
import { useEffect, useState } from "react";
import { Assistente } from "@/components/especies/assistente";
import { AvisoNomeAnterior, AvisoProvisoria, AvisoSubstituicao, MotivoProtecao, TextoDistribuicaoDeclarada } from "@/components/especies/situacao-taxonomica";
import type { Perfil } from "@/components/especies/perfil-especie";
import { sensivelPelaGlobal, situacaoConservacao } from "@/lib/assistente/conservacao";
import { contextoDoPerfil } from "@/lib/assistente/fatos";
import { CONSERVACAO } from "@/lib/assistente/fontes-de-conservacao";
import { ASSOCIACAO_POR_NOME, nomeDaFonte, RANKS, registroDoTaxon, TEXTO_ASSOCIACAO_POR_NOME, valorTaxonomico } from "@/lib/assistente/taxonomia";
import { formatoNumero, MENSAGEM_INDISPONIVEL, obterApi, type Resultado } from "@/lib/cliente/api-publica";
import { autoriaQueFalta } from "@/lib/conteudo/autoria";
import { COBERTURA_FAUNA, ehFauna, textoSemRegistros } from "@/lib/conteudo/mensagens-registros";
import { type NaturezaInformacao, naturezasInformacao } from "@/types/informacao";

type Municipios = { municipios: { codigo: string; nome: string | null; registros: number; registros_so_por_municipio: number }[] };

const ROTULO = "font-mono text-[0.68rem] font-medium uppercase tracking-[0.14em] text-tinta-500";
const IDIOMA: Record<string, string> = { pt: "português", en: "inglês", es: "espanhol", fr: "francês", nl: "holandês", cbs: "kaxinawá" };
const NOMES_NA_FICHA = 6;
const SINONIMOS_NA_FICHA = 5;

function Bloco({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <div className="border-t border-linha pt-3">
      <h4 className={ROTULO}>{titulo}</h4>
      <div className="mt-1.5 text-sm leading-relaxed text-tinta-800">{children}</div>
    </div>
  );
}

const naoInformado = <span className="text-tinta-500">não informado</span>;

// Procedência de um bloco da ficha: de onde vem e de que natureza é (types/informacao.ts), sem misturar naturezas.
const rotuloNatureza = (n: NaturezaInformacao) => naturezasInformacao.find((x) => x.natureza === n)!.rotulo.toLowerCase();
function Procedencia({ fonte, natureza }: { fonte: React.ReactNode; natureza: React.ReactNode }) {
  return (
    <p className="mt-1.5 text-xs leading-relaxed text-tinta-600">
      <span className="font-semibold">Fonte:</span> {fonte} <span className="font-semibold">Natureza:</span> {natureza}
    </p>
  );
}

export function FichaTaxonomica({ resultado, perfilHref }: { resultado: Resultado<Perfil> | null; perfilHref: string }) {
  if (!resultado) {
    return (
      <p role="status" className="text-sm text-tinta-600">
        Carregando a ficha taxonômica…
      </p>
    );
  }
  if (resultado.tipo !== "ok") {
    return (
      <p className="rounded-xl border border-laranja-300 bg-laranja-50 px-3 py-2 text-sm text-tinta-800">
        Ficha taxonômica indisponível. {resultado.tipo === "indisponivel" ? MENSAGEM_INDISPONIVEL : "mensagem" in resultado ? resultado.mensagem : ""}
      </p>
    );
  }
  const { especie, referencia } = resultado.resposta.dados;
  // Classificação vigente (CTFB quando há correspondência exata; senão a referência da espécie). Numa API sem a
  // migração 20261207120000, vale a referência da espécie, como antes.
  const vigente = especie.classificacao_vigente ?? null;
  const pelaCorrespondencia = vigente !== null && vigente.referencia !== referencia.codigo;
  const nomeAceito = vigente?.nome ?? especie.nome;
  const aceito = especie.nomes_cientificos.find((n) => n.status === "aceito");
  const autoria = pelaCorrespondencia ? vigente?.autoria : (aceito?.autoria ?? vigente?.autoria ?? null);
  const classificacao = vigente?.classificacao ?? especie.classificacao;
  const sinonimos = especie.nomes_cientificos.filter((n) => n.status === "sinonimo");
  const populares = [...especie.nomes_populares].sort((a, b) => Number(b.idioma_iso === "pt") - Number(a.idioma_iso === "pt"));
  const fontesNomes = [...new Set(especie.nomes_populares.map((n) => `${nomeDaFonte(n.proveniencia.fonte)}${n.proveniencia.versao ? ` ${n.proveniencia.versao}` : ""}${n.proveniencia.licenca ? ` (${n.proveniencia.licenca})` : ""}`))];
  const porNome = especie.nomes_populares.some((n) => n.proveniencia.metodo_associacao === ASSOCIACAO_POR_NOME);
  const dominios = [...new Set(especie.distribuicao.flatMap((d) => d.dominios))];
  const provisoria = vigente ? vigente.provisoria : referencia.codigo === "gbif-taxonomia";
  const conservacao = especie.conservacao ?? { fontes_carregadas: { global: false, nacional: false, estadual: false, ameacas: false }, global: [], nacional: [] };
  const enderecoReferencia = referencia.url ?? (referencia.doi ? `https://doi.org/${referencia.doi}` : null);
  const taxonId = vigente?.taxon_id ?? especie.taxon_id;
  const codigoReferencia = vigente?.referencia ?? referencia.codigo;
  const registro = registroDoTaxon(codigoReferencia, taxonId);
  const nomeReferencia = `${referencia.nome ?? referencia.codigo}${referencia.versao ? `, versão ${referencia.versao}` : ""}`;
  const tratados = especie.nomes_populares.some((n) => n.natureza === "tratado");
  const declarada = especie.distribuicao_declarada;
  const protecao = especie.protecao ?? [];
  const fontesConservacao = [
    ...(conservacao.fontes_carregadas.nacional ? [`${CONSERVACAO.nacional.fonte}, portarias de 2026`] : []),
    ...(conservacao.fontes_carregadas.global ? [CONSERVACAO.global.fonte] : []),
  ];

  return (
    <section aria-labelledby="ficha-titulo" className="space-y-3 rounded-xl border border-linha bg-white p-3">
      <h3 id="ficha-titulo" className="font-display text-base font-bold text-verde-950">
        Ficha taxonômica
      </h3>
      {especie.substituicao && <AvisoSubstituicao substituicao={especie.substituicao} nome={especie.nome} href={`/?especie=${especie.substituicao.substituta_id}#exploracao`} />}
      {provisoria && <AvisoProvisoria />}
      {especie.nomes_anteriores && <AvisoNomeAnterior anteriores={especie.nomes_anteriores} atual={nomeAceito} />}

      <Bloco titulo="Classificação">
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5">
          <dt className="text-tinta-600">Nome aceito</dt>
          <dd className="min-w-0">
            <i className="font-semibold text-verde-950">{nomeAceito}</i> {autoria ?? <span className="text-tinta-500">(autoria não informada)</span>}
          </dd>
          {RANKS.map(([r, rotulo]) => {
            const v = valorTaxonomico(classificacao[r]);
            return (
              <div key={r} className="contents">
                <dt className="text-tinta-600">{rotulo}</dt>
                <dd className="min-w-0">{v ? r === "genero" ? <i>{v}</i> : v : naoInformado}</dd>
              </div>
            );
          })}
          <dt className="text-tinta-600">Espécie</dt>
          <dd className="min-w-0">
            <i>{nomeAceito}</i>
          </dd>
          <dt className="text-tinta-600">Identificador</dt>
          <dd className="min-w-0 break-words font-mono text-xs">
            {taxonId ? `${taxonId} (${codigoReferencia})` : naoInformado}
            {registro && (
              <a href={registro.url} rel="noopener" target="_blank" className="flex min-h-11 items-center font-sans text-sm font-semibold text-verde-800 underline underline-offset-2">
                {registro.titulo}
              </a>
            )}
          </dd>
        </dl>
        {pelaCorrespondencia && vigente.familia_na_referencia_anterior && (
          <p className="mt-2 rounded-lg bg-agua-50 px-2 py-1 text-xs text-tinta-800">
            Família segundo o {vigente.referencia_nome}: <strong className="font-semibold">{vigente.classificacao.familia}</strong> (antes:{" "}
            {vigente.familia_na_referencia_anterior}, classificação do GBIF).
          </p>
        )}
        <p className="mt-2">
          <span className="text-tinta-600">Sinônimos e nomes científicos alternativos: </span>
          {sinonimos.length ? (
            <>
              {sinonimos.slice(0, SINONIMOS_NA_FICHA).map((s, i) => (
                <span key={s.nome}>
                  {i > 0 && "; "}
                  <i>{s.nome}</i>
                  {autoriaQueFalta(s.nome, s.autoria) && <span className="text-tinta-600"> {autoriaQueFalta(s.nome, s.autoria)}</span>}
                </span>
              ))}
              {sinonimos.length > SINONIMOS_NA_FICHA && ` e mais ${formatoNumero.format(sinonimos.length - SINONIMOS_NA_FICHA)} (lista completa no perfil)`}
            </>
          ) : (
            "nenhum na referência"
          )}
        </p>
        <Procedencia
          fonte={
            pelaCorrespondencia ? (
              <>
                {vigente.referencia_nome}
                {vigente.referencia_versao ? `, versão ${vigente.referencia_versao}` : ""} (correspondência exata pelo nome científico); sinônimos e
                identificação original: {nomeReferencia}.
              </>
            ) : (
              <>
                {nomeReferencia}
                {referencia.termos_de_uso ? ` · ${referencia.termos_de_uso.split(". ")[0]}` : " · termos de uso não registrados no Bem-te-vi"}
                {enderecoReferencia && (
                  <>
                    {" · "}
                    <a href={enderecoReferencia} rel="noopener" target="_blank" className="inline-flex min-h-11 items-center font-semibold text-verde-800 underline underline-offset-2">
                      ver fonte
                    </a>
                  </>
                )}
                .
              </>
            )
          }
          natureza={`nomes científicos como recebidos da referência (${rotuloNatureza("original")}); classificação padronizada pelo Bem-te-vi, sem completar campos vazios (${rotuloNatureza("normalizado")})${pelaCorrespondencia ? `; correspondência com o catálogo (${rotuloNatureza("derivado")})` : ""}.`}
        />
      </Bloco>

      <Bloco titulo="Nomes populares">
        {populares.length ? (
          <>
            <ul className="flex flex-wrap gap-1.5">
              {populares.slice(0, NOMES_NA_FICHA).map((n) => (
                <li key={n.nome} className="rounded-full bg-verde-50 px-2.5 py-0.5 text-verde-900">
                  {n.nome}
                  {n.natureza === "tratado" && <span className="text-laranja-600" title="Nome tratado"> *</span>}
                  <span className="sr-only"> ({n.idioma_iso ? (IDIOMA[n.idioma_iso] ?? n.idioma) : (n.idioma ?? "idioma não informado")})</span>
                </li>
              ))}
              {populares.length > NOMES_NA_FICHA && <li className="py-0.5 text-tinta-500">e mais {formatoNumero.format(populares.length - NOMES_NA_FICHA)}</li>}
            </ul>
            <Procedencia
              fonte={`${fontesNomes.join("; ")}.`}
              natureza={`nomes como recebidos da fonte (${rotuloNatureza("original")})${tratados ? `; os marcados com * foram tratados com documento registrado (${rotuloNatureza("normalizado")})` : ""}${porNome ? `; ligação com esta espécie feita pelo nome científico (${rotuloNatureza("derivado")})` : ""}.`}
            />
            {porNome && <p className="mt-1 text-xs text-tinta-600">{TEXTO_ASSOCIACAO_POR_NOME}</p>}
          </>
        ) : (
          <p>Nenhum nome popular nas fontes carregadas. Isso não significa que a espécie não tenha nome popular.</p>
        )}
      </Bloco>

      <Bloco titulo="Registros em Mato Grosso">
        <p>
          {especie.ocorrencias_publicas > 0
            ? `${formatoNumero.format(especie.ocorrencias_publicas)} ${especie.ocorrencias_publicas === 1 ? "registro público" : "registros públicos"} em ${formatoNumero.format(especie.municipios_com_registro)} ${especie.municipios_com_registro === 1 ? "município" : "municípios"} de Mato Grosso, no mapa.`
            : // A restrição de divulgação, se houver, fica no bloco "Localização protegida", sem repetir a ausência.
              textoSemRegistros({ grupo: especie.grupo, sensivel: false })}
        </p>
        <Procedencia
          fonte={`registros de ocorrência do GBIF (downloads com DOI, só conjuntos de dados aprovados) e Malha Municipal Digital do IBGE.${especie.ocorrencias_publicas === 0 && ehFauna(especie.grupo) ? ` Cobertura da fauna: ${COBERTURA_FAUNA.procedencia} (conferido em ${COBERTURA_FAUNA.verificadoEm}).` : ""}`}
          natureza={`contagem dos registros públicos (${rotuloNatureza("derivado")}).`}
        />
      </Bloco>

      {/* Só com conteúdo: declaração do CTFB, aviso de ausência de declaração (fauna) ou domínios da Flora e Funga. */}
      {(Boolean(declarada?.length) || (declarada !== undefined && especie.grupo === "fauna") || dominios.length > 0) && (
        <Bloco titulo="Distribuição declarada">
          {declarada?.length ? (
            <TextoDistribuicaoDeclarada lista={declarada} />
          ) : especie.grupo === "fauna" && declarada ? (
            <p>Nenhuma declaração para Mato Grosso no Catálogo Taxonômico da Fauna do Brasil carregado (ou a espécie não tem correspondência nele).</p>
          ) : null}
          {dominios.length > 0 && (
            <p className="mt-1">
              Domínios fitogeográficos declarados no Brasil (fonte: {nomeReferencia}; não são registros): {dominios.join(", ")}. Natureza:{" "}
              {rotuloNatureza("original")}; não aparece no mapa.
            </p>
          )}
        </Bloco>
      )}

      <Bloco titulo="Conservação">
        <ul className="space-y-0.5">
          {situacaoConservacao(sensivelPelaGlobal(especie.sensivel, especie.protecao), conservacao).map((s) => (
            <li key={s.nivel}>
              <span className="text-tinta-600">{s.nivel}:</span> {s.resumo}
            </li>
          ))}
        </ul>
        <p className="mt-1 text-xs text-tinta-600">Avaliações global, nacional e estadual são independentes; nenhuma indica sozinha o risco em Mato Grosso.</p>
        <Procedencia
          fonte={`${fontesConservacao.length ? fontesConservacao.join("; ") : "nenhuma fonte de conservação carregada"}; Mato Grosso: nenhuma lista estadual oficial localizada.`}
          natureza={`categorias como publicadas pelas fontes (${rotuloNatureza("original")}); ligação com esta espécie pelo nome científico, na lista nacional${conservacao.fontes_carregadas.global ? ", e pelos registros do GBIF, na global" : ""} (${rotuloNatureza("derivado")}); os resumos acima são ${rotuloNatureza("interpretacao")} por regras.`}
        />
      </Bloco>

      {(protecao.length > 0 || especie.sensivel) && (
        <Bloco titulo="Localização protegida">
          {protecao.length ? (
            <MotivoProtecao protecao={protecao} nacional={conservacao.nacional} semRegistros={especie.ocorrencias_publicas === 0} />
          ) : especie.ocorrencias_publicas === 0 ? (
            <p>Caso existam registros aprovados desta espécie, eles serão apresentados somente por município, sem célula, sem data exata e sem link para o registro de origem.</p>
          ) : (
            <p>Os registros desta espécie aparecem só por município, sem célula, sem data exata e sem link para o registro de origem.</p>
          )}
        </Bloco>
      )}

      <Link href={perfilHref} className="inline-flex min-h-11 items-center text-sm font-semibold text-verde-800 underline underline-offset-2">
        Ver perfil completo
      </Link>
    </section>
  );
}

// Assistente com o contexto da espécie escolhida: o mesmo perfil da ficha e as contagens por município.
export function AssistenteDaExploracao({ perfil }: { perfil: Perfil }) {
  const id = perfil.especie.id;
  const temRegistros = perfil.especie.ocorrencias_publicas > 0;
  const [municipios, setMunicipios] = useState<{ id: number; dados: Municipios["municipios"] | null } | null>(null);
  useEffect(() => {
    if (!temRegistros) return;
    const controle = new AbortController();
    obterApi<Municipios>(`/api/v1/distribuicao/municipios?especie=${id}`, controle.signal)
      .then((r) => setMunicipios({ id, dados: r.tipo === "ok" ? r.resposta.dados.municipios : null }))
      .catch(() => {});
    return () => controle.abort();
  }, [id, temRegistros]);
  const porMunicipio = temRegistros ? (municipios?.id === id ? municipios.dados : null) : [];
  const contexto = contextoDoPerfil(perfil, porMunicipio);
  return <Assistente key={id} especieId={id} contexto={contexto} />;
}
