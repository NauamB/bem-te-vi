import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PerfilEspecie } from "@/components/especies/perfil-especie";
import { rotas } from "@/lib/config/site";

export const metadata: Metadata = {
  title: "Perfil da espécie",
  description: "Nomes, classificação, registros públicos e fontes de uma espécie no Bem-te-vi.",
};

// O identificador só é conhecido na requisição: o perfil é lido da API pública no navegador.
export default function PaginaEspecie({ params }: PageProps<"/especies/[id]">) {
  return (
    <div className="bg-papel-50">
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8 lg:py-12">
        <nav aria-label="Trilha" className="mb-6 text-sm">
          <Link href={rotas.explorar} className="font-medium text-verde-800 underline-offset-2 hover:underline">
            ← Voltar à busca de espécies
          </Link>
        </nav>
        <Suspense fallback={<p className="py-16 text-center text-sm text-tinta-600">Carregando o perfil da espécie…</p>}>
          {params.then(({ id }) => (
            <PerfilEspecie id={id} />
          ))}
        </Suspense>
      </div>
    </div>
  );
}
