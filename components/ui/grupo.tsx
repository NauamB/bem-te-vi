import { IconeFauna, IconeFlora, IconeFungo } from "./icones";

// Identidade visual de cada grupo biológico: ícone e cor. A mesma nos resultados, no perfil e no mapa.
export const VISUAL_GRUPO: Record<string, { rotulo: string; Icone: typeof IconeFlora; fundo: string; texto: string; faixa: string }> = {
  flora: { rotulo: "Flora", Icone: IconeFlora, fundo: "bg-verde-50", texto: "text-verde-700", faixa: "bg-verde-500" },
  fauna: { rotulo: "Fauna", Icone: IconeFauna, fundo: "bg-agua-50", texto: "text-agua-800", faixa: "bg-agua-600" },
  fungos: { rotulo: "Fungos", Icone: IconeFungo, fundo: "bg-laranja-50", texto: "text-terra-600", faixa: "bg-terra-400" },
};
const OUTROS = { rotulo: "Outros", Icone: IconeFlora, fundo: "bg-papel-100", texto: "text-tinta-600", faixa: "bg-tinta-300" };

export const visualDoGrupo = (grupo: string) => VISUAL_GRUPO[grupo] ?? { ...OUTROS, rotulo: grupo };

export function SimboloGrupo({ grupo, tamanho = "h-11 w-11" }: { grupo: string; tamanho?: string }) {
  const v = visualDoGrupo(grupo);
  return (
    <span aria-hidden="true" className={`inline-flex shrink-0 items-center justify-center rounded-2xl ${tamanho} ${v.fundo} ${v.texto}`}>
      <v.Icone className="h-1/2 w-1/2" />
    </span>
  );
}
