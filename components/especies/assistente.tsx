"use client";

// Assistente Bem-te-vi: conversa sobre a espécie do perfil. Cada pergunta vai ao servidor (POST /api/assistente), que lê
// os dados publicados da espécie e responde com o modelo de linguagem (quando configurado e aprovado na verificação) ou
// por regras. Sem servidor (banco ou rede indisponível), a resposta é montada aqui mesmo, por regras, com os dados já
// carregados no perfil, e a interface diz isso. A conversa fica guardada na sessão do navegador, por espécie.
import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import { Simbolo } from "@/components/layout/marca";
import { Selo } from "@/components/ui/selo";
import { conversarPorRegras, responderPorRegras } from "@/lib/assistente/regras";
import type { ContextoEspecie, Mensagem, Resposta } from "@/lib/assistente/tipos";

const COR_NIVEL = { Global: "azul", Nacional: "neutro", "Mato Grosso": "verde" } as const;
const SUGESTOES = [
  "Esta espécie está ameaçada?",
  "Qual é sua categoria no Brasil?",
  "Por que ela está ameaçada?",
  "Existe avaliação específica para Mato Grosso?",
  "Quais são as diferenças entre sua avaliação global e nacional?",
  "Onde existem registros dessa espécie no estado?",
  "Quais são suas características e seu hábitat?",
  "Qual é a classificação taxonômica?",
];
const PERGUNTA_MAXIMA = 500;
const ROTULO_PROVEDOR: Record<string, string> = { gemini: "IA generativa (Google Gemini), verificada com os dados do Bem-te-vi", regras: "Por regras, sem IA generativa" };

type Item =
  | { tipo: "visitante"; texto: string }
  | { tipo: "assistente"; resposta: Resposta; provedor: string; aviso: string | null }
  | { tipo: "erro"; texto: string };

const chave = (id: number) => `bemtevi:assistente:${id}`;
function lerConversa(id: number): Item[] {
  try {
    const salvo = sessionStorage.getItem(chave(id));
    return salvo ? (JSON.parse(salvo) as Item[]) : [];
  } catch {
    return [];
  }
}
function gravarConversa(id: number, itens: Item[]) {
  try {
    sessionStorage.setItem(chave(id), JSON.stringify(itens.slice(-30)));
  } catch {
    // Armazenamento indisponível (janela privada, bloqueio): a conversa vale só enquanto a página estiver aberta.
  }
}
// Texto de uma resposta para o histórico enviado ao servidor.
const textoDaResposta = (r: Resposta) => r.trechos.map((t) => t.texto).join(" ");

export function Assistente({ especieId, contexto }: { especieId: number; contexto: ContextoEspecie }) {
  const id = useId();
  // Conversa da sessão desta espécie. O Assistente só é montado no navegador (depois de o perfil chegar da API), e o
  // perfil o recria a cada espécie (key), então a leitura inicial basta.
  const [itens, setItens] = useState<Item[]>(() => lerConversa(especieId));
  const [pergunta, setPergunta] = useState("");
  const [enviando, setEnviando] = useState(false);
  const fimRef = useRef<HTMLDivElement>(null);

  useEffect(() => gravarConversa(especieId, itens), [itens, especieId]);

  const enviar = async (texto: string) => {
    const limpa = texto.replace(/\s+/g, " ").trim();
    if (limpa.length < 3 || enviando) return;
    const historico: Mensagem[] = itens
      .filter((i) => i.tipo !== "erro")
      .map((i) => (i.tipo === "visitante" ? { papel: "visitante", texto: i.texto } : { papel: "assistente", texto: textoDaResposta((i as Extract<Item, { tipo: "assistente" }>).resposta) }));
    setItens((atual) => [...atual, { tipo: "visitante", texto: limpa }]);
    setPergunta("");
    setEnviando(true);
    let novo: Item;
    try {
      const r = await fetch("/api/assistente", {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ especie: especieId, pergunta: limpa, historico }),
      });
      const corpo = await r.json().catch(() => null);
      if (r.ok && corpo?.dados) novo = { tipo: "assistente", resposta: corpo.dados.resposta, provedor: corpo.dados.provedor, aviso: corpo.dados.aviso };
      else if (r.status === 429 || r.status === 400) novo = { tipo: "erro", texto: corpo?.erro?.mensagem ?? "Não foi possível enviar a pergunta." };
      else throw new Error(`HTTP ${r.status}`);
    } catch {
      // Servidor indisponível: resposta local, por regras, com os dados já carregados no perfil.
      novo = {
        tipo: "assistente",
        resposta: conversarPorRegras(limpa, contexto),
        provedor: "regras",
        aviso: "O Assistente conversacional está indisponível agora. Resposta por regras, montada com os dados já carregados neste perfil.",
      };
    }
    setItens((atual) => [...atual, novo]);
    setEnviando(false);
    requestAnimationFrame(() => fimRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }));
  };

  const submeter = (e: FormEvent) => {
    e.preventDefault();
    void enviar(pergunta);
  };
  const resumo = responderPorRegras("conservacao", contexto);

  return (
    <section id="assistente" aria-labelledby={`${id}-titulo`} className="overflow-hidden rounded-painel border border-azul-200 bg-white shadow-cartao">
      <div className="superficie-escura flex flex-col gap-4 bg-azul-900 p-6 text-white sm:flex-row sm:items-center sm:justify-between sm:p-7">
        <div className="flex items-center gap-4">
          <span aria-hidden="true" className="inline-flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-white/10 ring-1 ring-white/20">
            <Simbolo variante="negativo" className="h-8 w-auto" idRecorte="marca-assistente" />
          </span>
          <div>
            <h2 id={`${id}-titulo`} className="font-display text-2xl font-bold tracking-[-0.02em]">
              Assistente Bem-te-vi
            </h2>
            <p className="mt-0.5 text-sm text-azul-100">
              Pergunte sobre <i>{contexto.nome}</i>: conservação, riscos, registros e características, com base nos dados do Bem-te-vi.
            </p>
          </div>
        </div>
        <Selo tom="escuro" className="w-fit">
          respostas com fontes · sem dados inventados
        </Selo>
      </div>

      <div className="space-y-5 p-5 sm:p-7" aria-live="polite">
        <Balao rotulo="Resumo da situação de conservação" provedor="regras" resposta={resumo} aviso={null} />
        {itens.map((item, i) =>
          item.tipo === "visitante" ? (
            <p key={i} className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-md bg-azul-600 px-4 py-2.5 text-sm font-medium text-white">
              {item.texto}
            </p>
          ) : item.tipo === "erro" ? (
            <p key={i} role="alert" className="rounded-xl border border-laranja-300 bg-laranja-50 px-4 py-3 text-sm text-tinta-800">
              {item.texto}
            </p>
          ) : (
            <Balao key={i} resposta={item.resposta} provedor={item.provedor} aviso={item.aviso} />
          ),
        )}
        {enviando && (
          <p role="status" className="text-sm text-tinta-600">
            Consultando os dados da espécie…
          </p>
        )}
        <div ref={fimRef} />
      </div>

      <div className="border-t border-linha bg-azul-50/60 p-5 sm:p-7">
        <p id={`${id}-sugestoes`} className="font-mono text-[0.68rem] font-medium uppercase tracking-[0.14em] text-azul-700">
          Perguntas sugeridas
        </p>
        <ul aria-labelledby={`${id}-sugestoes`} className="mt-2 flex flex-wrap gap-2">
          {SUGESTOES.map((s) => (
            <li key={s}>
              <button
                type="button"
                disabled={enviando}
                onClick={() => void enviar(s)}
                className="inline-flex min-h-11 items-center rounded-full border border-azul-200 bg-white px-4 text-left text-sm font-medium text-azul-700 transition-colors hover:border-azul-600 disabled:opacity-60"
              >
                {s}
              </button>
            </li>
          ))}
        </ul>
        <form onSubmit={submeter} className="mt-4 flex flex-col gap-2 sm:flex-row" aria-label="Perguntar ao Assistente">
          <label htmlFor={`${id}-pergunta`} className="sr-only">
            Sua pergunta sobre {contexto.nome}
          </label>
          <input
            id={`${id}-pergunta`}
            type="text"
            value={pergunta}
            onChange={(e) => setPergunta(e.target.value)}
            maxLength={PERGUNTA_MAXIMA}
            autoComplete="off"
            placeholder="Escreva sua pergunta"
            className="h-12 w-full min-w-0 rounded-xl border border-linha bg-white px-4 text-base text-tinta-950 placeholder:text-tinta-500 sm:flex-1"
          />
          <button type="submit" disabled={enviando || pergunta.trim().length < 3} className="h-12 rounded-xl bg-azul-600 px-6 text-base font-semibold text-white hover:bg-azul-700 disabled:opacity-60">
            Perguntar
          </button>
        </form>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-tinta-500">
          <p>O Assistente só usa os dados publicados nesta página e diz quando não há informação. Não envie dados pessoais.</p>
          {itens.length > 0 && (
            <button type="button" onClick={() => setItens([])} className="inline-flex min-h-11 items-center font-semibold text-azul-600 underline underline-offset-2">
              Limpar conversa
            </button>
          )}
        </div>
      </div>
    </section>
  );
}

function Balao({ resposta, provedor, aviso, rotulo }: { resposta: Resposta; provedor: string; aviso: string | null; rotulo?: string }) {
  return (
    <article className="rounded-2xl rounded-bl-md border border-linha bg-white p-4 sm:p-5">
      <p className="flex flex-wrap items-center gap-2 font-mono text-[0.68rem] uppercase tracking-[0.12em] text-tinta-500">
        {rotulo && <span className="font-semibold text-azul-700">{rotulo} ·</span>}
        <span>{ROTULO_PROVEDOR[provedor] ?? provedor}</span>
      </p>
      {aviso && <p className="mt-2 rounded-lg bg-laranja-50 px-3 py-2 text-sm text-tinta-800">{aviso}</p>}
      <div className="mt-3 space-y-3">
        {resposta.trechos.map((t, i) => (
          <div key={i} className="flex flex-col gap-1.5 sm:flex-row sm:gap-4">
            <div className="sm:w-28 sm:shrink-0 sm:pt-0.5">{t.nivel && <Selo tom={COR_NIVEL[t.nivel]}>{t.nivel}</Selo>}</div>
            <p className="text-base leading-relaxed text-tinta-800">{t.texto}</p>
          </div>
        ))}
      </div>
      <div className="mt-4 grid gap-4 border-t border-linha pt-4 sm:grid-cols-2">
        <div>
          <p className="font-mono text-[0.68rem] font-medium uppercase tracking-[0.14em] text-tinta-500">Fontes desta resposta</p>
          {resposta.referencias?.length ? (
            <ul className="mt-1 text-sm text-tinta-600">
              {resposta.referencias.map((r) => (
                <li key={r.id}>
                  {r.url ? (
                    <a href={r.url} rel="noopener" target={r.url.startsWith("/") ? undefined : "_blank"} className="inline-flex min-h-11 items-center text-azul-600 underline underline-offset-2">
                      {r.titulo}
                    </a>
                  ) : (
                    <span className="inline-flex min-h-11 items-center">{r.titulo}</span>
                  )}
                </li>
              ))}
            </ul>
          ) : resposta.fontes.length ? (
            <ul className="mt-2 space-y-1 text-sm text-tinta-600">
              {resposta.fontes.map((f) => (
                <li key={f}>{f}</li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-sm text-tinta-600">Nenhuma: não há fonte carregada sobre isso.</p>
          )}
        </div>
        <div>
          <p className="font-mono text-[0.68rem] font-medium uppercase tracking-[0.14em] text-tinta-500">Limites</p>
          <ul className="mt-2 space-y-1 text-sm text-tinta-600">
            {resposta.limites.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
        </div>
      </div>
      {resposta.consultar?.length ? (
        <div className="mt-4 border-t border-linha pt-4">
          <p className="font-mono text-[0.68rem] font-medium uppercase tracking-[0.14em] text-tinta-500">Para complementar fora do Bem-te-vi</p>
          <ul className="mt-1 text-sm text-tinta-600">
            {resposta.consultar.map((c) => (
              <li key={c.url}>
                <a href={c.url} rel="noopener" target="_blank" className="inline-flex min-h-11 items-center text-azul-600 underline underline-offset-2">
                  {c.titulo}
                </a>
              </li>
            ))}
          </ul>
          <p className="text-xs text-tinta-500">Fonte externa identificada pela referência; o Assistente não leu essa página e nada desta resposta vem dela.</p>
        </div>
      ) : null}
    </article>
  );
}
