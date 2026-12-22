// Verificação de disponibilidade do site público (somente leitura; sem segredos):
//
//   node scripts/operacao/verificar-disponibilidade.mjs [endereço]     (padrão: https://bem-te-vi-zeta.vercel.app)
//
// Faz o que um visitante faria: abre a página inicial, pesquisa uma espécie real, abre o perfil da primeira
// encontrada e lê os indicadores. A pesquisa usa um termo e um limite que mudam a cada dia, para não ser respondida
// pelo cache da CDN e chegar de fato ao banco (consulta real de leitura). Roda todo dia em
// .github/workflows/disponibilidade.yml; se falhar, o GitHub avisa por e-mail quem configurou a rotina.
//
// Não é garantia de disponibilidade: o plano gratuito do Supabase pausa projetos sem atividade, e esta consulta diária
// reduz esse risco, mas a regra de pausa é do Supabase e pode mudar. O GitHub também desativa rotinas agendadas em
// repositórios sem atividade por 60 dias.
import { appendFile } from "node:fs/promises";

export const ENDERECO_PADRAO = "https://bem-te-vi-zeta.vercel.app";
// Termos reais de espécies da base (nomes populares documentados nas referências).
export const TERMOS = ["jatobá", "pequi", "buriti", "lambari", "onça-pintada", "ipê", "traíra", "capivara", "aroeira", "piranha", "angico", "pacu", "seriema", "babaçu"];

export function termoDoDia(data = new Date()) {
  const dia = Math.floor(data.getTime() / 86_400_000);
  return { termo: TERMOS[dia % TERMOS.length], limite: (dia % 10) + 3 };
}

const segundos = (ms) => `${(ms / 1000).toFixed(1)} s`;

async function pedir(buscar, url, { tentativas = 2, tempo = 60_000 } = {}) {
  let ultima;
  for (let n = 1; n <= tentativas; n++) {
    const inicio = Date.now();
    try {
      const r = await buscar(url, { signal: AbortSignal.timeout(tempo), headers: { "user-agent": "bem-te-vi-disponibilidade/1.0" } });
      const corpo = await r.text();
      return { status: r.status, corpo, cache: r.headers.get("x-vercel-cache"), ms: Date.now() - inicio };
    } catch (e) {
      ultima = e?.name === "TimeoutError" ? "tempo esgotado" : (e?.cause?.code ?? e?.message);
    }
  }
  return { status: 0, corpo: "", cache: null, erro: ultima, ms: 0 };
}

function json(corpo) {
  try {
    return JSON.parse(corpo);
  } catch {
    return null;
  }
}

// Cada verificação devolve { nome, ok, detalhe }. Nada é escrito em lugar nenhum além do relatório da execução.
export async function verificar(base = ENDERECO_PADRAO, { buscar = fetch, data = new Date() } = {}) {
  const resultados = [];
  const anotar = (nome, ok, detalhe) => resultados.push({ nome, ok, detalhe });
  const falhaDoBanco = (r) =>
    r.status >= 500 ? " A API respondeu erro de servidor: o banco pode estar pausado ou fora do ar (conferir o painel do Supabase)." : "";

  const inicio = await pedir(buscar, `${base}/`);
  anotar("Página inicial", inicio.status === 200, inicio.status ? `HTTP ${inicio.status} em ${segundos(inicio.ms)}` : `sem resposta (${inicio.erro})`);

  const { termo, limite } = termoDoDia(data);
  const busca = await pedir(buscar, `${base}/api/v1/especies?q=${encodeURIComponent(termo)}&limite=${limite}`);
  const especies = json(busca.corpo)?.dados?.especies ?? [];
  anotar(
    `Pesquisa "${termo}" (consulta ao banco)`,
    busca.status === 200 && especies.length > 0,
    busca.status
      ? `HTTP ${busca.status}, ${especies.length} espécie(s), cache ${busca.cache ?? "—"}, ${segundos(busca.ms)}.${falhaDoBanco(busca)}`
      : `sem resposta (${busca.erro})`,
  );

  if (especies[0]?.id) {
    const perfil = await pedir(buscar, `${base}/api/v1/especies/${especies[0].id}`);
    const nome = json(perfil.corpo)?.dados?.especie?.nome;
    anotar(`Perfil de ${especies[0].nome}`, perfil.status === 200 && nome === especies[0].nome, perfil.status ? `HTTP ${perfil.status} em ${segundos(perfil.ms)}.${falhaDoBanco(perfil)}` : `sem resposta (${perfil.erro})`);
  }

  const ind = await pedir(buscar, `${base}/api/v1/indicadores`);
  const registros = json(ind.corpo)?.dados?.registros;
  anotar("Indicadores", ind.status === 200 && Number(registros) > 0, ind.status ? `HTTP ${ind.status}, ${registros ?? "?"} registros.${falhaDoBanco(ind)}` : `sem resposta (${ind.erro})`);

  return { ok: resultados.every((r) => r.ok), resultados };
}

if (import.meta.main) {
  const base = (process.argv[2] ?? ENDERECO_PADRAO).replace(/\/$/, "");
  const { ok, resultados } = await verificar(base);
  const linhas = [`Disponibilidade de ${base} em ${new Date().toISOString()}: ${ok ? "OK" : "FALHA"}`, ...resultados.map((r) => `${r.ok ? "ok   " : "FALHA"} ${r.nome}: ${r.detalhe}`)];
  console.log(linhas.join("\n"));
  if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, `## ${linhas[0]}\n\n${resultados.map((r) => `- ${r.ok ? "✅" : "❌"} **${r.nome}**: ${r.detalhe}`).join("\n")}\n`);
  process.exitCode = ok ? 0 : 1;
}
