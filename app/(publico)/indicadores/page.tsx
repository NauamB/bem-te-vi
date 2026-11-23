import type { Metadata } from "next";
import { CabecalhoPagina } from "@/components/layout/cabecalho-pagina";
import { PainelIndicadores } from "@/components/indicadores/painel-indicadores";

export const metadata: Metadata = {
  title: "Indicadores",
  description: "Indicadores dos registros públicos de biodiversidade de Mato Grosso no Bem-te-vi, com fontes e limitações metodológicas.",
};

export default function PaginaIndicadores() {
  return (
    <>
      <CabecalhoPagina id="indicadores-pagina-titulo" rotulo="Dados publicados" titulo="Indicadores">
        <p>Contagens calculadas a cada consulta sobre os registros públicos, com as limitações de cada número.</p>
      </CabecalhoPagina>
      <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8 lg:py-14">
        <PainelIndicadores />
      </div>
    </>
  );
}
