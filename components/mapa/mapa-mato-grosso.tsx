"use client";

// Mapa de Mato Grosso em SVG, desenhado com a malha municipal da API (/api/v1/territorio/municipios), sem serviço
// de mapas externo. Mostra contagens reais por município ou por célula de 0,1°. Nenhuma coordenada de registro:
// as células já chegam generalizadas da API e os registros sensíveis só existem por município.
import { useMemo, useState } from "react";
import { formatoNumero } from "@/lib/cliente/api-publica";

type Anel = number[][];
type Geometria = { type: "Polygon"; coordinates: Anel[] } | { type: "MultiPolygon"; coordinates: Anel[][] };
export type MunicipioMalha = { id: string; geometry: Geometria; properties: { codigo: string; nome: string } };
export type CelulaDistribuicao = { id: string; geometry: { type: "Polygon"; coordinates: Anel[] }; properties: { registros: number; especies: number } };
export type ContagemMunicipio = { codigo: string; nome: string | null; registros: number; especies: number; registros_so_por_municipio: number };

// Escala sequencial de um só tom (verde da marca), do claro ao escuro. Zero registro: papel, sem cor de dado.
export const CORES_ESCALA = ["#d4e8db", "#a9d1b7", "#4f9c6c", "#1b6b3a", "#082f1a"];
const COR_SEM_REGISTRO = "#f6f9f6";

// Limites das classes por quantis dos valores positivos (dados muito assimétricos), sem repetir limites.
export function classesDaEscala(valores: number[]): number[] {
  const positivos = valores.filter((v) => v > 0).sort((a, b) => a - b);
  if (!positivos.length) return [];
  const limites: number[] = [];
  for (let i = 1; i <= CORES_ESCALA.length; i++) {
    const v = positivos[Math.min(positivos.length - 1, Math.ceil((i / CORES_ESCALA.length) * positivos.length) - 1)];
    if (!limites.length || v > limites.at(-1)!) limites.push(v);
  }
  return limites;
}

const corDoValor = (v: number, limites: number[]) => {
  if (v <= 0 || !limites.length) return COR_SEM_REGISTRO;
  const achada = limites.findIndex((l) => v <= l);
  const classe = achada < 0 ? limites.length - 1 : achada;
  // Com menos classes que cores, espalha as classes pela escala inteira para manter o contraste.
  if (limites.length === 1) return CORES_ESCALA[3];
  return CORES_ESCALA[Math.round((classe * (CORES_ESCALA.length - 1)) / (limites.length - 1))];
};

const LARGURA = 1000;

function criarProjecao(municipios: MunicipioMalha[]) {
  let oeste = Infinity, leste = -Infinity, sul = Infinity, norte = -Infinity;
  const percorrer = (g: Geometria) => {
    const poligonos = g.type === "Polygon" ? [g.coordinates] : g.coordinates;
    for (const p of poligonos) for (const anel of p) for (const [x, y] of anel) {
      if (x < oeste) oeste = x;
      if (x > leste) leste = x;
      if (y < sul) sul = y;
      if (y > norte) norte = y;
    }
  };
  municipios.forEach((m) => percorrer(m.geometry));
  // Equiretangular com o fator do cosseno da latitude central: suficiente para um estado.
  const fatorX = Math.cos((((sul + norte) / 2) * Math.PI) / 180);
  const escala = LARGURA / ((leste - oeste) * fatorX);
  const altura = (norte - sul) * escala;
  const projetar = ([x, y]: number[]) => [((x - oeste) * fatorX * escala).toFixed(1), ((norte - y) * escala).toFixed(1)];
  const caminho = (g: Geometria | CelulaDistribuicao["geometry"]) => {
    const poligonos = g.type === "Polygon" ? [g.coordinates] : g.coordinates;
    return poligonos.map((p) => p.map((anel) => `M${anel.map((c) => projetar(c).join(",")).join("L")}Z`).join("")).join("");
  };
  return { altura, caminho };
}

type Dica = { x: number; y: number; aDireita: boolean; titulo: string; linhas: string[] };

export function MapaMatoGrosso({
  municipios,
  camada,
  contagens,
  celulas,
  selecionado,
  onSelecionar,
  rotulo,
}: {
  municipios: MunicipioMalha[];
  camada: "municipios" | "celulas";
  contagens: Map<string, ContagemMunicipio>;
  celulas: CelulaDistribuicao[];
  selecionado: string | null;
  onSelecionar: (codigo: string | null) => void;
  rotulo: string;
}) {
  const [dica, setDica] = useState<Dica | null>(null);
  const projecao = useMemo(() => criarProjecao(municipios), [municipios]);
  const caminhos = useMemo(() => municipios.map((m) => ({ codigo: m.properties.codigo, nome: m.properties.nome, d: projecao.caminho(m.geometry) })), [municipios, projecao]);
  const caminhosCelulas = useMemo(() => celulas.map((c) => ({ ...c, d: projecao.caminho(c.geometry) })), [celulas, projecao]);
  const limites = useMemo(
    () => classesDaEscala(camada === "municipios" ? [...contagens.values()].map((c) => c.registros) : celulas.map((c) => c.properties.registros)),
    [camada, contagens, celulas],
  );

  const mostrar = (e: React.PointerEvent, titulo: string, linhas: string[]) => {
    const caixa = (e.currentTarget as SVGElement).ownerSVGElement?.getBoundingClientRect();
    if (!caixa) return;
    const x = e.clientX - caixa.left;
    setDica({ x, y: e.clientY - caixa.top, aDireita: x > caixa.width / 2, titulo, linhas });
  };

  const sel = caminhos.find((c) => c.codigo === selecionado);

  return (
    <div className="relative">
      <svg
        viewBox={`0 0 ${LARGURA} ${projecao.altura.toFixed(0)}`}
        role="img"
        aria-label={rotulo}
        className="h-auto w-full touch-manipulation"
        onPointerLeave={() => setDica(null)}
      >
        <g>
          {caminhos.map((m) => {
            const c = contagens.get(m.codigo);
            const registros = c?.registros ?? 0;
            return (
              <path
                key={m.codigo}
                d={m.d}
                fill={camada === "municipios" ? corDoValor(registros, limites) : "#ffffff"}
                stroke="#a7b4ab"
                strokeWidth={0.8}
                className="cursor-pointer transition-[fill-opacity] hover:fill-opacity-80"
                onPointerMove={(e) =>
                  camada === "municipios" &&
                  mostrar(e, m.nome, [
                    `${formatoNumero.format(registros)} ${registros === 1 ? "registro" : "registros"}`,
                    `${formatoNumero.format(c?.especies ?? 0)} espécies conciliadas`,
                    ...(c?.registros_so_por_municipio ? [`${formatoNumero.format(c.registros_so_por_municipio)} só por município (sensíveis)`] : []),
                  ])
                }
                onClick={() => onSelecionar(m.codigo === selecionado ? null : m.codigo)}
              />
            );
          })}
        </g>
        {camada === "celulas" && (
          <g>
            {caminhosCelulas.map((c) => (
              <path
                key={c.id}
                d={c.d}
                fill={corDoValor(c.properties.registros, limites)}
                stroke="#ffffff"
                strokeWidth={0.6}
                onPointerMove={(e) => {
                  const [[o, s], , [l, n]] = c.geometry.coordinates[0];
                  const f = (v: number) => v.toFixed(1).replace(".", ",").replace("-", "−");
                  mostrar(e, `Célula de 0,1° (cerca de 11 km)`, [
                    `${formatoNumero.format(c.properties.registros)} registros · ${formatoNumero.format(c.properties.especies)} espécies`,
                    `long. ${f(o)} a ${f(l)} · lat. ${f(s)} a ${f(n)}`,
                  ]);
                }}
              />
            ))}
          </g>
        )}
        {sel && <path d={sel.d} fill="none" stroke="#c2410c" strokeWidth={3} pointerEvents="none" />}
      </svg>
      {dica && (
        <div
          role="presentation"
          className="pointer-events-none absolute z-10 w-max max-w-60 rounded-xl border border-linha bg-white px-3 py-2 text-xs shadow-elevado"
          style={{ left: dica.x, top: dica.y, transform: dica.aDireita ? "translate(calc(-100% - 14px), 14px)" : "translate(14px, 14px)" }}
        >
          <p className="font-semibold text-tinta-950">{dica.titulo}</p>
          {dica.linhas.map((l) => (
            <p key={l} className="mt-0.5 text-tinta-600">
              {l}
            </p>
          ))}
        </div>
      )}
      <Legenda limites={limites} unidade={camada === "municipios" ? "registros por município" : "registros por célula"} />
    </div>
  );
}

function Legenda({ limites, unidade }: { limites: number[]; unidade: string }) {
  if (!limites.length) return <p className="mt-3 text-xs text-tinta-500">Nenhum registro no filtro atual.</p>;
  const faixas = limites.map((l, i) => ({ de: i === 0 ? 1 : limites[i - 1] + 1, ate: l, cor: corDoValor(l, limites) }));
  return (
    <div className="mt-3">
      <p className="font-mono text-[0.68rem] uppercase tracking-[0.14em] text-tinta-500">Legenda · {unidade}</p>
      <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-tinta-600">
        <li className="flex items-center gap-1.5">
          <span aria-hidden className="h-3.5 w-5 rounded-[3px] border border-tinta-300" style={{ background: COR_SEM_REGISTRO }} />
          nenhum
        </li>
        {faixas.map((f) => (
          <li key={f.ate} className="flex items-center gap-1.5">
            <span aria-hidden className="h-3.5 w-5 rounded-[3px]" style={{ background: f.cor }} />
            {f.de === f.ate ? formatoNumero.format(f.ate) : `${formatoNumero.format(f.de)}–${formatoNumero.format(f.ate)}`}
          </li>
        ))}
      </ul>
    </div>
  );
}
