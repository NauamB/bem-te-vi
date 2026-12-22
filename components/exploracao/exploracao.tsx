"use client";

// Exploração: a ferramenta principal do Bem-te-vi. Pesquisa de espécies (nome científico, sinônimo ou popular),
// resultados e mapa numa só tela: escolher um resultado atualiza o mapa sem sair da página. O perfil completo é um
// aprofundamento do resultado. Tudo vem da API pública; com o banco indisponível, a interface diz isso e não mostra
// resultados, mapa nem números simulados.
//
// Estado na URL (a página pode ser compartilhada; /explorar e /mapa redirecionam para cá com os mesmos parâmetros):
//   ?q=TERMO &grupo=flora|fauna &especie=ID &municipio=CÓDIGO_IBGE &de=ANO &ate=ANO &camada=celulas
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { type Camada, type EspecieDoMapa, type EstadoDoMapa, ExploradorMapa } from "@/components/mapa/explorador-mapa";
import { Apresentacao } from "./apresentacao";
import { AssistenteDaExploracao, FichaTaxonomica } from "./especie-selecionada";
import { ConhecendoCarregando, ConhecendoEspecie, nomePopularPrincipal } from "@/components/especies/conhecendo-especie";
import { algumaParteComeca, nomeParaExibir } from "@/lib/conteudo/nomes-populares";
import { textoProtecao } from "@/components/especies/situacao-taxonomica";
import { nomeDaFonte } from "@/lib/assistente/taxonomia";
import type { Perfil } from "@/components/especies/perfil-especie";
import { SimboloGrupo, visualDoGrupo } from "@/components/ui/grupo";
import { IconeBusca } from "@/components/ui/icones";
import { Selo } from "@/components/ui/selo";
import { formatoNumero, letrasDaBusca, MENSAGEM_INDISPONIVEL, obterApi, type Resultado, ROTULO_GRUPO, valorInformado } from "@/lib/cliente/api-publica";
import { RESTRICAO_COM_REGISTROS } from "@/lib/conteudo/mensagens-registros";

type NomePopular = { nome: string; idioma: string | null; fonte: string; licenca: string | null };
type Encontrada = {
  id: number;
  nome: string;
  autoria: string | null;
  familia: string | null;
  grupo: string;
  sensivel: boolean;
  ocorrencias_publicas: number;
  nome_encontrado: string;
  tipo_encontrado: "cientifico" | "sinonimo" | "popular";
  correspondencia: "exata" | "inicio" | "palavra";
  nome_popular?: NomePopular | null;
  // Origem do nome encontrado: fonte e versão (nome popular) ou a referência da espécie (científico e sinônimo).
  origem_nome?: { fonte: string | null; versao: string | null };
};
type RespostaBusca = { termo: string; total: number | null; especies: Encontrada[]; nomes_populares_por_grupo?: Record<string, number> };
type Busca =
  | { tipo: "carregando" }
  | { tipo: "indisponivel" }
  | { tipo: "erro"; mensagem: string }
  | { tipo: "ok"; termo: string; total: number; especies: Encontrada[]; proximo: string | null; cobertura?: Record<string, number>; carregandoMais?: boolean };
// Espécie no mapa: o que se sabe dela para o cartão (o nome popular só quando há associação documentada).
type Escolhida = EspecieDoMapa & { grupo?: string; autoria?: string | null; popular?: string | null };

// Grupos com registros públicos e nomes pesquisáveis (fungos aparecem em "Todos").
const GRUPOS = [
  { valor: "", rotulo: "Todos" },
  { valor: "flora", rotulo: "Flora" },
  { valor: "fauna", rotulo: "Fauna" },
] as const;
const ROTULO_CAMPO = "font-mono text-[0.68rem] font-medium uppercase tracking-[0.14em] text-tinta-500";
// Exemplo de fauna que existe na base pública, para quando o grupo não tem nomes populares.
const EXEMPLO_FAUNA = "Astyanax bimaculatus";
const POR_PAGINA = "12";

const inteiro = (v: string | null) => {
  const n = Number(v);
  return v && Number.isSafeInteger(n) && n > 0 ? n : undefined;
};
const ano = (v: string | null) => {
  const n = inteiro(v);
  return n && n >= 1000 && n <= 2100 ? n : undefined;
};

type Endereco = { q?: string; grupo?: string; especie?: number } & Partial<EstadoDoMapa>;
function enderecoDaExploracao(e: Endereco) {
  const p = new URLSearchParams();
  if (e.q) p.set("q", e.q);
  if (e.grupo) p.set("grupo", e.grupo);
  if (e.especie) p.set("especie", String(e.especie));
  if (e.municipio) p.set("municipio", e.municipio);
  if (e.ano_de) p.set("de", String(e.ano_de));
  if (e.ano_ate) p.set("ate", String(e.ano_ate));
  if (e.camada === "celulas") p.set("camada", "celulas");
  const s = p.toString();
  return s ? `/?${s}` : "/";
}

// Nome popular a mostrar para um resultado: o que casou com a busca ou, se a busca foi pelo nome científico, o nome
// popular documentado da espécie (fonte e licença na API e no perfil). Sem associação documentada, nenhum. Exibição
// (lib/conteudo/nomes-populares.ts): de uma lista do CTFB, só a parte que casou; inicial maiúscula.
const popularDe = (e: Encontrada, termo?: string | null) => {
  const nome = e.tipo_encontrado === "popular" ? e.nome_encontrado : (e.nome_popular?.nome ?? null);
  return nome ? nomeParaExibir(nome, { termo: e.tipo_encontrado === "popular" ? termo : null }) : null;
};

// Estado da exploração lido de uma URL (valores inválidos ignorados).
function lerEndereco(p: URLSearchParams) {
  return {
    q: p.get("q")?.trim() ?? "",
    grupo: ["flora", "fauna"].includes(p.get("grupo") ?? "") ? (p.get("grupo") as string) : "",
    especie: inteiro(p.get("especie")),
    mapa: {
      municipio: /^\d{7}$/.test(p.get("municipio") ?? "") ? p.get("municipio") : null,
      ano_de: ano(p.get("de")),
      ano_ate: ano(p.get("ate")),
      camada: (p.get("camada") === "celulas" ? "celulas" : "municipios") as Camada,
    } satisfies Partial<EstadoDoMapa>,
  };
}

export function Exploracao() {
  const parametros = useSearchParams();
  const router = useRouter();

  // Estado lido da URL de chegada; depois a página escreve na URL a cada mudança.
  const [chegada] = useState(() => lerEndereco(parametros));
  const [q, setQ] = useState(chegada.q);
  const [termo, setTermo] = useState(chegada.q);
  const [grupo, setGrupo] = useState(chegada.grupo);
  const [idEspecie, setIdEspecie] = useState(chegada.especie);
  const [escolhida, setEscolhida] = useState<Escolhida | null>(null);
  const [inexistente, setInexistente] = useState<number | null>(null);
  const [inicial, setInicial] = useState<Partial<EstadoDoMapa>>(chegada.mapa);
  // O mapa guarda período, município e camada; numa navegação de fora, ele recomeça com os valores da nova URL.
  const [versaoMapa, setVersaoMapa] = useState(0);
  const [mapa, setMapa] = useState<Partial<EstadoDoMapa>>(chegada.mapa);
  // Aviso de termo curto, mostrado junto da caixa de busca usada (abertura ou exploração).
  const [aviso, setAviso] = useState<{ origem: "inicio" | "painel"; texto: string } | null>(null);
  const [resposta, setResposta] = useState<{ chave: string; busca: Busca } | null>(null);

  // URL e estado sempre iguais. Esta versão do Next preserva o estado da página entre navegações: quando a URL muda
  // por fora (link do perfil, voltar, avançar), ela manda e o estado é refeito a partir dela; quando o estado muda
  // aqui, a URL é atualizada. A troca de URL é assíncrona: `pendentes` guarda os endereços que esta página pediu e
  // ainda não chegaram, para uma escrita própria nunca ser confundida com navegação de fora.
  const destino = useMemo(() => enderecoDaExploracao({ ...mapa, q, grupo, especie: idEspecie }), [mapa, q, grupo, idEspecie]);
  const pendentes = useRef<string[]>([]);
  const vista = useRef<string | null>(null);
  useEffect(() => {
    const atual = parametros.toString() ? `/?${parametros}` : "/";
    if (vista.current !== atual) {
      const primeira = vista.current === null;
      vista.current = atual;
      const i = pendentes.current.indexOf(atual);
      if (i >= 0) {
        pendentes.current = pendentes.current.slice(i + 1);
      } else if (!primeira) {
        pendentes.current = [];
        const e = lerEndereco(parametros);
        setQ(e.q);
        setTermo(e.q);
        setGrupo(e.grupo);
        setIdEspecie(e.especie);
        setInexistente(null);
        setInicial(e.mapa);
        setMapa(e.mapa);
        setVersaoMapa((v) => v + 1);
        return;
      }
    }
    if (destino !== atual && pendentes.current.at(-1) !== destino) {
      pendentes.current.push(destino);
      router.replace(destino, { scroll: false });
    }
  }, [destino, parametros, router]);
  const mudarMapa = useCallback((e: EstadoDoMapa) => setMapa(e), []);

  // Espécie escolhida (resultado ou URL): o perfil publicado na API alimenta o cartão, a ficha taxonômica e o
  // Assistente (uma consulta só). Id inexistente sai da URL e o mapa volta a todas as espécies, com aviso.
  const [perfil, setPerfil] = useState<{ id: number; resultado: Resultado<Perfil> } | null>(null);
  useEffect(() => {
    if (!idEspecie) return;
    const controle = new AbortController();
    obterApi<Perfil>(`/api/v1/especies/${idEspecie}`, controle.signal)
      .then((r) => {
        setPerfil({ id: idEspecie, resultado: r });
        if (r.tipo === "ok") {
          const e = r.resposta.dados.especie;
          const popular = nomePopularPrincipal(r.resposta.dados);
          const autoria = e.nomes_cientificos.find((n) => n.status === "aceito")?.autoria ?? null;
          // Vindo de um resultado da pesquisa, o cartão já tem o nome popular que casou com ela: fica. Sem ele (pesquisa
          // pelo nome científico), entra o nome principal da espécie, o mesmo da ficha e do perfil.
          setEscolhida((atual) => (atual?.id === e.id ? { ...atual, grupo: e.grupo, popular: atual.popular ?? popular } : { id: e.id, nome: e.nome, grupo: e.grupo, autoria, popular }));
        } else if (r.tipo === "nao_encontrado") {
          setInexistente(idEspecie);
          setIdEspecie(undefined);
        }
      })
      .catch(() => {});
    return () => controle.abort();
  }, [idEspecie]);
  const perfilAtual = idEspecie && perfil?.id === idEspecie ? perfil.resultado : null;
  // Espécie protegida pela regra de divulgação: o mapa diz por que mostra só municípios. Sem nenhum registro na base,
  // o mapa usa o aviso de ausência (semRegistros), que já trata da restrição, para não sugerir registros ocultos.
  const dadosPerfil = perfilAtual?.tipo === "ok" ? perfilAtual.resposta.dados.especie : null;
  const semRegistros = dadosPerfil && dadosPerfil.ocorrencias_publicas === 0 ? { grupo: dadosPerfil.grupo, sensivel: dadosPerfil.sensivel } : null;
  const avisoProtecao = !dadosPerfil?.sensivel || semRegistros
    ? null
    : dadosPerfil.protecao?.length
      ? `Os registros de ${dadosPerfil.nome} ${RESTRICAO_COM_REGISTROS}, por: ${dadosPerfil.protecao.map((p) => textoProtecao(p, dadosPerfil.conservacao?.nacional ?? [])).join("; ")}.`
      : `Os registros de ${dadosPerfil.nome} ${RESTRICAO_COM_REGISTROS}.`;

  // Pesquisa: a resposta é gravada quando chega; "carregando" é derivado (consulta atual ainda sem resposta).
  const chave = letrasDaBusca(q) >= 3 ? `${q}|${grupo}` : null;
  const pesquisar = useCallback(async (termoBusca: string, grupoBusca: string, apos?: string): Promise<Busca> => {
    const p = new URLSearchParams({ q: termoBusca, limite: POR_PAGINA });
    if (grupoBusca) p.set("grupo", grupoBusca);
    if (apos) p.set("apos", apos);
    const r = await obterApi<RespostaBusca>(`/api/v1/especies?${p}`);
    if (r.tipo === "indisponivel") return { tipo: "indisponivel" };
    if (r.tipo !== "ok") return { tipo: "erro", mensagem: r.mensagem };
    const { dados, paginacao } = r.resposta;
    return { tipo: "ok", termo: dados.termo, total: dados.total ?? 0, especies: dados.especies, proximo: paginacao?.proximo ?? null, cobertura: dados.nomes_populares_por_grupo };
  }, []);
  useEffect(() => {
    if (!chave) return;
    let ativo = true;
    void pesquisar(q, grupo).then((busca) => ativo && setResposta({ chave, busca }));
    return () => {
      ativo = false;
    };
  }, [chave, q, grupo, pesquisar]);
  const busca: Busca | null = !chave ? null : resposta?.chave === chave ? resposta.busca : { tipo: "carregando" };

  const mais = async (apos: string) => {
    if (!chave || resposta?.busca.tipo !== "ok") return;
    const atual = resposta.busca;
    setResposta({ chave, busca: { ...atual, carregandoMais: true } });
    const nova = await pesquisar(q, grupo, apos);
    setResposta({ chave, busca: nova.tipo === "ok" ? { ...nova, total: atual.total, cobertura: atual.cobertura, especies: [...atual.especies, ...nova.especies] } : nova });
  };

  // As duas caixas de busca (abertura e exploração) mostram o mesmo termo e fazem a mesma pesquisa.
  const buscar = (texto: string, origem: "inicio" | "painel") => {
    const limpo = texto.trim();
    if (letrasDaBusca(limpo) < 3) {
      setAviso({ origem, texto: "Digite pelo menos 3 letras do nome." });
      return false;
    }
    setAviso(null);
    setQ(limpo);
    return true;
  };
  const enviar = (e: FormEvent) => {
    e.preventDefault();
    buscar(termo, "painel");
  };
  // Da abertura, a pesquisa leva à exploração logo abaixo, na mesma página.
  const buscarDoInicio = (texto: string) => {
    if (!buscar(texto, "inicio")) return;
    const reduzir = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    document.getElementById("exploracao")?.scrollIntoView({ behavior: reduzir ? "auto" : "smooth", block: "start" });
  };
  // A ficha entra acima da lista de resultados: escolher um resultado mais abaixo (no celular, quase sempre) a deixaria
  // fora da tela. Depois da escolha, a página traz o cartão da espécie para a vista, se ele não estiver nela.
  const [mostrarEscolhida, setMostrarEscolhida] = useState(0);
  useEffect(() => {
    if (!mostrarEscolhida) return;
    const reduzir = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    document.getElementById("conhecer-especie")?.scrollIntoView({ behavior: reduzir ? "auto" : "smooth", block: "start" });
  }, [mostrarEscolhida]);
  const escolher = (e: Encontrada) => {
    setInexistente(null);
    setIdEspecie(e.id);
    // Achada pelo nome popular, a ficha mostra esse nome; achada pelo científico ou por sinônimo, a ficha escolhe o nome
    // principal da espécie (nomePopularPrincipal, o mesmo do perfil), e não o primeiro nome em ordem alfabética.
    const popular = e.tipo_encontrado === "popular" ? popularDe(e, busca?.tipo === "ok" ? busca.termo : null) : null;
    setEscolhida({ id: e.id, nome: e.nome, grupo: e.grupo, autoria: e.autoria, popular });
    setMostrarEscolhida((n) => n + 1);
  };
  const limparEspecie = () => {
    setIdEspecie(undefined);
    setEscolhida(null);
  };

  const especieDoMapa: EspecieDoMapa | undefined = idEspecie ? (escolhida?.id === idEspecie ? escolhida : { id: idEspecie, nome: null }) : undefined;
  const titulo = especieDoMapa
    ? especieDoMapa.nome
      ? `Registros públicos de ${especieDoMapa.nome}`
      : "Registros públicos da espécie escolhida"
    : grupo
      ? `Registros públicos de ${ROTULO_GRUPO[grupo]?.toLowerCase()} em Mato Grosso`
      : "Registros públicos em Mato Grosso";
  // Volta do perfil para esta mesma exploração.
  const origem = `${enderecoDaExploracao({ q, grupo, especie: idEspecie })}#exploracao`;

  const painel = (
    <div className="space-y-4">
      <form onSubmit={enviar} role="search" aria-label="Pesquisar espécies">
        <label htmlFor="termo-exploracao" className="font-display text-base font-bold text-verde-950">
          Pesquisar espécie
        </label>
        <div className="mt-2 flex gap-2">
          <div className="relative min-w-0 flex-1">
            <IconeBusca className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-verde-700" />
            <input
              id="termo-exploracao"
              type="search"
              value={termo}
              onChange={(e) => setTermo(e.target.value)}
              autoComplete="off"
              placeholder="Nome científico ou popular"
              className="h-11 w-full rounded-xl border border-linha bg-papel-50 pl-9 pr-3 text-sm text-tinta-950 placeholder:text-tinta-500"
            />
          </div>
          <button type="submit" className="h-11 shrink-0 rounded-xl bg-verde-800 px-4 text-sm font-semibold text-white transition-colors hover:bg-verde-700">
            Pesquisar
          </button>
        </div>
        <p className="mt-1.5 text-xs text-tinta-500">Pelo início de qualquer palavra; acentos, maiúsculas e hífens não atrapalham.</p>
        {aviso?.origem === "painel" && (
          <p role="alert" className="mt-2 text-sm font-medium text-laranja-600">
            {aviso.texto}
          </p>
        )}
      </form>

      <fieldset>
        <legend className={ROTULO_CAMPO}>Grupo biológico</legend>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {GRUPOS.map((g) => {
            const v = g.valor ? visualDoGrupo(g.valor) : null;
            return (
              <label key={g.rotulo} className="cursor-pointer">
                <input type="radio" name="grupo-exploracao" value={g.valor} checked={grupo === g.valor} onChange={() => setGrupo(g.valor)} className="peer sr-only" />
                <span className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-linha px-3.5 text-sm font-medium text-tinta-600 transition-colors peer-checked:border-verde-800 peer-checked:bg-verde-800 peer-checked:text-white peer-focus-visible:outline-3 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-laranja-600 hover:border-verde-800">
                  {v && <v.Icone className="h-4 w-4" />}
                  {g.rotulo}
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>

      {inexistente && (
        <p role="status" className="rounded-xl border border-laranja-300 bg-laranja-50 px-3 py-2 text-sm text-tinta-800">
          A espécie indicada no endereço (nº {inexistente}) não existe na base pública. O mapa mostra os registros de todas as espécies.
        </p>
      )}

      {especieDoMapa && (
        <>
          <CartaoEscolhida especie={especieDoMapa} assistente={perfilAtual?.tipo === "ok"} onLimpar={limparEspecie} />
          <FichaTaxonomica resultado={perfilAtual} perfilHref={`/especies/${especieDoMapa.id}?${new URLSearchParams({ volta: origem })}`} />
        </>
      )}

      <div aria-live="polite">
        <Resultados busca={busca} grupo={grupo} selecionada={idEspecie} origem={origem} onEscolher={escolher} onMais={mais} />
      </div>
    </div>
  );

  return (
    <>
      <Apresentacao termo={termo} onTermo={setTermo} onBuscar={buscarDoInicio} aviso={aviso?.origem === "inicio" ? aviso.texto : null} />
      <section id="exploracao" aria-label="Exploração: espécies e mapa" className="scroll-mt-20 bg-papel-50 pb-12 pt-6 lg:pt-10">
        <div className="mx-auto max-w-[96rem] lg:px-8">
          {/* Espécie escolhida: foto, nomes, características, hábitat e fontes, acima do mapa. Só a espécie atual:
              enquanto o perfil novo carrega, nada da anterior fica na tela. */}
          {especieDoMapa && (
            <div id="conhecer-especie" className="mb-6 scroll-mt-20 px-4 lg:px-0">
              {perfilAtual?.tipo === "ok" ? (
                <ConhecendoEspecie
                  key={perfilAtual.resposta.dados.especie.id}
                  perfil={perfilAtual.resposta.dados}
                  popular={escolhida?.id === perfilAtual.resposta.dados.especie.id ? escolhida.popular : null}
                  mapaHref="#mapa-exploracao"
                  perfilHref={`/especies/${especieDoMapa.id}?${new URLSearchParams({ volta: origem })}`}
                />
              ) : perfilAtual ? null : (
                <ConhecendoCarregando nome={especieDoMapa.nome} />
              )}
              <a href="#termo-exploracao" className="mt-2 inline-flex min-h-11 items-center text-sm font-semibold text-verde-800 underline underline-offset-2">
                Pesquisar outra espécie
              </a>
            </div>
          )}
          <div id="mapa-exploracao" className="scroll-mt-20" />
          <ExploradorMapa key={versaoMapa} principal titulo={titulo} especie={especieDoMapa} grupo={grupo} painel={painel} inicial={inicial} onMudanca={mudarMapa} avisoProtecao={avisoProtecao} semRegistros={semRegistros} />
          {/* Depois do mapa, o Assistente da espécie escolhida, com o mesmo perfil da ficha. */}
          {perfilAtual?.tipo === "ok" && (
            <div id="assistente-exploracao" className="mt-6 scroll-mt-20 px-4 lg:px-0">
              <AssistenteDaExploracao perfil={perfilAtual.resposta.dados} />
            </div>
          )}
        </div>
      </section>
    </>
  );
}

function CartaoEscolhida({ especie, assistente, onLimpar }: { especie: Escolhida; assistente: boolean; onLimpar: () => void }) {
  return (
    <div id="especie-escolhida" className="scroll-mt-20 rounded-xl border border-verde-800/20 bg-verde-50 p-3">
      <p className={ROTULO_CAMPO}>Espécie no mapa</p>
      <div className="mt-1 flex items-start gap-2.5">
        {especie.grupo && <SimboloGrupo grupo={especie.grupo} tamanho="h-9 w-9" />}
        <div className="min-w-0">
          {especie.popular && <p className="font-semibold leading-snug text-tinta-950">{especie.popular}</p>}
          <p className="font-display font-bold italic leading-snug text-verde-900">
            {especie.nome ?? "Carregando o nome…"}
            {especie.autoria && <span className="font-sans text-xs font-normal not-italic text-tinta-600"> {especie.autoria}</span>}
          </p>
          {especie.grupo && <p className="text-xs text-tinta-600">{visualDoGrupo(especie.grupo).rotulo}</p>}
        </div>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-x-4">
        {assistente && (
          <a href="#assistente-exploracao" className="inline-flex min-h-11 items-center text-sm font-semibold text-azul-600 underline underline-offset-2">
            Perguntar ao Assistente
          </a>
        )}
        <button type="button" onClick={onLimpar} className="inline-flex min-h-11 items-center text-sm font-semibold text-tinta-600 underline underline-offset-2 hover:text-verde-900">
          Mostrar todas as espécies
        </button>
      </div>
    </div>
  );
}

type PropsResultados = { busca: Busca | null; grupo: string; selecionada?: number; origem: string; onEscolher: (e: Encontrada) => void; onMais: (apos: string) => void };

function Resultados({ busca, grupo, selecionada, origem, onEscolher, onMais }: PropsResultados) {
  if (!busca) {
    return <p className="text-sm leading-relaxed text-tinta-600">Pesquise uma espécie para ver onde ela foi registrada. Sem espécie escolhida, o mapa mostra todos os registros públicos{grupo ? ` de ${ROTULO_GRUPO[grupo]?.toLowerCase()}` : ""}.</p>;
  }
  if (busca.tipo === "carregando") {
    return (
      <p className="text-sm text-tinta-600" role="status">
        Consultando a base pública…
      </p>
    );
  }
  if (busca.tipo === "indisponivel") {
    return (
      <div role="status" className="rounded-xl border border-laranja-300 bg-laranja-50 p-3">
        <p className="font-semibold text-verde-950">A pesquisa está temporariamente indisponível.</p>
        <p className="mt-1 text-sm leading-relaxed text-tinta-600">{MENSAGEM_INDISPONIVEL}</p>
      </div>
    );
  }
  if (busca.tipo === "erro") {
    return (
      <p role="alert" className="text-sm text-tinta-800">
        {busca.mensagem}
      </p>
    );
  }
  // Sem nome popular de um grupo na base (dado da API): dito explicitamente, para "não encontrado" não parecer ausência.
  const semPopularFauna = busca.cobertura && busca.cobertura.fauna === 0 && (grupo === "fauna" || !busca.especies.length);
  const avisoFauna = semPopularFauna && (
    <p className="rounded-xl bg-agua-50 px-3 py-2 text-sm leading-relaxed text-tinta-800">
      A base ainda não tem <strong className="font-semibold">nomes populares de animais</strong>: nenhuma fonte de nomes populares da fauna foi carregada.
      Busque animais pelo nome científico (ex.: <i>{EXEMPLO_FAUNA}</i>).
    </p>
  );
  if (!busca.especies.length) {
    return (
      <div className="space-y-2 text-sm leading-relaxed">
        <p className="font-semibold text-tinta-950">
          Nenhuma espécie encontrada para “{busca.termo}”{grupo ? ` em ${ROTULO_GRUPO[grupo]?.toLowerCase()}` : ""}.
        </p>
        <p className="text-tinta-600">Isso não significa que a espécie não ocorra em Mato Grosso: só entram os nomes das referências carregadas.</p>
        {avisoFauna}
      </div>
    );
  }
  const repetidos = new Set(busca.especies.map((e) => e.nome).filter((n, i, todos) => todos.indexOf(n) !== i));
  return (
    <div>
      <p className="mb-2 text-sm text-tinta-600">
        <strong className="font-semibold text-tinta-950">{formatoNumero.format(busca.total)}</strong> {busca.total === 1 ? "espécie encontrada" : "espécies encontradas"}
        {busca.total > busca.especies.length && ` · mostrando ${formatoNumero.format(busca.especies.length)}`}
      </p>
      {/* Uma lista de nomes do CTFB ("Caxinguelê, serelepe, esquilo") conta como nomes separados: se uma parte começa
          com o termo, não se diz que nenhum nome começa com ele. */}
      {busca.especies[0].correspondencia === "palavra" && !(busca.especies[0].tipo_encontrado === "popular" && algumaParteComeca(busca.especies[0].nome_encontrado, busca.termo)) && (
        <p className="mb-2 rounded-xl bg-agua-50 px-3 py-2 text-xs leading-relaxed text-tinta-800">Nenhum nome começa com “{busca.termo}”: estes resultados têm a palavra dentro de outro nome.</p>
      )}
      {avisoFauna && <div className="mb-2">{avisoFauna}</div>}
      <ul className="divide-y divide-linha overflow-hidden rounded-xl border border-linha">
        {busca.especies.map((e) => (
          <ItemResultado key={e.id} especie={e} termo={busca.termo} selecionada={e.id === selecionada} homonimo={repetidos.has(e.nome)} origem={origem} onEscolher={onEscolher} />
        ))}
      </ul>
      {busca.proximo && (
        <button
          type="button"
          disabled={busca.carregandoMais}
          onClick={() => onMais(busca.proximo as string)}
          className="mt-2 inline-flex min-h-11 w-full items-center justify-center rounded-xl border border-verde-800/25 bg-white px-4 text-sm font-semibold text-verde-900 hover:bg-verde-50 disabled:opacity-60"
        >
          {busca.carregandoMais ? "Carregando…" : "Mostrar mais resultados"}
        </button>
      )}
    </div>
  );
}

function ItemResultado({ especie: e, termo, selecionada, homonimo, origem, onEscolher }: { especie: Encontrada; termo: string; selecionada: boolean; homonimo: boolean; origem: string; onEscolher: (e: Encontrada) => void }) {
  const popular = popularDe(e, termo);
  const v = visualDoGrupo(e.grupo);
  return (
    <li className={selecionada ? "bg-verde-50" : "bg-white"}>
      <button
        type="button"
        onClick={() => onEscolher(e)}
        aria-pressed={selecionada}
        className="flex min-h-11 w-full items-start gap-2.5 px-3 pt-2.5 text-left hover:bg-verde-50"
      >
        <SimboloGrupo grupo={e.grupo} tamanho="h-8 w-8" />
        <span className="min-w-0 flex-1">
          {popular && <span className="block text-sm font-semibold leading-snug text-tinta-950">{popular}</span>}
          <span className={`block leading-snug ${popular ? "text-sm italic text-verde-900" : "font-semibold italic text-verde-950"}`}>
            {e.nome}
            {e.autoria && <span className="text-xs font-normal not-italic text-tinta-600"> {e.autoria}</span>}
          </span>
          {e.tipo_encontrado === "sinonimo" && (
            <span className="block text-xs text-tinta-600">
              encontrado como sinônimo: <i>{e.nome_encontrado}</i>
              {e.origem_nome?.fonte ? ` (${nomeDaFonte(e.origem_nome.fonte)})` : ""}
            </span>
          )}
          {e.tipo_encontrado === "popular" && e.origem_nome?.fonte && (
            <span className="block text-xs text-tinta-500">
              nome popular segundo {nomeDaFonte(e.origem_nome.fonte)}
              {e.origem_nome.versao ? ` ${e.origem_nome.versao}` : ""}
            </span>
          )}
          <span className="block text-xs text-tinta-500">{valorInformado(e.familia) ?? "Família não informada"}</span>
          {homonimo && (
            <span className="block text-xs font-medium text-laranja-600">
              Há outra espécie com este nome na referência{e.autoria ? "" : " (autoria não informada)"}; abra o perfil para comparar.
            </span>
          )}
        </span>
      </button>
      <span className="flex flex-wrap items-center gap-2 px-3 pb-2 pl-[3.25rem]">
        <Selo tom="verde">{v.rotulo}</Selo>
        {e.sensivel && <Selo tom="laranja">sensível</Selo>}
        <span className="font-mono text-xs text-tinta-600">
          {formatoNumero.format(e.ocorrencias_publicas)} {e.ocorrencias_publicas === 1 ? "registro" : "registros"}
        </span>
        <Link href={`/especies/${e.id}?${new URLSearchParams({ volta: origem })}`} className="ml-auto inline-flex min-h-11 items-center text-xs font-semibold text-verde-800 underline underline-offset-2">
          Perfil<span className="sr-only"> de {e.nome}</span>
        </Link>
      </span>
    </li>
  );
}
