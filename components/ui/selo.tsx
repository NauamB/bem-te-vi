import type { ReactNode } from "react";

// Selo (rótulo curto) com o mesmo desenho em todas as páginas. verde: grupo e natureza dos dados · azul: fonte e
// informação · laranja: atenção (espécie sensível, nome tratado) · neutro: dado complementar.
const tons = {
  verde: "bg-verde-50 text-verde-800 ring-verde-800/10",
  azul: "bg-azul-50 text-azul-700 ring-azul-700/10",
  laranja: "bg-laranja-50 text-laranja-600 ring-laranja-600/15",
  neutro: "bg-papel-100 text-tinta-600 ring-tinta-600/10",
  escuro: "bg-white/10 text-white ring-white/20",
} as const;

export function Selo({ children, tom = "verde", className = "" }: { children: ReactNode; tom?: keyof typeof tons; className?: string }) {
  return <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-mono text-[0.7rem] font-medium ring-1 ring-inset ${tons[tom]} ${className}`}>{children}</span>;
}
