"use client";

// Perfil público de uma espécie (/especies/{id}): nomes, classificação, sinônimos, dados da referência taxonômica,
// distribuição dos registros públicos (mapa e municípios), registros com fonte e licença, e as limitações dos dados.
// Tudo vem da API pública; o que a fonte não traz aparece como ausente, nunca preenchido.
import { useEffect, useState } from "react";
import { ExploradorMapa } from "@/components/mapa/explorador-mapa";
import { formatoNumero, MENSAGEM_INDISPONIVEL, obterApi, type Resultado, ROTULO_GRUPO } from "@/lib/cliente/api-publica";

type Perfil = {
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
    nomes_populares: { nome: string; idioma: string | null; regiao_do_nome: string | null }[];
    distribuicao: { local: string; origem: string | null; endemismo: string | null; dominios: string[] }[];
    perfil: { formas_de_vida: string[]; habitats: string[]; vegetacao: string[] } | null;
  };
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
type Municipios = { municipios: { codigo: string; nome: string | null; registros: number }[] };

const CLASSIFICACAO = [
  ["reino", "Reino"],
  ["filo", "Filo"],
  ["classe", "Classe"],
  ["ordem", "Ordem"],
  ["familia", "Família"],
  ["genero", "Gênero"],
] as const;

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

  if (!resultado) return <p role="status" className="py-16 text-center text-sm text-tinta-600">Carregando o perfil da espécie…</p>;
  if (resultado.tipo === "indisponivel") return <Aviso titulo="Perfil temporariamente indisponível." texto={MENSAGEM_INDISPONIVEL} />;
  if (resultado.tipo === "nao_encontrado") return <Aviso titulo="Espécie não encontrada." texto="Não há espécie com esse identificador na base pública do Bem-te-vi. Use a busca para encontrar pelo nome." />;
  if (resultado.tipo === "erro") return <Aviso titulo="Não foi possível carregar o perfil." texto={resultado.mensagem} />;

  const { especie, referencia } = resultado.resposta.dados;
  const aceito = especie.nomes_cientificos.find((n) => n.status === "aceito");
  const sinonimos = especie.nomes_cientificos.filter((n) => n.status === "sinonimo");
  const provisoria = referencia.codigo === "gbif-taxonomia";

  return (
    <article aria-labelledby="especie-titulo" className="space-y-8">
      <header className="rounded-painel border border-linha bg-white p-6 shadow-cartao sm:p-8">
        <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
          <span className="rounded-full bg-verde-50 px-2.5 py-1 text-verde-800">{ROTULO_GRUPO[especie.grupo] ?? especie.grupo}</span>
          {especie.sensivel && <span className="rounded-full bg-laranja-50 px-2.5 py-1 text-laranja-600">espécie sensível</span>}
          {especie.classificacao.familia && <span className="text-tinta-500">{especie.classificacao.familia}</span>}
        </div>
        <h1 id="especie-titulo" className="mt-3 font-display text-3xl font-extrabold italic tracking-[-0.02em] text-verde-950 sm:text-5xl">
          {especie.nome}
        </h1>
        {aceito?.autoria && <p className="mt-1 text-base text-tinta-600">{aceito.autoria}</p>}
        <p className="mt-4 text-base text-tinta-800">
          {especie.nomes_populares.length ? (
            <>
              <span className="font-semibold">Nomes populares: </span>
              {especie.nomes_populares.slice(0, 12).map((n) => n.nome).join(", ")}
              {especie.nomes_populares.length > 12 && ` e mais ${especie.nomes_populares.length - 12}`}
            </>
          ) : (
            <span className="text-tinta-600">
              Nome popular não disponível na referência taxonômica
              {provisoria ? " (a taxonomia do GBIF usada para a fauna não traz nomes populares)" : ""}.
            </span>
          )}
        </p>
        <dl className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Numero rotulo="registros públicos" valor={formatoNumero.format(especie.ocorrencias_publicas)} />
          <Numero rotulo="municípios com registro" valor={formatoNumero.format(especie.municipios_com_registro)} />
          <Numero rotulo="sinônimos na referência" valor={formatoNumero.format(sinonimos.length)} />
          <Numero rotulo="identificador na referência" valor={especie.taxon_id ?? "—"} />
        </dl>
        {especie.sensivel && (
          <p className="mt-5 rounded-xl bg-laranja-50 px-4 py-3 text-sm text-tinta-800">
            Espécie sensível: os registros públicos aparecem só por município, sem células nem link para o registro individual.
          </p>
        )}
      </header>

      <div className="grid gap-8 lg:grid-cols-2">
        <section aria-labelledby="classificacao-titulo" className="rounded-painel border border-linha bg-white p-6">
          <h2 id="classificacao-titulo" className="font-display text-xl font-bold text-verde-950">
            Classificação taxonômica
          </h2>
          <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-3 text-sm">
            {CLASSIFICACAO.map(([k, rotulo]) => (
              <div key={k}>
                <dt className="font-mono text-[0.68rem] uppercase tracking-[0.14em] text-tinta-500">{rotulo}</dt>
                <dd className={especie.classificacao[k] ? "mt-0.5 text-tinta-800" : "mt-0.5 text-tinta-500"}>{especie.classificacao[k] ?? "não informado"}</dd>
              </div>
            ))}
          </dl>
          <h3 className="mt-6 text-sm font-semibold text-tinta-800">Sinônimos</h3>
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

        <section aria-labelledby="referencia-titulo" className="rounded-painel border border-linha bg-white p-6">
          <h2 id="referencia-titulo" className="font-display text-xl font-bold text-verde-950">
            Dados da referência taxonômica
          </h2>
          <p className="mt-1 text-xs text-tinta-500">Informação original, como recebida da referência.</p>
          {especie.perfil && (
            <dl className="mt-4 space-y-2 text-sm">
              {([["formas_de_vida", "Formas de vida"], ["habitats", "Hábitats"], ["vegetacao", "Vegetação"]] as const).map(([k, rotulo]) =>
                especie.perfil![k].length ? (
                  <div key={k}>
                    <dt className="font-semibold text-tinta-800">{rotulo}</dt>
                    <dd className="text-tinta-600">{especie.perfil![k].join(", ")}</dd>
                  </div>
                ) : null,
              )}
            </dl>
          )}
          {especie.distribuicao.length > 0 ? (
            <div className="mt-4 text-sm">
              <p className="font-semibold text-tinta-800">Distribuição segundo a referência</p>
              <ul className="mt-1 space-y-1 text-tinta-600">
                {especie.distribuicao.slice(0, 12).map((d) => (
                  <li key={d.local}>
                    {d.local}
                    {[d.origem, d.endemismo, d.dominios.join(", ")].filter(Boolean).length > 0 && ` — ${[d.origem, d.endemismo, d.dominios.join(", ")].filter(Boolean).join("; ")}`}
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            !especie.perfil && <p className="mt-4 text-sm text-tinta-500">A referência não traz perfil nem distribuição para esta espécie.</p>
          )}
          <div className="mt-5 border-t border-linha pt-4 text-xs leading-relaxed text-tinta-500">
            <p>
              <span className="font-semibold text-tinta-600">Fonte:</span> {referencia.nome ?? "não informada"}
              {referencia.versao ? `, versão ${referencia.versao}` : ""}
              {referencia.termos_de_uso ? ` — ${referencia.termos_de_uso}` : ""}.
            </p>
            {referencia.citacao && <p className="mt-1">{referencia.citacao}</p>}
            {referencia.doi && (
              <p className="mt-1">
                DOI{" "}
                <a href={`https://doi.org/${referencia.doi}`} className="underline underline-offset-2 hover:text-verde-800" rel="noopener" target="_blank">
                  {referencia.doi}
                </a>
              </p>
            )}
            {referencia.nota && <p className="mt-1">{referencia.nota}</p>}
          </div>
        </section>
      </div>

      {especie.ocorrencias_publicas > 0 ? (
        <>
          <ExploradorMapa especie={{ id: especie.id, nome: especie.nome }} titulo="Onde há registros públicos" />
          <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]">
            <MunicipiosDaEspecie id={especie.id} />
            <RegistrosDaEspecie id={especie.id} sensivel={especie.sensivel} />
          </div>
        </>
      ) : (
        <Aviso titulo="Nenhum registro público desta espécie." texto="A espécie consta na referência taxonômica, mas nenhum registro dos conjuntos de dados aprovados foi conciliado com ela. Isso não significa que ela não ocorra em Mato Grosso." />
      )}

      <section aria-labelledby="limitacoes-titulo" className="rounded-painel border border-linha bg-papel-50 p-6">
        <h2 id="limitacoes-titulo" className="font-display text-xl font-bold text-verde-950">
          Limitações destes dados
        </h2>
        <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-tinta-600">
          <li>Só entram registros de conjuntos de dados aprovados para publicação. Ausência de registro não é ausência da espécie.</li>
          <li>Registros cujo nome não foi conciliado com a referência taxonômica não aparecem aqui, embora contem no total de registros.</li>
          <li>Coordenadas exatas nunca são publicadas: cada registro aparece numa célula de 0,1° (cerca de 11 km) ou, se sensível, só no município.</li>
          {provisoria && <li>A taxonomia da fauna vem do GBIF, usada como referência provisória, e não traz nomes populares.</li>}
        </ul>
      </section>
    </article>
  );
}

function Numero({ rotulo, valor }: { rotulo: string; valor: string }) {
  return (
    <div className="rounded-xl bg-papel-50 px-3 py-3">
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

function MunicipiosDaEspecie({ id }: { id: number }) {
  const [r, setR] = useState<Resultado<Municipios> | null>(null);
  useEffect(() => {
    const controle = new AbortController();
    obterApi<Municipios>(`/api/v1/distribuicao/municipios?especie=${id}`, controle.signal).then(setR).catch(() => {});
    return () => controle.abort();
  }, [id]);
  const lista = r?.tipo === "ok" ? [...r.resposta.dados.municipios].sort((a, b) => b.registros - a.registros) : [];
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
        <ol className="mt-3 max-h-96 divide-y divide-linha overflow-y-auto text-sm">
          {lista.map((m) => (
            <li key={m.codigo} className="flex justify-between gap-3 py-2">
              <span className="text-tinta-800">{m.nome ?? m.codigo}</span>
              <span className="font-mono text-xs text-tinta-600">{formatoNumero.format(m.registros)}</span>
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
                  {o.municipio?.nome ?? "Município não informado"} · {o.data_evento ?? o.ano ?? "data não informada"}
                  {o.base_do_registro && <span className="text-tinta-500"> · {o.base_do_registro}</span>}
                </p>
                <p className="mt-0.5 text-xs text-tinta-500">
                  {o.conjunto.titulo}
                  {o.conjunto.publicador ? ` — ${o.conjunto.publicador}` : ""} · {o.licenca}
                  {o.nome_recebido && <> · recebido como <i>{o.nome_recebido}</i></>}
                  {o.url_origem && !sensivel && (
                    <>
                      {" · "}
                      <a href={o.url_origem} rel="noopener" target="_blank" className="underline underline-offset-2 hover:text-verde-800">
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
        <a href="/api/v1/fontes" className="underline underline-offset-2 hover:text-verde-800">
          /api/v1/fontes
        </a>
        .
      </p>
    </section>
  );
}
