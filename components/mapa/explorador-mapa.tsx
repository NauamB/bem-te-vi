"use client";

// Explorador territorial: mapa de Mato Grosso com a distribuição dos registros públicos por município ou por célula
// de 0,1°, filtros por grupo e por ano, seleção de município (no mapa ou na lista) e créditos das fontes. Tudo vem
// da API pública; com o banco indisponível, a interface diz isso e não desenha contagens.
import Link from "next/link";
import { type FormEvent, useEffect, useId, useMemo, useState } from "react";
import {
  consultaDoFiltro, type FiltroPublico, type FonteCitada, formatoNumero, MENSAGEM_INDISPONIVEL, obterApi, type Resultado,
} from "@/lib/cliente/api-publica";
import { type CelulaDistribuicao, type ContagemMunicipio, MapaMatoGrosso, type MunicipioMalha } from "./mapa-mato-grosso";

type Malha = { type: "FeatureCollection"; features: MunicipioMalha[] };
type Celulas = { type: "FeatureCollection"; features: CelulaDistribuicao[]; registros_so_por_municipio: number };
type Municipios = { municipios: ContagemMunicipio[]; registros_sem_municipio: number };
type Ocorrencia = {
  id: number;
  especie: { id: number; nome: string } | null;
  nome_recebido: string;
  ano: number | null;
  protecao: "celula_0_1_grau" | "municipio";
  licenca: string;
  conjunto: { titulo: string; publicador: string | null };
  url_origem: string | null;
};

// A malha é a mesma para todas as consultas: uma requisição por visita.
let malhaEmCurso: Promise<Resultado<Malha>> | null = null;
const obterMalha = () => {
  malhaEmCurso ??= obterApi<Malha>("/api/v1/territorio/municipios").then((r) => {
    if (r.tipo !== "ok") malhaEmCurso = null;
    return r;
  });
  return malhaEmCurso;
};

type Dados = { municipios: Municipios; celulas: Celulas; fontes: FonteCitada[] };
type Estado = { tipo: "carregando" } | { tipo: "indisponivel" } | { tipo: "erro"; mensagem: string } | { tipo: "ok"; dados: Dados };

const GRUPOS = [
  { valor: "", rotulo: "Todos" },
  { valor: "flora", rotulo: "Flora" },
  { valor: "fauna", rotulo: "Fauna" },
] as const;

export function ExploradorMapa({ especie, titulo = "Distribuição dos registros públicos" }: { especie?: { id: number; nome: string }; titulo?: string }) {
  const [malha, setMalha] = useState<Resultado<Malha> | null>(null);
  const [filtro, setFiltro] = useState<FiltroPublico>(especie ? { especie: especie.id } : {});
  const [rascunho, setRascunho] = useState({ grupo: "", anoDe: "", anoAte: "" });
  const [aviso, setAviso] = useState<string | null>(null);
  const [camada, setCamada] = useState<"municipios" | "celulas">("municipios");
  const [selecionado, setSelecionado] = useState<string | null>(null);
  const [resposta, setResposta] = useState<{ chave: string; estado: Estado } | null>(null);
  const idSelecao = useId();
  const chave = consultaDoFiltro(filtro);

  useEffect(() => {
    let ativo = true;
    void obterMalha().then((r) => ativo && setMalha(r));
    return () => {
      ativo = false;
    };
  }, []);

  useEffect(() => {
    const controle = new AbortController();
    void (async () => {
      const [m, c] = await Promise.all([
        obterApi<Municipios>(`/api/v1/distribuicao/municipios${chave}`, controle.signal),
        obterApi<Celulas>(`/api/v1/distribuicao/celulas${chave}`, controle.signal),
      ]);
      const falha = [m, c].find((r) => r.tipo !== "ok");
      const estado: Estado =
        m.tipo === "ok" && c.tipo === "ok"
          ? { tipo: "ok", dados: { municipios: m.resposta.dados, celulas: c.resposta.dados, fontes: m.resposta.metadados.fontes } }
          : falha?.tipo === "indisponivel"
            ? { tipo: "indisponivel" }
            : { tipo: "erro", mensagem: falha && "mensagem" in falha ? falha.mensagem : "Não foi possível consultar os dados." };
      setResposta({ chave, estado });
    })().catch(() => {});
    return () => controle.abort();
  }, [chave]);

  const estado = useMemo<Estado>(() => (resposta?.chave === chave ? resposta.estado : { tipo: "carregando" }), [resposta, chave]);
  const contagens = useMemo(
    () => new Map(estado.tipo === "ok" ? estado.dados.municipios.municipios.map((m) => [m.codigo, m]) : []),
    [estado],
  );
  const municipiosMalha = useMemo(() => (malha?.tipo === "ok" ? malha.resposta.dados.features : []), [malha]);
  const nomes = useMemo(() => [...municipiosMalha].map((m) => m.properties).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR")), [municipiosMalha]);

  const aplicar = (e: FormEvent) => {
    e.preventDefault();
    const anoDe = rascunho.anoDe ? Number(rascunho.anoDe) : undefined;
    const anoAte = rascunho.anoAte ? Number(rascunho.anoAte) : undefined;
    for (const a of [anoDe, anoAte]) {
      if (a !== undefined && (!Number.isInteger(a) || a < 1000 || a > 2100)) {
        setAviso("Informe o ano com 4 dígitos.");
        return;
      }
    }
    if (anoDe !== undefined && anoAte !== undefined && anoDe > anoAte) {
      setAviso("O ano inicial não pode ser maior que o final.");
      return;
    }
    setAviso(null);
    setFiltro({ ...(especie ? { especie: especie.id } : {}), grupo: rascunho.grupo || undefined, ano_de: anoDe, ano_ate: anoAte });
  };

  const totais =
    estado.tipo === "ok"
      ? {
          registros: estado.dados.municipios.municipios.reduce((s, m) => s + m.registros, 0) + estado.dados.municipios.registros_sem_municipio,
          municipios: estado.dados.municipios.municipios.filter((m) => m.registros > 0).length,
          celulas: estado.dados.celulas.features.length,
          soMunicipio: estado.dados.celulas.registros_so_por_municipio,
          semMunicipio: estado.dados.municipios.registros_sem_municipio,
        }
      : null;
  const selecao = selecionado ? { ...nomes.find((n) => n.codigo === selecionado), contagem: contagens.get(selecionado) } : null;
  const fontesMalha = malha?.tipo === "ok" ? malha.resposta.metadados.fontes : [];

  return (
    <section aria-labelledby={`${idSelecao}-titulo`} className="rounded-painel border border-linha bg-white p-5 shadow-cartao sm:p-7">
      <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
        <h2 id={`${idSelecao}-titulo`} className="font-display text-xl font-bold text-verde-950">
          {titulo}
        </h2>
        {totais && (
          <p className="text-sm text-tinta-600" aria-live="polite">
            <strong className="font-semibold text-tinta-950">{formatoNumero.format(totais.registros)}</strong> registros em{" "}
            <strong className="font-semibold text-tinta-950">{formatoNumero.format(totais.municipios)}</strong> municípios
          </p>
        )}
      </div>

      <form onSubmit={aplicar} aria-label="Filtros do mapa" className="mt-5 flex flex-wrap items-end gap-x-5 gap-y-4">
        {!especie && (
          <fieldset>
            <legend className="font-mono text-[0.68rem] font-medium uppercase tracking-[0.14em] text-tinta-500">Grupo</legend>
            <div className="mt-2 flex gap-1.5">
              {GRUPOS.map((g) => (
                <label key={g.rotulo} className="cursor-pointer">
                  <input type="radio" name={`${idSelecao}-grupo`} value={g.valor} checked={rascunho.grupo === g.valor} onChange={() => setRascunho((r) => ({ ...r, grupo: g.valor }))} className="peer sr-only" />
                  <span className="inline-flex min-h-11 items-center rounded-full border border-linha px-3.5 text-sm font-medium text-tinta-600 transition-colors peer-checked:border-verde-800 peer-checked:bg-verde-800 peer-checked:text-white peer-focus-visible:outline-3 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-laranja-600 hover:border-verde-800">
                    {g.rotulo}
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
        )}
        <div className="flex items-end gap-2">
          {(["anoDe", "anoAte"] as const).map((k) => (
            <label key={k} className="block">
              <span className="font-mono text-[0.68rem] font-medium uppercase tracking-[0.14em] text-tinta-500">{k === "anoDe" ? "Ano de" : "Ano até"}</span>
              <input
                type="number"
                inputMode="numeric"
                min={1000}
                max={2100}
                placeholder={k === "anoDe" ? "2000" : "2026"}
                value={rascunho[k]}
                onChange={(e) => setRascunho((r) => ({ ...r, [k]: e.target.value }))}
                className="mt-2 block h-11 w-24 rounded-xl border border-linha bg-papel-50 px-3 text-sm text-tinta-950"
              />
            </label>
          ))}
        </div>
        <button type="submit" className="h-11 rounded-xl bg-verde-800 px-5 text-sm font-semibold text-white transition-colors hover:bg-verde-700">
          Aplicar filtros
        </button>
        <fieldset className="sm:ml-auto">
          <legend className="font-mono text-[0.68rem] font-medium uppercase tracking-[0.14em] text-tinta-500">Camada</legend>
          <div className="mt-2 flex gap-1.5">
            {([["municipios", "Municípios"], ["celulas", "Células de 0,1°"]] as const).map(([v, r]) => (
              <label key={v} className="cursor-pointer">
                <input type="radio" name={`${idSelecao}-camada`} value={v} checked={camada === v} onChange={() => setCamada(v)} className="peer sr-only" />
                <span className="inline-flex min-h-11 items-center rounded-full border border-linha px-3.5 text-sm font-medium text-tinta-600 transition-colors peer-checked:border-agua-600 peer-checked:bg-agua-600 peer-checked:text-white peer-focus-visible:outline-3 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-laranja-600 hover:border-agua-600">
                  {r}
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      </form>
      {aviso && (
        <p role="alert" className="mt-3 text-sm font-medium text-laranja-600">
          {aviso}
        </p>
      )}

      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <div className="min-w-0">
          {malha === null || (estado.tipo === "carregando" && malha.tipo === "ok") ? (
            <p className="flex aspect-[4/3] items-center justify-center rounded-cartao bg-papel-50 text-sm text-tinta-600" role="status">
              Carregando o mapa…
            </p>
          ) : malha.tipo === "indisponivel" || estado.tipo === "indisponivel" ? (
            <Indisponivel />
          ) : malha.tipo !== "ok" || estado.tipo !== "ok" ? (
            <p role="alert" className="rounded-cartao border border-linha bg-papel-50 p-6 text-sm text-tinta-800">
              {malha.tipo !== "ok" && "mensagem" in malha ? malha.mensagem : estado.tipo === "erro" ? estado.mensagem : "Não foi possível consultar os dados."}
            </p>
          ) : (
            <MapaMatoGrosso
              municipios={municipiosMalha}
              camada={camada}
              contagens={contagens}
              celulas={estado.dados.celulas.features}
              selecionado={selecionado}
              onSelecionar={setSelecionado}
              rotulo={`Mapa de Mato Grosso com ${formatoNumero.format(totais?.registros ?? 0)} registros públicos${especie ? ` de ${especie.nome}` : ""}, por ${camada === "municipios" ? "município" : "célula de 0,1°"}. Use a lista de municípios ao lado para selecionar pelo teclado.`}
            />
          )}
        </div>

        <div className="min-w-0 space-y-4">
          <label className="block">
            <span className="font-mono text-[0.68rem] font-medium uppercase tracking-[0.14em] text-tinta-500">Município</span>
            <select
              value={selecionado ?? ""}
              onChange={(e) => setSelecionado(e.target.value || null)}
              disabled={!nomes.length}
              className="mt-2 block h-11 w-full min-w-0 rounded-xl border border-linha bg-papel-50 px-3 text-sm text-tinta-950 disabled:bg-papel-100 disabled:text-tinta-500"
            >
              <option value="">{nomes.length ? `Todos os ${nomes.length} municípios` : "Malha municipal indisponível"}</option>
              {nomes.map((n) => (
                <option key={n.codigo} value={n.codigo}>
                  {n.nome}
                </option>
              ))}
            </select>
          </label>

          {selecao?.codigo ? (
            <PainelMunicipio codigo={selecao.codigo} nome={selecao.nome ?? ""} contagem={selecao.contagem} filtro={filtro} />
          ) : (
            totais && (
              <dl className="grid grid-cols-2 gap-3 text-sm">
                <Numero rotulo="células de 0,1°" valor={totais.celulas} />
                <Numero rotulo="só por município" valor={totais.soMunicipio} />
                {totais.semMunicipio > 0 && <Numero rotulo="sem município" valor={totais.semMunicipio} />}
              </dl>
            )
          )}

          <p className="text-xs leading-relaxed text-tinta-500">
            Registros sensíveis aparecem só no município, nunca em células. Coordenadas exatas não são publicadas. Ausência de registro não significa
            ausência da espécie: só entram conjuntos de dados aprovados.
          </p>
        </div>
      </div>

      <Creditos fontesMalha={fontesMalha} fontesRegistros={estado.tipo === "ok" ? estado.dados.fontes : []} />
    </section>
  );
}

function Numero({ rotulo, valor }: { rotulo: string; valor: number }) {
  return (
    <div className="rounded-xl bg-papel-50 px-3 py-2.5">
      <dt className="font-mono text-[0.65rem] uppercase tracking-[0.12em] text-tinta-500">{rotulo}</dt>
      <dd className="mt-0.5 font-display text-lg font-bold text-verde-900">{formatoNumero.format(valor)}</dd>
    </div>
  );
}

function PainelMunicipio({ codigo, nome, contagem, filtro }: { codigo: string; nome: string; contagem?: ContagemMunicipio; filtro: FiltroPublico }) {
  const consulta = consultaDoFiltro({ ...filtro, municipio: codigo }, { limite: "8" });
  const [r, setR] = useState<{ chave: string; resultado: Resultado<{ ocorrencias: Ocorrencia[] }> } | null>(null);
  useEffect(() => {
    const controle = new AbortController();
    obterApi<{ ocorrencias: Ocorrencia[] }>(`/api/v1/ocorrencias${consulta}`, controle.signal)
      .then((resultado) => setR({ chave: consulta, resultado }))
      .catch(() => {});
    return () => controle.abort();
  }, [consulta]);
  const resultado = r?.chave === consulta ? r.resultado : null;
  return (
    <div className="rounded-cartao border border-laranja-300 bg-laranja-50/50 p-4" aria-live="polite">
      <p className="font-display text-lg font-bold text-verde-950">{nome}</p>
      <p className="font-mono text-[0.65rem] uppercase tracking-[0.12em] text-tinta-500">código IBGE {codigo}</p>
      <dl className="mt-3 grid grid-cols-2 gap-3 text-sm">
        <Numero rotulo="registros" valor={contagem?.registros ?? 0} />
        <Numero rotulo="espécies conciliadas" valor={contagem?.especies ?? 0} />
      </dl>
      {contagem && contagem.registros_so_por_municipio > 0 && (
        <p className="mt-2 text-xs text-tinta-600">{formatoNumero.format(contagem.registros_so_por_municipio)} desses registros são sensíveis e aparecem só por município.</p>
      )}
      {(contagem?.registros ?? 0) > 0 && (
        <div className="mt-4">
          <p className="text-xs font-semibold text-tinta-800">Alguns registros (os primeiros pelo identificador)</p>
          {!resultado ? (
            <p className="mt-2 text-xs text-tinta-600">Carregando…</p>
          ) : resultado.tipo !== "ok" ? (
            <p className="mt-2 text-xs text-tinta-600">{resultado.tipo === "indisponivel" ? MENSAGEM_INDISPONIVEL : "mensagem" in resultado ? resultado.mensagem : ""}</p>
          ) : (
            <ul className="mt-2 space-y-1.5 text-xs">
              {resultado.resposta.dados.ocorrencias.map((o) => (
                <li key={o.id} className="leading-snug text-tinta-600">
                  {o.especie ? (
                    <Link href={`/especies/${o.especie.id}`} className="font-semibold italic text-verde-800 underline-offset-2 hover:underline">
                      {o.especie.nome}
                    </Link>
                  ) : (
                    <span className="italic text-tinta-800">{o.nome_recebido} (nome não conciliado)</span>
                  )}
                  {o.ano ? ` · ${o.ano}` : ""} · {o.licenca}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

function Indisponivel() {
  return (
    <div role="status" className="rounded-cartao border border-laranja-300 bg-laranja-50 p-6">
      <p className="font-display text-lg font-bold text-verde-950">Mapa temporariamente indisponível.</p>
      <p className="mt-2 text-sm leading-relaxed text-tinta-600">{MENSAGEM_INDISPONIVEL}</p>
    </div>
  );
}

function Creditos({ fontesMalha, fontesRegistros }: { fontesMalha: FonteCitada[]; fontesRegistros: FonteCitada[] }) {
  if (!fontesMalha.length && !fontesRegistros.length) return null;
  return (
    <div className="mt-6 border-t border-linha pt-4 text-xs leading-relaxed text-tinta-500">
      {fontesMalha.map((f) => (
        <p key={f.titulo}>
          <span className="font-semibold text-tinta-600">Território:</span> {f.titulo}
          {f.licenca ? ` — ${f.licenca}` : ""}. Malha simplificada só para desenho; não serve para medir áreas ou limites.
        </p>
      ))}
      {fontesRegistros.length > 0 && (
        <p className="mt-1">
          <span className="font-semibold text-tinta-600">Registros:</span>{" "}
          {fontesRegistros.map((f, i) => (
            <span key={`${f.titulo}-${i}`}>
              {i > 0 && "; "}
              {f.titulo}
              {f.doi && (
                <>
                  {" "}
                  (DOI{" "}
                  <a href={`https://doi.org/${f.doi}`} className="underline underline-offset-2 hover:text-verde-800" rel="noopener" target="_blank">
                    {f.doi}
                  </a>
                  )
                </>
              )}
            </span>
          ))}
          . Conjuntos de dados, publicadores e licenças em{" "}
          <a href="/api/v1/fontes" className="underline underline-offset-2 hover:text-verde-800">
            /api/v1/fontes
          </a>
          .
        </p>
      )}
    </div>
  );
}

