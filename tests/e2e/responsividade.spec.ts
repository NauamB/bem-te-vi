import type { Page } from "@playwright/test";
import { apiSintetica } from "../support/api-sintetica";
import { ALTURA_PADRAO, ALVO_MINIMO_ALTURA, ALVO_MINIMO_LARGURA, LARGURA_TABLET, LARGURAS, ROTAS_PUBLICAS } from "../support/larguras";
import { expect, test } from "../support/fixtures";

// Medições feitas no próprio navegador. Elementos decorativos (SVG, sr-only, ocultos) ficam de fora.
type Medicao = {
  rolagem: number;
  largura: number;
  fora: string[];
  cortados: string[];
  pequenos: string[];
  sobreposicoes: string[];
};

async function conferirLayout(page: Page) {
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  const m: Medicao = await page.evaluate(
    ({ alvoAltura, alvoLargura }) => {
      const d = document.documentElement;
      const W = d.clientWidth;
      const visivel = (e: Element) => {
        const r = e.getBoundingClientRect();
        const cs = getComputedStyle(e);
        return r.width > 0 && r.height > 0 && cs.visibility !== "hidden" && !e.closest("[hidden]");
      };
      const elementos = [...document.querySelectorAll("body *")].filter((e) => !e.closest("svg") && !e.classList.contains("sr-only") && visivel(e));
      const descrever = (e: Element) => `${e.tagName.toLowerCase()} "${((e as HTMLElement).innerText || "").trim().slice(0, 30)}"`;
      const fora = elementos.filter((e) => {
        const r = e.getBoundingClientRect();
        return (r.right > W + 1 || r.left < -1) && getComputedStyle(e).position !== "fixed";
      }).map(descrever);
      const cortados = elementos.filter((e) => {
        const h = e as HTMLElement;
        return e.children.length === 0 && h.innerText?.trim() && h.scrollWidth > h.clientWidth + 1 && ["hidden", "clip"].includes(getComputedStyle(e).overflowX);
      }).map(descrever);
      const alvos = [...document.querySelectorAll("a, button, summary, input, select, textarea")].filter((e) => visivel(e) && !e.classList.contains("sr-only"));
      const pequenos = alvos.filter((e) => {
        const r = e.getBoundingClientRect();
        return r.height < alvoAltura || r.width < alvoLargura;
      }).map((e) => `${descrever(e)} ${Math.round(e.getBoundingClientRect().width)}x${Math.round(e.getBoundingClientRect().height)}`);
      const blocos = [...document.querySelectorAll("h1, h2, h3, p, li, dt, dd, a, button")].filter(visivel).map((e) => ({ e, r: e.getBoundingClientRect() }));
      const sobreposicoes: string[] = [];
      for (let i = 0; i < blocos.length; i++) {
        for (let j = i + 1; j < blocos.length; j++) {
          const a = blocos[i], b = blocos[j];
          if (a.e.contains(b.e) || b.e.contains(a.e)) continue;
          const ix = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
          const iy = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
          if (ix > 4 && iy > 4) sobreposicoes.push(`${descrever(a.e)} × ${descrever(b.e)}`);
        }
      }
      return { rolagem: d.scrollWidth, largura: W, fora, cortados, pequenos, sobreposicoes };
    },
    { alvoAltura: ALVO_MINIMO_ALTURA, alvoLargura: ALVO_MINIMO_LARGURA },
  );
  expect(m.rolagem, "rolagem horizontal").toBeLessThanOrEqual(m.largura);
  expect(m.fora, "elementos fora da tela").toEqual([]);
  expect(m.cortados, "textos cortados").toEqual([]);
  expect(m.sobreposicoes, "blocos de texto sobrepostos").toEqual([]);
  expect(m.pequenos, "controles menores que o mínimo").toEqual([]);

  // Página única: o cabeçalho só tem a marca, em todas as larguras (sem menu móvel nem navegação).
  await expect(page.getByRole("banner").getByRole("link", { name: "Bem-te-vi — página inicial" })).toBeVisible();
  await expect(page.getByRole("banner").getByRole("navigation")).toHaveCount(0);
  await expect(page.getByRole("banner").locator("button")).toHaveCount(0);
}

for (const largura of LARGURAS) {
  test.describe(`${largura} px`, () => {
    const celular = largura < LARGURA_TABLET;
    // Sem banco (playwright.config.ts), o mapa recebe 503 da API e mostra o aviso de indisponibilidade.
    test.use({ viewport: { width: largura, height: ALTURA_PADRAO }, isMobile: celular, hasTouch: celular, respostasPermitidas: [/\/api\/v1\//] });

    for (const rota of ROTAS_PUBLICAS) {
      test(`${rota}: sem rolagem horizontal, sem elementos fora da tela, sem sobreposição e com alvos utilizáveis`, async ({ page }) => {
        await page.goto(rota);
        await conferirLayout(page);
      });
    }

    // Páginas preenchidas com a API SINTÉTICA (resultados, perfil com Assistente, mapa desenhado).
    for (const [rota, pronto] of [
      ["/?q=sint", "espécies encontradas"],
      ["/especies/2", "Assistente Bem-te-vi"],
      ["/especies/3", "Assistente Bem-te-vi"],
      ["/", "Legenda"],
      ["/?q=sint&especie=1&municipio=9900001", "código IBGE 9900001"],
      // Fase 18: homônimos com aviso e mapa sem registros no período.
      ["/?q=homonimo", "Há outra espécie com este nome"],
      ["/?ate=1990&municipio=9900002", "Nenhum registro público neste município"],
      // Nome popular e aviso de cobertura da fauna (resposta sintética).
      ["/?q=bicho%20de%20teste", "[SINTÉTICO] Bicho-de-teste"],
      ["/?q=semnome", "A base ainda não tem"],
    ] as const) {
      test(`${rota} com dados: mesmas verificações`, async ({ page }) => {
        await apiSintetica(page);
        await page.goto(rota);
        await page.getByText(pronto).first().waitFor();
        await conferirLayout(page);
      });
    }
  });
}
