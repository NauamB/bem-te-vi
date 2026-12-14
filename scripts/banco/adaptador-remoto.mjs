// Adaptador para as operações que ESCREVEM no banco (Fase 20.4): migrações, reversões autorizadas e publicação do
// bloco C. Também oferece a leitura de validação. NÃO foi executado contra o Supabase.
//
// Garantias:
//   - uma credencial por função (FUNCOES), lida do ambiente ou do .env.local e nunca impressa; função de escrita
//     recusa o papel do site e a validação recusa usuário administrador;
//   - TLS com verificação completa pela raiz do Supabase (impressão digital conferida) e nome do servidor conferido;
//   - transações explícitas, com `set local time zone 'UTC'` e os limites de LIMITES (lock, instrução, transação e
//     ociosidade) em toda transação; estourar um limite desfaz a transação inteira;
//   - guarda por função: só os comandos previstos passam (arquivos de migração ou reversão com o SHA-256 revisado,
//     registro da migração, inserções nas tabelas do bloco C); qualquer outro comando é recusado antes de ir ao banco;
//   - simulação obrigatória: `simular*` só lê e gera o TEXTO de revisão (todo o SQL, na ordem) e o seu SHA-256;
//     `executarPlano` exige esse SHA-256 e recusa plano que mudou;
//   - trava de código: com driver remoto, nada é executado enquanto EXECUCAO_REMOTA_LIBERADA = false.
// Testes: tests/banco/fase20-adaptador.test.mjs (driver PGlite em memória; nenhum acesso remoto) e
// tests/postgres/adaptador-real.test.mjs (driverLocal, o mesmo núcleo postgres.js, contra PostgreSQL local descartável).
import { createHash, X509Certificate } from "node:crypto";
import { existsSync } from "node:fs";
import { join } from "node:path";
import postgres from "postgres";
import { CERTIFICADO_RAIZ_SUPABASE, SHA256_RAIZ_SUPABASE } from "../../lib/banco/certificado-supabase.ts";
import { listarMigracoes, planejarLotes, RAIZ } from "./local.mjs";
import { ATUALIZACOES, publicarDados, planejarPublicacao, resumoDoPlano, sqlAtualizacao, TABELAS } from "./publicar-dados.mjs";
import { planejarReversao, scriptDeReversao } from "./reverter.mjs";

// Mudar para true exige decisão humana registrada (docs/operacao/CHECKLIST_EXECUCAO_REMOTA.md).
export const EXECUCAO_REMOTA_LIBERADA = false;

// Uma variável por função. No Supabase, hoje, só o dono (postgres) tem os privilégios de escrita: as três funções de
// escrita usam essa credencial, mas cada uma pela sua variável, para nenhuma operação herdar a credencial de outra.
// papel: "dono" (credencial administrativa; nunca o papel do site) ou "site" (nunca administrador).
export const FUNCOES = {
  migracao: { variavel: "SUPABASE_MIGRACAO_URL", escrita: true, papel: "dono" },
  reversao: { variavel: "SUPABASE_REVERSAO_URL", escrita: true, papel: "dono" },
  publicacao: { variavel: "SUPABASE_PUBLICACAO_URL", escrita: true, papel: "dono" },
  // Backup lê protegido (só o dono pode), mas SÓ LÊ: transação read only e guarda de leitura.
  backup: { variavel: "SUPABASE_BACKUP_URL", escrita: false, papel: "dono" },
  validacao: { variavel: "BANCO_LEITURA_URL", escrita: false, papel: "site" },
};
const ADMINISTRADORES = new Set(["postgres", "supabase_admin", "service_role", "authenticator"]);
const PAPEL_DO_SITE = "bemtevi_site";
const REGISTRO = "supabase_migrations.schema_migrations";

// Limites de toda transação, por função (Fase 20.6). Medições e justificativa: docs/operacao/BLOQUEIOS_E_TEMPOS.md.
//   lock_timeout 3s: o site espera no máximo isso atrás de um lock pedido pela operação (o site corta em 8s);
//   statement_timeout 60s: ~6× a maior instrução medida (índice de busca, 9,8s); transaction_timeout 90s: lock + instrução
//   com folga; idle_in_transaction 5s: cliente parado com lock forte é encerrado e a transação desfeita.
//   Publicação (Etapa 4, decisão D2): transaction_timeout 240s. Uma transação só, com ~22,8 MB enviados, 156 idas e
//   voltas e o REFRESH do índice: 9 s locais, 42–87 s estimados no Supabase conforme a rede
//   (docs/infra/ETAPA4_MEDICAO_PUBLICACAO.md). Instrução, lock e ociosidade iguais às demais escritas.
// Estourar qualquer limite desfaz a transação inteira (o grupo 15–17 continua numa só).
const ESCRITA = { lock_timeout: "3s", statement_timeout: "60s", transaction_timeout: "90s", idle_in_transaction_session_timeout: "5s" };
export const LIMITES = {
  migracao: ESCRITA,
  reversao: ESCRITA,
  publicacao: { ...ESCRITA, transaction_timeout: "240s" },
  backup: { lock_timeout: "3s", statement_timeout: "5min", transaction_timeout: "30min", idle_in_transaction_session_timeout: "60s" },
  validacao: { lock_timeout: "3s", statement_timeout: "5min", transaction_timeout: "10min", idle_in_transaction_session_timeout: "60s" },
};
// Comandos de início de toda transação da função. O backup usa row_security = off: sem ignorar RLS, a leitura FALHA
// em vez de devolver tabelas vazias em silêncio (mesmo mecanismo do pg_dump).
export const preambulo = (funcao) => [
  "set local time zone 'UTC'",
  ...Object.entries(LIMITES[funcao]).map(([k, v]) => `set local ${k} = '${v}'`),
  ...(funcao === "backup" ? ["set local row_security = off"] : []),
];

// Mensagens de erro sem string de conexão, senha ou usuário completo.
export const semSegredos = (texto) =>
  String(texto ?? "").replace(/postgres(ql)?:\/\/\S+/gi, "[conexão omitida]").replace(/password=\S+/gi, "password=[omitida]");

const sha256 = (texto) => createHash("sha256").update(texto).digest("hex");

// ---------- Guardas: só os comandos previstos para cada função ----------
const INSERCAO_BLOCO_C = new RegExp(
  `^insert into protegido\\.(${TABELAS.map((t) => t.tabela).join("|")}) overriding system value\\s+select \\* from jsonb_populate_recordset\\(null::protegido\\.\\1, \\$1::jsonb\\)$`,
);
const PROIBIDO_EM_LEITURA = /\b(insert|update|delete|truncate|drop|alter|create|grant|revoke|copy|comment|refresh|vacuum|call|do|set\s+role|set\s+session|reset|lock)\b/i;
// Comentários SQL (-- até o fim da linha) saem antes da análise: o texto deles não é comando.
const normalizar = (sql) => sql.replace(/--[^\n]*/g, "").replace(/\s+/g, " ").trim().replace(/;$/, "");
// Alterações de linhas existentes pela atualização da referência (Etapa 4/P2): só os dois comandos fixos.
const ALTERACAO_BLOCO_C = new Set(Object.keys(ATUALIZACOES).map((t) => normalizar(sqlAtualizacao(t))));

export function guardaDaFuncao(funcao, aprovados = new Set()) {
  const preparo = new Set(preambulo(funcao));
  return (sql) => {
    const s = normalizar(sql);
    if (preparo.has(s)) return; // só os valores exatos de LIMITES: nada de desligar um limite ('0') no meio da transação
    if (funcao === "backup" && s === "set local search_path to pg_catalog") return;
    if (funcao === "validacao" || funcao === "backup") {
      if (!/^(select|with)\b/i.test(s) || PROIBIDO_EM_LEITURA.test(s.replace(/'[^']*'/g, "''"))) throw new Error(`comando não previsto para ${funcao}: ${s.slice(0, 80)}`);
      return;
    }
    if (funcao === "publicacao") {
      if (INSERCAO_BLOCO_C.test(s) || ALTERACAO_BLOCO_C.has(s)) return;
      if (/^select\b/i.test(s) && !PROIBIDO_EM_LEITURA.test(s.replace(/'[^']*'/g, "''").replace(/protegido\.reconstruir_indice_busca\(\)/, ""))) return;
      throw new Error(`comando não previsto para publicação: ${s.slice(0, 80)}`);
    }
    // migracao e reversao: só os arquivos revisados (pelo SHA-256) e o registro da migração.
    if (aprovados.has(sha256(sql))) return;
    if (funcao === "migracao" && s === `insert into ${REGISTRO} (version, name, statements) values ($1, $2, $3)`) return;
    if (funcao === "reversao" && s === `delete from ${REGISTRO} where version = $1`) return;
    if (/^select version from supabase_migrations\.schema_migrations order by version$/.test(s)) return;
    throw new Error(`comando não previsto para ${funcao}: ${s.slice(0, 80)}`);
  };
}

// ---------- Conexão ----------
// driver: { remoto: boolean, begin(modo: "read only" | "read write", fn(tx)), encerrar() }, com tx.unsafe(sql, params).
// papel: papel de execução (só migração e reversão), para a proposta de papéis mínimos (supabase/propostas/
// papeis-minimos.sql): o login entra sem herdar o dono e cada transação faz `set local role <papel>`, para os objetos
// criados ficarem com o dono certo. Sem papel, nada muda (credencial do dono, como hoje).
export function criarConexao(funcao, driver, aprovados, { papel } = {}) {
  if (!FUNCOES[funcao]) throw new Error(`função desconhecida: ${funcao}`);
  if (papel !== undefined && (!["migracao", "reversao"].includes(funcao) || !/^[a-z_][a-z0-9_]*$/.test(papel))) throw new Error("papel de execução só para migração e reversão, com nome simples");
  const guarda = guardaDaFuncao(funcao, aprovados);
  const envolver = (tx) => {
    // Sem parâmetros, o comando vai pelo protocolo simples (arquivos de migração têm várias instruções).
    const query = async (sql, p = []) => {
      guarda(sql);
      return { rows: [...((p.length ? await tx.unsafe(sql, p) : await tx.unsafe(sql)) ?? [])] };
    };
    return { query, exec: (sql) => query(sql) };
  };
  const abrir = (modo) => (fn) =>
    driver.begin(modo, async (tx) => {
      for (const s of preambulo(funcao)) await tx.unsafe(s);
      if (papel) await tx.unsafe(`set local role ${papel}`);
      return fn(envolver(tx));
    });
  const ler = abrir("read only");
  const snapshot = abrir("isolation level repeatable read read only");
  return {
    funcao,
    remoto: driver.remoto,
    // Interface usada por publicar-dados.mjs: query (leitura, transação própria) e transaction (escrita).
    query: (sql, p) => ler((tx) => tx.query(sql, p)),
    // Várias leituras num só snapshot consistente (backup e validação).
    leitura: (fn) => snapshot(fn),
    transaction: (fn) => {
      if (!FUNCOES[funcao].escrita) throw new Error("a função de validação não abre transação de escrita");
      return abrir("read write")(fn);
    },
    encerrar: () => driver.encerrar(),
  };
}

// Endereço da URL conferido como o postgres.js o usará: `?host=` ou `?port=` na URL SUBSTITUEM o servidor do
// authority (achado da Fase 20.5), e vírgulas listam vários servidores. Nada disso é aceito.
function enderecoUnico(url) {
  const endereco = new URL(url);
  if ([...endereco.searchParams].length) throw new Error("a URL de conexão não pode ter parâmetros (?…)");
  if (endereco.hostname.includes(",")) throw new Error("a URL de conexão deve indicar um único servidor");
  return endereco;
}

// json/jsonb com a semântica do PGlite: texto já serializado vai como está; outros valores são serializados. O padrão do
// postgres.js serializa de novo o JSON.stringify(...) da publicação e o banco recebe uma string JSON, não o array
// (achado da Fase 20.5 com o driver real: "cannot call jsonb_populate_recordset on a non-array").
export const TIPO_JSON = { to: 114, from: [114, 3802], serialize: (x) => (typeof x === "string" ? x : JSON.stringify(x)), parse: JSON.parse };

// Núcleo postgres.js comum aos drivers: uma conexão, sem instruções preparadas (pooler), erros sem segredos.
function driverPostgres(url, { funcao, ssl, remoto, conferir = async () => {} }) {
  const sql = postgres(url, {
    ssl, max: 1, prepare: false, idle_timeout: 20, connect_timeout: 20, onnotice: () => {}, types: { json: TIPO_JSON },
    connection: { application_name: `bem-te-vi-${funcao}` },
  });
  let conferido;
  return {
    remoto,
    begin: async (modo, fn) => {
      try {
        await (conferido ??= conferir(sql));
        return await sql.begin(modo, fn);
      } catch (erro) {
        throw new Error(semSegredos(erro?.message));
      }
    },
    encerrar: () => sql.end(),
  };
}

// Driver postgres.js para o Supabase: TLS verificado, credencial da função, papel conferido. Não usado nos testes.
export function driverSupabase(funcao, ambiente = process.env) {
  const local = join(RAIZ, ".env.local");
  if (!ambiente[FUNCOES[funcao].variavel] && ambiente === process.env && existsSync(local)) process.loadEnvFile(local);
  const url = ambiente[FUNCOES[funcao].variavel]?.trim();
  if (!url) throw new Error(`defina ${FUNCOES[funcao].variavel} (função ${funcao}) no .env.local`);
  const endereco = enderecoUnico(url);
  const papel = decodeURIComponent(endereco.username).split(".")[0];
  if (FUNCOES[funcao].papel === "dono" && papel === PAPEL_DO_SITE) throw new Error(`a função ${funcao} não pode usar o papel do site`);
  if (FUNCOES[funcao].papel === "site" && ADMINISTRADORES.has(papel)) throw new Error("a validação deve usar o papel do site, nunca um administrador");
  if (!endereco.hostname.endsWith(".supabase.com")) throw new Error("servidor fora de *.supabase.com");
  if (new X509Certificate(CERTIFICADO_RAIZ_SUPABASE).fingerprint256 !== SHA256_RAIZ_SUPABASE) throw new Error("certificado raiz do Supabase inesperado");
  return driverPostgres(url, {
    funcao, remoto: true,
    ssl: { ca: CERTIFICADO_RAIZ_SUPABASE, rejectUnauthorized: true, servername: endereco.hostname },
  });
}

// Driver postgres.js para um PostgreSQL LOCAL e descartável (testes da Fase 20.5): o mesmo núcleo do driver do
// Supabase, com remoto: false. Só aceita servidor em loopback e, já conectado, recusa servidor cujo endereço não é
// loopback (túnel para outro servidor) ou que tem papéis do Supabase. `ssl`: opções TLS do Node (CA local) ou false.
const LOOPBACK = new Set(["127.0.0.1", "localhost", "[::1]"]);
export function driverLocal(funcao, url, { ssl = false } = {}) {
  if (!FUNCOES[funcao]) throw new Error(`função desconhecida: ${funcao}`);
  const endereco = enderecoUnico(url);
  if (!LOOPBACK.has(endereco.hostname)) throw new Error("o driver local só aceita servidor em 127.0.0.1, localhost ou ::1");
  return driverPostgres(url, {
    funcao, ssl, remoto: false,
    conferir: async (sql) => {
      const [s] = await sql`select coalesce(host(inet_server_addr()), 'socket') as endereco,
        exists (select 1 from pg_roles where rolname in ('supabase_admin', 'authenticator')) as supabase`;
      if (!["127.0.0.1", "::1", "socket"].includes(s.endereco)) throw new Error("o servidor conectado não está em loopback");
      if (s.supabase) throw new Error("o servidor conectado tem papéis do Supabase: o driver local não o aceita");
    },
  });
}

// ---------- Simulação (só leitura) e texto de revisão ----------
const cabecalho = (operacao) => `-- Bem-te-vi: plano de ${operacao}, gerado em ${new Date().toISOString()} (revisar antes de executar)\n`;

// ate (opcional): só os lotes cuja primeira migração vem antes desse prefixo (ex.: "20261201140000" = 9 a 14, para a
// validação intermediária antes do grupo). O corte é por LOTE inteiro: um grupo atômico nunca é dividido.
export async function simularMigracao(conexao, { ate } = {}) {
  const registradas = new Set((await conexao.query(`select version from ${REGISTRO} order by version`)).rows.map((r) => r.version));
  const lotes = planejarLotes(await listarMigracoes(), (m) => registradas.has(m.nome.slice(0, 14)))
    .filter((lote) => !ate || lote[0].nome < ate);
  const passos = lotes.map((lote) => lote.map((m) => ({ nome: m.nome, sha256: m.sha256, sql: m.sql })));
  const texto = cabecalho("migração") + passos.map((lote, i) =>
    `\n-- ===== TRANSAÇÃO ${i + 1} de ${passos.length}: ${lote.map((m) => m.nome).join(" + ")}\n` +
    lote.map((m) => `-- arquivo ${m.nome} (sha256 ${m.sha256})\n${m.sql}\n-- registro: insert into ${REGISTRO} (version, name, statements) values ('${m.nome.slice(0, 14)}', …)\n`).join("\n")).join("");
  return { operacao: "migracao", ...(ate ? { ate } : {}), passos, texto, token: sha256(texto) };
}

export async function simularReversao(conexao, alvo) {
  const registradas = (await conexao.query(`select version from ${REGISTRO} order by version`)).rows.map((r) => r.version);
  const todas = await listarMigracoes();
  const aplicadas = new Set(todas.filter((m) => registradas.includes(m.nome.slice(0, 14))).map((m) => m.nome));
  const lotes = await planejarReversao(aplicadas, alvo);
  const passos = [];
  for (const lote of lotes) passos.push(await Promise.all(lote.map(async (m) => ({ nome: m.nome, sql: await scriptDeReversao(m.nome) }))));
  for (const lote of passos) for (const m of lote) m.sha256 = sha256(m.sql);
  const texto = cabecalho(`reversão até ${alvo}`) + passos.map((lote, i) =>
    `\n-- ===== TRANSAÇÃO ${i + 1} de ${passos.length}: reverter ${lote.map((m) => m.nome).join(" + ")}\n` +
    lote.map((m) => `-- script de ${m.nome} (sha256 ${m.sha256})\n${m.sql}\n-- registro: delete from ${REGISTRO} where version = '${m.nome.slice(0, 14)}'\n`).join("\n")).join("");
  return { operacao: "reversao", alvo, passos, texto, token: sha256(texto) };
}

// opcoes.recorteLote10 entra no texto revisado e no plano: a execução usa o mesmo recorte (decisão humana).
export async function simularPublicacao(origem, destino, opcoes = {}) {
  const plano = await planejarPublicacao(origem, destino, opcoes);
  const resumo = resumoDoPlano(plano);
  const r10 = plano.recorteLote10;
  const texto = cabecalho("publicação do bloco C") + "-- Uma única transação. Cada linha abaixo vira um\n" +
    "--   insert into protegido.<tabela> overriding system value select * from jsonb_populate_recordset(null::protegido.<tabela>, $1::jsonb)\n" +
    "-- (em blocos de 5.000 linhas) com o conteúdo cujo SHA-256 está indicado; as alterações usam os comandos fixos de\n" +
    "-- sqlAtualizacao (só linhas no estado anterior registrado); depois setval das sequências, conferência das marcas\n" +
    "-- nacionais pela regra em vigor, select protegido.reconstruir_indice_busca() e o tamanho do banco contra o limite.\n" +
    `-- Recorte do lote de nomes do CTFB: ${r10 ? `lote ${r10.lote}, ${r10.recorte}${r10.taxons !== null ? ` (${r10.taxons} táxons)` : ""}` : "não se aplica"}\n` +
    `-- Lotes da origem fora do escopo desta ferramenta (não publicados): ${plano.foraDoEscopo.length ? plano.foraDoEscopo.map((l) => `${l.lote} (${l.conector})`).join(", ") : "nenhum"}\n\n` +
    resumo.map((r) => `-- ${r.tabela}: ${r.atualizar !== undefined ? `alterar ${r.atualizar} de ${r.linhas_na_origem} linhas registradas` : `${r.inserir} de ${r.linhas_na_origem} linhas da origem`}; sha256 do conteúdo ${r.sha256_conteudo}`).join("\n") + "\n";
  return { operacao: "publicacao", opcoes: { recorteLote10: opcoes.recorteLote10 }, resumo, texto, token: sha256(texto) };
}

// ---------- Execução: só o plano revisado, pelo SHA-256 do texto de revisão ----------
export async function executarPlano(plano, tokenRevisado, conexao, { origem, opcoes } = {}) {
  if (conexao.remoto && !EXECUCAO_REMOTA_LIBERADA) throw new Error("execução remota bloqueada (EXECUCAO_REMOTA_LIBERADA = false)");
  if (sha256(plano.texto) !== plano.token || plano.token !== tokenRevisado) throw new Error("o SHA-256 informado não corresponde ao plano revisado");
  if (conexao.funcao !== plano.operacao) throw new Error(`a conexão é da função ${conexao.funcao}, o plano é de ${plano.operacao}`);

  if (plano.operacao === "publicacao") {
    return publicarDados(origem, conexao, { ...opcoes, ...plano.opcoes, resumoAprovado: plano.resumo });
  }
  // Migração ou reversão: replaneja e confere que é o mesmo plano revisado (o banco pode ter mudado).
  const atual = plano.operacao === "migracao" ? await simularMigracao(conexao, { ate: plano.ate }) : await simularReversao(conexao, plano.alvo);
  const assinatura = (p) => JSON.stringify(p.passos.map((l) => l.map((m) => [m.nome, m.sha256])));
  if (assinatura(atual) !== assinatura(plano)) throw new Error("o estado do banco mudou desde a revisão: simule e revise de novo");
  const feitos = [];
  for (const lote of plano.passos) {
    await conexao.transaction(async (tx) => {
      for (const m of lote) {
        await tx.exec(m.sql);
        if (plano.operacao === "migracao") {
          const [, version, name] = m.nome.match(/^(\d{14})_(.+)\.sql$/);
          await tx.query(`insert into ${REGISTRO} (version, name, statements) values ($1, $2, $3)`, [version, name, [m.sql]]);
        } else {
          await tx.query(`delete from ${REGISTRO} where version = $1`, [m.nome.slice(0, 14)]);
        }
      }
    });
    feitos.push(lote.map((m) => m.nome));
  }
  return feitos;
}

// Conjunto de SHA-256 aprovados para a guarda de migração ou reversão, a partir do plano revisado.
export const aprovadosDoPlano = (plano) => new Set((plano.passos ?? []).flat().map((m) => m.sha256));

// Linha de comando: SÓ simulação (leitura no banco e arquivo de revisão). A execução remota não tem comando: exige
// liberar EXECUCAO_REMOTA_LIBERADA por decisão registrada e usar executarPlano com o SHA-256 revisado.
//   node --use-system-ca scripts/banco/adaptador-remoto.mjs simular migracao <revisao.sql>
//   node --use-system-ca scripts/banco/adaptador-remoto.mjs simular reversao <revisao.sql> <prefixo-alvo>
if (import.meta.main) {
  const [acao, operacao, saida, alvo] = process.argv.slice(2);
  if (acao !== "simular" || !["migracao", "reversao"].includes(operacao) || !saida) {
    console.error("uso: adaptador-remoto.mjs simular migracao|reversao <revisao.sql> [alvo]  (a execução remota não tem comando)");
    process.exit(2);
  }
  const { writeFile } = await import("node:fs/promises");
  const conexao = criarConexao(operacao, driverSupabase(operacao));
  try {
    const plano = operacao === "migracao" ? await simularMigracao(conexao) : await simularReversao(conexao, alvo);
    await writeFile(saida, plano.texto);
    console.log(`plano de ${operacao}: ${plano.passos.length} transação(ões); revisão em ${saida}; sha256 ${plano.token}`);
  } catch (erro) {
    console.error(semSegredos(erro?.message));
    process.exitCode = 1;
  } finally {
    await conexao.encerrar();
  }
}
