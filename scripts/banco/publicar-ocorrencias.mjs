// Publicador de ocorrências — Cenário B (Fase 11.5.1): leva de um banco de ORIGEM (o banco local, arquivo completo)
// para um DESTINO (o Supabase) só os registros dos conjuntos de dados APROVADOS de um download do GBIF.
// O banco local continua com tudo: originais, rejeitados, pendentes de revisão.
//
// Comandos (detalhes e sequência operacional em docs/operacao/PUBLICACAO_DE_OCORRENCIAS.md):
//   plano <download>                       o que seria publicado; só lê a origem, não conecta ao Supabase
//   diagnostico                            migrações, sincronia de revisões e tamanho; só leitura no Supabase
//   publicar <download> [--ensaio]         publica (ou ensaia e desfaz) os conjuntos aprovados do download
//   sincronizar [--ensaio]                 leva ao Supabase revisões e mudanças de licença/situação das ocorrências
// publicar e sincronizar (inclusive --ensaio) escrevem no Supabase: ficam BLOQUEADOS por PUBLICACAO_REMOTA_LIBERADA
// e exigem --confirmar <download> ou --confirmar sincronizar.
//
// Garantias de publicarLote():
//   - pré-condições só de leitura: mesmas migrações (nome e SHA-256) na origem e no destino; revisões já
//     sincronizadas; dependências já presentes no destino (municípios, espécies, nomes) IDÊNTICAS às da origem (MD5);
//     espaço: tamanho atual + estimativa abaixo do limite;
//   - lote já publicado: só os conjuntos aprovados depois (publicação complementar); sem novidades, nada é gravado;
//   - uma única transação no destino: qualquer falha desfaz tudo (inclusive interrupção da conexão);
//   - identificadores preservados (COPY grava os ids recebidos); sequências ajustadas no fim (não no ensaio);
//   - após cada tabela, contagem e MD5 do conteúdo, origem × destino, na mesma transação;
//   - no fim, a camada pública do lote no destino tem de ser idêntica à da origem; o tamanho, abaixo do limite;
//   - a proteção (lista de referência e espécies sensíveis) entra na MESMA transação das ocorrências;
//   - ensaio: tudo é executado e conferido, a transação é desfeita e o destino é comparado com o retrato anterior.
import { createHash } from "node:crypto";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

const PUBLICACAO_REMOTA_LIBERADA = false;
export const LIMITE_PADRAO_BYTES = 450e6;
const FATOR_ESTIMATIVA = 1.4; // dados + índices, sobre pg_column_size das linhas

const inteiros = (valores) => {
  const lista = valores.map(Number);
  if (!lista.every(Number.isSafeInteger)) throw new Error("identificador não inteiro na montagem do plano");
  return lista.length ? lista.join(", ") : "null";
};
const textos = (valores) => (valores.length ? valores.map((v) => `'${String(v).replace(/'/g, "''")}'`).join(", ") : "null");

// ---------------------------------------------------------------------------------------------
// Adaptadores
// ---------------------------------------------------------------------------------------------
export function origemPglite(db) {
  return {
    consultar: async (texto, parametros = []) => (await db.query(texto, parametros)).rows,
    // COPY sem linhas não devolve blob no PGlite: vale como conteúdo vazio.
    exportar: async (select) => {
      const { blob } = await db.query(`copy (${select}) to '/dev/blob'`);
      return blob ? Buffer.from(await blob.arrayBuffer()) : Buffer.alloc(0);
    },
    migracoes: async () => (await db.query("select nome, sha256 from bemtevi_local.migracao order by nome")).rows,
  };
}

const transacaoPglite = (tx) => ({
  consultar: async (texto, parametros = []) => (await tx.query(texto, parametros)).rows,
  importar: async (tabela, colunas, dados) => {
    await tx.query(`copy protegido.${tabela} (${colunas}) from '/dev/blob'`, [], { blob: new Blob([dados]) });
  },
  bruto: tx,
});

export function destinoPglite(db) {
  return {
    consultar: async (texto, parametros = []) => (await db.query(texto, parametros)).rows,
    migracoes: async () => (await db.query("select nome, sha256 from bemtevi_local.migracao order by nome")).rows,
    transacao: (fn) => db.transaction((tx) => fn(transacaoPglite(tx))),
  };
}

// Supabase (cliente `postgres`, conexão de conectarRemoto). Histórico no formato da CLI do Supabase.
export function destinoRemoto(sql) {
  return {
    consultar: (texto, parametros = []) => sql.unsafe(texto, parametros),
    migracoes: async () =>
      (await sql`select version, name, statements from supabase_migrations.schema_migrations order by version`).map((m) => ({
        nome: `${m.version}_${m.name}.sql`,
        sha256: createHash("sha256").update(m.statements?.[0] ?? "").digest("hex"),
      })),
    transacao: (fn) =>
      sql.begin((tx) =>
        fn({
          consultar: (texto, parametros = []) => tx.unsafe(texto, parametros),
          importar: async (tabela, colunas, dados) => pipeline(Readable.from([dados]), await tx.unsafe(`copy protegido.${tabela} (${colunas}) from stdin`).writable()),
          bruto: tx,
        }),
      ),
  };
}

// ---------------------------------------------------------------------------------------------
// Plano: o que sai da origem, tabela por tabela, em ordem de dependência
// ---------------------------------------------------------------------------------------------
// modo "novo": nenhuma linha pode existir no destino. "compartilhado": linhas já publicadas por outro lote
// (fonte, conjunto, revisões) têm de ser idênticas; só as que faltam são copiadas. "identico": tudo já tem de estar
// no destino, idêntico, e nada é copiado (lote já publicado, na publicação complementar).
//
// Publicação complementar (conjuntosNovos): o lote já foi publicado e conjuntos dele foram aprovados depois (ex.:
// revisão humana). Só os registros desses conjuntos são copiados; o restante do lote tem de estar idêntico.
export async function planejar(origem, chave, { conjuntosNovos = null } = {}) {
  const [lote] = await origem.consultar(
    "select id, situacao from protegido.lote where fonte_codigo = 'gbif' and versao_fonte = $1", [chave]);
  if (!lote) throw new Error(`download ${chave} não está carregado na origem`);
  if (lote.situacao !== "ok") throw new Error(`lote ${lote.id} com situação ${lote.situacao}`);
  const L = Number(lote.id);
  const loteTaxonomia = (await origem.consultar(
    "select id from protegido.lote where fonte_codigo = 'gbif-taxonomia' and filtros->>'download' = $1", [chave]))[0];
  const LT = loteTaxonomia ? Number(loteTaxonomia.id) : null;
  const aprovados = (await origem.consultar(
    `select distinct r.conjunto_id from protegido.ocorrencia_recebida r
     join protegido.revisao_vigente rv on rv.conjunto_id = r.conjunto_id and rv.decisao = 'aprovado'
     where r.lote_id = $1 order by 1`, [L])).map((r) => Number(r.conjunto_id));
  if (!aprovados.length) throw new Error(`nenhum conjunto aprovado no lote ${L}: nada a publicar`);
  const complementar = conjuntosNovos !== null;
  if (complementar && conjuntosNovos.some((c) => !aprovados.includes(c))) throw new Error("conjunto complementar sem aprovação vigente na origem");
  const alvo = complementar ? conjuntosNovos : aprovados;
  const lotes = inteiros(LT ? [L, LT] : [L]);
  const conj = inteiros(alvo);
  const deOcorrencias = `lote_id = ${L} and conjunto_id in (${conj})`;
  const fontes = (await origem.consultar(`select distinct fonte_codigo from protegido.lote where id in (${lotes})`)).map((f) => f.fonte_codigo);
  const doLote = complementar ? "identico" : "novo";

  const tabelas = [
    { tabela: "fonte", onde: `codigo in (${textos(fontes)})`, ordem: "codigo", modo: "compartilhado" },
    { tabela: "lote", onde: `id in (${lotes})`, ordem: "id", modo: doLote },
    { tabela: "arquivo_original", onde: `lote_id in (${lotes})`, ordem: "id", modo: doLote },
    { tabela: "conjunto_dados", onde: `id in (${conj})`, ordem: "id", modo: "compartilhado" },
    { tabela: "revisao_conjunto", onde: `conjunto_id in (${conj})`, ordem: "id", modo: "compartilhado" },
    ...(LT
      ? ["nome_recebido", "especie", "nome_cientifico"].map((tabela) => ({ tabela, onde: `lote_id = ${LT}`, ordem: "id", modo: doLote }))
      : []),
    { tabela: "ocorrencia_recebida", onde: deOcorrencias, ordem: "id", modo: "novo" },
    { tabela: "lista_referencia", onde: `lote_id = ${L}`, ordem: "id", modo: doLote },
    // Toda a proteção do lote (nível de espécie, conservadora), inclusive de espécies vistas só em conjuntos pendentes.
    { tabela: "taxon_sensivel", onde: `lista_id in (select id from protegido.lista_referencia where lote_id = ${L})`, ordem: "especie_id, lista_id", modo: doLote },
    { tabela: "ocorrencia", onde: deOcorrencias, ordem: "id", modo: "novo" },
    { tabela: "ocorrencia_municipio", onde: `ocorrencia_id in (select id from protegido.ocorrencia where ${deOcorrencias})`, ordem: "ocorrencia_id", modo: "novo" },
  ];

  // Dependências que NÃO são copiadas (já devem estar no destino, idênticas): referências taxonômica e territorial.
  const foraDoLote = LT ? `and lote_id <> ${LT}` : "";
  const nomes = (await origem.consultar(
    `select distinct nome_cientifico_id as id from protegido.ocorrencia where ${deOcorrencias} and nome_cientifico_id is not null
     and nome_cientifico_id in (select id from protegido.nome_cientifico where true ${foraDoLote})`)).map((r) => r.id);
  const especies = (await origem.consultar(
    `select distinct especie_id as id from (
       select especie_id from protegido.nome_cientifico where id in (${inteiros(nomes)})
       union select especie_id from protegido.taxon_sensivel where lista_id in (select id from protegido.lista_referencia where lote_id = ${L})
     ) x where especie_id is not null and especie_id in (select id from protegido.especie where true ${foraDoLote})`)).map((r) => r.id);
  const municipios = (await origem.consultar(
    `select distinct municipio_codigo as codigo from protegido.ocorrencia_municipio
     where ocorrencia_id in (select id from protegido.ocorrencia where ${deOcorrencias})`)).map((r) => r.codigo);
  const dependencias = [
    { tabela: "nome_cientifico", onde: `id in (${inteiros(nomes)})`, ordem: "id", linhas: nomes.length },
    { tabela: "especie", onde: `id in (${inteiros(especies)})`, ordem: "id", linhas: especies.length },
    { tabela: "municipio", onde: `codigo_ibge in (${textos(municipios)})`, ordem: "codigo_ibge", linhas: municipios.length },
  ];
  return { chave, lote: L, loteTaxonomia: LT, conjuntosAprovados: aprovados, conjuntosAlvo: alvo, complementar, tabelas, dependencias };
}

const sqlMd5 = (t) =>
  `select count(*)::int as linhas, md5(coalesce(string_agg(t::text, E'\\n' order by ${t.ordem.split(",").map((c) => `t.${c.trim()}`).join(", ")}), '')) as md5
   from (select * from protegido.${t.tabela} where ${t.onde}) t`;
const sqlBytes = (t) => `select coalesce(sum(pg_column_size(t.*)), 0)::bigint as bytes from (select * from protegido.${t.tabela} where ${t.onde}) t`;
const sqlTamanho = "select pg_database_size(current_database())::bigint as bytes";
const SQL_PUBLICO = (L) =>
  `select count(*)::int as linhas, md5(coalesce(string_agg(t::text, E'\\n' order by t.id), '')) as md5
   from (select id, especie_id, protecao, municipio_codigo, celula, licenca_efetiva, url_origem, data_evento, conjunto_id from publico.ocorrencia where lote_id = ${L}) t`;

async function colunas(consultar, tabela) {
  return (await consultar(
    "select column_name from information_schema.columns where table_schema = 'protegido' and table_name = $1 order by ordinal_position", [tabela]))
    .map((c) => `"${c.column_name}"`).join(", ");
}

// Só leitura na origem: linhas, MD5 e bytes por tabela do plano.
export async function medirPlano(origem, plano) {
  await origem.consultar("set timezone = 'UTC'");
  const medidas = {};
  for (const t of plano.tabelas) medidas[t.tabela] = { ...(await origem.consultar(sqlMd5(t)))[0], bytes: Number((await origem.consultar(sqlBytes(t)))[0].bytes) };
  return medidas;
}

// ---------------------------------------------------------------------------------------------
// Ensaio e retrato do destino
// ---------------------------------------------------------------------------------------------
// Ensaio: tudo é executado e conferido dentro da transação, que é desfeita no fim (erro proposital). Depois, o
// retrato do destino (contagens, campos mutáveis das ocorrências e sequências) tem de ser igual ao de antes.
class EnsaioDesfeito extends Error {
  constructor(resultado) {
    super("ensaio: transação desfeita de propósito");
    this.resultado = resultado;
  }
}

const TABELAS_RETRATO = ["fonte", "lote", "arquivo_original", "conjunto_dados", "revisao_conjunto", "nome_recebido", "especie", "nome_cientifico",
  "ocorrencia_recebida", "lista_referencia", "taxon_sensivel", "ocorrencia", "ocorrencia_municipio"];

export async function retratoDestino(destino) {
  const contagens = {};
  for (const t of TABELAS_RETRATO) contagens[t] = Number((await destino.consultar(`select count(*)::int as n from protegido.${t}`))[0].n);
  const [{ md5 }] = await destino.consultar(
    `select md5(coalesce(string_agg(id::text || '|' || licenca_efetiva || '|' || removido_na_fonte || '|' || generalizada_na_fonte, ',' order by id), '')) as md5
     from protegido.ocorrencia`);
  // pg_sequences.last_value é NULL tanto para sequência nunca chamada quanto para quem não tem SELECT ou USAGE nela.
  // Sem a permissão, o retrato compararia NULL com NULL e não veria mudança alguma: falha explícita, nunca zero.
  const linhas = await destino.consultar(
    `select sequencename as nome, last_value::text as valor,
            has_sequence_privilege(format('%I.%I', schemaname, sequencename), 'SELECT, USAGE') as legivel
     from pg_sequences where schemaname = 'protegido' order by 1`);
  if (!linhas.length) throw new Error("retrato do destino: nenhuma sequência encontrada em protegido; a comparação ficaria vazia");
  const ilegiveis = linhas.filter((s) => !s.legivel).map((s) => s.nome);
  if (ilegiveis.length) {
    throw new Error(`retrato do destino: sem permissão SELECT ou USAGE para ler as sequências ${ilegiveis.join(", ")}; o ensaio não pode conferi-las`);
  }
  const sequencias = linhas.map((s) => `${s.nome}=${s.valor ?? "nunca_chamada"}`).join(",");
  return JSON.stringify({ contagens, ocorrencias: md5, sequencias });
}

// Executa fn numa transação do destino; no ensaio, desfaz no fim e confirma que nada ficou gravado.
async function executarTransacao(destino, ensaio, fn) {
  const antes = ensaio ? await retratoDestino(destino) : null;
  try {
    const resultado = await destino.transacao(async (tx) => {
      const r = await fn(tx);
      if (ensaio) throw new EnsaioDesfeito(r);
      return r;
    });
    return { ...resultado, ensaio: false };
  } catch (erro) {
    if (!(erro instanceof EnsaioDesfeito)) throw erro;
    const depois = await retratoDestino(destino);
    if (depois !== antes) throw new Error("ensaio: o destino mudou depois do rollback; investigue antes de qualquer publicação");
    return { ...erro.resultado, ensaio: true, destino_inalterado: true };
  }
}

// Sequências não voltam com rollback no PostgreSQL: o ajuste é o último passo e o ensaio não o executa.
async function ajustarSequencias(tx, tabelas) {
  for (const t of tabelas) {
    if ((await colunas(tx.consultar, t)).startsWith('"id"')) {
      await tx.consultar(`select setval(pg_get_serial_sequence('protegido.${t}', 'id'), greatest((select max(id) from protegido.${t}), 1))`);
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Sincronia de revisões (pré-condição da publicação e base da sincronização)
// ---------------------------------------------------------------------------------------------
// Compara, para os conjuntos que JÁ estão no destino: dados do conjunto, histórico de revisões (somente inserção) e
// os campos das ocorrências publicadas que decidem a exibição (licença efetiva, removido e generalizado na fonte).
const ids = (linhas, campo = "id") => linhas.map((r) => Number(r[campo]));
const CAMPOS_OCORRENCIA = ["licenca_efetiva", "removido_na_fonte", "generalizada_na_fonte"];

export async function diagnosticarRevisoes(origem, destino) {
  await origem.consultar("set timezone = 'UTC'");
  await destino.consultar("set timezone = 'UTC'");
  const conjuntos = ids(await destino.consultar("select id from protegido.conjunto_dados order by id"));
  const naOrigem = new Set(ids(await origem.consultar("select id from protegido.conjunto_dados where id = any($1::bigint[])", [conjuntos])));
  const conjuntosAusentes = conjuntos.filter((c) => !naOrigem.has(c));
  const parteConjuntos = { tabela: "conjunto_dados", onde: `id in (${inteiros(conjuntos)})`, ordem: "id" };
  const [ca, cb] = [(await origem.consultar(sqlMd5(parteConjuntos)))[0], (await destino.consultar(sqlMd5(parteConjuntos)))[0]];

  const revDestino = ids(await destino.consultar("select id from protegido.revisao_conjunto where conjunto_id = any($1::bigint[]) order by id", [conjuntos]));
  const revOrigem = ids(await origem.consultar("select id from protegido.revisao_conjunto where conjunto_id = any($1::bigint[]) order by id", [conjuntos]));
  const setDestino = new Set(revDestino);
  const setOrigem = new Set(revOrigem);
  const revisoesFaltantes = revOrigem.filter((r) => !setDestino.has(r));
  const revisoesExtras = revDestino.filter((r) => !setOrigem.has(r));
  const parteRevisoes = { tabela: "revisao_conjunto", onde: `id in (${inteiros(revDestino)})`, ordem: "id" };
  const [ra, rb] = [(await origem.consultar(sqlMd5(parteRevisoes)))[0], (await destino.consultar(sqlMd5(parteRevisoes)))[0]];

  const chave = (o) => CAMPOS_OCORRENCIA.map((c) => String(o[c])).join("|");
  const ocDestino = await destino.consultar(`select id, ${CAMPOS_OCORRENCIA.join(", ")} from protegido.ocorrencia order by id`);
  const ocOrigem = new Map((await origem.consultar(`select id, ${CAMPOS_OCORRENCIA.join(", ")} from protegido.ocorrencia where id = any($1::bigint[])`, [ids(ocDestino)]))
    .map((o) => [Number(o.id), o]));
  const ocorrenciasAusentes = [];
  const ocorrenciasAlteradas = [];
  for (const o of ocDestino) {
    const a = ocOrigem.get(Number(o.id));
    if (!a) ocorrenciasAusentes.push(Number(o.id));
    else if (chave(a) !== chave(o)) ocorrenciasAlteradas.push({ id: Number(o.id), de: Object.fromEntries(CAMPOS_OCORRENCIA.map((c) => [c, o[c]])), para: Object.fromEntries(CAMPOS_OCORRENCIA.map((c) => [c, a[c]])) });
  }
  const inconsistencias = [
    ...(conjuntosAusentes.length ? [`${conjuntosAusentes.length} conjunto(s) do destino não existem na origem`] : []),
    ...(conjuntosAusentes.length === 0 && (ca.linhas !== cb.linhas || ca.md5 !== cb.md5) ? ["dados de conjuntos diferem entre origem e destino"] : []),
    ...(revisoesExtras.length ? [`${revisoesExtras.length} revisão(ões) do destino não existem na origem`] : []),
    ...(revisoesExtras.length === 0 && (ra.linhas !== rb.linhas || ra.md5 !== rb.md5) ? ["revisões já publicadas diferem da origem"] : []),
    ...(ocorrenciasAusentes.length ? [`${ocorrenciasAusentes.length} ocorrência(s) do destino não existem na origem`] : []),
  ];
  return {
    conjuntos,
    revisoesFaltantes,
    ocorrenciasAlteradas,
    inconsistencias,
    sincronizado: inconsistencias.length === 0 && revisoesFaltantes.length === 0 && ocorrenciasAlteradas.length === 0,
  };
}

const resumoRevisoes = (d) =>
  [
    ...d.inconsistencias,
    ...(d.revisoesFaltantes.length ? [`${d.revisoesFaltantes.length} revisão(ões) da origem ainda não sincronizada(s)`] : []),
    ...(d.ocorrenciasAlteradas.length ? [`${d.ocorrenciasAlteradas.length} ocorrência(s) publicada(s) com licença ou situação alterada na origem`] : []),
  ].join("; ");

// ---------------------------------------------------------------------------------------------
// Publicação
// ---------------------------------------------------------------------------------------------
export async function publicarLote(origem, destino, chave, { limiteBytes = LIMITE_PADRAO_BYTES, fatorEstimativa = FATOR_ESTIMATIVA, ensaio = false, aoCopiar = async () => {}, aoProgredir = () => {} } = {}) {
  // 1. Pré-condições, só leitura.
  const [mo, md] = [await origem.migracoes(), await destino.migracoes()];
  const assinatura = (ms) => ms.map((m) => `${m.nome}:${m.sha256}`).join("\n");
  if (assinatura(mo) !== assinatura(md)) throw new Error("migrações diferentes entre origem e destino: aplique as mesmas migrações antes de publicar");
  const sincronia = await diagnosticarRevisoes(origem, destino);
  if (!sincronia.sincronizado) throw new Error(`revisões fora de sincronia (${resumoRevisoes(sincronia)}): rode a sincronização antes de publicar; nada foi gravado`);

  await destino.consultar("set timezone = 'UTC'");
  const geral = await planejar(origem, chave);
  const jaPublicado = await destino.consultar(`select id, versao_fonte from protegido.lote where id = ${geral.lote} or (fonte_codigo = 'gbif' and versao_fonte = $1)`, [chave]);
  if (jaPublicado.some((l) => Number(l.id) !== geral.lote || l.versao_fonte !== chave)) {
    throw new Error(`o lote ${geral.lote} do destino não corresponde ao download ${chave}: identificadores em conflito; nada foi gravado`);
  }
  let plano = geral;
  if (jaPublicado.length) {
    // Lote já publicado: só os conjuntos aprovados na origem que ainda não têm registros deste lote no destino.
    const noDestino = new Set(ids(await destino.consultar("select distinct conjunto_id from protegido.ocorrencia_recebida where lote_id = $1", [geral.lote]), "conjunto_id"));
    const novos = geral.conjuntosAprovados.filter((c) => !noDestino.has(c));
    if (!novos.length) return { download: chave, lote: geral.lote, nada_a_publicar: true, motivo: "lote já publicado e sem conjuntos aprovados novos" };
    plano = await planejar(origem, chave, { conjuntosNovos: novos });
  }
  const medidas = await medirPlano(origem, plano);
  for (const d of plano.dependencias) {
    const [a, b] = [(await origem.consultar(sqlMd5(d)))[0], (await destino.consultar(sqlMd5(d)))[0]];
    if (a.linhas !== d.linhas || b.linhas !== a.linhas || b.md5 !== a.md5) {
      throw new Error(`dependência protegido.${d.tabela} difere no destino (linhas ${b.linhas}/${a.linhas}): publique as referências idênticas antes`);
    }
  }
  for (const t of plano.tabelas.filter((x) => x.modo === "novo")) {
    const [{ linhas }] = await destino.consultar(`select count(*)::int as linhas from protegido.${t.tabela} where ${t.onde}`);
    if (linhas) throw new Error(`protegido.${t.tabela} já tem ${linhas} linha(s) deste lote no destino: nada foi gravado`);
  }
  const estimativa = plano.tabelas.filter((t) => t.modo !== "identico").reduce((s, t) => s + medidas[t.tabela].bytes, 0) * fatorEstimativa;
  const tamanhoAntes = Number((await destino.consultar(sqlTamanho))[0].bytes);
  if (tamanhoAntes + estimativa > limiteBytes) {
    throw new Error(`espaço insuficiente: ${(tamanhoAntes / 1e6).toFixed(1)} MB + ~${(estimativa / 1e6).toFixed(1)} MB passaria do limite de ${(limiteBytes / 1e6).toFixed(0)} MB`);
  }
  const [publicoOrigem] = await origem.consultar(SQL_PUBLICO(plano.lote));

  // 2. Uma transação no destino (desfeita no fim, se for ensaio).
  const tabelas = await executarTransacao(destino, ensaio, async (tx) => {
    await tx.consultar("set local timezone = 'UTC'");
    await tx.consultar("set local statement_timeout = '20min'");
    const resultado = {};
    for (const t of plano.tabelas) {
      const cols = await colunas(origem.consultar, t.tabela);
      if (cols !== (await colunas(tx.consultar, t.tabela))) throw new Error(`colunas de protegido.${t.tabela} diferem entre origem e destino`);
      let onde = t.onde;
      if (t.modo === "compartilhado") {
        // Linhas já publicadas: têm de ser idênticas às da origem; só as ausentes serão copiadas.
        const chaveCol = t.ordem;
        const existentes = (await tx.consultar(`select ${chaveCol} as k from protegido.${t.tabela} where ${t.onde}`)).map((r) => r.k);
        if (existentes.length) {
          const lista = t.tabela === "fonte" ? textos(existentes) : inteiros(existentes);
          const parte = { ...t, onde: `${t.onde} and ${chaveCol} in (${lista})` };
          const [a, b] = [(await origem.consultar(sqlMd5(parte)))[0], (await tx.consultar(sqlMd5(parte)))[0]];
          if (a.linhas !== b.linhas || a.md5 !== b.md5) throw new Error(`protegido.${t.tabela}: linhas já publicadas diferem da origem; publicação desfeita`);
          onde = `${t.onde} and ${chaveCol} not in (${lista})`;
        }
      }
      const dados = t.modo === "identico" ? Buffer.alloc(0) : await origem.exportar(`select ${cols} from protegido.${t.tabela} where ${onde} order by ${t.ordem}`);
      if (dados.byteLength) await tx.importar(t.tabela, cols, dados);
      await aoCopiar(t.tabela, tx);
      const [b] = await tx.consultar(sqlMd5(t));
      const a = medidas[t.tabela];
      if (a.linhas !== b.linhas || a.md5 !== b.md5) throw new Error(`protegido.${t.tabela}: destino difere da origem (linhas ${b.linhas}/${a.linhas}, MD5 ${a.md5 === b.md5 ? "igual" : "diferente"}); publicação desfeita`);
      resultado[t.tabela] = { linhas: b.linhas, md5: b.md5, copiadas_agora: dados.byteLength ? dados.toString("utf8").split("\n").filter(Boolean).length : 0 };
      aoProgredir(t.tabela, resultado[t.tabela]);
    }
    // Conferências finais, ainda dentro da transação.
    const vigentes = await tx.consultar(`select conjunto_id, decisao from protegido.revisao_vigente where conjunto_id in (${inteiros(plano.conjuntosAprovados)})`);
    if (vigentes.length !== plano.conjuntosAprovados.length || vigentes.some((v) => v.decisao !== "aprovado")) {
      throw new Error("revisão vigente no destino não é 'aprovado' para todos os conjuntos publicados; publicação desfeita");
    }
    const [publicoDestino] = await tx.consultar(SQL_PUBLICO(plano.lote));
    if (publicoDestino.linhas !== publicoOrigem.linhas || publicoDestino.md5 !== publicoOrigem.md5) {
      throw new Error(`camada pública do lote difere da origem (${publicoDestino.linhas}/${publicoOrigem.linhas}); publicação desfeita`);
    }
    const tamanhoDepois = Number((await tx.consultar(sqlTamanho))[0].bytes);
    if (tamanhoDepois > limiteBytes) throw new Error(`limite de ${(limiteBytes / 1e6).toFixed(0)} MB ultrapassado (${(tamanhoDepois / 1e6).toFixed(1)} MB); publicação desfeita`);
    if (!ensaio) await ajustarSequencias(tx, plano.tabelas.filter((t) => t.modo !== "identico").map((t) => t.tabela));
    return { ...resultado, _publico: { linhas: publicoDestino.linhas, md5: publicoDestino.md5 }, _tamanho_depois: tamanhoDepois };
  });
  const { _publico, _tamanho_depois, ensaio: foiEnsaio, destino_inalterado, ...porTabela } = tabelas;
  return {
    download: chave, lote: plano.lote, lote_taxonomia: plano.loteTaxonomia, complementar: plano.complementar, conjuntos_aprovados: plano.conjuntosAprovados,
    conjuntos_publicados_agora: plano.conjuntosAlvo, tabelas: porTabela, camada_publica: _publico, tamanho_antes: tamanhoAntes,
    tamanho_depois: _tamanho_depois, estimativa_bytes: Math.round(estimativa), ensaio: foiEnsaio, ...(foiEnsaio ? { destino_inalterado } : {}),
  };
}

// ---------------------------------------------------------------------------------------------
// Sincronização de revisões
// ---------------------------------------------------------------------------------------------
// Leva ao destino o que mudou na origem para os conjuntos JÁ publicados:
//   - revisões novas (aprovação, suspensão automática, rejeição, aprovação humana com outra licença) — o histórico é
//     somente inserção, então sincronizar é copiar as revisões que faltam, com os mesmos ids; a camada pública usa a
//     revisão vigente, e conjuntos suspensos ou rejeitados deixam de aparecer;
//   - campos das ocorrências publicadas que decidem a exibição: licença efetiva, removido na fonte (revogação do
//     registro) e generalizado na fonte (proteção).
// Transacional (tudo ou nada), idempotente (sem diferenças, não grava) e auditável: devolve o antes e o depois de
// cada conjunto alterado; as revisões copiadas trazem revisor, data e justificativa. Qualquer divergência que não
// seja "a origem avançou" (revisão do destino ausente na origem, conjunto ou ocorrência só no destino, revisão já
// publicada alterada) interrompe sem gravar.
export async function sincronizarRevisoes(origem, destino, { ensaio = false, aoAplicar = async () => {} } = {}) {
  const [mo, md] = [await origem.migracoes(), await destino.migracoes()];
  const assinatura = (ms) => ms.map((m) => `${m.nome}:${m.sha256}`).join("\n");
  if (assinatura(mo) !== assinatura(md)) throw new Error("migrações diferentes entre origem e destino: aplique as mesmas migrações antes de sincronizar");
  const d = await diagnosticarRevisoes(origem, destino);
  if (d.inconsistencias.length) throw new Error(`destino inconsistente com a origem (${d.inconsistencias.join("; ")}): nada foi gravado`);

  const vigentes = async (consultar) =>
    new Map((await consultar(`select conjunto_id, decisao, tipo, licenca_confirmada from protegido.revisao_vigente where conjunto_id = any($1::bigint[])`, [d.conjuntos]))
      .map((v) => [Number(v.conjunto_id), { decisao: v.decisao, tipo: v.tipo, licenca: v.licenca_confirmada }]));
  const publicosPorConjunto = async (consultar) =>
    new Map((await consultar(`select conjunto_id, count(*)::int as n from publico.ocorrencia where conjunto_id = any($1::bigint[]) group by 1`, [d.conjuntos]))
      .map((p) => [Number(p.conjunto_id), Number(p.n)]));
  const chaves = new Map((await destino.consultar("select id, chave_externa from protegido.conjunto_dados")).map((c) => [Number(c.id), c.chave_externa]));
  // Conjuntos aprovados na origem com registros de lotes já publicados, mas ainda sem registros no destino.
  const lotesPublicados = ids(await destino.consultar("select id from protegido.lote where fonte_codigo = 'gbif'"));
  const comRegistros = new Set(ids(await destino.consultar("select distinct conjunto_id from protegido.ocorrencia_recebida"), "conjunto_id"));
  const aguardando = (await origem.consultar(
    `select distinct l.versao_fonte as download, r.conjunto_id from protegido.ocorrencia_recebida r
     join protegido.lote l on l.id = r.lote_id join protegido.revisao_vigente rv on rv.conjunto_id = r.conjunto_id and rv.decisao = 'aprovado'
     where r.lote_id = any($1::bigint[])`, [lotesPublicados])).filter((r) => !comRegistros.has(Number(r.conjunto_id)));
  const pendentesDePublicacao = [...new Set(aguardando.map((r) => r.download))].map((download) => ({
    download, conjuntos: aguardando.filter((r) => r.download === download).length,
  }));

  if (d.sincronizado) {
    return { sincronizado: true, mudancas: 0, revisoes_copiadas: 0, ocorrencias_atualizadas: 0, conjuntos_alterados: [], pendentes_de_publicacao: pendentesDePublicacao, ensaio };
  }

  const antes = { vigentes: await vigentes(destino.consultar), publicos: await publicosPorConjunto(destino.consultar) };
  const resultado = await executarTransacao(destino, ensaio, async (tx) => {
    await tx.consultar("set local timezone = 'UTC'");
    const cols = await colunas(origem.consultar, "revisao_conjunto");
    if (cols !== (await colunas(tx.consultar, "revisao_conjunto"))) throw new Error("colunas de protegido.revisao_conjunto diferem entre origem e destino");
    if (d.revisoesFaltantes.length) {
      await tx.importar("revisao_conjunto", cols, await origem.exportar(`select ${cols} from protegido.revisao_conjunto where id in (${inteiros(d.revisoesFaltantes)}) order by id`));
    }
    if (d.ocorrenciasAlteradas.length) {
      const v = d.ocorrenciasAlteradas.map((o) => o.para);
      await tx.consultar(
        `update protegido.ocorrencia o set licenca_efetiva = v.licenca, removido_na_fonte = v.removido, generalizada_na_fonte = v.generalizada
         from unnest($1::bigint[], $2::text[], $3::boolean[], $4::boolean[]) as v(id, licenca, removido, generalizada) where o.id = v.id`,
        [d.ocorrenciasAlteradas.map((o) => o.id), v.map((x) => x.licenca_efetiva), v.map((x) => x.removido_na_fonte), v.map((x) => x.generalizada_na_fonte)],
      );
    }
    await aoAplicar(tx);
    // Conferências: o destino tem de ficar sincronizado com a origem, dentro da mesma transação.
    const depoisDiag = await diagnosticarRevisoes(origem, { consultar: tx.consultar });
    if (!depoisDiag.sincronizado) throw new Error(`sincronização incompleta (${resumoRevisoes(depoisDiag)}); nada foi gravado`);
    const [vo, vd] = [await vigentes(origem.consultar), await vigentes(tx.consultar)];
    for (const c of d.conjuntos) {
      if (JSON.stringify(vo.get(c)) !== JSON.stringify(vd.get(c))) throw new Error(`revisão vigente do conjunto ${c} difere da origem após a sincronização; nada foi gravado`);
    }
    const publicosDepois = await publicosPorConjunto(tx.consultar);
    for (const c of d.conjuntos) {
      if (vd.get(c)?.decisao !== "aprovado" && (publicosDepois.get(c) ?? 0) > 0) throw new Error(`conjunto ${c} não aprovado continua com registros públicos; nada foi gravado`);
    }
    if (!ensaio) await ajustarSequencias(tx, ["revisao_conjunto"]);
    const alterados = d.conjuntos
      .filter((c) => JSON.stringify(antes.vigentes.get(c)) !== JSON.stringify(vd.get(c)) || (antes.publicos.get(c) ?? 0) !== (publicosDepois.get(c) ?? 0))
      .map((c) => ({
        conjunto_id: c, chave: chaves.get(c),
        antes: { ...antes.vigentes.get(c), registros_publicos: antes.publicos.get(c) ?? 0 },
        depois: { ...vd.get(c), registros_publicos: publicosDepois.get(c) ?? 0 },
      }));
    return { alterados };
  });
  const porCampo = Object.fromEntries(CAMPOS_OCORRENCIA.map((c) => [c, d.ocorrenciasAlteradas.filter((o) => String(o.de[c]) !== String(o.para[c])).length]));
  return {
    sincronizado: !resultado.ensaio, mudancas: d.revisoesFaltantes.length + d.ocorrenciasAlteradas.length,
    revisoes_copiadas: d.revisoesFaltantes.length, ocorrencias_atualizadas: d.ocorrenciasAlteradas.length, ocorrencias_por_campo: porCampo,
    conjuntos_alterados: resultado.alterados, pendentes_de_publicacao: pendentesDePublicacao, ensaio: resultado.ensaio,
    ...(resultado.ensaio ? { destino_inalterado: resultado.destino_inalterado } : {}),
  };
}

// ---------------------------------------------------------------------------------------------
// Linha de comando
// ---------------------------------------------------------------------------------------------
// Origem: banco local (PGlite) aberto SEM aplicar migrações, numa transação READ ONLY do começo ao fim.
async function abrirOrigem(pasta) {
  const { PGlite } = await import("@electric-sql/pglite");
  const { postgis } = await import("@electric-sql/pglite-postgis");
  const { PASTA_BANCO_LOCAL } = await import("./local.mjs");
  const db = await PGlite.create({ dataDir: pasta ?? PASTA_BANCO_LOCAL, extensions: { postgis } });
  await db.exec("begin read only");
  return { db, origem: origemPglite(db), fechar: async () => { await db.exec("rollback"); await db.close(); } };
}

// Destino: Supabase pela conexão administrativa local (SUPABASE_DB_URL, TLS verificado; ver remoto.mjs).
// Ctrl+C encerra a conexão: o servidor desfaz a transação em andamento.
async function abrirDestinoRemoto() {
  const { conectarRemoto } = await import("./remoto.mjs");
  const sql = conectarRemoto();
  process.once("SIGINT", async () => {
    console.error("interrompido: encerrando a conexão (a transação em andamento é desfeita pelo servidor)");
    await sql.end({ timeout: 0 });
    process.exit(130);
  });
  return { destino: destinoRemoto(sql), fechar: () => sql.end() };
}

if (import.meta.main) {
  const [comando, alvo] = process.argv.slice(2);
  const opcao = (nome) => {
    const i = process.argv.indexOf(`--${nome}`);
    return i > 0 ? process.argv[i + 1] : undefined;
  };
  const ensaio = process.argv.includes("--ensaio");
  const uso = () => {
    console.error(`uso: node --use-system-ca scripts/banco/publicar-ocorrencias.mjs <comando> [--dados <pasta PGlite>]
  plano <download>                                   o que seria publicado (só lê a origem; não conecta ao Supabase)
  diagnostico                                        migrações, sincronia de revisões e tamanho (só leitura no Supabase)
  publicar <download> [--ensaio] --confirmar <download>
  sincronizar [--ensaio] --confirmar sincronizar     (escrita no Supabase: bloqueadas por PUBLICACAO_REMOTA_LIBERADA)`);
    process.exit(2);
  };
  const escreveNoRemoto = comando === "publicar" || comando === "sincronizar";
  if (escreveNoRemoto) {
    // Ensaio também grava (e desfaz) no Supabase: exige a mesma liberação e a confirmação explícita.
    if (!PUBLICACAO_REMOTA_LIBERADA) {
      console.error("escrita no Supabase BLOQUEADA (PUBLICACAO_REMOTA_LIBERADA = false): exige autorização expressa e alteração revisada deste arquivo.");
      process.exit(3);
    }
    const esperado = comando === "publicar" ? alvo : "sincronizar";
    if (!esperado || opcao("confirmar") !== esperado) {
      console.error(`confirme a operação com --confirmar ${esperado ?? "<download>"}`);
      process.exit(2);
    }
  }
  if (!["plano", "diagnostico", "publicar", "sincronizar"].includes(comando) || ((comando === "plano" || comando === "publicar") && !alvo)) uso();

  const { origem, fechar: fecharOrigem } = await abrirOrigem(opcao("dados"));
  try {
    if (comando === "plano") {
      const plano = await planejar(origem, alvo);
      const medidas = await medirPlano(origem, plano);
      const total = Object.values(medidas).reduce((s, m) => s + m.bytes, 0);
      console.log(JSON.stringify({
        download: alvo, lote: plano.lote, lote_taxonomia: plano.loteTaxonomia, conjuntos_aprovados: plano.conjuntosAprovados.length,
        tabelas: Object.fromEntries(Object.entries(medidas).map(([t, m]) => [t, { linhas: m.linhas, mb: +(m.bytes / 1e6).toFixed(2) }])),
        dependencias_no_destino: Object.fromEntries(plano.dependencias.map((d) => [d.tabela, d.linhas])),
        estimativa_mb: +((total * FATOR_ESTIMATIVA) / 1e6).toFixed(1),
      }, null, 2));
    } else {
      const { destino, fechar } = await abrirDestinoRemoto();
      try {
        if (comando === "diagnostico") {
          const [mo, md] = [await origem.migracoes(), await destino.migracoes()];
          const nomes = (ms) => ms.map((m) => `${m.nome}:${m.sha256}`);
          const d = await destino.transacao(async (tx) => {
            await tx.consultar("set transaction read only");
            return diagnosticarRevisoes(origem, { consultar: tx.consultar });
          });
          console.log(JSON.stringify({
            migracoes_iguais: JSON.stringify(nomes(mo)) === JSON.stringify(nomes(md)),
            so_na_origem: nomes(mo).filter((m) => !nomes(md).includes(m)), so_no_destino: nomes(md).filter((m) => !nomes(mo).includes(m)),
            revisoes: { sincronizado: d.sincronizado, conjuntos_no_destino: d.conjuntos.length, revisoes_faltantes: d.revisoesFaltantes.length,
              ocorrencias_alteradas: d.ocorrenciasAlteradas.length, inconsistencias: d.inconsistencias },
            tamanho_mb: +(Number((await destino.consultar(sqlTamanho))[0].bytes) / 1e6).toFixed(1),
          }, null, 2));
        } else if (comando === "publicar") {
          const r = await publicarLote(origem, destino, alvo, { ensaio, aoProgredir: (t, m) => console.error(`${t.padEnd(22)} ${String(m.linhas).padStart(7)} linhas (+${m.copiadas_agora})`) });
          console.log(JSON.stringify(r, null, 2));
        } else {
          console.log(JSON.stringify(await sincronizarRevisoes(origem, destino, { ensaio }), null, 2));
        }
      } finally {
        await fechar();
      }
    }
  } finally {
    await fecharOrigem();
  }
}
