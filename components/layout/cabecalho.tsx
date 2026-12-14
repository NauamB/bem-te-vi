import Link from "next/link";
import { rotas, site } from "@/lib/config/site";
import { Logotipo } from "./marca";

// Página única: o cabeçalho só tem a marca, que volta ao início. A exploração fica logo abaixo da abertura, que
// tem o próprio atalho para ela; não há outros destinos.
export function Cabecalho() {
  return (
    <header className="sticky top-0 z-40 border-b border-linha/80 bg-white/95 backdrop-blur-sm supports-[backdrop-filter]:bg-white/85">
      <div className="relative mx-auto flex h-18 max-w-7xl items-center px-4 sm:px-6 lg:px-8">
        <Link href={rotas.inicio} className="flex min-h-11 items-center rounded-lg" aria-label={`${site.nome} — página inicial`}>
          <Logotipo idRecorte="marca-cabecalho" />
        </Link>
      </div>
    </header>
  );
}
