"use client";

// Perfil público de uma espécie (/especies/{id}): nomes, características e hábitat, classificação, distribuição e
// registros em Mato Grosso (mapa e municípios), conservação com o Assistente Bem-te-vi, e fontes e limitações.
// Tudo vem da API pública; o que a fonte não traz aparece como ausente, nunca preenchido.
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { ExploradorMapa } from "@/components/mapa/explorador-mapa";
import { SimboloGrupo, visualDoGrupo } from "@/components/ui/grupo";
import { IconeAssistente, IconeEscudo, IconeMapa } from "@/components/ui/icones";
import { Selo } from "@/components/ui/selo";
import { sensivelPelaGlobal, situacaoConservacao } from "@/lib/assistente/conservacao";
import { CONSERVACAO, nomeDaCategoria } from "@/lib/assistente/fontes-de-conservacao";
import { ASSOCIACAO_POR_NOME, nomeDaFonte, taxonomiaDoPerfil, TEXTO_ASSOCIACAO_POR_NOME } from "@/lib/assistente/taxonomia";
import type { ConservacaoPublicada, ContextoEspecie } from "@/lib/assistente/tipos";
import { formatoNumero, MENSAGEM_INDISPONIVEL, obterApi, type Resultado, valorInformado } from "@/lib/cliente/api-publica";
import { enderecoExploracao } from "@/lib/config/site";
import { Assistente } from "./assistente";
import { AvisoNomeAnterior, AvisoProvisoria, AvisoSubstituicao, MotivoProtecao, type ReferenciaVigente, TextoDistribuicaoDeclarada, textoProtecao } from "./situacao-taxonomica";

type NomePopular = {
  nome: string;
  idioma: string | null;
  idioma_iso: string | null;
  regiao_do_nome: string | null;
  nome_recebido: string;
  natureza: "original" | "tratado";
  tratamento: {
    tipos: string[];
    especime_testemunho: string | null;
    anotacao_linguistica: string | null;
    justificativa: string;
    fonte_documental: string;
    referencia_url: string | null;
    decidido_em: string;
  } | null;
  proveniencia: { fonte: string; versao: string | null; licenca: string | null; taxon_id_fonte: string; metodo_associacao: string };
};
export type Perfil = {
  especie: {
    id: number;
    nome: string;
    taxon_id: string | null;
    grupo: string;
    classificacao: Record<"reino" | "filo" | "classe" | "ordem" | "familia" | "genero", string | null>;
    sensivel: boolean;
    ocorrencias_publicas: number;
    municipios_com_registro: number;
    nomes_cientificos: { nome: string; autoria: string | null; rank: string | null; status: string }[];
    nomes_populares: NomePopular[];
    distribuicao: { local: string; origem: string | null; endemismo: string | null; dominios: string[] }[];
    perfil: { formas_de_vida: string[]; habitats: string[]; vegetacao: string[] } | null;
    // Ausente numa API anterior à Fase 16: tratado como "sem dados de conservação" (CONSERVACAO_VAZIA).
    conservacao?: ConservacaoPublicada;
    // Migração 20261207120000 (Etapa 3). Ausentes ou nulos numa API sem essa migração: a ficha não os mostra.
  } & Partial<ReferenciaVigente>;
  referencia: { codigo: string; nome: string | null; versao: string | null; nota: string | null; url: string | null; termos_de_uso: string | null; doi: string | null; citacao: string | null };
};
type Ocorrencia = {
  id: number;
  nome_recebido: string;
  ano: number | null;
  data_evento: string | null;
  municipio: { codigo: string; nome: string | null } | null;
  protecao: "celula_0_1_grau" | "municipio";
  base_do_registro: string | null;
  licenca: string;
  conjunto: { id: number; titulo: string; publicador: string | null };
  url_origem: string | null;
};
type Municipios = { municipios: { codigo: string; nome: string | null; registros: number; registros_so_por_municipio: number }[] };

const CLASSIFICACAO = [
  ["reino", "Reino"],
  ["filo", "Filo"],
  ["classe", "Classe"],
  ["ordem", "Ordem"],
  ["familia", "Família"],
  ["genero", "Gênero"],
] as const;
const CONSERVACAO_VAZIA: ConservacaoPublicada = { fontes_carregadas: { global: false, nacional: false, estadual: false, ameacas: false }, global: [], nacional: [] };

const SECOES = [
  ["visao-geral", "Visão geral"],
  ["nomes", "Nomes"],
  ["distribuicao", "Distribuição"],
  ["conservacao", "Conservação"],
  ["fontes-especie", "Fontes"],
] as const;
// Cores dos domínios fitogeográficos declarados pela referência (as mesmas dos biomas na página inicial).
const COR_DOMINIO: Record<string, string> = { Amazônia: "bg-verde-400", Cerrado: "bg-terra-400", Pantanal: "bg-agua-400" };

export function PerfilEspecie({ id }: { id: string }) {
  const [r, setR] = useState<{ id: string; resultado: Resultado<Perfil> } | null>(null);
  useEffect(() => {
    const controle = new AbortController();
    obterApi<Perfil>(`/api/v1/especies/${encodeURIComponent(id)}`, controle.signal)
      .then((resultado) => setR({ id, resultado }))
      .catch(() => {});
    return () => controle.abort();
  }, [id]);
  const resultado = r?.id === id ? r.resultado : null;

  return (
    <>
      <Trilha />
      <Estado resultado={resultado} />
    </>
  );
}

// Volta à exploração que levou ao perfil: ?volta= (endereço da exploração, só caminho local "/?…#exploracao") ou, em
// links antigos, ?q= e ?grupo=. Sem nada, a exploração vazia.
function Trilha() {
  const p = useSearchParams();
  const volta = p.get("volta");
  const destino = volta && /^\/(\?[^/#]*)?(#exploracao)?$/.test(volta) ? volta : enderecoExploracao({ q: p.get("q") ?? undefined, grupo: p.get("grupo") ?? undefined });
  const q = new URLSearchParams(destino.split("#")[0].split("?")[1] ?? "").get("q");
  return (
    <nav aria-label="Trilha" className="mb-5 text-sm">
      <Link href={destino} className="inline-flex min-h-11 items-center font-semibold text-verde-800 underline-offset-2 hover:underline">
        ← {q ? `Voltar aos resultados de “${q}”` : "Voltar à exploração"}
      </Link>
    </nav>
  );
}

function Estado({ resultado }: { resultado: Resultado<Perfil> | null }) {
  if (!resultado) return <p role="status" className="py-16 text-center text-sm text-tinta-600">Carregando o perfil da espécie…</p>;
  if (resultado.tipo === "indisponivel") return <Aviso titulo="Perfil temporariamente indisponível." texto={MENSAGEM_INDISPONIVEL} />;
  if (resultado.tipo === "nao_encontrado") return <Aviso titulo="Espécie não encontrada." texto="Não há espécie com esse identificador na base pública do Bem-te-vi. Use a busca para encontrar pelo nome." />;
  if (resultado.tipo === "erro") return <Aviso titulo="Não foi possível carregar o perfil." texto={resultado.mensagem} />;
  return <Conteudo dados={resultado.resposta.dados} />;
}

function Conteudo({ dados: { especie, referencia } }: { dados: Perfil }) {
  const municipios = useMunicipios(especie.id, especie.ocorrencias_publicas > 0);
  const aceito = especie.nomes_cientificos.find((n) => n.status === "aceito");
  const sinonimos = especie.nomes_cientificos.filter((n) => n.status === "sinonimo");
  // Classificação vigente (CTFB quando há correspondência exata), com a referência da espécie como reserva.
  const vigente = especie.classificacao_vigente ?? null;
  const provisoria = vigente ? vigente.provisoria : referencia.codigo === "gbif-taxonomia";
  const classificacao = vigente?.classificacao ?? especie.classificacao;
  const pelaCorrespondencia = vigente !== null && vigente.referencia !== referencia.codigo;
  const protecao = especie.protecao ?? [];
  const tratados = especie.nomes_populares.filter((n) => n.natureza === "tratado" && n.tratamento);
  const dominios = useMemo(() => [...new Set(especie.distribuicao.flatMap((d) => d.dominios))], [especie.distribuicao]);
  const v = visualDoGrupo(especie.grupo);
  const conservacao = especie.conservacao ?? CONSERVACAO_VAZIA;
  const globalUnica = conservacao.global.length === 1 ? conservacao.global[0] : null;
  const contexto = useMemo<ContextoEspecie>(
    () => ({
      nome: especie.nome,
      grupo: especie.grupo,
      sensivel: especie.sensivel,
      ocorrencias: especie.ocorrencias_publicas,
      municipios: especie.municipios_com_registro,
      porMunicipio: municipios?.tipo === "ok" ? municipios.resposta.dados.municipios : null,
      dominios,
      referencia: { nome: referencia.nome, versao: referencia.versao, termos: referencia.termos_de_uso },
      conservacao,
      taxonomia: taxonomiaDoPerfil(especie),
    }),
    [especie, municipios, referencia, dominios, conservacao],
  );

  return (
    <article aria-labelledby="especie-titulo">
      <header className="overflow-hidden rounded-painel border border-linha bg-white shadow-cartao">
        <div className="grid lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
          <div className="p-6 sm:p-9">
            <div className="flex flex-wrap items-center gap-2">
              <Selo tom="verde">
                <v.Icone className="h-3.5 w-3.5" />
                {v.rotulo}
              </Selo>
              {valorInformado(especie.classificacao.familia) && <Selo tom="neutro">{especie.classificacao.familia}</Selo>}
              {especie.sensivel && <Selo tom="laranja">espécie sensível</Selo>}
              {conservacao.nacional.map((n) => (
                n.metodo_associacao === "nome_exato_infraespecifico" ? (
                  // Avaliação de subespécie ou variedade: não apresenta a espécie inteira como ameaçada.
                  <Selo key={`nac-${n.taxon_avaliado}`} tom="neutro">
                    Brasil: {n.categoria} só para {n.taxon_avaliado}
                  </Selo>
                ) : (
                  <Selo key={`nac-${n.taxon_avaliado}`} tom={n.ameacada ? "laranja" : "neutro"}>
                    Brasil: {n.categoria}{nomeDaCategoria(n.categoria) ? ` · ${nomeDaCategoria(n.categoria)}` : ""}
                  </Selo>
                )
              ))}
              {globalUnica && (
                <Selo tom={globalUnica.ameacada ? "laranja" : "azul"}>
                  IUCN global: {globalUnica.categoria}
                  {nomeDaCategoria(globalUnica.categoria) ? ` · ${nomeDaCategoria(globalUnica.categoria)}` : ""}
                </Selo>
              )}
            </div>
            <h1 id="especie-titulo" className="mt-4 font-display text-4xl font-extrabold italic leading-[1.05] tracking-[-0.03em] text-verde-950 sm:text-6xl">
              {especie.nome}
            </h1>
            {aceito?.autoria && <p className="mt-2 text-base text-tinta-600">{aceito.autoria}</p>}

            <div className="mt-6">
              <h2 className="font-mono text-[0.68rem] font-medium uppercase tracking-[0.14em] text-tinta-500">Nomes populares</h2>
              {especie.nomes_populares.length ? (
                <ul className="mt-2 flex flex-wrap gap-1.5">
                  {especie.nomes_populares.slice(0, 16).map((n) => (
                    <li key={n.nome} className="rounded-full bg-verde-50 px-3 py-1 text-sm font-medium text-verde-900">
                      {n.nome}
                      {n.natureza === "tratado" && <span className="text-laranja-600" title="Nome tratado"> *</span>}
                    </li>
                  ))}
                  {especie.nomes_populares.length > 16 && <li className="px-2 py-1 text-sm text-tinta-500">e mais {especie.nomes_populares.length - 16}</li>}
                </ul>
              ) : (
                <p className="mt-2 text-sm text-tinta-600">
                  Nome popular não disponível na referência taxonômica
                  {provisoria ? " (a taxonomia do GBIF usada para a fauna não traz nomes populares, e nenhum nome do Catálogo Taxonômico da Fauna do Brasil foi associado a esta espécie)" : ""}.
                </p>
              )}
              {tratados.length > 0 && (
                <ul className="mt-3 space-y-1 text-xs leading-relaxed text-tinta-500">
                  {tratados.map((n) => (
                    <li key={n.nome}>
                      <span className="text-laranja-600">*</span> Nome tratado: <span className="font-semibold">{n.nome}</span>, recebido da referência como <i>{n.nome_recebido}</i>
                      {n.tratamento!.especime_testemunho && <> (espécime-testemunho: {n.tratamento!.especime_testemunho})</>}
                      {n.tratamento!.anotacao_linguistica && <> (indicação de língua: {n.tratamento!.anotacao_linguistica})</>}. Fonte: {n.tratamento!.fonte_documental}
                      {n.tratamento!.referencia_url && (
                        <>
                          {" "}
                          <a href={n.tratamento!.referencia_url} rel="noopener" target="_blank" className="inline-flex min-h-11 items-center underline underline-offset-2 hover:text-verde-800">
                            ver documento
                          </a>
                        </>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <a href="#assistente" className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-laranja-500 px-5 text-sm font-semibold text-verde-950 transition-colors hover:bg-laranja-400">
                <IconeAssistente className="h-4 w-4" />
                Perguntar ao Assistente
              </a>
              <Link
                href={enderecoExploracao({ especie: especie.id })}
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-verde-800/25 px-5 text-sm font-semibold text-verde-900 transition-colors hover:border-verde-800 hover:bg-verde-50"
              >
                <IconeMapa className="h-4 w-4" />
                Ver no mapa
              </Link>
            </div>
          </div>

          <div className={`flex flex-col justify-between gap-6 border-t border-linha p-6 sm:p-9 lg:border-l lg:border-t-0 bg-papel-50`}>
            <div className="flex items-start gap-4">
              <SimboloGrupo grupo={especie.grupo} tamanho="h-16 w-16" />
              <p className="text-sm leading-relaxed text-tinta-600">Sem fotografia com origem e licença registradas para esta espécie. Imagens só entram com procedência verificada.</p>
            </div>
            <dl className="grid grid-cols-2 gap-3">
              <Numero rotulo="registros públicos" valor={formatoNumero.format(especie.ocorrencias_publicas)} />
              <Numero rotulo="municípios com registro" valor={formatoNumero.format(especie.municipios_com_registro)} />
              <Numero rotulo="sinônimos na referência" valor={formatoNumero.format(sinonimos.length)} />
              <Numero rotulo="identificador na referência" valor={especie.taxon_id ?? "—"} />
            </dl>
          </div>
        </div>
        {especie.sensivel && (
          <p className="flex items-start gap-3 border-t border-laranja-300 bg-laranja-50 px-6 py-4 text-sm text-tinta-800 sm:px-9">
            <IconeEscudo className="mt-0.5 h-5 w-5 shrink-0 text-laranja-600" />
            {protecao.length ? (
              <span>Espécie sensível: os registros públicos aparecem só por município, sem células nem link para o registro individual, por: {protecao.map((p) => textoProtecao(p, conservacao.nacional)).join("; ")}.</span>
            ) : (
              "Espécie sensível: os registros públicos aparecem só por município, sem células nem link para o registro individual."
            )}
          </p>
        )}
      </header>
      {especie.substituicao && (
        <div className="mt-6">
          <AvisoSubstituicao substituicao={especie.substituicao} nome={especie.nome} href={`/especies/${especie.substituicao.substituta_id}`} />
        </div>
      )}
      {provisoria && (
        <div className="mt-4">
          <AvisoProvisoria />
        </div>
      )}
      {especie.nomes_anteriores && especie.nomes_anteriores.length > 0 && (
        <div className="mt-4">
          <AvisoNomeAnterior anteriores={especie.nomes_anteriores} atual={vigente?.nome ?? especie.nome} />
        </div>
      )}

      <nav aria-label="Seções do perfil" className="z-30 mt-6 rounded-cartao border border-linha bg-white/95 px-2 backdrop-blur-sm lg:sticky lg:top-18 lg:rounded-full">
        <ul className="flex flex-wrap gap-x-1 py-1">
          {SECOES.map(([alvo, rotulo]) => (
            <li key={alvo}>
              <a href={`#${alvo}`} className="inline-flex min-h-11 items-center rounded-full px-3 text-sm font-semibold text-tinta-600 hover:bg-verde-50 hover:text-verde-900 sm:px-4">
                {rotulo}
              </a>
            </li>
          ))}
        </ul>
      </nav>

      <div id="visao-geral" className="mt-8 grid gap-6 lg:grid-cols-2">
        <section aria-labelledby="caracteristicas-titulo" className="rounded-painel border border-linha bg-white p-6 sm:p-7">
          <h2 id="caracteristicas-titulo" className="font-display text-xl font-bold text-verde-950">
            Características e hábitat
          </h2>
          <p className="mt-1 text-xs text-tinta-500">Informação original, como recebida da referência taxonômica.</p>
          {especie.perfil && (
            <dl className="mt-5 space-y-4 text-sm">
              {([["formas_de_vida", "Formas de vida"], ["habitats", "Hábitats"], ["vegetacao", "Vegetação"]] as const).map(([k, rotulo]) =>
                especie.perfil![k].length ? (
                  <div key={k}>
                    <dt className="font-mono text-[0.68rem] uppercase tracking-[0.14em] text-tinta-500">{rotulo}</dt>
                    <dd className="mt-1.5 flex flex-wrap gap-1.5">
                      {especie.perfil![k].map((valor) => (
                        <span key={valor} className="rounded-full bg-papel-100 px-2.5 py-1 text-tinta-800">
                          {valor}
                        </span>
                      ))}
                    </dd>
                  </div>
                ) : null,
              )}
            </dl>
          )}
          {dominios.length > 0 && (
            <div className="mt-5">
              <p className="font-mono text-[0.68rem] uppercase tracking-[0.14em] text-tinta-500">Domínios fitogeográficos declarados</p>
              <ul className="mt-1.5 flex flex-wrap gap-1.5 text-sm">
                {dominios.map((d) => (
                  <li key={d} className="inline-flex items-center gap-2 rounded-full border border-linha px-2.5 py-1 text-tinta-800">
                    <span aria-hidden="true" className={`h-2.5 w-2.5 rounded-full ${COR_DOMINIO[d] ?? "bg-tinta-300"}`} />
                    {d}
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-xs text-tinta-500">Distribuição declarada pela referência para o Brasil; não é contagem de registros.</p>
            </div>
          )}
          {especie.distribuicao.length > 0 && (
            <div className="mt-5 text-sm">
              <p className="font-mono text-[0.68rem] uppercase tracking-[0.14em] text-tinta-500">Distribuição segundo a referência</p>
              <ul className="mt-1.5 space-y-1 text-tinta-600">
                {especie.distribuicao.slice(0, 12).map((d) => (
                  <li key={d.local}>
                    {d.local}
                    {[d.origem, d.endemismo].filter(Boolean).length > 0 && ` — ${[d.origem, d.endemismo].filter(Boolean).join("; ")}`}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {!especie.perfil && !especie.distribuicao.length && <p className="mt-4 text-sm text-tinta-500">A referência não traz perfil nem distribuição para esta espécie.</p>}
        </section>

        <section aria-labelledby="classificacao-titulo" className="rounded-painel border border-linha bg-white p-6 sm:p-7">
          <h2 id="classificacao-titulo" className="font-display text-xl font-bold text-verde-950">
            Classificação taxonômica
          </h2>
          <dl className="mt-5 grid grid-cols-2 gap-x-6 gap-y-4 text-sm sm:grid-cols-3">
            {CLASSIFICACAO.map(([k, rotulo]) => (
              <div key={k}>
                <dt className="font-mono text-[0.68rem] uppercase tracking-[0.14em] text-tinta-500">{rotulo}</dt>
                <dd className={valorInformado(classificacao[k]) ? "mt-0.5 font-medium text-tinta-800" : "mt-0.5 text-tinta-500"}>
                  {valorInformado(classificacao[k]) ?? (classificacao[k] ? "não informado (“NA” na referência)" : "não informado")}
                </dd>
              </div>
            ))}
          </dl>
          {vigente && (
            <p className="mt-4 text-xs text-tinta-600">
              Classificação segundo o {vigente.referencia_nome}
              {vigente.referencia_versao ? `, versão ${vigente.referencia_versao}` : ""}
              {pelaCorrespondencia ? " (correspondência exata pelo nome científico)" : ""}.
              {pelaCorrespondencia && vigente.familia_na_referencia_anterior ? ` Família antes: ${vigente.familia_na_referencia_anterior} (classificação do GBIF).` : ""}
            </p>
          )}
          <h3 className="mt-6 font-mono text-[0.68rem] uppercase tracking-[0.14em] text-tinta-500">Sinônimos e nomes científicos alternativos</h3>
          {sinonimos.length ? (
            <ul className="mt-2 flex flex-wrap gap-1.5 text-xs">
              {sinonimos.slice(0, 30).map((n) => (
                <li key={n.nome} className="rounded-full bg-papel-100 px-2.5 py-1 italic text-tinta-800">
                  {n.nome}
                </li>
              ))}
              {sinonimos.length > 30 && <li className="px-2.5 py-1 text-tinta-500">e mais {sinonimos.length - 30}</li>}
            </ul>
          ) : (
            <p className="mt-2 text-sm text-tinta-500">Nenhum sinônimo registrado na referência.</p>
          )}
        </section>
      </div>

      <NomesDaEspecie nomes={especie.nomes_populares} sinonimos={sinonimos.map((n) => n.nome)} aceito={aceito ? `${aceito.nome}${aceito.autoria ? ` ${aceito.autoria}` : ""}` : especie.nome} provisoria={provisoria} />

      <section id="distribuicao" aria-labelledby="distribuicao-titulo" className="mt-14">
        <TituloSecao id="distribuicao-titulo" rotulo="Território" titulo="Distribuição e registros em Mato Grosso" />
        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-tinta-600">
          Registros de ocorrência publicados (coletas e observações), não os domínios declarados pela referência. Mais registros indicam mais coleta
          ou observação publicada, não mais indivíduos.
        </p>
        {especie.distribuicao_declarada && especie.distribuicao_declarada.length > 0 && (
          <div className="mt-4 max-w-3xl rounded-cartao border border-linha bg-papel-50 p-4 text-sm leading-relaxed text-tinta-800">
            <h3 className="font-mono text-[0.68rem] uppercase tracking-[0.14em] text-tinta-500">Distribuição declarada (não é registro)</h3>
            <div className="mt-1">
              <TextoDistribuicaoDeclarada lista={especie.distribuicao_declarada} />
            </div>
          </div>
        )}
        {protecao.length > 0 && (
          <div className="mt-4 max-w-3xl rounded-cartao border border-laranja-300 bg-laranja-50 p-4 text-sm leading-relaxed text-tinta-800">
            <MotivoProtecao protecao={protecao} nacional={conservacao.nacional} />
          </div>
        )}
        {especie.ocorrencias_publicas > 0 ? (
          <div className="mt-6 space-y-6">
            <ExploradorMapa especie={{ id: especie.id, nome: especie.nome }} titulo="Onde há registros públicos" />
            <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]">
              <MunicipiosDaEspecie resultado={municipios} especie={especie.id} />
              <RegistrosDaEspecie id={especie.id} sensivel={especie.sensivel} />
            </div>
          </div>
        ) : (
          <div className="mt-6">
            <Aviso titulo="Nenhum registro público desta espécie." texto="A espécie consta na referência taxonômica, mas nenhum registro dos conjuntos de dados aprovados foi conciliado com ela. Isso não significa que ela não ocorra em Mato Grosso." />
          </div>
        )}
      </section>

      <section id="conservacao" aria-labelledby="conservacao-titulo" className="mt-14">
        <TituloSecao id="conservacao-titulo" rotulo="Conservação" titulo="Situação de conservação e riscos" />
        <PainelConservacao sensivel={sensivelPelaGlobal(especie.sensivel, especie.protecao)} conservacao={conservacao} />
        <div className="mt-6">
          <Assistente key={especie.id} especieId={especie.id} contexto={contexto} />
        </div>
      </section>

      <section id="fontes-especie" aria-labelledby="fontes-especie-titulo" className="mt-14 grid gap-6 lg:grid-cols-2">
        <div className="rounded-painel border border-linha bg-white p-6 sm:p-7">
          <h2 id="fontes-especie-titulo" className="font-display text-xl font-bold text-verde-950">
            Fontes e procedência
          </h2>
          <div className="mt-4 space-y-2 text-sm leading-relaxed text-tinta-600">
            <p>
              <span className="font-semibold text-tinta-800">Referência taxonômica:</span> {referencia.nome ?? "não informada"}
              {referencia.versao ? `, versão ${referencia.versao}` : ""}
              {referencia.termos_de_uso ? ` — ${referencia.termos_de_uso}` : " — termos de uso não registrados no Bem-te-vi"}.
            </p>
            {referencia.citacao && <p className="text-xs">{referencia.citacao}</p>}
            {referencia.doi && (
              <p className="text-xs">
                DOI{" "}
                <a href={`https://doi.org/${referencia.doi}`} className="inline-flex min-h-11 items-center text-azul-600 underline underline-offset-2" rel="noopener" target="_blank">
                  {referencia.doi}
                </a>
              </p>
            )}
            {referencia.nota && <p className="text-xs">{referencia.nota}</p>}
            <p>
              <span className="font-semibold text-tinta-800">Registros:</span> GBIF, só de conjuntos de dados aprovados; cada registro traz conjunto e licença.
              {municipios?.tipo === "ok" && municipios.resposta.metadados.licencas.length > 0 && (
                <> Licenças dos registros desta espécie: {[...municipios.resposta.metadados.licencas].sort().join(", ")}.</>
              )}{" "}
              Lista completa em{" "}
              <a href="/api/v1/fontes" className="inline-flex min-h-11 items-center text-azul-600 underline underline-offset-2">
                /api/v1/fontes
              </a>
              .
            </p>
          </div>
        </div>
        <div className="rounded-painel border border-linha bg-papel-100 p-6 sm:p-7">
          <h2 className="font-display text-xl font-bold text-verde-950">Limitações destes dados</h2>
          <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-tinta-600">
            <li>Só entram registros de conjuntos de dados aprovados para publicação. Ausência de registro não é ausência da espécie.</li>
            <li>Registros cujo nome não foi conciliado com a referência taxonômica não aparecem aqui, embora contem no total de registros.</li>
            <li>Coordenadas exatas nunca são publicadas: cada registro aparece numa célula de 0,1° (cerca de 11 km) ou, se sensível, só no município.</li>
            {provisoria && (
              <li>
                A taxonomia da fauna vem do GBIF, usada como referência provisória, e não traz nomes populares. Os nomes populares de animais vêm do Catálogo
                Taxonômico da Fauna do Brasil e só são associados quando o nome científico coincide sem ambiguidade (sem comparar a autoria).
              </li>
            )}
          </ul>
        </div>
      </section>
    </article>
  );
}

const IDIOMA: Record<string, string> = { pt: "português", en: "inglês", es: "espanhol", fr: "francês", nl: "holandês", cbs: "kaxinawá" };

const TIPO_TRATAMENTO: Record<string, string> = {
  separacao_de_citacao: "separação de citação de espécime",
  separacao_de_anotacao_linguistica: "separação de anotação de língua",
  correcao_ortografica: "correção ortográfica",
  correcao_de_idioma: "correção de idioma",
  correcao_de_regiao: "correção de região",
};

// Todos os nomes da espécie: o aceito, os populares (com idioma, região, natureza e proveniência; os tratados com o
// nome recebido, o tipo de tratamento, a justificativa e o documento) e a contagem de sinônimos.
function NomesDaEspecie({ nomes, sinonimos, aceito, provisoria }: { nomes: NomePopular[]; sinonimos: string[]; aceito: string; provisoria: boolean }) {
  const fontes = [...new Set(nomes.map((n) => `${nomeDaFonte(n.proveniencia.fonte)}${n.proveniencia.versao ? ` ${n.proveniencia.versao}` : ""}${n.proveniencia.licenca ? ` (${n.proveniencia.licenca})` : ""}`))];
  const porNome = nomes.some((n) => n.proveniencia.metodo_associacao === ASSOCIACAO_POR_NOME);
  return (
    <section id="nomes" aria-labelledby="nomes-titulo" className="mt-14">
      <TituloSecao id="nomes-titulo" rotulo="Nomenclatura" titulo="Nomes da espécie" />
      <div className="mt-6 rounded-painel border border-linha bg-white p-6 sm:p-7">
        <p className="text-sm text-tinta-600">
          <span className="font-semibold text-tinta-800">Nome aceito:</span> <i>{aceito}</i>
          {sinonimos.length > 0 && ` · ${formatoNumero.format(sinonimos.length)} ${sinonimos.length === 1 ? "sinônimo" : "sinônimos"} na referência (lista em Classificação)`}
        </p>
        <h3 className="mt-5 font-mono text-[0.68rem] uppercase tracking-[0.14em] text-tinta-500">Nomes populares ({formatoNumero.format(nomes.length)})</h3>
        {nomes.length ? (
          <ul className="mt-3 divide-y divide-linha">
            {nomes.map((n) => (
              <li key={n.nome} className="flex flex-col gap-1 py-3 sm:flex-row sm:items-start sm:gap-4">
                <span className="font-semibold text-tinta-950 sm:w-56 sm:shrink-0">
                  {n.nome}
                  {n.natureza === "tratado" && <span className="text-laranja-600"> *</span>}
                </span>
                <span className="flex-1 text-sm text-tinta-600">
                  {[n.idioma_iso ? IDIOMA[n.idioma_iso] ?? n.idioma : n.idioma, n.regiao_do_nome].filter(Boolean).join(" · ") || "idioma e região não informados"}
                  {n.natureza === "tratado" && n.tratamento && (
                    <span className="mt-1 block text-xs leading-relaxed">
                      <Selo tom="laranja">nome tratado</Selo> Recebido da fonte como <i>{n.nome_recebido}</i>; {n.tratamento.tipos.map((t) => TIPO_TRATAMENTO[t] ?? t).join(", ")}
                      {n.tratamento.especime_testemunho && `; espécime-testemunho: ${n.tratamento.especime_testemunho}`}
                      {n.tratamento.anotacao_linguistica && `; indicação de língua: ${n.tratamento.anotacao_linguistica}`}. {n.tratamento.justificativa} Fonte: {n.tratamento.fonte_documental}
                      {n.tratamento.referencia_url && (
                        <>
                          {" "}
                          <a href={n.tratamento.referencia_url} rel="noopener" target="_blank" className="inline-flex min-h-11 items-center underline underline-offset-2 hover:text-verde-800">
                            ver documento
                          </a>
                        </>
                      )}
                    </span>
                  )}
                </span>
                <span className="font-mono text-xs text-tinta-500">{n.natureza === "tratado" ? "dado tratado" : "dado original"}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-sm text-tinta-600">
            Nenhum nome popular na referência taxonômica
            {provisoria
              ? " (a taxonomia do GBIF usada para a fauna não traz nomes populares; os do Catálogo Taxonômico da Fauna do Brasil só são associados quando o nome científico coincide sem ambiguidade)"
              : ""}
            .
          </p>
        )}
        {fontes.length > 0 && (
          <p className="mt-4 border-t border-linha pt-3 text-xs text-tinta-500">
            Fonte dos nomes populares: {fontes.join("; ")}.
            {porNome &&
              ` ${TEXTO_ASSOCIACAO_POR_NOME}`}
          </p>
        )}
      </div>
    </section>
  );
}

const COR_SITUACAO = {
  categoria_documentada: "laranja",
  nao_avaliada: "neutro",
  dados_insuficientes: "neutro",
  divergente: "azul",
  sem_categoria_publicada: "neutro",
  nao_consta: "neutro",
  fonte_nao_carregada: "neutro",
} as const;
const dataBr = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");

// Situação de conservação em três níveis, mais as ameaças. Categoria, fonte, ato e data só quando documentados.
function PainelConservacao({ sensivel, conservacao }: { sensivel: boolean; conservacao: ConservacaoPublicada }) {
  const niveis = situacaoConservacao(sensivel, conservacao);
  return (
    <div className="mt-6 overflow-hidden rounded-painel border border-linha bg-white">
      <table className="w-full text-left text-sm">
        <caption className="sr-only">Situação de conservação por nível de avaliação</caption>
        <thead className="bg-papel-100 font-mono text-[0.68rem] uppercase tracking-[0.12em] text-tinta-500">
          <tr>
            <th scope="col" className="px-5 py-3 font-medium">Avaliação</th>
            <th scope="col" className="px-5 py-3 font-medium">Categoria</th>
            <th scope="col" className="hidden px-5 py-3 font-medium md:table-cell">Fonte e ato</th>
            <th scope="col" className="hidden px-5 py-3 font-medium md:table-cell">Data</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-linha">
          {niveis.map((n) => (
            <tr key={n.nivel}>
              <th scope="row" className="px-5 py-4 align-top font-semibold text-tinta-950">{n.nivel}</th>
              <td className="px-5 py-4 align-top">
                {n.categorias.length ? (
                  <ul className="space-y-1.5">
                    {n.categorias.map((c) => (
                      <li key={`${c.codigo}-${c.detalhe}`}>
                        <Selo tom={["CR", "CR (PE)", "EN", "VU"].includes(c.codigo) ? "laranja" : COR_SITUACAO[n.situacao]}>
                          {c.codigo}
                          {c.nome ? ` · ${c.nome}` : ""}
                        </Selo>
                        <span className="ml-2 text-xs text-tinta-500">{c.detalhe}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <Selo tom={COR_SITUACAO[n.situacao]}>{n.resumo}</Selo>
                )}
                {n.situacao === "divergente" && <span className="mt-1 block text-xs text-tinta-500">Categorias diferentes entre registros; nenhuma é escolhida.</span>}
                {n.nivel === "Global" && n.situacao === "fonte_nao_carregada" && <span className="mt-1 block max-w-md text-xs text-tinta-500">{CONSERVACAO.global.naoPublicada}</span>}
                <span className="mt-1 block text-xs text-tinta-500 md:hidden">
                  {n.ato ?? n.fonte ?? "Nenhuma fonte carregada"} · {n.data ? dataBr(n.data) : "data não informada"}
                </span>
              </td>
              <td className="hidden px-5 py-4 align-top text-tinta-600 md:table-cell">
                {n.fonte ?? "nenhuma fonte carregada"}
                {n.ato && <span className="mt-0.5 block text-xs">{n.ato}</span>}
                {n.versao && n.nivel === "Global" && <span className="mt-0.5 block text-xs">{n.versao}</span>}
              </td>
              <td className="hidden px-5 py-4 align-top text-tinta-600 md:table-cell">{n.data ? `DOU de ${dataBr(n.data)}` : "não informada"}</td>
            </tr>
          ))}
          <tr>
            <th scope="row" className="px-5 py-4 align-top font-semibold text-tinta-950">Ameaças</th>
            <td colSpan={3} className="px-5 py-4 text-tinta-600">{CONSERVACAO.ameacas}</td>
          </tr>
        </tbody>
      </table>
      <p className="border-t border-linha bg-papel-50 px-5 py-3 text-xs text-tinta-500">
        Ter categoria não é o mesmo que estar ameaçada: só CR, EN e VU são categorias de ameaça. Uma avaliação global ou nacional não indica, sozinha,
        o risco em Mato Grosso. Situação das fontes conferida em {CONSERVACAO.verificadoEm}.
      </p>
    </div>
  );
}

function TituloSecao({ id, rotulo, titulo }: { id: string; rotulo: string; titulo: string }) {
  return (
    <div>
      <p className="flex items-center gap-3 font-mono text-xs font-medium uppercase tracking-[0.18em] text-verde-600">
        <span aria-hidden="true" className="h-px w-6 bg-laranja-500" />
        {rotulo}
      </p>
      <h2 id={id} className="mt-2 font-display text-3xl font-extrabold tracking-[-0.03em] text-verde-950">
        {titulo}
      </h2>
    </div>
  );
}

function Numero({ rotulo, valor }: { rotulo: string; valor: string }) {
  return (
    <div className="rounded-xl bg-white px-3 py-3 ring-1 ring-inset ring-linha">
      <dt className="font-mono text-[0.65rem] uppercase tracking-[0.12em] text-tinta-500">{rotulo}</dt>
      <dd className="mt-1 truncate font-display text-xl font-bold text-verde-900">{valor}</dd>
    </div>
  );
}

function Aviso({ titulo, texto }: { titulo: string; texto: string }) {
  return (
    <div role="status" className="rounded-cartao border border-laranja-300 bg-laranja-50 p-6">
      <p className="font-display text-lg font-bold text-verde-950">{titulo}</p>
      <p className="mt-2 text-sm leading-relaxed text-tinta-600">{texto}</p>
    </div>
  );
}

// Contagens por município da espécie: usadas pela lista de municípios e pelo Assistente (uma consulta só).
function useMunicipios(id: number, temRegistros: boolean) {
  const [r, setR] = useState<{ id: number; resultado: Resultado<Municipios> } | null>(null);
  useEffect(() => {
    if (!temRegistros) return;
    const controle = new AbortController();
    obterApi<Municipios>(`/api/v1/distribuicao/municipios?especie=${id}`, controle.signal)
      .then((resultado) => setR({ id, resultado }))
      .catch(() => {});
    return () => controle.abort();
  }, [id, temRegistros]);
  return r?.id === id ? r.resultado : null;
}

function MunicipiosDaEspecie({ resultado: r, especie }: { resultado: Resultado<Municipios> | null; especie: number }) {
  const lista = r?.tipo === "ok" ? [...r.resposta.dados.municipios].sort((a, b) => b.registros - a.registros) : [];
  const maximo = lista[0]?.registros ?? 1;
  return (
    <section aria-labelledby="municipios-titulo" className="rounded-painel border border-linha bg-white p-6">
      <h2 id="municipios-titulo" className="font-display text-xl font-bold text-verde-950">
        Municípios com registros
      </h2>
      {!r ? (
        <p className="mt-3 text-sm text-tinta-600">Carregando…</p>
      ) : r.tipo !== "ok" ? (
        <p className="mt-3 text-sm text-tinta-600">{r.tipo === "indisponivel" ? MENSAGEM_INDISPONIVEL : "mensagem" in r ? r.mensagem : ""}</p>
      ) : (
        <ol className="mt-3 max-h-[28rem] space-y-1 overflow-y-auto pr-1 text-sm">
          {lista.map((m) => (
            <li key={m.codigo}>
              <Link href={enderecoExploracao({ especie, municipio: m.codigo })} className="flex min-h-11 items-center justify-between gap-3 rounded-lg hover:text-verde-800">
                <span className="text-tinta-800 underline-offset-2 hover:underline">{m.nome ?? m.codigo}</span>
                <span className="font-mono text-xs text-tinta-600">
                  {formatoNumero.format(m.registros)}
                  {m.registros_so_por_municipio > 0 && <span className="text-laranja-600"> · {formatoNumero.format(m.registros_so_por_municipio)} só município</span>}
                </span>
              </Link>
              <div aria-hidden="true" className="mt-1 h-1.5 rounded-full bg-papel-100">
                <div className="h-1.5 rounded-full bg-verde-500" style={{ width: `${Math.max(4, (m.registros / maximo) * 100)}%` }} />
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function RegistrosDaEspecie({ id, sensivel }: { id: number; sensivel: boolean }) {
  const [paginas, setPaginas] = useState<{ ocorrencias: Ocorrencia[]; proximo: string | null } | null>(null);
  const [falha, setFalha] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);

  const carregar = async (apos?: string) => {
    setCarregando(true);
    const r = await obterApi<{ ocorrencias: Ocorrencia[] }>(`/api/v1/ocorrencias?especie=${id}&limite=10${apos ? `&apos=${apos}` : ""}`);
    setCarregando(false);
    if (r.tipo !== "ok") {
      setFalha(r.tipo === "indisponivel" ? MENSAGEM_INDISPONIVEL : "mensagem" in r ? r.mensagem : "");
      return;
    }
    setFalha(null);
    setPaginas((p) => ({
      ocorrencias: [...(apos && p ? p.ocorrencias : []), ...r.resposta.dados.ocorrencias],
      proximo: r.resposta.paginacao?.proximo ?? null,
    }));
  };
  useEffect(() => {
    let ativo = true;
    void obterApi<{ ocorrencias: Ocorrencia[] }>(`/api/v1/ocorrencias?especie=${id}&limite=10`).then((r) => {
      if (!ativo) return;
      if (r.tipo !== "ok") setFalha(r.tipo === "indisponivel" ? MENSAGEM_INDISPONIVEL : "mensagem" in r ? r.mensagem : "");
      else setPaginas({ ocorrencias: r.resposta.dados.ocorrencias, proximo: r.resposta.paginacao?.proximo ?? null });
    });
    return () => {
      ativo = false;
    };
  }, [id]);

  return (
    <section aria-labelledby="registros-titulo" className="rounded-painel border border-linha bg-white p-6">
      <h2 id="registros-titulo" className="font-display text-xl font-bold text-verde-950">
        Registros públicos
      </h2>
      <p className="mt-1 text-xs text-tinta-500">Dado tratado: nome conciliado e município; localização generalizada. Cada registro com o conjunto de dados e a licença de origem.</p>
      {falha && <p className="mt-3 text-sm text-tinta-600">{falha}</p>}
      {!paginas && !falha && <p className="mt-3 text-sm text-tinta-600">Carregando…</p>}
      {paginas && (
        <>
          <ul className="mt-4 divide-y divide-linha text-sm">
            {paginas.ocorrencias.map((o) => (
              <li key={o.id} className="py-3">
                <p className="text-tinta-800">
                  <span className="font-semibold">{o.municipio?.nome ?? "Município não informado"}</span> · {o.data_evento ?? o.ano ?? "data não informada"}
                  {o.base_do_registro && <span className="text-tinta-500"> · {o.base_do_registro}</span>}
                  {o.protecao === "municipio" && <span className="text-laranja-600"> · só município</span>}
                </p>
                <p className="mt-0.5 text-xs text-tinta-500">
                  {o.conjunto.titulo}
                  {o.conjunto.publicador ? ` — ${o.conjunto.publicador}` : ""} · {o.licenca}
                  {o.nome_recebido && <> · recebido como <i>{o.nome_recebido}</i></>}
                  {o.url_origem && !sensivel && (
                    <>
                      {" · "}
                      <a href={o.url_origem} rel="noopener" target="_blank" className="inline-flex min-h-11 items-center underline underline-offset-2 hover:text-verde-800">
                        registro na origem
                      </a>
                    </>
                  )}
                </p>
              </li>
            ))}
          </ul>
          {paginas.proximo && (
            <button type="button" disabled={carregando} onClick={() => carregar(paginas.proximo!)} className="mt-3 inline-flex min-h-11 items-center rounded-full border border-verde-800/25 px-5 text-sm font-semibold text-verde-900 hover:bg-verde-50 disabled:opacity-60">
              {carregando ? "Carregando…" : "Mostrar mais registros"}
            </button>
          )}
        </>
      )}
      <p className="mt-4 text-xs text-tinta-500">
        Ao reutilizar, cite o conjunto de dados e o download do GBIF; a lista completa está em{" "}
        <a href="/api/v1/fontes" className="inline-flex min-h-11 items-center underline underline-offset-2 hover:text-verde-800">
          /api/v1/fontes
        </a>
        .
      </p>
    </section>
  );
}
