"use client";

// Explorador territorial: mapa de Mato Grosso com a distribuição dos registros públicos por município ou por célula
// de 0,1°, filtros por espécie, grupo e período, seleção de município (no mapa ou na lista) e créditos das fontes.
// Tudo vem da API pública; com o banco indisponível, a interface diz isso e não desenha contagens.
// Na exploração (`principal`), a pesquisa de espécies entra como `painel` e o grupo vem de fora (o mesmo da pesquisa);
// no perfil, a espécie é fixa.
import Link from "next/link";
import { type FormEvent, type ReactNode, useEffect, useId, useMemo, useState } from "react";
import { Selo } from "@/components/ui/selo";
import {
  consultaDoFiltro, type FiltroPublico, type FonteCitada, formatoNumero, MENSAGEM_INDISPONIVEL, obterApi, type Resultado,
} from "@/lib/cliente/api-publica";
import { COBERTURA_FAUNA, ehFauna, textoSemRegistros } from "@/lib/conteudo/mensagens-registros";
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
// nome é null enquanto a página ainda busca o nome da espécie indicada na URL (o filtro já usa o id).
export type EspecieDoMapa = { id: number; nome: string | null };
export type Camada = "municipios" | "celulas";
// Estado do mapa que a página guarda na URL (a espécie e o grupo são tratados pela exploração).
export type EstadoDoMapa = { grupo?: string; ano_de?: number; ano_ate?: number; municipio: string | null; camada: Camada };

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

// Grupos com registros públicos (fungos ainda não têm registros publicados).
const GRUPOS = [
  { valor: "", rotulo: "Todos" },
  { valor: "flora", rotulo: "Flora" },
  { valor: "fauna", rotulo: "Fauna" },
] as const;
const ROTULO_CAMPO = "font-mono text-[0.68rem] font-medium uppercase tracking-[0.14em] text-tinta-500";

type Props = {
  especie?: EspecieDoMapa;
  titulo?: string;
  // Exploração: painel de pesquisa no topo da coluna lateral, grupo controlado de fora ("" = todos) e mapa dominante.
  principal?: boolean;
  painel?: ReactNode;
  grupo?: string;
  // Estado inicial (vindo da URL) e aviso de cada mudança, para a página atualizar a URL.
  inicial?: Partial<EstadoDoMapa>;
  onMudanca?: (estado: EstadoDoMapa) => void;
  // Espécie com divulgação geográfica limitada e com registros: o motivo, mostrado junto do mapa (regra de divulgação).
  avisoProtecao?: string | null;
  // Espécie sem nenhum registro na base (não só com os filtros atuais): grupo e sensibilidade, para o aviso de ausência.
  semRegistros?: { grupo: string; sensivel: boolean } | null;
};

export function ExploradorMapa({ especie, titulo = "Distribuição dos registros públicos", principal = false, painel, grupo: grupoExterno = "", inicial = {}, onMudanca, avisoProtecao = null, semRegistros = null }: Props) {
  const [malha, setMalha] = useState<Resultado<Malha> | null>(null);
  const [periodo, setPeriodo] = useState<{ grupo?: string; ano_de?: number; ano_ate?: number }>({ grupo: inicial.grupo, ano_de: inicial.ano_de, ano_ate: inicial.ano_ate });
  const [rascunho, setRascunho] = useState({ grupo: inicial.grupo ?? "", anoDe: inicial.ano_de ? String(inicial.ano_de) : "", anoAte: inicial.ano_ate ? String(inicial.ano_ate) : "" });
  const [aviso, setAviso] = useState<string | null>(null);
  const [camada, setCamada] = useState<Camada>(inicial.camada ?? "municipios");
  const [selecionado, setSelecionado] = useState<string | null>(inicial.municipio ?? null);
  // Troca de uma espécie por OUTRA: município selecionado e período da anterior saem, para o mapa não esconder
  // registros da nova (nem mostrar "0 registros" num município escolhido para outra espécie). Escolher a primeira
  // espécie ou voltar a todas mantém o filtro que a pessoa definiu.
  const [especieAnterior, setEspecieAnterior] = useState(especie?.id);
  if (especie?.id !== especieAnterior) {
    setEspecieAnterior(especie?.id);
    if (especie && especieAnterior !== undefined) {
      setSelecionado(null);
      setPeriodo((p) => ({ grupo: p.grupo }));
      setRascunho((r) => ({ ...r, anoDe: "", anoAte: "" }));
    }
  }
  const grupoAtual = principal ? grupoExterno || undefined : periodo.grupo;

  useEffect(() => {
    onMudanca?.({ grupo: grupoAtual, ano_de: periodo.ano_de, ano_ate: periodo.ano_ate, municipio: selecionado, camada });
  }, [grupoAtual, periodo, selecionado, camada, onMudanca]);
  const [resposta, setResposta] = useState<{ chave: string; estado: Estado } | null>(null);
  const idSelecao = useId();
  // Com espécie escolhida, o grupo não se aplica (a espécie já define o grupo).
  const filtro: FiltroPublico = especie
    ? { especie: especie.id, ano_de: periodo.ano_de, ano_ate: periodo.ano_ate }
    : { grupo: grupoAtual, ano_de: periodo.ano_de, ano_ate: periodo.ano_ate };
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
    setPeriodo({ grupo: principal ? undefined : rascunho.grupo || undefined, ano_de: anoDe, ano_ate: anoAte });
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

  // Na exploração, a ordem no documento (e no celular) é pesquisa → mapa → filtros complementares; no computador, a
  // grade põe pesquisa e filtros à esquerda e o mapa fixo à direita. No perfil, filtros e mapa lado a lado, como antes.
  const colunaFiltros = (
    <div className={`min-w-0 border-linha ${principal ? "space-y-5 border-t p-4 sm:p-5 lg:col-start-1 lg:row-start-2 lg:border-r lg:border-t-0" : "space-y-6 border-b p-5 sm:p-7 lg:border-b-0 lg:border-r"}`}>
      <form onSubmit={aplicar} aria-label="Filtros do mapa" className="space-y-5">
        {!especie && !principal && (
          <fieldset>
            <legend className={ROTULO_CAMPO}>Grupo</legend>
            <div className="mt-2 flex flex-wrap gap-1.5">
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
        <fieldset>
          <legend className={ROTULO_CAMPO}>Período (ano do registro)</legend>
          <div className="mt-2 flex items-end gap-2">
            {(["anoDe", "anoAte"] as const).map((k) => (
              <label key={k} className="block">
                <span className="text-xs text-tinta-600">{k === "anoDe" ? "Ano de" : "Ano até"}</span>
                <input
                  type="number"
                  inputMode="numeric"
                  min={1000}
                  max={2100}
                  placeholder={k === "anoDe" ? "2000" : "2026"}
                  value={rascunho[k]}
                  onChange={(e) => setRascunho((r) => ({ ...r, [k]: e.target.value }))}
                  className="mt-1 block h-11 w-24 rounded-xl border border-linha bg-papel-50 px-3 text-sm text-tinta-950"
                />
              </label>
            ))}
          </div>
        </fieldset>
        <button type="submit" className="h-11 w-full rounded-xl bg-verde-800 px-5 text-sm font-semibold text-white transition-colors hover:bg-verde-700">
          {principal ? "Aplicar período" : "Aplicar filtros"}
        </button>
        {aviso && (
          <p role="alert" className="text-sm font-medium text-laranja-600">
            {aviso}
          </p>
        )}
      </form>

      <label className="block">
        <span className={ROTULO_CAMPO}>Município</span>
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
          <>
            <dl className="grid grid-cols-2 gap-3 text-sm">
              <Numero rotulo="células de 0,1°" valor={totais.celulas} />
              <Numero rotulo="só por município" valor={totais.soMunicipio} />
              {totais.semMunicipio > 0 && <Numero rotulo="sem município" valor={totais.semMunicipio} />}
            </dl>
            <RankingMunicipios municipios={estado.tipo === "ok" ? estado.dados.municipios.municipios : []} onSelecionar={setSelecionado} />
          </>
        )
      )}
    </div>
  );
  const colunaMapa = (
    <div className={`min-w-0 ${principal ? "p-4 sm:p-5 lg:sticky lg:top-20 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:self-start" : "p-5 sm:p-7"}`}>
      <fieldset className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <legend className="sr-only">Camada</legend>
        <span className={ROTULO_CAMPO} aria-hidden="true">
          Camada
        </span>
        <div className="flex gap-1.5">
          {([["municipios", "Municípios"], ["celulas", "Células de 0,1°"]] as const).map(([v, r]) => (
            <label key={v} className="cursor-pointer">
              <input type="radio" name={`${idSelecao}-camada`} value={v} checked={camada === v} onChange={() => setCamada(v)} className="peer sr-only" />
              <span className="inline-flex min-h-11 items-center rounded-full border border-linha px-3.5 text-sm font-medium text-tinta-600 transition-colors peer-checked:border-azul-600 peer-checked:bg-azul-600 peer-checked:text-white peer-focus-visible:outline-3 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-laranja-600 hover:border-azul-600">
                {r}
              </span>
            </label>
          ))}
        </div>
      </fieldset>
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
        <>
        {especie && avisoProtecao && (
          <p role="note" className="mb-4 rounded-xl border border-laranja-300 bg-laranja-50 px-4 py-3 text-sm leading-relaxed text-tinta-800">
            <strong className="font-semibold">Visualização limitada ao município.</strong> {avisoProtecao}
          </p>
        )}
        {especie && semRegistros ? (
          <div role="status" data-aviso="sem-registros" className={`mb-4 rounded-xl border px-4 py-3 text-sm leading-relaxed text-tinta-800 ${semRegistros.sensivel ? "border-laranja-300 bg-laranja-50" : "border-linha bg-papel-50"}`}>
            <p>{textoSemRegistros(semRegistros)}</p>
            {ehFauna(semRegistros.grupo) && (
              <p className="mt-1.5 text-xs text-tinta-600">
                Fonte da cobertura: {COBERTURA_FAUNA.procedencia} (conferido em {COBERTURA_FAUNA.verificadoEm}).
              </p>
            )}
          </div>
        ) : totais?.registros === 0 && (
          <p role="status" className="mb-4 rounded-xl border border-linha bg-papel-50 px-4 py-3 text-sm leading-relaxed text-tinta-800">
            <strong className="font-semibold">Nenhum registro público com estes filtros.</strong>{" "}
            {periodo.ano_de || periodo.ano_ate ? "Amplie ou retire o período para ver mais registros. " : ""}
            Ausência de registro não significa ausência da espécie: só entram registros de conjuntos de dados aprovados.
          </p>
        )}
        <MapaMatoGrosso
          municipios={municipiosMalha}
          camada={camada}
          contagens={contagens}
          celulas={estado.dados.celulas.features}
          selecionado={selecionado}
          onSelecionar={setSelecionado}
          rotulo={`Mapa de Mato Grosso com ${formatoNumero.format(totais?.registros ?? 0)} ${totais?.registros === 1 ? "registro público" : "registros públicos"}${especie?.nome ? ` de ${especie.nome}` : ""}, por ${camada === "municipios" ? "município" : "célula de 0,1°"}. Use a lista de municípios para selecionar pelo teclado.`}
        />
        </>
      )}
      <p className="mt-4 text-xs leading-relaxed text-tinta-500">
        As cores mostram a concentração de <strong className="font-semibold text-tinta-600">registros</strong> (coletas e observações publicadas),
        não a abundância da espécie: mais registros costumam indicar mais esforço de coleta, não mais indivíduos. Registros sensíveis aparecem só no
        município, nunca em células. Coordenadas exatas não são publicadas. Ausência de registro não significa ausência da espécie.
      </p>
      <div className="mt-4 rounded-xl border border-dashed border-tinta-300 bg-papel-50 p-4 text-xs leading-relaxed text-tinta-600">
        <p className="font-semibold text-tinta-800">Comparação entre Amazônia, Cerrado e Pantanal: indisponível</p>
        <p className="mt-1">
          A delimitação oficial dos biomas (IBGE, edição 2025) não é desenhada nem usada para contar registros: os termos de uso dessa edição não
          foram localizados. Nenhum limite de bioma é aproximado no lugar dela.
        </p>
      </div>
    </div>
  );

  return (
    <section aria-labelledby={`${idSelecao}-titulo`} className={principal ? "border-y border-linha bg-white lg:rounded-painel lg:border lg:shadow-cartao" : "rounded-painel border border-linha bg-white shadow-cartao"}>
      <div className="flex flex-col gap-1 border-b border-linha px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <h2 id={`${idSelecao}-titulo`} className={`font-display font-bold text-verde-950 ${principal ? "text-lg" : "text-xl"}`}>
          {titulo}
        </h2>
        {totais && (
          <p className="text-sm text-tinta-600" aria-live="polite">
            <strong className="font-semibold text-tinta-950">{formatoNumero.format(totais.registros)}</strong> {totais.registros === 1 ? "registro" : "registros"} em{" "}
            <strong className="font-semibold text-tinta-950">{formatoNumero.format(totais.municipios)}</strong> {totais.municipios === 1 ? "município" : "municípios"}
          </p>
        )}
      </div>

      <div className={`grid ${principal ? "lg:grid-cols-[minmax(0,23rem)_minmax(0,1fr)] lg:grid-rows-[auto_1fr]" : "lg:grid-cols-[minmax(0,21rem)_minmax(0,1fr)]"}`}>
        {principal ? (
          <>
            {painel && <div className="min-w-0 border-b border-linha p-4 sm:p-5 lg:col-start-1 lg:row-start-1 lg:border-b-0 lg:border-r">{painel}</div>}
            {colunaMapa}
            {colunaFiltros}
          </>
        ) : (
          <>
            {colunaFiltros}
            {colunaMapa}
          </>
        )}
      </div>

      <Creditos fontesMalha={fontesMalha} fontesRegistros={estado.tipo === "ok" ? estado.dados.fontes : []} />
    </section>
  );
}

// Municípios com mais registros no filtro atual; cada um seleciona o município no mapa.
function RankingMunicipios({ municipios, onSelecionar }: { municipios: ContagemMunicipio[]; onSelecionar: (codigo: string) => void }) {
  const lista = municipios.filter((m) => m.registros > 0).sort((a, b) => b.registros - a.registros || (a.nome ?? "").localeCompare(b.nome ?? "", "pt-BR"));
  if (!lista.length) return null;
  const maximo = lista[0].registros;
  return (
    <div>
      <p className={ROTULO_CAMPO}>Municípios com mais registros</p>
      <ol className="mt-2 space-y-1">
        {lista.slice(0, 8).map((m) => (
          <li key={m.codigo}>
            <button type="button" onClick={() => onSelecionar(m.codigo)} className="block min-h-11 w-full rounded-lg px-2 py-1.5 text-left text-sm hover:bg-verde-50">
              <span className="flex justify-between gap-3">
                <span className="text-tinta-800">{m.nome ?? m.codigo}</span>
                <span className="font-mono text-xs text-tinta-600">{formatoNumero.format(m.registros)}</span>
              </span>
              <span aria-hidden="true" className="mt-1 block h-1.5 rounded-full bg-papel-100">
                <span className="block h-1.5 rounded-full bg-verde-500" style={{ width: `${Math.max(4, (m.registros / maximo) * 100)}%` }} />
              </span>
            </button>
          </li>
        ))}
      </ol>
      {lista.length > 8 && <p className="mt-1 text-xs text-tinta-500">e mais {formatoNumero.format(lista.length - 8)} municípios (lista completa no seletor acima)</p>}
    </div>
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
      {!contagem?.registros && (
        <p className="mt-3 text-xs leading-relaxed text-tinta-600">
          Nenhum registro público neste município com os filtros atuais. Isso não significa que a espécie ou o grupo não ocorra aqui.
        </p>
      )}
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
            <ul className="mt-2 space-y-0.5 text-xs">
              {resultado.resposta.dados.ocorrencias.map((o) => (
                <li key={o.id} className="leading-snug text-tinta-600">
                  {o.especie ? (
                    <Link href={`/especies/${o.especie.id}`} className="inline-flex min-h-11 items-center font-semibold italic text-verde-800 underline-offset-2 hover:underline">
                      {o.especie.nome}
                    </Link>
                  ) : (
                    <span className="italic text-tinta-800">{o.nome_recebido} (nome não conciliado)</span>
                  )}
                  {o.ano ? ` · ${o.ano}` : ""} · {o.licenca}
                  {o.protecao === "municipio" && (
                    <>
                      {" "}
                      <Selo tom="laranja">só município</Selo>
                    </>
                  )}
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
    <div className="border-t border-linha px-5 py-4 text-xs leading-relaxed text-tinta-500 sm:px-7">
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
                  <a href={`https://doi.org/${f.doi}`} className="inline-flex min-h-11 items-center underline underline-offset-2 hover:text-verde-800" rel="noopener" target="_blank">
                    {f.doi}
                  </a>
                  )
                </>
              )}
            </span>
          ))}
          . Conjuntos de dados, publicadores e licenças em{" "}
          <a href="/api/v1/fontes" className="inline-flex min-h-11 items-center underline underline-offset-2 hover:text-verde-800">
            /api/v1/fontes
          </a>
          .
        </p>
      )}
    </div>
  );
}
