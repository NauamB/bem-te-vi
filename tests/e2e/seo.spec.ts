import { site } from "@/lib/config/site";
import { expect, test } from "../support/fixtures";

test.describe("SEO e metadados", () => {
  // A exploração (página inicial) consulta a API do mapa ao carregar: sem banco nos testes, 503 esperado.
  test.use({ respostasPermitidas: [/\/api\/v1\//] });

  test("página inicial: título, descrição, idioma, Open Graph e ícone", async ({ page }) => {
    await page.goto("/");
    await expect(page).toHaveTitle(site.titulo);
    await expect(page.locator("html")).toHaveAttribute("lang", "pt-BR");
    await expect(page.locator("meta[name='description']")).toHaveAttribute("content", site.descricao);
    await expect(page.locator("meta[property='og:title']")).toHaveAttribute("content", site.titulo);
    await expect(page.locator("meta[property='og:description']")).toHaveAttribute("content", site.descricao);
    await expect(page.locator("meta[property='og:site_name']")).toHaveAttribute("content", "Bem-te-vi");
    await expect(page.locator("meta[property='og:locale']")).toHaveAttribute("content", "pt_BR");
    await expect(page.locator("meta[property='og:type']")).toHaveAttribute("content", "website");
    await expect(page.locator("meta[name='theme-color']")).toHaveAttribute("content", "#082f1a");
    await expect(page.locator("link[rel~='icon']")).toHaveAttribute("href", /^\/icon\.svg/);
    await expect(page.locator("meta[name='robots']")).toHaveCount(0);
  });

  test("imagem de compartilhamento: Open Graph e Twitter Card com PNG 1200×630 do próprio site", async ({ page, request }) => {
    await page.goto("/");
    await expect(page.locator("meta[name='twitter:card']")).toHaveAttribute("content", "summary_large_image");
    await expect(page.locator("meta[name='twitter:title']")).toHaveAttribute("content", site.titulo);
    for (const [meta, caminho] of [["meta[property='og:image']", "/opengraph-image"], ["meta[name='twitter:image']", "/twitter-image"]] as const) {
      const url = await page.locator(meta).first().getAttribute("content");
      expect(url, meta).toContain(`${site.url}${caminho}`);
      const endereco = new URL(url ?? "");
      const resposta = await request.get(endereco.pathname + endereco.search);
      expect(resposta.status(), caminho).toBe(200);
      expect(resposta.headers()["content-type"], caminho).toBe("image/png");
    }
    await expect(page.locator("meta[property='og:image:width']")).toHaveAttribute("content", "1200");
    await expect(page.locator("meta[property='og:image:height']")).toHaveAttribute("content", "630");
    await expect(page.locator("meta[property='og:image:alt']")).toHaveAttribute("content", /Bem-te-vi/);
  });

  test("/explorar e /mapa redirecionam (307) para a exploração, com os parâmetros", async ({ request }) => {
    for (const [origem, destino] of [["/explorar?q=pequi&grupo=flora", "/?q=pequi&grupo=flora"], ["/mapa?especie=1&camada=celulas", "/?especie=1&camada=celulas"]]) {
      const resposta = await request.get(origem, { maxRedirects: 0 });
      expect(resposta.status(), origem).toBe(307);
      expect(resposta.headers()["location"], origem).toBe(destino);
    }
  });

  test("robots.txt permite indexação e aponta o sitemap do domínio oficial", async ({ request }) => {
    const resposta = await request.get("/robots.txt");
    expect(resposta.status()).toBe(200);
    expect(resposta.headers()["content-type"]).toContain("text/plain");
    const linhas = (await resposta.text()).split("\n").map((l) => l.trim()).filter(Boolean);
    expect(linhas).toEqual(["User-Agent: *", "Allow: /", `Sitemap: ${site.url}/sitemap.xml`]);
  });

  test("sitemap.xml lista só as páginas públicas existentes", async ({ request }) => {
    const resposta = await request.get("/sitemap.xml");
    expect(resposta.status()).toBe(200);
    expect(resposta.headers()["content-type"]).toContain("application/xml");
    const xml = await resposta.text();
    const enderecos = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
    // Página única: só a página inicial (os perfis de espécie são alcançados pela busca).
    expect(enderecos).toEqual([site.url]);
    expect(site.url).toBe("https://bem-te-vi-zeta.vercel.app");
    expect(xml).not.toContain("/acesso");
    expect(xml).not.toContain("/indicadores");
    expect(xml).not.toContain("/dados");
    // Cada página do sitemap existe localmente.
    for (const endereco of enderecos) {
      const caminho = endereco.replace(site.url, "") || "/";
      expect((await request.get(caminho)).status(), caminho).toBe(200);
    }
  });
});
