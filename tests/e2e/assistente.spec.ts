import type { Page, Request } from "@playwright/test";
import { apiSintetica } from "../support/api-sintetica";
import { expect, test } from "../support/fixtures";

// Assistente conversacional com o servidor SIMULADO (/api/assistente interceptado): nenhuma chamada ao Google. Confere a
// apresentação de uma resposta do modelo (níveis, referências clicáveis, limites), o contexto enviado (espécie e
// histórico), a continuidade na sessão, a limpeza da conversa e o aviso de limite de requisições.
const RESPOSTA_GEMINI = {
  dados: {
    especie: { id: 3, nome: "Sinteticus protegidus" },
    provedor: "gemini",
    aviso: null,
    resposta: {
      trechos: [
        { nivel: "Nacional", texto: "[SINTÉTICO] No Brasil, a espécie está na categoria VU.", fatos: ["F8"] },
        { nivel: "Mato Grosso", texto: "[SINTÉTICO] Não há avaliação estadual.", fatos: ["F9"] },
      ],
      fontes: ["[SINTÉTICO] Lista nacional"],
      limites: ["[SINTÉTICO] limite da resposta"],
      referencias: [
        { id: "F8", titulo: "[SINTÉTICO] Lista nacional", url: "https://dados.mma.gov.br/pt_BR/dataset/especies-ameacadas" },
        { id: "F9", titulo: "[SINTÉTICO] Situação das fontes", url: null },
      ],
    },
  },
};

async function servidorDoAssistente(page: Page, responder: (req: Request) => { status: number; json: object } = () => ({ status: 200, json: RESPOSTA_GEMINI })) {
  const pedidos: { especie: number; pergunta: string; historico: { papel: string; texto: string }[] }[] = [];
  await page.route(/\/api\/assistente$/, (rota) => {
    pedidos.push(rota.request().postDataJSON());
    const r = responder(rota.request());
    return rota.fulfill({ status: r.status, json: r.json });
  });
  return pedidos;
}

test.describe("Assistente conversacional", () => {
  test.use({ respostasPermitidas: [/\/api\/assistente$/] });
  test.beforeEach(({ page }) => apiSintetica(page));

  test("resposta do modelo: provedor identificado, níveis, referências clicáveis e limites", async ({ page }) => {
    await servidorDoAssistente(page);
    await page.goto("/especies/3");
    const assistente = page.locator("#assistente");
    await assistente.getByRole("button", { name: "Qual é sua categoria no Brasil?" }).click();
    const resposta = assistente.getByRole("article").last();
    await expect(resposta).toContainText("IA generativa (Google Gemini), verificada com os dados do Bem-te-vi");
    await expect(resposta.getByText("Nacional", { exact: true })).toBeVisible();
    await expect(resposta).toContainText("[SINTÉTICO] No Brasil, a espécie está na categoria VU.");
    await expect(resposta.getByRole("link", { name: "[SINTÉTICO] Lista nacional" })).toHaveAttribute("href", "https://dados.mma.gov.br/pt_BR/dataset/especies-ameacadas");
    await expect(resposta.getByText("[SINTÉTICO] Situação das fontes")).toBeVisible();
    await expect(resposta).toContainText("[SINTÉTICO] limite da resposta");
  });

  test("a pergunta leva a espécie do perfil e o histórico da conversa; a conversa continua na sessão e pode ser limpa", async ({ page }) => {
    const pedidos = await servidorDoAssistente(page);
    await page.goto("/especies/3");
    const assistente = page.locator("#assistente");
    await assistente.getByRole("button", { name: "Esta espécie está ameaçada?" }).click();
    await expect(assistente.getByRole("article")).toHaveCount(2);
    const caixa = assistente.getByRole("textbox", { name: "Sua pergunta sobre Sinteticus protegidus" });
    await caixa.fill("E a avaliação global?");
    await assistente.getByRole("button", { name: "Perguntar" }).click();
    await expect(assistente.getByRole("article")).toHaveCount(3);
    expect(pedidos.map((p) => [p.especie, p.pergunta])).toEqual([[3, "Esta espécie está ameaçada?"], [3, "E a avaliação global?"]]);
    expect(pedidos[1].historico).toEqual([
      { papel: "visitante", texto: "Esta espécie está ameaçada?" },
      { papel: "assistente", texto: "[SINTÉTICO] No Brasil, a espécie está na categoria VU. [SINTÉTICO] Não há avaliação estadual." },
    ]);
    // Continuidade na sessão: recarregar a página mantém a conversa desta espécie.
    await page.reload();
    await expect(assistente.getByText("E a avaliação global?")).toBeVisible();
    await expect(assistente.getByRole("article")).toHaveCount(3);
    await assistente.getByRole("button", { name: "Limpar conversa" }).click();
    await expect(assistente.getByRole("article")).toHaveCount(1);
    // Outra espécie não herda a conversa.
    await page.goto("/especies/1");
    await expect(page.locator("#assistente").getByRole("article")).toHaveCount(1);
  });

  test("limite de requisições: a mensagem do servidor aparece, sem resposta inventada", async ({ page }) => {
    await servidorDoAssistente(page, () => ({ status: 429, json: { erro: { codigo: "limite_de_requisicoes", mensagem: "Muitas perguntas em pouco tempo. Tente de novo em 30 segundos." } } }));
    await page.goto("/especies/3");
    const assistente = page.locator("#assistente");
    await assistente.getByRole("button", { name: "Esta espécie está ameaçada?" }).click();
    await expect(assistente.getByRole("alert")).toHaveText("Muitas perguntas em pouco tempo. Tente de novo em 30 segundos.");
    await expect(assistente.getByRole("article")).toHaveCount(1);
  });

  test("resposta por regras do servidor (modelo não configurado): o aviso aparece junto da resposta", async ({ page }) => {
    await servidorDoAssistente(page, () => ({
      status: 200,
      json: {
        dados: {
          ...RESPOSTA_GEMINI.dados,
          provedor: "regras",
          aviso: "O modo conversacional (modelo de linguagem) não está configurado neste servidor.",
          resposta: { trechos: [{ texto: "[SINTÉTICO] resposta por regras" }], fontes: ["[SINTÉTICO] fonte"], limites: ["[SINTÉTICO] limite"] },
        },
      },
    }));
    await page.goto("/especies/3");
    const assistente = page.locator("#assistente");
    await assistente.getByRole("button", { name: "Esta espécie está ameaçada?" }).click();
    const resposta = assistente.getByRole("article").last();
    await expect(resposta).toContainText("Por regras, sem IA generativa");
    await expect(resposta).toContainText("O modo conversacional (modelo de linguagem) não está configurado neste servidor.");
    await expect(resposta).toContainText("[SINTÉTICO] fonte");
  });
});
