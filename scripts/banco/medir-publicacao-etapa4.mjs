// Medição LOCAL do volume e do tempo da publicação do bloco C (Etapa 4; docs/infra/ETAPA4_MEDICAO_PUBLICACAO.md), no
// PostgreSQL DESCARTÁVEL (docs/operacao/POSTGRES_DESCARTAVEL.md). Nada aqui acessa o Supabase nem abre o banco local
// persistente: as origens são CÓPIAS de dados/banco-local em pasta temporária, apagadas no fim com os bancos e papéis.
//
//   node --env-file=%LOCALAPPDATA%\bemtevi-pg-teste\ambiente.env scripts/banco/medir-publicacao-etapa4.mjs <saida.json> [--rodadas 3] [--lote10 ligados]
//
// 1. Destino "como o Supabase" depois de R5: migrações 1–8 + lotes 1–5 aprovados (prepararBase de
//    medir-tempos-etapa4.mjs), migrações 9–19 aplicadas; usado como MODELO (create database … template).
// 2. Origem: cópia do banco local (estado completo, como na publicação real).
// 3. Plano (planejarPublicacao, só leitura) uma vez: linhas por tabela e por lote, bytes do JSON de cada bloco de
//    5.000 linhas e tempo de serialização (JSON.stringify, 5 repetições).
// 4. Em cada rodada, num banco novo copiado do modelo: o caminho REAL — simularPublicacao → executarPlano (adaptador,
//    função "publicacao", guarda, preâmbulo com os LIMITES atuais, transação única) — com o driver local instrumentado:
//    cada chamada ao banco registra fase, tipo de operação, tabela, bytes enviados (texto SQL + parâmetros, UTF-8),
//    bytes recebidos (JSON das linhas devolvidas, aproximação do protocolo de texto) e duração; as consultas à origem
//    (PGlite local) feitas com a transação aberta também são medidas.
// 5. Testes de cada rodada: reconciliação completa (origem × destino) e idempotência (nova simulação sem nada a fazer).
// Resultado: só contagens, bytes e tempos (nenhuma linha de dado, nenhuma coordenada), em <saida.json>.
import { cp, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { postgis } from "@electric-sql/pglite-postgis";
import { criarConexao, driverLocal, executarPlano, LIMITES, simularPublicacao } from "./adaptador-remoto.mjs";
import { listarMigracoes, PASTA_BANCO_LOCAL, RAIZ } from "./local.mjs";
import { conectar, PAPEIS, prepararBase, urlLocal } from "./medir-tempos-etapa4.mjs";
import { planejarPublicacao, reconciliarPublicacao } from "./publicar-dados.mjs";
import { reverterRegra } from "./sensibilidade.mjs";
import { reverterAtualizacao } from "../ingestao/flora-funga-atualizacao.mjs";

const URL_CLUSTER = process.env.TESTE_POSTGRES_URL?.trim();
const BLOCO = 5000; // o mesmo LOTE de publicar-dados.mjs
const log = (...a) => console.error(new Date().toISOString().slice(11, 19), ...a);
const agora = () => performance.now();
const bytes = (v) => (v === undefined || v === null ? 0 : Buffer.byteLength(typeof v === "string" ? v : JSON.stringify(v), "utf8"));
const mediana = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

// Classificação da operação pelo texto do comando.
function classificar(sql) {
  const s = sql.replace(/\s+/g, " ").trim().toLowerCase();
  const tabela = s.match(/protegido\.([a-z_]+)/)?.[1] ?? null;
  if (s.startsWith("set local")) return { tipo: "preambulo", tabela: null };
  if (s.startsWith("insert into")) return { tipo: "insercao", tabela };
  if (s.startsWith("update")) return { tipo: "alteracao", tabela };
  if (s.includes("reconstruir_indice_busca")) return { tipo: "refresh_indice", tabela: "indice_busca" };
  if (s.includes("setval(")) return { tipo: "setval", tabela };
  if (s.includes("md5(")) return { tipo: "conferencia_md5", tabela };
  if (s.includes("pg_database_size")) return { tipo: "tamanho", tabela: null };
  if (s.includes("pg_get_serial_sequence") || s.includes("to_regclass") || s.includes("has_table_privilege") || s.includes("current_setting")) return { tipo: "catalogo", tabela };
  if (s.startsWith("select count(*)")) return { tipo: "contagem", tabela };
  if (s.includes("regra_divulgacao") && s.includes("esperadas")) return { tipo: "conferencia_marcas", tabela: "taxon_sensivel" };
  return { tipo: "leitura", tabela };
}

// Driver local instrumentado: mesma interface de driverLocal (begin/encerrar/remoto), registrando cada chamada.
function instrumentar(driver, registro) {
  return {
    ...driver,
    begin: (modo, fn) => {
      const t = { modo, fase: registro.fase, inicio: agora(), chamadas: 0 };
      return driver.begin(modo, (tx) => fn({
        unsafe: async (sql, p) => {
          const c = classificar(sql);
          const t0 = agora();
          const r = p?.length ? await tx.unsafe(sql, p) : await tx.unsafe(sql);
          registro.chamadas.push({
            fase: registro.fase, modo, ...c, inicio: t0, ms: agora() - t0,
            bytes_enviados: bytes(sql) + (p ?? []).reduce((s, x) => s + bytes(x), 0),
            bytes_recebidos: r?.length ? bytes([...r]) : 0, linhas_devolvidas: r?.length ?? 0, linhas_afetadas: r?.count ?? 0,
          });
          t.chamadas++;
          return r;
        },
      })).finally(() => registro.transacoes.push({ ...t, ms: agora() - t.inicio }));
    },
  };
}

// Origem instrumentada: tempo das consultas à cópia local (as feitas com a transação do destino aberta contam no limite).
function origemMedida(db, registro) {
  const query = async (sql, p) => {
    const t0 = agora();
    try {
      return await db.query(sql, p);
    } finally {
      registro.origem.push({ fase: registro.fase, tipo: classificar(sql).tipo, inicio: t0, ms: agora() - t0 });
    }
  };
  return { query, exec: (s) => db.exec(s), transaction: (fn) => db.transaction(fn) };
}

async function aplicar9a19(sql) {
  for (const m of (await listarMigracoes()).filter((x) => x.nome >= "20261118180000")) {
    await sql.begin(async (tx) => {
      await tx.unsafe(m.sql);
      await tx`insert into supabase_migrations.schema_migrations (version, name, statements) values (${m.nome.slice(0, 14)}, ${m.nome.slice(15, -4)}, ${[m.sql]})`;
    });
    await sql.unsafe("reset search_path");
  }
}

// Linhas por tabela e por lote, bytes por bloco e tempo de serialização, a partir do plano (sem dados no resultado).
function volumeDoPlano(plano) {
  const tabelas = plano.map((t) => {
    const blocos = [];
    for (let i = 0; i < t.inserir.length; i += BLOCO) blocos.push(t.inserir.slice(i, i + BLOCO));
    const tempos = [];
    let tamanhos = [];
    for (let k = 0; k < 5; k++) {
      const t0 = agora();
      tamanhos = blocos.map((b) => Buffer.byteLength(JSON.stringify(b), "utf8"));
      tempos.push(agora() - t0);
    }
    const porLote = {};
    for (const l of t.inserir) if (l.lote_id !== undefined) porLote[l.lote_id] = (porLote[l.lote_id] ?? 0) + 1;
    return {
      tabela: t.tabela, linhas_na_origem: t.origem, inserir: t.inserir.length, blocos: blocos.length,
      bytes_json: tamanhos.reduce((s, x) => s + x, 0), maior_bloco_bytes: Math.max(0, ...tamanhos),
      bytes_por_linha: t.inserir.length ? Math.round(tamanhos.reduce((s, x) => s + x, 0) / t.inserir.length) : 0,
      serializacao_ms_mediana: +mediana(tempos).toFixed(1), ...(Object.keys(porLote).length ? { por_lote: porLote } : {}),
    };
  });
  const alteracoes = (plano.atualizacoes ?? []).map((a) => ({ tabela: a.tabela, alvos: a.alvos.length, alterar: a.atualizar.length, bytes_json: Buffer.byteLength(JSON.stringify(a.atualizar), "utf8") }));
  return { tabelas, alteracoes, recorte: plano.recorteLote10, fora_do_escopo: plano.foraDoEscopo };
}

// Agrega as chamadas de uma fase: contagem por tipo, bytes e tempo no banco.
function agregar(chamadas, origem, transacoes, fase) {
  const cs = chamadas.filter((c) => c.fase === fase);
  const porTipo = {};
  for (const c of cs) {
    const p = (porTipo[c.tipo] ??= { chamadas: 0, ms: 0, bytes_enviados: 0, bytes_recebidos: 0, linhas_afetadas: 0 });
    p.chamadas++;
    p.ms += c.ms;
    p.bytes_enviados += c.bytes_enviados;
    p.bytes_recebidos += c.bytes_recebidos;
    p.linhas_afetadas += c.linhas_afetadas;
  }
  for (const p of Object.values(porTipo)) p.ms = Math.round(p.ms);
  const ts = transacoes.filter((t) => t.fase === fase);
  const os = origem.filter((o) => o.fase === fase);
  // Dentro da transação de escrita (o que conta para o transaction_timeout): banco, origem e o restante (cliente).
  const escrita = ts.filter((t) => t.modo === "read write");
  const dentro = (x) => escrita.some((t) => x.inicio >= t.inicio && x.inicio <= t.inicio + t.ms);
  const csTx = cs.filter((c) => c.modo === "read write");
  const osTx = os.filter(dentro);
  const durTx = escrita.reduce((s, t) => s + t.ms, 0);
  const bancoTx = csTx.reduce((s, c) => s + c.ms, 0);
  const origemTx = osTx.reduce((s, o) => s + o.ms, 0);
  const porTipoTx = {};
  for (const c of csTx) {
    const p = (porTipoTx[c.tipo] ??= { chamadas: 0, ms: 0, bytes_enviados: 0, bytes_recebidos: 0, linhas_afetadas: 0 });
    p.chamadas++;
    p.ms += c.ms;
    p.bytes_enviados += c.bytes_enviados;
    p.bytes_recebidos += c.bytes_recebidos;
    p.linhas_afetadas += c.linhas_afetadas;
  }
  for (const p of Object.values(porTipoTx)) p.ms = Math.round(p.ms);
  const transacao = escrita.length ? {
    duracao_ms: Math.round(durTx), chamadas: csTx.length, ms_no_banco: Math.round(bancoTx), consultas_origem: osTx.length, ms_origem: Math.round(origemTx),
    ms_cliente: Math.round(durTx - bancoTx - origemTx), bytes_enviados: csTx.reduce((s, c) => s + c.bytes_enviados, 0),
    bytes_recebidos: csTx.reduce((s, c) => s + c.bytes_recebidos, 0), por_tipo: porTipoTx,
  } : null;
  return {
    transacao_escrita: transacao,
    transacoes: ts.length, transacoes_escrita: ts.filter((t) => t.modo === "read write").length,
    duracao_transacao_escrita_ms: Math.round(ts.filter((t) => t.modo === "read write").reduce((s, t) => s + t.ms, 0)),
    chamadas: cs.length, ms_no_banco: Math.round(cs.reduce((s, c) => s + c.ms, 0)),
    bytes_enviados: cs.reduce((s, c) => s + c.bytes_enviados, 0), bytes_recebidos: cs.reduce((s, c) => s + c.bytes_recebidos, 0),
    consultas_origem: os.length, ms_origem: Math.round(os.reduce((s, o) => s + o.ms, 0)), por_tipo: porTipo,
  };
}

async function principal() {
  const [saidaArg] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
  const iR = process.argv.indexOf("--rodadas");
  const rodadas = iR > 0 ? Number(process.argv[iR + 1]) : 3;
  const i10 = process.argv.indexOf("--lote10");
  const recorte = i10 > 0 ? process.argv[i10 + 1] : "ligados";
  if (!URL_CLUSTER || !saidaArg) throw new Error("uso: node --env-file=<ambiente.env> scripts/banco/medir-publicacao-etapa4.mjs <saida.json> [--rodadas 3] [--lote10 ligados]");
  const saida = resolve(saidaArg);
  if (saida.toLowerCase().startsWith(resolve(RAIZ).toLowerCase())) throw new Error("o arquivo de saída deve ficar fora do repositório");
  const admin = conectar(urlLocal());
  const existentes = (await admin`select rolname from pg_roles where rolname = any(${PAPEIS})`).map((r) => r.rolname);
  if (existentes.length) { await admin.end(); throw new Error(`o cluster já tem ${existentes.join(", ")}: use um servidor descartável limpo`); }
  const [{ ver }] = await admin`select version() as ver`;
  const modelo = `bemtevi_publicacao_${Date.now()}`;
  const criados = [modelo];
  const tmp = await mkdtemp(join(tmpdir(), "bemtevi-medpub-"));
  const R = { iniciado_em: new Date().toISOString(), servidor: ver, recorte_lote10: recorte, limites_publicacao: LIMITES.publicacao, bloco_linhas: BLOCO, rodadas: [] };
  let origemDb = null;
  try {
    const origemBase = join(tmp, "origem-base");
    const origemCompleta = join(tmp, "origem-completa");
    log(">> cópias do banco local");
    await cp(PASTA_BANCO_LOCAL, origemBase, { recursive: true });
    await cp(PASTA_BANCO_LOCAL, origemCompleta, { recursive: true });
    log(">> destino modelo: 1–8 como o Supabase, depois 9–19");
    const base = await PGlite.create({ dataDir: origemBase, extensions: { postgis } });
    await base.exec("set time zone 'UTC'");
    await reverterRegra(base);
    await reverterAtualizacao(base, 12);
    await admin.unsafe(`create database ${modelo}`);
    const sqlModelo = conectar(urlLocal(modelo));
    try {
      await prepararBase(sqlModelo, base);
      await aplicar9a19(sqlModelo);
      await sqlModelo.unsafe("vacuum analyze");
      R.destino_antes = (await sqlModelo`select pg_database_size(current_database())::int8 as bytes,
        (select count(*)::int from supabase_migrations.schema_migrations) as migracoes`)[0];
    } finally {
      await sqlModelo.end();
      await base.close();
    }
    await rm(origemBase, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });

    origemDb = await PGlite.create({ dataDir: origemCompleta, extensions: { postgis } });
    await origemDb.exec("set time zone 'UTC'");

    for (let i = 1; i <= rodadas; i++) {
      const banco = `${modelo}_r${i}`;
      criados.push(banco);
      await admin.unsafe(`create database ${banco} template ${modelo}`);
      const url = urlLocal(banco);
      const registro = { fase: "", chamadas: [], origem: [], transacoes: [] };
      const origem = origemMedida(origemDb, registro);
      const conexao = criarConexao("publicacao", instrumentar(driverLocal("publicacao", url), registro));
      const rodada = { rodada: i };
      try {
        log(`>> rodada ${i}: plano`);
        registro.fase = "plano";
        let t0 = agora();
        const plano = await planejarPublicacao(origem, conexao, { recorteLote10: recorte });
        rodada.plano_ms = Math.round(agora() - t0);
        if (i === 1) R.volume = volumeDoPlano(plano);

        log(`>> rodada ${i}: simulação`);
        registro.fase = "simulacao";
        t0 = agora();
        const simulado = await simularPublicacao(origem, conexao, { recorteLote10: recorte });
        rodada.simulacao_ms = Math.round(agora() - t0);

        log(`>> rodada ${i}: execução`);
        registro.fase = "execucao";
        t0 = agora();
        const relatorio = await executarPlano(simulado, simulado.token, conexao, { origem });
        rodada.execucao_ms = Math.round(agora() - t0);
        rodada.relatorio = relatorio.map((r) => ({ ...r, md5: undefined }));
        for (const f of ["plano", "simulacao", "execucao"]) rodada[f] = agregar(registro.chamadas, registro.origem, registro.transacoes, f);

        // Testes: reconciliação completa e idempotência.
        registro.fase = "testes";
        const leitura = criarConexao("backup", driverLocal("backup", url));
        let rec;
        try {
          rec = await reconciliarPublicacao(origem, leitura, { recorteLote10: recorte });
        } finally {
          await leitura.encerrar();
        }
        const novo = await planejarPublicacao(origem, conexao, { recorteLote10: recorte });
        rodada.testes = {
          reconciliacao_completa: rec.completa, views_iguais: rec.views?.filter((v) => v.igual).length, views: rec.views?.length,
          idempotencia_a_inserir: novo.reduce((s, t) => s + t.inserir.length, 0), idempotencia_a_alterar: novo.atualizacoes.reduce((s, a) => s + a.atualizar.length, 0),
        };
      } catch (e) {
        rodada.erro = String(e.message).slice(0, 1000);
        log(`!! rodada ${i}: ${rodada.erro}`);
      } finally {
        await conexao.encerrar();
      }
      R.rodadas.push(rodada);
      log(`   execução ${rodada.execucao_ms} ms; transação ${rodada.execucao?.transacao_escrita?.duracao_ms} ms; ${JSON.stringify(rodada.testes)}`);
      await admin.unsafe(`drop database if exists ${banco} with (force)`);
      await writeFile(saida, JSON.stringify(R, null, 2));
    }
  } finally {
    await origemDb?.close();
    for (const b of criados.reverse()) await admin.unsafe(`drop database if exists ${b} with (force)`).catch(() => {});
    for (const p of PAPEIS) await admin.unsafe(`drop role if exists ${p}`).catch(() => {});
    await admin.end();
    await rm(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    R.terminado_em = new Date().toISOString();
    await writeFile(saida, JSON.stringify(R, null, 2));
  }
  return R;
}

if (import.meta.main) {
  try {
    const r = await principal();
    console.log(JSON.stringify(r.rodadas.map((x) => ({ rodada: x.rodada, erro: x.erro, execucao_ms: x.execucao_ms, transacao_ms: x.execucao?.transacao_escrita?.duracao_ms, testes: x.testes })), null, 1));
    if (r.rodadas.some((x) => x.erro)) process.exitCode = 1;
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
}
