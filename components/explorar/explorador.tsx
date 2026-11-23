"use client";

// Explorador de espécies: busca por nome (científico, sinônimo ou popular), filtro por grupo biológico, resultados
// paginados com o total encontrado e link para o perfil de cada espécie. Usa SOMENTE a API pública
// (/api/v1/especies). Com o banco indisponível, a API responde 503 e o explorador diz isso: nada é simulado.
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { IconeBusca } from "@/components/ui/icones";
import { formatoNumero, MENSAGEM_INDISPONIVEL, obterApi, ROTULO_GRUPO } from "@/lib/cliente/api-publica";

type Especie = {
  id: number;
  nome: string;
  familia: string | null;
  grupo: string;
  sensivel: boolean;
  ocorrencias_publicas: number;
  nome_encontrado: string;
  tipo_encontrado: "cientifico" | "sinonimo" | "popular";
};
type Estado =
  | { tipo: "inicial" }
  | { tipo: "carregando" }
  | { tipo: "indisponivel" }
  | { tipo: "erro"; mensagem: string }
  | { tipo: "resultados"; termo: string; total: number; especies: Especie[]; proximo: string | null; carregandoMais?: boolean };

const GRUPOS = [
  { valor: "", rotulo: "Todos" },
  { valor: "flora", rotulo: "Flora" },
  { valor: "fauna", rotulo: "Fauna" },
  { valor: "fungos", rotulo: "Fungos" },
] as const;
const TIPO_NOME = { cientifico: "nome científico", sinonimo: "sinônimo", popular: "nome popular" } as const;
// Exemplo de fauna que existe na base pública (taxonomia do GBIF, sem nome popular).
const EXEMPLO_FAUNA = "Astyanax bimaculatus";

export function Explorador() {
  const parametros = useSearchParams();
  const router = useRouter();
  const [termo, setTermo] = useState(parametros.get("q") ?? "");
  const [grupo, setGrupo] = useState(parametros.get("grupo") ?? "");
  const [aviso, setAviso] = useState<string | null>(null);
  const [resposta, setResposta] = useState<{ chave: string; estado: Estado } | null>(null);

  // A consulta vem da URL (/explorar?q=…&grupo=…): a página inicial e o formulário escrevem nela.
  const q = parametros.get("q")?.trim() ?? "";
  const g = parametros.get("grupo") ?? "";
  const chave = q.replace(/\s/g, "").length >= 3 ? `${q}|${g}` : null;

  const consultar = useCallback(async (termoBusca: string, grupoBusca: string, apos?: string): Promise<Estado> => {
    const p = new URLSearchParams({ q: termoBusca });
    if (grupoBusca) p.set("grupo", grupoBusca);
    if (apos) p.set("apos", apos);
    const r = await obterApi<{ termo: string; total: number | null; especies: Especie[] }>(`/api/v1/especies?${p}`);
    if (r.tipo === "indisponivel") return { tipo: "indisponivel" };
    if (r.tipo !== "ok") return { tipo: "erro", mensagem: r.mensagem };
    const { dados, paginacao } = r.resposta;
    return { tipo: "resultados", termo: dados.termo, total: dados.total ?? 0, especies: dados.especies, proximo: paginacao?.proximo ?? null };
  }, []);

  // O estado só é gravado quando a resposta chega; "carregando" é derivado (consulta atual ainda sem resposta).
  useEffect(() => {
    if (!chave) return;
    let ativo = true;
    void consultar(q, g).then((estado) => ativo && setResposta({ chave, estado }));
    return () => {
      ativo = false;
    };
  }, [chave, q, g, consultar]);

  const estado: Estado = aviso
    ? { tipo: "erro", mensagem: aviso }
    : !chave
      ? { tipo: "inicial" }
      : resposta?.chave === chave
        ? resposta.estado
        : { tipo: "carregando" };

  const mais = async (apos: string) => {
    if (!chave || resposta?.estado.tipo !== "resultados") return;
    const atual = resposta.estado;
    setResposta({ chave, estado: { ...atual, carregandoMais: true } });
    const novo = await consultar(q, g, apos);
    setResposta({
      chave,
      estado: novo.tipo === "resultados" ? { ...novo, total: atual.total, especies: [...atual.especies, ...novo.especies] } : novo,
    });
  };

  const enviar = (e: FormEvent) => {
    e.preventDefault();
    const termoLimpo = termo.trim();
    if (termoLimpo.replace(/\s/g, "").length < 3) {
      setAviso("Digite pelo menos 3 letras do nome.");
      return;
    }
    setAviso(null);
    const p = new URLSearchParams({ q: termoLimpo });
    if (grupo) p.set("grupo", grupo);
    router.replace(`/explorar?${p}`, { scroll: false });
  };

  return (
    <div className="grid gap-8 lg:grid-cols-12">
      <div className="lg:col-span-8">
        <form onSubmit={enviar} role="search" aria-label="Buscar espécies" className="rounded-painel border border-linha bg-white p-5 shadow-cartao sm:p-7">
          <label htmlFor="termo-busca" className="font-display text-lg font-bold text-verde-950">
            Buscar espécie
          </label>
          <p className="mt-1 text-sm text-tinta-600">Nome científico, sinônimo ou nome popular (início do nome, sem acento nem maiúsculas).</p>
          <div className="mt-4 flex flex-col gap-2 sm:flex-row">
            <div className="relative flex-1">
              <IconeBusca className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-tinta-500" />
              <input
                id="termo-busca"
                type="search"
                value={termo}
                onChange={(e) => setTermo(e.target.value)}
                autoComplete="off"
                placeholder={`Ex.: jatobá, Hymenaea, ${EXEMPLO_FAUNA}`}
                className="h-12 w-full rounded-xl border border-linha bg-papel-50 pl-12 pr-4 text-base text-tinta-950 placeholder:text-tinta-500"
              />
            </div>
            <button type="submit" className="h-12 rounded-xl bg-verde-800 px-6 text-base font-semibold text-white transition-colors hover:bg-verde-700">
              Buscar
            </button>
          </div>

          <fieldset className="mt-6">
            <legend className="font-mono text-xs font-medium uppercase tracking-[0.16em] text-tinta-500">Grupo biológico</legend>
            <div className="mt-3 flex flex-wrap gap-2">
              {GRUPOS.map((g) => (
                <label key={g.rotulo} className="cursor-pointer">
                  <input type="radio" name="grupo" value={g.valor} checked={grupo === g.valor} onChange={() => setGrupo(g.valor)} className="peer sr-only" />
                  <span className="inline-flex min-h-11 items-center rounded-full border border-linha px-4 text-sm font-medium text-tinta-600 transition-colors peer-checked:border-verde-800 peer-checked:bg-verde-800 peer-checked:text-white peer-focus-visible:outline-3 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-laranja-600 hover:border-verde-800">
                    {g.rotulo}
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          {grupo === "fauna" && (
            <p className="mt-4 rounded-xl bg-agua-50 px-4 py-3 text-sm text-tinta-800">
              A base taxonômica atual da fauna não traz nomes populares. Busque animais pelo nome científico, por exemplo <i>{EXEMPLO_FAUNA}</i>.
            </p>
          )}
        </form>

        <div aria-live="polite" className="mt-8">
          <Resultados estado={estado} grupo={g} onMais={mais} />
        </div>
      </div>

      <aside className="space-y-6 lg:col-span-4" aria-label="Sobre a busca">
        <div className="rounded-painel border border-linha bg-white p-6 shadow-cartao">
          <p className="font-mono text-xs font-medium uppercase tracking-[0.16em] text-verde-600">Cobertura dos nomes</p>
          <ul className="mt-3 space-y-3 text-sm leading-relaxed text-tinta-600">
            <li>
              <strong className="text-tinta-800">Plantas e fungos:</strong> nome científico, sinônimos e nomes populares da Flora e Funga do Brasil.
            </li>
            <li>
              <strong className="text-tinta-800">Animais:</strong> só nome científico e sinônimos. A base taxonômica atual da fauna não fornece nomes populares; tente, por
              exemplo, <i>{EXEMPLO_FAUNA}</i>.
            </li>
            <li>Não encontrar uma espécie não significa que ela não ocorra em Mato Grosso: só entram os nomes das referências e os registros de conjuntos aprovados.</li>
          </ul>
        </div>
        <div className="superficie-escura relative overflow-hidden rounded-painel bg-verde-950 p-6 text-white">
          <p className="font-mono text-xs font-medium uppercase tracking-[0.16em] text-laranja-300">Território</p>
          <p className="mt-3 font-display text-xl font-bold">Mapa da biodiversidade</p>
          <p className="mt-2 text-sm leading-relaxed text-verde-100/85">
            Registros por município e por célula de cerca de 11 km. Espécies sensíveis aparecem só por município; coordenadas exatas nunca são exibidas.
          </p>
          <Link href="/mapa" className="mt-4 inline-flex min-h-11 items-center rounded-full bg-white px-5 text-sm font-semibold text-verde-900 hover:bg-verde-50">
            Abrir o mapa
          </Link>
        </div>
      </aside>
    </div>
  );
}

function Resultados({ estado, grupo, onMais }: { estado: Estado; grupo: string; onMais: (apos: string) => void }) {
  if (estado.tipo === "inicial") {
    return <p className="rounded-cartao border border-dashed border-linha p-6 text-sm text-tinta-600">Os resultados da busca aparecem aqui.</p>;
  }
  if (estado.tipo === "carregando") return <p className="p-6 text-sm text-tinta-600" role="status">Consultando a base pública…</p>;
  if (estado.tipo === "indisponivel") {
    return (
      <div role="status" className="rounded-cartao border border-laranja-300 bg-laranja-50 p-6">
        <p className="font-display text-lg font-bold text-verde-950">A base pública está temporariamente indisponível.</p>
        <p className="mt-2 text-sm leading-relaxed text-tinta-600">{MENSAGEM_INDISPONIVEL}</p>
      </div>
    );
  }
  if (estado.tipo === "erro") return <p role="alert" className="rounded-cartao border border-linha bg-papel-50 p-6 text-sm text-tinta-800">{estado.mensagem}</p>;
  if (!estado.especies.length) {
    return (
      <div className="rounded-cartao border border-linha bg-papel-50 p-6 text-sm leading-relaxed text-tinta-800">
        <p className="font-semibold">Nenhuma espécie encontrada para “{estado.termo}”{grupo ? ` em ${ROTULO_GRUPO[grupo]?.toLowerCase()}` : ""}.</p>
        <p className="mt-2 text-tinta-600">
          Isso não significa que a espécie não ocorra em Mato Grosso. Nomes populares existem só para plantas e fungos; para animais, tente o nome científico
          (ex.: <i>{EXEMPLO_FAUNA}</i>).
        </p>
      </div>
    );
  }
  return (
    <div>
      <p className="mb-3 text-sm text-tinta-600">
        {formatoNumero.format(estado.total)} {estado.total === 1 ? "espécie encontrada" : "espécies encontradas"}
        {estado.total > estado.especies.length && ` · mostrando ${formatoNumero.format(estado.especies.length)}`}
      </p>
      <ul className="divide-y divide-linha overflow-hidden rounded-cartao border border-linha bg-white">
        {estado.especies.map((e) => (
          <li key={e.id}>
            <Link href={`/especies/${e.id}`} className="flex min-h-11 w-full flex-col gap-1 px-5 py-4 text-left transition-colors hover:bg-verde-50 sm:flex-row sm:items-center sm:justify-between">
              <span>
                <span className="block font-display text-base font-bold italic text-verde-950">{e.nome}</span>
                <span className="mt-0.5 block text-xs text-tinta-500">
                  {e.familia ?? "Família não informada"} · encontrado por {TIPO_NOME[e.tipo_encontrado]}
                  {e.tipo_encontrado !== "cientifico" && `: ${e.nome_encontrado}`}
                </span>
              </span>
              <span className="flex shrink-0 items-center gap-2 font-mono text-xs text-tinta-600">
                <span className="rounded-full bg-verde-50 px-2.5 py-1 text-verde-800">{ROTULO_GRUPO[e.grupo] ?? e.grupo}</span>
                {e.sensivel && <span className="rounded-full bg-laranja-50 px-2.5 py-1 text-laranja-600">sensível</span>}
                {formatoNumero.format(e.ocorrencias_publicas)} {e.ocorrencias_publicas === 1 ? "registro" : "registros"}
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {estado.proximo && (
        <button
          type="button"
          disabled={estado.carregandoMais}
          onClick={() => onMais(estado.proximo as string)}
          className="mt-4 inline-flex min-h-11 items-center rounded-full border border-verde-800/25 px-5 text-sm font-semibold text-verde-900 hover:bg-verde-50 disabled:opacity-60"
        >
          {estado.carregandoMais ? "Carregando…" : "Mostrar mais resultados"}
        </button>
      )}
    </div>
  );
}
