// Roteiro das etapas de docs/operacao/PLANO_OPERACIONAL.md. NÃO é outro executor: só encadeia as funções revisadas do
// adaptador (simular*, executarPlano) e do backup (exportarBackup, restaurarBackup), com o plano gravado em disco
// entre a simulação e a execução, para a revisão humana acontecer no meio.
//
// Travas preservadas: com driver do Supabase, executarPlano recusa tudo enquanto EXECUCAO_REMOTA_LIBERADA = false;
// a execução exige o SHA-256 do texto revisado; o adaptador replaneja e recusa plano ou banco que mudou.
// Simulação e backup só leem. Nenhuma string de conexão é impressa.
//
//   node --use-system-ca scripts/banco/executar-etapa.mjs backup <pasta>
//   node --use-system-ca scripts/banco/executar-etapa.mjs conferir-backup <pasta>
//   node --use-system-ca scripts/banco/executar-etapa.mjs simular migracao <pasta> [--ate 20261201140000] [--papel bemtevi_dono]
//   node --use-system-ca scripts/banco/executar-etapa.mjs simular reversao <pasta> <alvo> [--papel bemtevi_dono]
//   node --use-system-ca scripts/banco/executar-etapa.mjs simular publicacao <pasta> [--origem <pasta-pglite>] [--lote10 completo|ligados|associados]
//   node --use-system-ca scripts/banco/executar-etapa.mjs reconciliar <pasta> [--origem <pasta-pglite>] [--lote10 …]   (só leitura nos dois lados)
//   node --use-system-ca scripts/banco/executar-etapa.mjs executar migracao|reversao|publicacao <pasta> <sha256> [opções iguais]
//
// <pasta>: pasta da etapa, FORA do repositório (plano.json e revisao.sql; no backup, os arquivos exportados).
// Origem da publicação: uma CÓPIA temporária de dados/banco-local (o banco persistente nunca é aberto: abri-lo
// aplicaria migrações pendentes), apagada no fim; ou --origem.
// Teste local (tests/postgres/executar-etapa.test.mjs): BEMTEVI_TESTE_POSTGRES_LOCAL=<url> usa driverLocal (só
// loopback, recusa servidor do Supabase) no lugar do driverSupabase.
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { postgis } from "@electric-sql/pglite-postgis";
import {
  aprovadosDoPlano, criarConexao, driverLocal, driverSupabase, executarPlano, semSegredos, simularMigracao, simularPublicacao,
  simularReversao,
} from "./adaptador-remoto.mjs";
import { exportarBackup, restaurarBackup } from "./backup.mjs";
import { PASTA_BANCO_LOCAL, RAIZ } from "./local.mjs";
import { reconciliarPublicacao } from "./publicar-dados.mjs";

const sha256 = (t) => createHash("sha256").update(t).digest("hex");
const driver = (funcao) => {
  const local = process.env.BEMTEVI_TESTE_POSTGRES_LOCAL?.trim();
  return local ? driverLocal(funcao, local) : driverSupabase(funcao);
};
const foraDoRepositorio = (pasta) => {
  const p = resolve(pasta);
  if (p.toLowerCase().startsWith(resolve(RAIZ).toLowerCase())) throw new Error("a pasta da etapa deve ficar fora do repositório");
  return p;
};

// Origem da publicação: cópia temporária do banco local, em UTC, apagada no fim.
async function comOrigem(opcoes, fn) {
  const temporaria = opcoes.origem ? null : await mkdtemp(join(tmpdir(), "bemtevi-origem-"));
  const pasta = opcoes.origem ?? join(temporaria, "banco");
  try {
    if (temporaria) await cp(PASTA_BANCO_LOCAL, pasta, { recursive: true });
    const db = await PGlite.create({ dataDir: pasta, extensions: { postgis } });
    try {
      await db.exec("set time zone 'UTC'");
      return await fn(db);
    } finally {
      await db.close();
    }
  } finally {
    if (temporaria) await rm(temporaria, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
}

export async function simular(operacao, pasta, opcoes = {}) {
  pasta = foraDoRepositorio(pasta);
  await mkdir(pasta, { recursive: true });
  const papel = opcoes.papel ? { papel: opcoes.papel } : {};
  const conexao = criarConexao(operacao, driver(operacao), undefined, operacao === "publicacao" ? {} : papel);
  try {
    const plano = operacao === "migracao" ? await simularMigracao(conexao, { ate: opcoes.ate })
      : operacao === "reversao" ? await simularReversao(conexao, opcoes.alvo)
      : await comOrigem(opcoes, (origem) => simularPublicacao(origem, conexao, { recorteLote10: opcoes.lote10 }));
    await writeFile(join(pasta, "plano.json"), JSON.stringify(plano));
    await writeFile(join(pasta, "revisao.sql"), plano.texto);
    return { transacoes: plano.passos?.length ?? 1, token: plano.token };
  } finally {
    await conexao.encerrar();
  }
}

export async function executar(operacao, pasta, tokenRevisado, opcoes = {}) {
  pasta = foraDoRepositorio(pasta);
  const plano = JSON.parse(await readFile(join(pasta, "plano.json"), "utf8"));
  // O texto revisado é o revisao.sql da pasta: precisa ser idêntico ao do plano e ao SHA-256 informado.
  if (sha256(await readFile(join(pasta, "revisao.sql"), "utf8")) !== tokenRevisado) throw new Error("revisao.sql não corresponde ao SHA-256 informado");
  if (plano.operacao !== operacao) throw new Error(`o plano da pasta é de ${plano.operacao}`);
  const papel = opcoes.papel && operacao !== "publicacao" ? { papel: opcoes.papel } : {};
  const conexao = criarConexao(operacao, driver(operacao), aprovadosDoPlano(plano), papel);
  try {
    if (operacao === "publicacao") {
      // O relatório da execução (contagens, MD5, tamanho) fica na pasta da etapa, como evidência para auditoria.
      const relatorio = await comOrigem(opcoes, (origem) => executarPlano(plano, tokenRevisado, conexao, { origem }));
      await writeFile(join(pasta, "relatorio.json"), JSON.stringify({ executado_em: new Date().toISOString(), token: tokenRevisado, relatorio }, null, 2));
      return relatorio;
    }
    return await executarPlano(plano, tokenRevisado, conexao);
  } finally {
    await conexao.encerrar();
  }
}

export async function backup(pasta) {
  pasta = foraDoRepositorio(pasta);
  const conexao = criarConexao("backup", driver("backup"));
  try {
    const leitura = (fn) => conexao.leitura((tx) => fn(async (s, p = []) => (await tx.query(s, p)).rows));
    const m = await exportarBackup(leitura, pasta, { registro: "supabase_migrations.schema_migrations" });
    return { tabelas: m.tabelas.length, linhas: m.tabelas.reduce((s, t) => s + t.linhas, 0), migracoes: m.migracoes.length,
      sha256_manifesto: sha256(await readFile(join(pasta, "manifesto.json"), "utf8")) };
  } finally {
    await conexao.encerrar();
  }
}

// Reconciliação origem × destino (Etapa 4/P2), só leitura: no destino, pela função backup (transação read only, guarda
// de leitura, row_security = off); na origem, a cópia temporária. Resultado em reconciliacao.json na pasta da etapa.
export async function reconciliar(pasta, opcoes = {}) {
  pasta = foraDoRepositorio(pasta);
  await mkdir(pasta, { recursive: true });
  const conexao = criarConexao("backup", driver("backup"));
  try {
    const r = await comOrigem(opcoes, (origem) => reconciliarPublicacao(origem, conexao, { recorteLote10: opcoes.lote10 }));
    await writeFile(join(pasta, "reconciliacao.json"), JSON.stringify({ gerado_em: new Date().toISOString(), ...r }, null, 2));
    return r;
  } finally {
    await conexao.encerrar();
  }
}

// Restauração num PGlite NOVO em pasta temporária (isolado), apagado no fim.
export async function conferirBackup(pasta) {
  pasta = foraDoRepositorio(pasta);
  const temporaria = await mkdtemp(join(tmpdir(), "bemtevi-restauracao-"));
  try {
    const db = await PGlite.create({ dataDir: join(temporaria, "banco"), extensions: { postgis } });
    try {
      return await restaurarBackup(pasta, db);
    } finally {
      await db.close();
    }
  } finally {
    // No Windows o PGlite pode soltar os arquivos com atraso (ENOTEMPTY): novas tentativas, para a limpeza não
    // mascarar o resultado da conferência (achado na Etapa 4).
    await rm(temporaria, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const opcao = (nome) => {
    const i = args.indexOf(nome);
    return i >= 0 ? args.splice(i, 2)[1] : undefined;
  };
  const opcoes = { papel: opcao("--papel"), origem: opcao("--origem"), ate: opcao("--ate"), lote10: opcao("--lote10") };
  const [acao, a, b, c] = args;
  const operacoes = ["migracao", "reversao", "publicacao"];
  try {
    let r;
    if (acao === "backup" && a) r = await backup(a);
    else if (acao === "conferir-backup" && a) r = await conferirBackup(a);
    else if (acao === "reconciliar" && a) r = await reconciliar(a, opcoes);
    else if (acao === "simular" && operacoes.includes(a) && b && (a !== "reversao" || c)) r = await simular(a, b, { ...opcoes, alvo: c });
    else if (acao === "executar" && operacoes.includes(a) && b && /^[0-9a-f]{64}$/.test(c ?? "")) r = await executar(a, b, c, opcoes);
    else {
      console.error("uso: ver o cabeçalho de scripts/banco/executar-etapa.mjs");
      process.exit(2);
    }
    console.log(JSON.stringify(r, null, 2));
  } catch (erro) {
    console.error(semSegredos(erro?.message));
    process.exitCode = 1;
  }
}
