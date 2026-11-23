import type { Metadata } from "next";
import { CabecalhoPagina } from "@/components/layout/cabecalho-pagina";
import { ExploradorMapa } from "@/components/mapa/explorador-mapa";

export const metadata: Metadata = {
  title: "Mapa da biodiversidade",
  description: "Distribuição dos registros públicos de flora e fauna em Mato Grosso, por município e por célula de 0,1°, com fontes e licenças.",
};

export default function PaginaMapa() {
  return (
    <>
      <CabecalhoPagina id="mapa-titulo" rotulo="Território" titulo="Mapa da biodiversidade">
        <p>Onde estão os registros públicos de flora e fauna em Mato Grosso. Coordenadas exatas nunca são exibidas.</p>
      </CabecalhoPagina>
      <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8 lg:py-14">
        <ExploradorMapa />
      </div>
    </>
  );
}
