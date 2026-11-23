import type { ReactNode } from "react";
import { CurvasDeNivel } from "@/components/presentation/curvas-de-nivel";
import { Rotulo } from "@/components/ui/rotulo";

// Faixa de abertura das páginas públicas de dados (explorar, mapa, indicadores, espécie).
export function CabecalhoPagina({ id, rotulo, titulo, children }: { id: string; rotulo: string; titulo: string; children?: ReactNode }) {
  return (
    <section aria-labelledby={id} className="superficie-escura relative overflow-hidden bg-verde-950 text-white">
      <CurvasDeNivel composicao="mato-grosso" />
      <div className="relative mx-auto max-w-7xl px-4 pb-12 pt-14 sm:px-6 sm:pt-18 lg:px-8">
        <Rotulo className="text-verde-200">{rotulo}</Rotulo>
        <h1 id={id} className="mt-4 font-display text-4xl font-extrabold tracking-[-0.035em] sm:text-6xl">
          {titulo}
        </h1>
        {children && <div className="mt-5 max-w-2xl text-lg leading-relaxed text-verde-50/85">{children}</div>}
      </div>
    </section>
  );
}
