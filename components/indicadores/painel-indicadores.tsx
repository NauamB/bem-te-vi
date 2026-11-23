"use client";

// Indicadores dinâmicos da camada pública, lidos de /api/v1/indicadores e /api/v1/distribuicao/municipios.
// Dado derivado: contagens dos registros de conjuntos aprovados. Nenhum número fixo: sem API, a página diz que os
// indicadores estão indisponíveis.
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { formatoNumero, MENSAGEM_INDISPONIVEL, obterApi, type Metadados, type Resultado, ROTULO_GRUPO } from "@/lib/cliente/api-publica";

type Indicadores = {
  registros: number;
  especies: number;
  municipios: number;
  conjuntos: number;
  registros_so_por_municipio: number;
  registros_sem_especie: number;
  registros_sem_ano: number;
  anos: { minimo: number | null; maximo: number | null };
  por_grupo: { grupo: string; registros: number; especies: number }[];
  por_ano: { ano: number; grupo: string; registros: number }[];
  por_licenca: { licenca: string; registros: number }[];
};
type Municipios = { municipios: { codigo: string; nome: string | null; registros: number; especies: number }[] };

// Cores categóricas dos grupos (verde, azul e laranja da marca), validadas para daltonismo e contraste.
export const COR_GRUPO: Record<string, string> = { flora: "#1b6b3a", fauna: "#2f6fd6", fungos: "#e0730f", outros: "#5f6f65" };
const ORDEM_GRUPOS = ["flora", "fauna", "fungos", "outros"];
const TOTAL_MUNICIPIOS_MT = 142; // malha municipal do IBGE 2025

export function PainelIndicadores() {
  const [ind, setInd] = useState<Resultado<Indicadores> | null>(null);
  const [mun, setMun] = useState<Resultado<Municipios> | null>(null);
  useEffect(() => {
    const controle = new AbortController();
    obterApi<Indicadores>("/api/v1/indicadores", controle.signal).then(setInd).catch(() => {});
    obterApi<Municipios>("/api/v1/distribuicao/municipios", controle.signal).then(setMun).catch(() => {});
    return () => controle.abort();
  }, []);

  if (!ind) return <p role="status" className="py-16 text-center text-sm text-tinta-600">Calculando os indicadores…</p>;
  if (ind.tipo !== "ok") {
    return (
      <div role="status" className="rounded-cartao border border-laranja-300 bg-laranja-50 p-6">
        <p className="font-display text-lg font-bold text-verde-950">Indicadores temporariamente indisponíveis.</p>
        <p className="mt-2 text-sm leading-relaxed text-tinta-600">{ind.tipo === "indisponivel" ? MENSAGEM_INDISPONIVEL : "mensagem" in ind ? ind.mensagem : ""}</p>
      </div>
    );
  }
  const d = ind.resposta.dados;
  const pct = (n: number) => `${((n / Math.max(d.registros, 1)) * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;

  return (
    <div className="space-y-10">
      <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Bloco rotulo="Registros públicos" valor={d.registros} nota={d.anos.minimo ? `de ${d.anos.minimo} a ${d.anos.maximo}` : undefined} />
        <Bloco rotulo="Espécies conciliadas" valor={d.especies} nota="com ao menos um registro público" />
        <Bloco rotulo="Municípios com registros" valor={d.municipios} nota={`de ${TOTAL_MUNICIPIOS_MT} em Mato Grosso`} />
        <Bloco rotulo="Conjuntos de dados" valor={d.conjuntos} nota="aprovados para publicação" />
      </dl>

      <section aria-labelledby="grupos-titulo" className="rounded-painel border border-linha bg-white p-6 sm:p-7">
        <h2 id="grupos-titulo" className="font-display text-xl font-bold text-verde-950">
          Flora e fauna
        </h2>
        <ul className="mt-5 space-y-4">
          {[...d.por_grupo].sort((a, b) => ORDEM_GRUPOS.indexOf(a.grupo) - ORDEM_GRUPOS.indexOf(b.grupo)).map((g) => (
            <li key={g.grupo}>
              <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
                <span className="flex items-center gap-2 font-semibold text-tinta-950">
                  <span aria-hidden className="h-3 w-3 rounded-full" style={{ background: COR_GRUPO[g.grupo] }} />
                  {ROTULO_GRUPO[g.grupo] ?? g.grupo}
                </span>
                <span className="text-tinta-600">
                  {formatoNumero.format(g.registros)} registros ({pct(g.registros)}) · {formatoNumero.format(g.especies)} {g.especies === 1 ? "espécie" : "espécies"}
                </span>
              </div>
              <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-papel-100">
                <div className="h-full rounded-full" style={{ width: pct(g.registros).replace(",", "."), background: COR_GRUPO[g.grupo] }} />
              </div>
            </li>
          ))}
        </ul>
        {!d.por_grupo.some((g) => g.grupo === "fungos") && (
          <p className="mt-4 text-xs text-tinta-500">Fungos: a busca encontra nomes de fungos da Flora e Funga do Brasil, mas não há registros públicos de fungos.</p>
        )}
      </section>

      <EvolucaoTemporal porAno={d.por_ano} />

      <section aria-labelledby="territorio-titulo" className="rounded-painel border border-linha bg-white p-6 sm:p-7">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="territorio-titulo" className="font-display text-xl font-bold text-verde-950">
            Distribuição territorial
          </h2>
          <Link href="/mapa" className="text-sm font-semibold text-verde-800 underline-offset-2 hover:underline">
            Ver no mapa
          </Link>
        </div>
        <MunicipiosMaisRegistrados resultado={mun} />
      </section>

      <section aria-labelledby="limitacoes-titulo" className="rounded-painel border border-linha bg-papel-50 p-6 sm:p-7">
        <h2 id="limitacoes-titulo" className="font-display text-xl font-bold text-verde-950">
          Limitações metodológicas
        </h2>
        <ul className="mt-4 list-disc space-y-2 pl-5 text-sm leading-relaxed text-tinta-600">
          <li>
            <strong className="text-tinta-800">{formatoNumero.format(d.registros_sem_especie)} registros ({pct(d.registros_sem_especie)})</strong> não estão ligados a uma
            espécie da referência taxonômica: contam no total de registros, mas não nas contagens de espécies.
          </li>
          <li>
            <strong className="text-tinta-800">{formatoNumero.format(d.registros_so_por_municipio)} registros</strong> são sensíveis ou foram generalizados na fonte e
            aparecem só por município, sem célula.
          </li>
          {d.registros_sem_ano > 0 && <li>{formatoNumero.format(d.registros_sem_ano)} registros não têm ano e ficam fora da evolução temporal.</li>}
          <li>Só entram conjuntos de dados aprovados para publicação; a quantidade de registros reflete o esforço de coleta, não a abundância das espécies.</li>
          <li>A taxonomia da fauna vem do GBIF, como referência provisória.</li>
        </ul>
        <h3 className="mt-6 text-sm font-semibold text-tinta-800">Licenças dos registros</h3>
        <ul className="mt-2 flex flex-wrap gap-2 text-xs">
          {d.por_licenca.map((l) => (
            <li key={l.licenca} className="rounded-full border border-linha bg-white px-3 py-1 text-tinta-600">
              {l.licenca}: {formatoNumero.format(l.registros)}
            </li>
          ))}
        </ul>
        <Fontes metadados={ind.resposta.metadados} />
      </section>
    </div>
  );
}

function Bloco({ rotulo, valor, nota }: { rotulo: string; valor: number; nota?: string }) {
  return (
    <div className="rounded-cartao border border-linha bg-white p-5">
      <dt className="font-mono text-xs uppercase tracking-[0.14em] text-tinta-500">{rotulo}</dt>
      <dd className="mt-2 font-display text-4xl font-extrabold tracking-[-0.03em] text-verde-800">{formatoNumero.format(valor)}</dd>
      {nota && <dd className="mt-1 text-xs text-tinta-500">{nota}</dd>}
    </div>
  );
}

function EvolucaoTemporal({ porAno }: { porAno: Indicadores["por_ano"] }) {
  const [foco, setFoco] = useState<number | null>(null);
  const { anos, grupos, maximo } = useMemo(() => {
    const porAnoMapa = new Map<number, Record<string, number>>();
    for (const a of porAno) porAnoMapa.set(a.ano, { ...(porAnoMapa.get(a.ano) ?? {}), [a.grupo]: a.registros });
    const lista = porAno.length ? porAno.map((a) => a.ano) : [];
    const de = Math.min(...lista);
    const ate = Math.max(...lista);
    const anos = lista.length ? Array.from({ length: ate - de + 1 }, (_, i) => ({ ano: de + i, valores: porAnoMapa.get(de + i) ?? {} })) : [];
    const grupos = ORDEM_GRUPOS.filter((g) => porAno.some((a) => a.grupo === g));
    const maximo = Math.max(1, ...anos.map((a) => Object.values(a.valores).reduce((s, v) => s + v, 0)));
    return { anos, grupos, maximo };
  }, [porAno]);
  if (!anos.length) return null;

  const ALTURA = 220;
  // Passo "redondo" (1, 2 ou 5 × 10ⁿ) para cerca de quatro linhas de grade.
  const base = 10 ** Math.floor(Math.log10(Math.max(maximo / 4, 1)));
  const passo = [1, 2, 5, 10].map((m) => m * base).find((p) => p >= maximo / 4) ?? base * 10;
  const marcas = Array.from({ length: Math.floor(maximo / passo) + 1 }, (_, i) => i * passo);
  const focado = anos.find((a) => a.ano === foco);

  return (
    <section aria-labelledby="tempo-titulo" className="rounded-painel border border-linha bg-white p-6 sm:p-7">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 id="tempo-titulo" className="font-display text-xl font-bold text-verde-950">
          Registros por ano do evento
        </h2>
        <ul className="flex gap-4 text-xs text-tinta-600" aria-label="Legenda">
          {grupos.map((g) => (
            <li key={g} className="flex items-center gap-1.5">
              <span aria-hidden className="h-3 w-3 rounded-[3px]" style={{ background: COR_GRUPO[g] }} />
              {ROTULO_GRUPO[g]}
            </li>
          ))}
        </ul>
      </div>
      <p className="mt-1 text-xs text-tinta-500">Ano da coleta ou observação informado no registro.</p>
      <div className="relative mt-5 flex gap-2" onPointerLeave={() => setFoco(null)}>
        <div className="relative w-10 shrink-0 text-right font-mono text-[0.65rem] text-tinta-500" style={{ height: ALTURA }} aria-hidden>
          {marcas.map((m) => (
            <span key={m} className="absolute right-0 -translate-y-1/2" style={{ top: ALTURA - (m / maximo) * ALTURA }}>
              {formatoNumero.format(m)}
            </span>
          ))}
        </div>
        <div className="relative min-w-0 flex-1">
          <div className="pointer-events-none absolute inset-0" aria-hidden>
            {marcas.map((m) => (
              <div key={m} className="absolute inset-x-0 border-t border-linha" style={{ top: ALTURA - (m / maximo) * ALTURA }} />
            ))}
          </div>
          <div className="relative flex items-end gap-[2px]" style={{ height: ALTURA }} aria-hidden>
            {anos.map((a) => (
              <div key={a.ano} className="flex h-full flex-1 flex-col justify-end" onPointerEnter={() => setFoco(a.ano)}>
                <div className={`flex flex-col-reverse gap-[2px] overflow-hidden rounded-t-[4px] ${foco !== null && foco !== a.ano ? "opacity-55" : ""}`}>
                  {grupos.map((g) =>
                    a.valores[g] ? <div key={g} style={{ height: (a.valores[g] / maximo) * ALTURA - 2, background: COR_GRUPO[g] }} /> : null,
                  )}
                </div>
              </div>
            ))}
          </div>
          <div className="mt-1.5 flex justify-between font-mono text-[0.65rem] text-tinta-500" aria-hidden>
            <span>{anos[0].ano}</span>
            <span>{anos[Math.floor(anos.length / 2)].ano}</span>
            <span>{anos.at(-1)!.ano}</span>
          </div>
          {focado && (
            <div className="pointer-events-none absolute top-0 rounded-xl border border-linha bg-white px-3 py-2 text-xs shadow-elevado" style={{ left: `${((focado.ano - anos[0].ano + 0.5) / anos.length) * 100}%`, transform: focado.ano - anos[0].ano > anos.length / 2 ? "translateX(calc(-100% - 8px))" : "translateX(8px)" }}>
              <p className="font-semibold text-tinta-950">{focado.ano}</p>
              {grupos.map((g) => (
                <p key={g} className="text-tinta-600">
                  {ROTULO_GRUPO[g]}: {formatoNumero.format(focado.valores[g] ?? 0)}
                </p>
              ))}
            </div>
          )}
        </div>
      </div>
      <details className="mt-5 text-sm">
        <summary className="cursor-pointer font-semibold text-verde-800">Ver como tabela</summary>
        <div className="mt-3 max-h-80 overflow-auto">
          <table className="w-full text-left text-xs">
            <caption className="sr-only">Registros públicos por ano do evento e grupo</caption>
            <thead>
              <tr className="border-b border-linha text-tinta-500">
                <th scope="col" className="py-1.5 pr-4 font-medium">Ano</th>
                {grupos.map((g) => (
                  <th key={g} scope="col" className="py-1.5 pr-4 text-right font-medium">{ROTULO_GRUPO[g]}</th>
                ))}
                <th scope="col" className="py-1.5 text-right font-medium">Total</th>
              </tr>
            </thead>
            <tbody>
              {anos.map((a) => (
                <tr key={a.ano} className="border-b border-linha/60 text-tinta-800">
                  <th scope="row" className="py-1 pr-4 font-normal">{a.ano}</th>
                  {grupos.map((g) => (
                    <td key={g} className="py-1 pr-4 text-right font-mono">{formatoNumero.format(a.valores[g] ?? 0)}</td>
                  ))}
                  <td className="py-1 text-right font-mono">{formatoNumero.format(Object.values(a.valores).reduce((s, v) => s + v, 0))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  );
}

function MunicipiosMaisRegistrados({ resultado }: { resultado: Resultado<Municipios> | null }) {
  if (!resultado) return <p className="mt-3 text-sm text-tinta-600">Carregando…</p>;
  if (resultado.tipo !== "ok") return <p className="mt-3 text-sm text-tinta-600">{resultado.tipo === "indisponivel" ? MENSAGEM_INDISPONIVEL : "mensagem" in resultado ? resultado.mensagem : ""}</p>;
  const top = [...resultado.resposta.dados.municipios].sort((a, b) => b.registros - a.registros).slice(0, 10);
  const maximo = Math.max(1, ...top.map((m) => m.registros));
  return (
    <>
      <p className="mt-1 text-xs text-tinta-500">Os 10 municípios com mais registros públicos.</p>
      <ol className="mt-4 space-y-2.5">
        {top.map((m) => (
          <li key={m.codigo} className="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)_auto] items-center gap-3 text-sm sm:grid-cols-[minmax(0,12rem)_minmax(0,1fr)_auto]">
            <span className="truncate text-tinta-800">{m.nome ?? m.codigo}</span>
            <span className="h-2.5 overflow-hidden rounded-full bg-papel-100">
              <span className="block h-full rounded-full bg-verde-600" style={{ width: `${(m.registros / maximo) * 100}%` }} />
            </span>
            <span className="font-mono text-xs text-tinta-600">
              {formatoNumero.format(m.registros)} <span className="text-tinta-500">· {formatoNumero.format(m.especies)} esp.</span>
            </span>
          </li>
        ))}
      </ol>
    </>
  );
}

function Fontes({ metadados }: { metadados: Metadados }) {
  return (
    <div className="mt-6 border-t border-linha pt-4 text-xs leading-relaxed text-tinta-500">
      <p>
        <span className="font-semibold text-tinta-600">Natureza:</span> dado derivado (contagens). <span className="font-semibold text-tinta-600">Fontes:</span>{" "}
        {metadados.fontes.map((f) => f.titulo + (f.doi ? ` (DOI ${f.doi})` : "")).join("; ") || "não informadas"}.
      </p>
      <p className="mt-1">
        Lista completa de conjuntos de dados, publicadores e citações em{" "}
        <a href="/api/v1/fontes" className="underline underline-offset-2 hover:text-verde-800">
          /api/v1/fontes
        </a>
        .
      </p>
    </div>
  );
}
