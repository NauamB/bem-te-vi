"use client";

// Abertura da página única: fotografia de paisagem de Mato Grosso (ilustrativa, com o crédito que a licença CC BY-SA
// exige), título, busca e sugestões. A busca é a mesma da exploração logo abaixo (mesmo termo, mesma pesquisa).
// Sem `onBuscar` (versão estática, enquanto a página carrega ou sem JavaScript), o formulário envia ?q= por GET.
import Image from "next/image";
import type { FormEvent } from "react";
import { CreditoImagem } from "@/components/ui/credito-imagem";
import { IconeBusca, IconeSeta } from "@/components/ui/icones";
import { imagens } from "@/lib/conteudo/imagens";
import { site } from "@/lib/config/site";

// Sugestões de consulta: só disparam a busca (o resultado vem da API pública), nunca afirmam que a espécie existe na base.
export const SUGESTOES = ["pequi", "ipê-roxo", "Astyanax bimaculatus"];

type Props = {
  termo?: string;
  onTermo?: (termo: string) => void;
  onBuscar?: (termo: string) => void;
  aviso?: string | null;
};

export function Apresentacao({ termo, onTermo, onBuscar, aviso }: Props) {
  const foto = imagens.chapada;
  const interativa = Boolean(onBuscar);
  const enviar = (e: FormEvent) => {
    if (!onBuscar) return;
    e.preventDefault();
    onBuscar(termo ?? "");
  };
  return (
    <section aria-labelledby="inicio-titulo" className="superficie-escura relative isolate overflow-hidden bg-verde-950 text-white">
      <Image src={foto.arquivo} alt={foto.alt} fill preload sizes="100vw" className="-z-20 object-cover object-[50%_65%]" />
      {/* Escurecimento para leitura do texto sobre a fotografia (contraste ≥ 4,5:1). */}
      <div aria-hidden="true" className="absolute inset-0 -z-10 bg-verde-950/65 lg:bg-transparent lg:bg-linear-to-r lg:from-verde-950/95 lg:via-verde-950/70 lg:to-verde-950/20" />
      <div aria-hidden="true" className="absolute inset-x-0 bottom-0 -z-10 h-1/2 bg-linear-to-t from-verde-950 to-transparent" />

      <div className="mx-auto max-w-7xl px-4 pb-6 pt-14 sm:px-6 sm:pt-20 lg:px-8 lg:pt-24">
        <div className="max-w-3xl">
          <p className="font-mono text-xs font-medium uppercase tracking-[0.18em] text-verde-200">{site.assinatura}</p>
          <h1 id="inicio-titulo" className="mt-5 font-display text-[2.5rem] font-extrabold leading-[1.02] tracking-[-0.035em] text-balance sm:text-6xl lg:text-[4.4rem]">
            A biodiversidade de Mato Grosso, espécie por espécie.
          </h1>
          <p className="mt-5 max-w-2xl text-lg leading-relaxed text-verde-50/90">
            Busque uma planta, um animal ou um fungo pelo nome científico ou popular e veja onde ele foi registrado no estado.
          </p>
        </div>

        <form action="/" method="get" onSubmit={enviar} role="search" aria-label="Buscar espécies" className="mt-8 max-w-3xl">
          <label htmlFor="busca-inicio" className="font-mono text-xs font-medium uppercase tracking-[0.18em] text-verde-100">
            Buscar espécie
          </label>
          <div className="mt-3 flex flex-col gap-2 rounded-[1.4rem] bg-white p-2 shadow-elevado sm:flex-row">
            <div className="relative flex-1">
              <IconeBusca className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-verde-700" />
              <input
                id="busca-inicio"
                name="q"
                type="search"
                autoComplete="off"
                placeholder="Nome científico ou popular"
                {...(interativa ? { value: termo ?? "", onChange: (e) => onTermo?.(e.target.value) } : { defaultValue: termo ?? "" })}
                className="h-14 w-full rounded-xl bg-transparent pl-12 pr-4 text-lg text-tinta-950 placeholder:text-tinta-500 focus-visible:outline-offset-0"
              />
            </div>
            <button type="submit" className="h-14 rounded-xl bg-verde-800 px-8 text-base font-semibold text-white transition-colors hover:bg-verde-700">
              Buscar
            </button>
          </div>
          {aviso && (
            <p role="alert" className="mt-2 text-sm font-semibold text-laranja-300">
              {aviso}
            </p>
          )}
        </form>

        <div className="mt-4 flex max-w-3xl flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="flex flex-wrap items-center gap-x-2 text-sm text-verde-50/85">
            <span>Experimente:</span>
            {SUGESTOES.map((t) =>
              interativa ? (
                <button
                  key={t}
                  type="button"
                  onClick={() => {
                    onTermo?.(t);
                    onBuscar?.(t);
                  }}
                  className="inline-flex min-h-11 items-center rounded-full px-2 font-medium text-white underline decoration-white/40 underline-offset-4 hover:decoration-laranja-300"
                >
                  {t}
                </button>
              ) : (
                <a key={t} href={`/?${new URLSearchParams({ q: t })}`} className="inline-flex min-h-11 items-center rounded-full px-2 font-medium text-white underline decoration-white/40 underline-offset-4">
                  {t}
                </a>
              ),
            )}
          </p>
          <a
            href="#exploracao"
            className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-full bg-laranja-500 px-5 text-sm font-semibold text-verde-950 transition-colors hover:bg-laranja-400"
          >
            Explorar espécies
            <IconeSeta />
          </a>
        </div>

        <div className="mt-10 border-t border-white/15 pt-1 sm:flex sm:justify-end">
          <CreditoImagem imagem={foto} className="sm:max-w-md sm:text-right sm:[&>p]:justify-end" />
        </div>
      </div>
    </section>
  );
}
