import type { Metadata } from "next";
import { Suspense } from "react";
import { PerfilEspecie } from "@/components/especies/perfil-especie";

export const metadata: Metadata = {
  title: "Perfil da espécie",
  description: "Nomes, características, classificação, registros em Mato Grosso, conservação e fontes de uma espécie no Bem-te-vi.",
};

// O identificador só é conhecido na requisição: o perfil é lido da API pública no navegador. A trilha (volta à busca)
// fica no componente, que lê ?q= e ?grupo= da URL.
export default function PaginaEspecie({ params }: PageProps<"/especies/[id]">) {
  return (
    <div className="bg-papel-50">
      <div className="mx-auto max-w-7xl px-4 pb-20 pt-6 sm:px-6 lg:px-8 lg:pt-10">
        <Suspense fallback={<p className="py-16 text-center text-sm text-tinta-600">Carregando o perfil da espécie…</p>}>
          {params.then(({ id }) => (
            <PerfilEspecie id={id} />
          ))}
        </Suspense>
      </div>
    </div>
  );
}
