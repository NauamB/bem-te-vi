import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Explorador } from "@/components/explorar/explorador";
import { CabecalhoPagina } from "@/components/layout/cabecalho-pagina";

export const metadata: Metadata = {
  title: "Explorar biodiversidade",
  description: "Busca de espécies de Mato Grosso no Bem-te-vi, com perfis, registros públicos, fontes e licenças.",
};

// Só o que existe hoje está com link; o que ainda não existe aparece como previsto.
const modulos = [
  { nome: "Espécies", texto: "Busca por nome científico, sinônimo ou nome popular, com perfil, taxonomia e fontes.", href: "/explorar" },
  { nome: "Mapa", texto: "Registros públicos por município e por célula de 0,1°, com filtros por grupo e por ano.", href: "/mapa" },
  { nome: "Indicadores", texto: "Totais, flora e fauna, evolução por ano e distribuição territorial, com as limitações.", href: "/indicadores" },
  { nome: "Fontes e metadados", texto: "Conjuntos de dados, publicadores, licenças e citações, em formato aberto.", href: "/api/v1/fontes" },
  { nome: "Biomas e áreas protegidas", texto: "Leitura por bioma ou área protegida, depois da validação dos dados e das licenças.", href: null },
] as const;

export default function PaginaExplorar() {
  return (
    <>
      <CabecalhoPagina id="explorar-titulo" rotulo="Observatório público" titulo="Explorar biodiversidade">
        <p>Espécies, registros de ocorrência e território de Mato Grosso, sempre com fonte, licença e natureza de cada informação.</p>
      </CabecalhoPagina>

      <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8 lg:py-16">
        <Suspense fallback={<p className="text-sm text-tinta-600">Carregando o explorador…</p>}>
          <Explorador />
        </Suspense>

        <h2 className="mt-20 font-display text-3xl font-extrabold tracking-[-0.03em] text-verde-950">O que esta área oferece</h2>
        <ul className="mt-6 divide-y divide-linha border-y border-linha">
          {modulos.map((m) => (
            <li key={m.nome} className="flex flex-col gap-2 py-5 sm:flex-row sm:items-baseline sm:gap-6">
              <span className="font-display text-lg font-bold text-verde-950 sm:w-60 sm:shrink-0">
                {m.href && m.href.startsWith("/api") ? (
                  <a href={m.href} className="inline-flex min-h-11 items-center underline-offset-4 hover:underline">{m.nome}</a>
                ) : m.href ? (
                  <Link href={m.href} className="inline-flex min-h-11 items-center underline-offset-4 hover:underline">{m.nome}</Link>
                ) : (
                  m.nome
                )}
              </span>
              <span className="flex-1 text-base leading-relaxed text-tinta-600">{m.texto}</span>
              <span
                className={`w-fit rounded-full border px-2.5 py-0.5 font-mono text-[0.65rem] uppercase tracking-[0.14em] ${m.href ? "border-verde-600/40 text-verde-700" : "border-laranja-600/40 text-laranja-600"}`}
              >
                {m.href ? "Disponível" : "Previsto"}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}
