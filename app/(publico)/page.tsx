import { Suspense } from "react";
import { Apresentacao } from "@/components/exploracao/apresentacao";
import { Exploracao } from "@/components/exploracao/exploracao";

// Página única do Bem-te-vi: abertura com a busca e, logo abaixo, a exploração (resultados e mapa), com um só estado.
// Enquanto a parte interativa carrega (ou sem JavaScript), a abertura estática já oferece a busca por formulário.
export default function PaginaInicial() {
  return (
    <Suspense fallback={<Apresentacao />}>
      <Exploracao />
    </Suspense>
  );
}
