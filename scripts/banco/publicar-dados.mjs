// Publicação dos dados do BLOCO C (Fase 20.3, ampliada na Etapa 4/P2; docs/operacao/PLANO_OPERACIONAL.md), de um
// banco de ORIGEM (o banco local validado) para um banco de DESTINO que já tem as migrações 1 a 19:
//   - licenças dos lotes, regras e tratamentos de nomes populares e listas nacionais oficiais do MMA (lotes 6 a 9);
//   - lotes de referência pelo conector que os gravou (CONECTORES_REFERENCIA): nomes populares do CTFB (lote 10, com
//     o recorte escolhido por decisão humana: RECORTES_LOTE10), referência da fauna CTFB recorte MT (lote 11) e
//     atualização incremental da Flora e Funga (lote 12), com as tabelas da migração 19;
//   - as linhas já existentes que a atualização da Flora e Funga alterou (nome_cientifico e especie), pelo registro
//     protegido.atualizacao_referencia: o destino precisa estar no estado ANTERIOR registrado (ou já no final);
//   - a regra de divulgação geográfica v1 e as marcas nacionais de espécie sensível (lista_referencia, taxon_sensivel).
//
// Este módulo NÃO se conecta a nenhum serviço. Recebe as duas conexões prontas (interface do PGlite: query e
// transaction). O caminho remoto é o adaptador (scripts/banco/adaptador-remoto.mjs), travado.
//
// Garantias, testadas em tests/banco/fase20-publicacao.test.mjs e tests/banco/etapa4-publicacao.test.mjs:
//   - pré-condições no destino: todas as tabelas de TABELAS presentes; publico.avaliacao_iucn SEM leitura pública;
//   - só as tabelas da lista TABELAS (nada da IUCN, nada de ocorrências nem de revisão de conjuntos: nenhum conjunto
//     CC BY-NC entra por aqui); correspondências CANDIDATAS nunca são publicadas (só as efetivas);
//   - licenças validadas antes: só CC0-1.0 e CC-BY-4.0, com evidência; qualquer outra interrompe;
//   - listas do MMA: SHA-256 do lote, do arquivo original e do manifesto versionado precisam coincidir;
//   - lote 10 sem recorte escolhido: interrompe (decisão humana pendente; nenhuma escolha automática);
//   - integridade referencial conferida antes (nomes populares referidos) com mensagens claras;
//   - idempotente: linha já presente e idêntica é ignorada; presente e diferente interrompe (nunca sobrescreve);
//     linha alterada pelo lote 12 já no estado final é ignorada; em estado diferente do anterior e do final, interrompe;
//   - uma única transação: qualquer falha desfaz tudo; identificadores preservados e sequências ajustadas;
//   - contagens antes e depois e MD5 do subconjunto publicado, origem × destino, conferidos na mesma transação; as
//     linhas alteradas também; as marcas nacionais precisam ser exatamente as que a regra em vigor deriva no destino;
//   - ao fim, o índice de busca é reconstruído (dado derivado) e o tamanho do banco conferido contra o limite.
//   - reconciliarPublicacao (só leitura) compara origem × destino por tabela e pelas views públicas, antes e depois.
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { RAIZ } from "./local.mjs";

export const LICENCAS_PUBLICAVEIS = ["CC0-1.0", "CC-BY-4.0"];
// Guarda de espaço (plano Free do Supabase: 500 MB); a mesma de publicar-ocorrencias.mjs.
export const LIMITE_PADRAO_BYTES = 450e6;
const MANIFESTO_MMA = join(RAIZ, "dados", "referencias", "mma-especies-ameacadas-2026.json");
const LOTE = 5000;

// Lotes de referência que esta ferramenta sabe publicar, pelo conector que os gravou (scripts/ingestao/). Um lote
// da origem ausente no destino e fora daqui (e fora do MMA) não é publicado: aparece em `fora_do_escopo` no plano.
export const CONECTORES_REFERENCIA = {
  "ctfb@1": "nomes_ctfb", // nomes populares do CTFB e associação por nome científico (lote 10)
  "ctfb-referencia@1": "referencia_ctfb", // CTFB recorte MT: espécies, nomes, correspondências, distribuição (lote 11)
  "flora-funga-atualizacao@1": "atualizacao_flora", // Flora e Funga v393.434, incremental (lote 12)
};
// Recorte do lote de nomes do CTFB (decisão humana; docs/infra/ETAPA4_PREPARACAO_LOCAL.md, decisão 1):
//   completo   todos os táxons e nomes recebidos;
//   ligados    só os táxons ligados a uma espécie: por associação, pelo taxonID de outro lote do CTFB ou por
//              correspondência efetiva (as views públicas ficam idênticas às da origem);
//   associados só os táxons com associação ou correspondência efetiva (os nomes das espécies do recorte MT ficam de fora).
export const RECORTES_LOTE10 = ["completo", "ligados", "associados"];

// Ordem de dependência (chaves estrangeiras). chave: colunas da chave primária. filtro: subconjunto a publicar, com os
// parâmetros nomeados em `parametros` ($1, $2… na ordem).
const DO_RECORTE = "lote_id = any($1::bigint[]) and (lote_id is distinct from $2::bigint or taxon_id = any($3::text[]))";
const RECORTE = ["lotesRef", "loteRecortado", "taxonsRecorte"];
export const TABELAS = [
  { tabela: "fonte", chave: ["codigo"], filtro: "codigo = any($1::text[])", parametros: ["fontes"] },
  { tabela: "lote", chave: ["id"], filtro: "id = any($1::bigint[])", parametros: ["lotesNovos"] },
  { tabela: "arquivo_original", chave: ["id"], filtro: "lote_id = any($1::bigint[])", parametros: ["lotesNovos"] },
  { tabela: "licenca_do_lote", chave: ["lote_id"], filtro: "lote_id = any($1::bigint[])", parametros: ["lotesComLicenca"] },
  { tabela: "avaliacao_nacional_recebida", chave: ["id"], filtro: "lote_id = any($1::bigint[])", parametros: ["lotesMma"] },
  { tabela: "nome_recebido", chave: ["id"], filtro: DO_RECORTE, parametros: RECORTE },
  { tabela: "nome_popular_recebido", chave: ["id"], filtro: DO_RECORTE, parametros: RECORTE },
  { tabela: "regra_nome_popular", chave: ["id"], filtro: "true" },
  { tabela: "decisao_regra_nome_popular", chave: ["id"], filtro: "true" },
  { tabela: "tratamento_nome_popular", chave: ["id"], filtro: "true" },
  { tabela: "nome_popular_tratado", chave: ["tratamento_id", "ordem"], filtro: "true" },
  { tabela: "decisao_tratamento_nome_popular", chave: ["id"], filtro: "true" },
  { tabela: "especie", chave: ["id"], filtro: "lote_id = any($1::bigint[])", parametros: ["lotesRef"] },
  { tabela: "nome_cientifico", chave: ["id"], filtro: "lote_id = any($1::bigint[])", parametros: ["lotesRef"] },
  { tabela: "associacao_por_nome_cientifico", chave: ["id"], filtro: "lote_id = any($1::bigint[])", parametros: ["lotesRef"] },
  {
    tabela: "correspondencia_taxonomica", chave: ["id"], parametros: ["lotesRef"],
    filtro: "situacao = 'efetiva' and (fonte_codigo, versao_fonte) in (select l.fonte_codigo, l.versao_fonte from protegido.lote l where l.id = any($1::bigint[]))",
  },
  { tabela: "distribuicao_declarada", chave: ["id"], filtro: "lote_id = any($1::bigint[])", parametros: ["lotesRef"] },
  { tabela: "atualizacao_referencia", chave: ["id"], filtro: "lote_id = any($1::bigint[])", parametros: ["lotesRef"] },
  { tabela: "especie_substituida", chave: ["especie_id"], filtro: "lote_id = any($1::bigint[])", parametros: ["lotesRef"] },
  { tabela: "regra_divulgacao", chave: ["versao", "escopo"], filtro: "true" },
  { tabela: "lista_referencia", chave: ["id"], filtro: "lote_id = any($1::bigint[])", parametros: ["lotesMma"] },
  {
    tabela: "taxon_sensivel", chave: ["especie_id", "lista_id"], parametros: ["lotesMma"],
    filtro: "lista_id in (select r.id from protegido.lista_referencia r where r.lote_id = any($1::bigint[]))",
  },
];
const PROIBIDAS = /iucn|ocorrencia|conjunto_dados|revisao_conjunto/;

// Linhas já existentes alteradas pela atualização de uma referência (lote 12): todas as colunas menos o id, para a
// linha do destino ficar idêntica à da origem. O comando é fixo (a guarda do adaptador o reconhece pelo texto).
export const ATUALIZACOES = {
  nome_cientifico: ["lote_id", "recebido_id", "taxon_id", "nome", "autoria", "rank", "status", "nome_aceito_id", "especie_id", "nome_canonico", "nome_busca"],
  especie: ["nome", "familia", "genero", "lote_id", "taxon_id", "reino", "filo", "classe", "ordem"],
};
export const sqlAtualizacao = (tabela) => {
  const c = ATUALIZACOES[tabela];
  return `update protegido.${tabela} d set (${c.join(", ")}) = (select ${c.map((x) => `x.${x}`).join(", ")} from jsonb_populate_record(null::protegido.${tabela}, a.final) x)
    from jsonb_to_recordset($1::jsonb) as a(id bigint, inicial jsonb, final jsonb) where d.id = a.id and to_jsonb(d) = a.inicial returning d.id`;
};
const GRAVIDADE = "array_position(array['CR (PE)', 'CR', 'EN', 'VU'], a.categoria)";

const rows = async (db, sql, p = []) => (await db.query(sql, p)).rows;
const chaveDe = (t, linha) => JSON.stringify(t.chave.map((c) => linha[c]));
const md5 = (t) => `select count(*)::int as linhas, md5(coalesce(string_agg(to_jsonb(x)::text, E'\\n' order by ${t.chave.map((c) => `x.${c}`).join(", ")}), '')) as md5
  from protegido.${t.tabela} x where ${t.filtro}`;
const md5Ids = (tabela) => `select count(*)::int as linhas, md5(coalesce(string_agg(to_jsonb(x)::text, E'\\n' order by x.id), '')) as md5
  from protegido.${tabela} x where x.id = any($1::bigint[])`;
const tamanhoSql = "select pg_database_size(current_database())::int8 as bytes";

async function lerManifestoMma(caminho) {
  const m = JSON.parse(await readFile(caminho, "utf8"));
  return { codigo: m.fonte.codigo, licenca: m.licenca, sha256: new Set(m.arquivos.filter((a) => a.papel === "lista").map((a) => a.sha256)) };
}

// Táxons do recorte do lote de nomes do CTFB (só leitura na origem).
async function taxonsDoRecorte(origem, lote, recorte) {
  const associados = `select taxon_id from protegido.associacao_por_nome_cientifico where lote_id = $1
    union select c.taxon_id_fonte from protegido.correspondencia_taxonomica c join protegido.lote l on l.id = $1
      join protegido.especie e on e.id = c.especie_id join protegido.lote le on le.id = e.lote_id
      where c.situacao = 'efetiva' and c.fonte_codigo = l.fonte_codigo and c.versao_fonte = l.versao_fonte and le.fonte_codigo <> l.fonte_codigo`;
  const ligados = `${associados}
    union select n.taxon_id from protegido.nome_cientifico n join protegido.lote ln on ln.id = n.lote_id
      join protegido.lote l on l.id = $1 and l.fonte_codigo = ln.fonte_codigo where n.especie_id is not null`;
  return (await rows(origem, `select distinct taxon_id from (${recorte === "ligados" ? ligados : associados}) x order by 1`, [lote])).map((r) => r.taxon_id);
}

// Plano de publicação, só com leituras: valida tudo e devolve as linhas a inserir por tabela e as linhas a alterar.
// Lança erro se algo falhar. opcoes.recorteLote10: obrigatório se a origem tiver o lote de nomes do CTFB a publicar.
export async function planejarPublicacao(origem, destino, { manifestoMma = MANIFESTO_MMA, recorteLote10 } = {}) {
  for (const t of TABELAS) if (PROIBIDAS.test(t.tabela)) throw new Error(`tabela proibida na publicação: ${t.tabela}`);
  // Conflitos e MD5 comparam to_jsonb(linha)::text, que escreve timestamptz no fuso da SESSÃO: o mesmo instante dá
  // textos diferentes em fusos diferentes (achado da Fase 20.5). As duas sessões precisam estar em UTC.
  for (const [lado, db] of [["origem", origem], ["destino", destino]]) {
    const [{ tz }] = await rows(db, "select current_setting('TimeZone') as tz");
    if (tz !== "UTC") throw new Error(`a sessão de ${lado} está no fuso ${tz}: a comparação exige UTC nas duas`);
  }
  if (recorteLote10 !== undefined && !RECORTES_LOTE10.includes(recorteLote10)) throw new Error(`recorte do lote 10 desconhecido: ${recorteLote10} (use ${RECORTES_LOTE10.join(", ")})`);
  const erros = [];

  // Pré-condições no destino: estrutura das migrações 1 a 19.
  const exigidas = [...TABELAS.map((t) => `protegido.${t.tabela}`), "publico.avaliacao_nacional", "publico.protecao_especie", "publico.classificacao_vigente"];
  for (const o of exigidas) if (!(await rows(destino, "select to_regclass($1) is not null as e", [o]))[0].e) erros.push(`destino sem ${o} (aplicar as migrações antes)`);
  if (erros.length) throw new Error(erros.join("; "));
  const [iucn] = await rows(destino, "select to_regclass('publico.avaliacao_iucn') is not null as existe, coalesce(has_table_privilege('bemtevi_leitura', to_regclass('publico.avaliacao_iucn'), 'SELECT'), false) as publica");
  if (iucn.publica) throw new Error("destino com publico.avaliacao_iucn legível por bemtevi_leitura: a migração 17 precisa estar aplicada antes de publicar");

  // Listas do MMA: lotes da fonte do manifesto, com hashes coincidentes.
  const mma = await lerManifestoMma(manifestoMma);
  const lotesMma = await rows(origem, "select l.id::int8 as id, l.filtros->>'sha256' as sha256 from protegido.lote l where l.fonte_codigo = $1 order by l.id", [mma.codigo]);
  const arquivos = await rows(origem, "select lote_id::int8 as lote_id, sha256 from protegido.arquivo_original where lote_id = any($1::bigint[])", [lotesMma.map((l) => l.id)]);
  for (const l of lotesMma) {
    if (!mma.sha256.has(l.sha256)) erros.push(`lote ${l.id}: SHA-256 ${l.sha256} não está no manifesto do MMA`);
    const a = arquivos.filter((x) => Number(x.lote_id) === Number(l.id));
    if (a.length !== 1 || a[0].sha256 !== l.sha256) erros.push(`lote ${l.id}: arquivo original ausente ou com SHA-256 diferente do lote`);
  }
  if (!LICENCAS_PUBLICAVEIS.includes(mma.licenca)) erros.push(`manifesto do MMA com licença não publicável: ${mma.licenca}`);

  // Lotes de referência: os da origem com conector conhecido, situação ok.
  const lotesDestino = (await rows(destino, "select id::int8 as id from protegido.lote")).map((r) => Number(r.id));
  const lotesOrigem = await rows(origem, "select id::int8 as id, fonte_codigo, versao_conector, situacao from protegido.lote order by id");
  const lotesRefInfo = lotesOrigem.filter((l) => CONECTORES_REFERENCIA[l.versao_conector]);
  for (const l of lotesRefInfo) if (l.situacao !== "ok") erros.push(`lote ${l.id} (${l.versao_conector}) com situação ${l.situacao}`);
  const idsMma = lotesMma.map((l) => Number(l.id));
  const foraDoEscopo = lotesOrigem
    .filter((l) => !lotesDestino.includes(Number(l.id)) && !idsMma.includes(Number(l.id)) && !CONECTORES_REFERENCIA[l.versao_conector])
    .map((l) => ({ lote: Number(l.id), fonte: l.fonte_codigo, conector: l.versao_conector }));
  const loteNomes = lotesRefInfo.find((l) => CONECTORES_REFERENCIA[l.versao_conector] === "nomes_ctfb");
  let loteRecortado = null;
  let taxonsRecorte = null;
  if (loteNomes) {
    const jaPublicado = lotesDestino.includes(Number(loteNomes.id));
    if (recorteLote10 === undefined && !jaPublicado) {
      throw new Error(`decisão pendente: escolha o recorte do lote ${loteNomes.id} (nomes do CTFB): ${RECORTES_LOTE10.join(", ")}`);
    }
    if (recorteLote10 && recorteLote10 !== "completo") {
      loteRecortado = Number(loteNomes.id);
      taxonsRecorte = await taxonsDoRecorte(origem, loteRecortado, recorteLote10);
    }
  }
  const lotesRef = lotesRefInfo.map((l) => Number(l.id));
  const lotesNovos = [...new Set([...idsMma, ...lotesRef])];
  const fontes = [...new Set([mma.codigo, ...lotesRefInfo.map((l) => l.fonte_codigo)])];

  // Licenças: as dos lotes que existem (ou passarão a existir) no destino.
  const lotesFinais = [...new Set([...lotesDestino, ...lotesNovos])];
  const licencas = await rows(origem, "select lote_id::int8 as lote_id, licenca, evidencia from protegido.licenca_do_lote where lote_id = any($1::bigint[])", [lotesFinais]);
  for (const l of licencas) {
    if (!LICENCAS_PUBLICAVEIS.includes(l.licenca)) erros.push(`lote ${l.lote_id}: licença ${l.licenca} não é publicável automaticamente (CC BY-NC e "outra" exigem decisão humana)`);
    if (!String(l.evidencia ?? "").trim()) erros.push(`lote ${l.lote_id}: licença sem evidência`);
  }
  for (const id of lotesNovos) if (!licencas.some((x) => Number(x.lote_id) === id)) erros.push(`lote ${id} sem licença registrada`);
  if (erros.length) throw new Error(erros.join("; "));

  // Linhas a inserir: ausentes no destino; presentes e diferentes = conflito (nunca sobrescreve).
  const parametros = { fontes, lotesMma: idsMma, lotesComLicenca: lotesFinais, lotesNovos, lotesRef, loteRecortado, taxonsRecorte };
  const plano = [];
  for (const t of TABELAS) {
    const p = (t.parametros ?? []).map((n) => parametros[n]);
    const deOrigem = await rows(origem, `select to_jsonb(x) as linha from protegido.${t.tabela} x where ${t.filtro} order by ${t.chave.map((c) => `x.${c}`).join(", ")}`, p);
    const noDestino = new Map((await rows(destino, `select to_jsonb(x) as linha from protegido.${t.tabela} x where ${t.filtro}`, p)).map((r) => [chaveDe(t, r.linha), JSON.stringify(r.linha)]));
    const novas = [];
    for (const { linha } of deOrigem) {
      const existente = noDestino.get(chaveDe(t, linha));
      if (existente === undefined) novas.push(linha);
      else if (existente !== JSON.stringify(linha)) erros.push(`${t.tabela} ${chaveDe(t, linha)}: já existe no destino com conteúdo diferente`);
    }
    plano.push({ ...t, parametros: p, origem: deOrigem.length, inserir: novas });
  }
  if (erros.length) throw new Error(erros.join("; "));
  const aInserir = (tabela) => new Set(plano.find((t) => t.tabela === tabela).inserir.map((l) => Number(l.id)));

  // Integridade referencial: nomes populares das regras e dos tratamentos precisam existir no destino (ou entrar agora).
  const referidos = (await rows(origem, `select distinct nome_popular_id::int8 as id from protegido.regra_nome_popular where nome_popular_id is not null
    union select distinct nome_popular_id::int8 from protegido.tratamento_nome_popular`)).map((r) => Number(r.id));
  if (referidos.length) {
    const existentes = new Set((await rows(destino, "select id::int8 as id from protegido.nome_popular_recebido where id = any($1::bigint[])", [referidos])).map((r) => Number(r.id)));
    const novos = aInserir("nome_popular_recebido");
    const faltam = referidos.filter((id) => !existentes.has(id) && !novos.has(id));
    if (faltam.length) erros.push(`nomes populares recebidos ausentes no destino: ${faltam.slice(0, 10).join(", ")}${faltam.length > 10 ? "…" : ""}`);
  }

  // Linhas alteradas pela atualização da referência (lote 12): estado inicial = `antes` do primeiro registro de cada
  // linha; estado final = a linha atual da origem. O destino precisa estar num dos dois.
  const registros = await rows(origem, `select id::int8 as id, nome_cientifico_id::int8 as nome_cientifico_id, antes from protegido.atualizacao_referencia
    where lote_id = any($1::bigint[]) and nome_cientifico_id is not null order by id`, [lotesRef]);
  const alvos = { nome_cientifico: new Map(), especie: new Map() };
  for (const r of registros) {
    const nc = Number(r.nome_cientifico_id);
    if (!alvos.nome_cientifico.has(nc)) alvos.nome_cientifico.set(nc, r.antes.nc);
    const e = r.antes.especie;
    if (e && !alvos.especie.has(Number(e.id))) alvos.especie.set(Number(e.id), e);
  }
  const atualizacoes = [];
  for (const [tabela, mapa] of Object.entries(alvos)) {
    const ids = [...mapa.keys()];
    const finais = new Map((await rows(origem, `select id::int8 as id, to_jsonb(x) as j from protegido.${tabela} x where id = any($1::bigint[])`, [ids])).map((r) => [Number(r.id), r.j]));
    const atuais = new Map((await rows(destino, `select id::int8 as id, to_jsonb(x) as j from protegido.${tabela} x where id = any($1::bigint[])`, [ids])).map((r) => [Number(r.id), r.j]));
    const novos = aInserir(tabela);
    const linhas = [];
    for (const [id, inicial] of mapa) {
      const final = finais.get(id);
      if (!final) { erros.push(`${tabela} ${id}: registrada em atualizacao_referencia mas ausente na origem`); continue; }
      const atual = atuais.get(id);
      if (atual === undefined) {
        if (!novos.has(id)) erros.push(`${tabela} ${id}: alterada pela atualização da referência mas ausente no destino`);
        continue;
      }
      if (JSON.stringify(atual) === JSON.stringify(final)) continue;
      if (JSON.stringify(atual) !== JSON.stringify(inicial)) { erros.push(`${tabela} ${id}: no destino difere do estado anterior registrado e do estado final (alteração desconhecida)`); continue; }
      linhas.push({ id, inicial, final });
    }
    atualizacoes.push({ tabela, alvos: ids, atualizar: linhas });
  }
  if (erros.length) throw new Error(erros.join("; "));
  plano.atualizacoes = atualizacoes;
  plano.recorteLote10 = loteNomes ? { lote: Number(loteNomes.id), recorte: recorteLote10 ?? "já publicado", taxons: taxonsRecorte?.length ?? null } : null;
  plano.foraDoEscopo = foraDoEscopo;
  return plano;
}

// Resumo estável do plano (tabela, linhas a inserir ou alterar e SHA-256 do conteúdo), para revisão humana e para
// conferir, na execução, que o plano recalculado é o mesmo que foi revisado (Fase 20.4).
export function resumoDoPlano(plano) {
  const sha = (x) => createHash("sha256").update(JSON.stringify(x)).digest("hex");
  return [
    ...plano.map((t) => ({ tabela: t.tabela, linhas_na_origem: t.origem, inserir: t.inserir.length, sha256_conteudo: sha(t.inserir) })),
    ...(plano.atualizacoes ?? []).filter((a) => a.alvos.length).map((a) => ({
      tabela: `${a.tabela} (alteração pela atualização da referência)`, linhas_na_origem: a.alvos.length, atualizar: a.atualizar.length, sha256_conteudo: sha(a.atualizar),
    })),
  ];
}

// Executa o plano numa única transação no destino e confere tudo antes do commit. Com `resumoAprovado`, recusa-se a
// gravar se o plano recalculado diferir do revisado.
export async function publicarDados(origem, destino, opcoes = {}) {
  const limite = opcoes.limiteBytes ?? LIMITE_PADRAO_BYTES;
  const plano = await planejarPublicacao(origem, destino, opcoes);
  if (opcoes.resumoAprovado && JSON.stringify(resumoDoPlano(plano)) !== JSON.stringify(opcoes.resumoAprovado)) {
    throw new Error("o plano de publicação mudou desde a revisão: simule e revise de novo");
  }
  const relatorio = [];
  await destino.transaction(async (tx) => {
    const [{ bytes: tamanhoAntes }] = await rows(tx, tamanhoSql);
    const conferir = async (t) => {
      const [o] = await rows(origem, md5(t), t.parametros);
      const [d] = await rows(tx, md5(t), t.parametros);
      if (o.linhas !== d.linhas || o.md5 !== d.md5) throw new Error(`${t.tabela}: conferência falhou (origem ${o.linhas}/${o.md5} × destino ${d.linhas}/${d.md5})`);
      return d;
    };
    const atualizar = async (a) => {
      const [antes] = await rows(tx, `select count(*)::int as n from protegido.${a.tabela}`);
      if (a.atualizar.length) {
        const feitas = await rows(tx, sqlAtualizacao(a.tabela), [JSON.stringify(a.atualizar)]);
        if (feitas.length !== a.atualizar.length) throw new Error(`${a.tabela}: ${feitas.length} de ${a.atualizar.length} linhas alteradas (o destino mudou desde o plano)`);
      }
      const [o] = await rows(origem, md5Ids(a.tabela), [a.alvos]);
      const [d] = await rows(tx, md5Ids(a.tabela), [a.alvos]);
      if (o.linhas !== d.linhas || o.md5 !== d.md5) throw new Error(`${a.tabela}: linhas alteradas pela atualização não conferem (origem ${o.linhas}/${o.md5} × destino ${d.linhas}/${d.md5})`);
      relatorio.push({ tabela: a.tabela, operacao: "alteracao", antes: antes.n, inseridas: 0, atualizadas: a.atualizar.length, depois: antes.n, md5: d.md5 });
    };
    for (const t of plano) {
      const [antes] = await rows(tx, `select count(*)::int as n from protegido.${t.tabela}`);
      for (let i = 0; i < t.inserir.length; i += LOTE) {
        await tx.query(`insert into protegido.${t.tabela} overriding system value
          select * from jsonb_populate_recordset(null::protegido.${t.tabela}, $1::jsonb)`, [JSON.stringify(t.inserir.slice(i, i + LOTE))]);
      }
      if (t.inserir.length) {
        // Sequência da coluna de identidade (se houver), pelo catálogo: nenhuma consulta que possa falhar na transação.
        const identidade = await rows(tx, `select pg_get_serial_sequence(format('protegido.%I', c.relname), a.attname) as seq, a.attname as coluna
          from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace
          where n.nspname = 'protegido' and c.relname = $1 and a.attidentity <> ''`, [t.tabela]);
        for (const { seq, coluna } of identidade) await tx.query(`select setval($1, (select max(${coluna}) from protegido.${t.tabela}))`, [seq]);
      }
      const [depois] = await rows(tx, `select count(*)::int as n from protegido.${t.tabela}`);
      const d = await conferir(t);
      if (depois.n !== antes.n + t.inserir.length) throw new Error(`${t.tabela}: contagem inesperada (${antes.n} + ${t.inserir.length} ≠ ${depois.n})`);
      relatorio.push({ tabela: t.tabela, antes: antes.n, inseridas: t.inserir.length, depois: depois.n, md5: d.md5 });
      // As linhas alteradas pela atualização vêm logo depois das inserções da própria tabela (o estado final pode
      // apontar para linhas novas: nome aceito novo, espécie substituta).
      if (t.tabela === "especie_substituida") for (const a of plano.atualizacoes) if (a.alvos.length) await atualizar(a);
    }
    // Controles finais, dentro da transação.
    const [iucn] = await rows(tx, "select coalesce(has_table_privilege('bemtevi_leitura', to_regclass('publico.avaliacao_iucn'), 'SELECT'), false) as publica");
    if (iucn.publica) throw new Error("publico.avaliacao_iucn legível por bemtevi_leitura");
    // Marcas nacionais = exatamente as que a regra de divulgação em vigor (escopo nacional) deriva da lista nacional.
    const [marcas] = await rows(tx, `select m.* from (with regra as (select categorias from protegido.regra_divulgacao where escopo = 'nacional' order by versao desc limit 1),
      listas as (select r.id, r.lote_id from protegido.lista_referencia r join protegido.lote l on l.id = r.lote_id join protegido.fonte f on f.codigo = l.fonte_codigo where f.papel = 'conservacao'),
      esperadas as (select distinct on (a.especie_id, li.id) a.especie_id, li.id as lista_id, a.categoria
        from listas li join publico.avaliacao_nacional a on a.lote_id = li.lote_id, regra
        where a.categoria = any(regra.categorias) order by a.especie_id, li.id, ${GRAVIDADE}),
      gravadas as (select especie_id, lista_id, categoria from protegido.taxon_sensivel where lista_id in (select id from listas))
      select (select count(*) from regra)::int as regras, (select count(*) from gravadas)::int as gravadas,
        (select count(*) from (select * from esperadas except select * from gravadas) x)::int as faltam,
        (select count(*) from (select * from gravadas except select * from esperadas) x)::int as sobram) m`);
    if (marcas.regras && (marcas.faltam || marcas.sobram)) throw new Error(`marcas nacionais de espécie sensível diferentes das derivadas pela regra em vigor (faltam ${marcas.faltam}, sobram ${marcas.sobram})`);
    if (!marcas.regras && marcas.gravadas) throw new Error(`${marcas.gravadas} marca(s) nacional(is) de espécie sensível sem regra de divulgação nacional`);
    await tx.query("select protegido.reconstruir_indice_busca()");
    const [{ bytes: tamanhoDepois }] = await rows(tx, tamanhoSql);
    if (Number(tamanhoDepois) > limite) throw new Error(`limite de ${(limite / 1e6).toFixed(0)} MB ultrapassado (${(Number(tamanhoDepois) / 1e6).toFixed(1)} MB); publicação desfeita`);
    relatorio.push({
      tabela: "(conferências finais)", operacao: "conferencia", antes: 0, inseridas: 0, depois: 0,
      marcas_nacionais: marcas.gravadas, iucn_publica: false, tamanho_antes_bytes: Number(tamanhoAntes), tamanho_depois_bytes: Number(tamanhoDepois), limite_bytes: limite,
    });
  });
  return relatorio;
}

// Views públicas comparadas na reconciliação: não dependem das ocorrências (o destino só tem as aprovadas).
export const VIEWS_RECONCILIACAO = ["nome_popular", "busca", "classificacao_vigente", "distribuicao_declarada", "protecao_especie", "especie_substituida", "avaliacao_nacional"];

// Reconciliação, SÓ LEITURA, origem × destino: por tabela do plano (com o mesmo recorte), pelas linhas alteradas
// pela atualização e pelas views públicas que não dependem das ocorrências. Serve antes da publicação (mostra o que
// falta) e depois (tudo igual). Não grava nada nos dois lados.
export async function reconciliarPublicacao(origem, destino, opcoes = {}) {
  const plano = await planejarPublicacao(origem, destino, opcoes);
  const tabelas = [];
  for (const t of plano) {
    const [o] = await rows(origem, md5(t), t.parametros);
    const [d] = await rows(destino, md5(t), t.parametros);
    tabelas.push({ tabela: t.tabela, origem: o.linhas, destino: d.linhas, faltam: t.inserir.length, igual: o.linhas === d.linhas && o.md5 === d.md5 });
  }
  for (const a of plano.atualizacoes) {
    if (!a.alvos.length) continue;
    const [o] = await rows(origem, md5Ids(a.tabela), [a.alvos]);
    const [d] = await rows(destino, md5Ids(a.tabela), [a.alvos]);
    tabelas.push({ tabela: `${a.tabela} (alteradas pela atualização)`, origem: o.linhas, destino: d.linhas, faltam: a.atualizar.length, igual: o.linhas === d.linhas && o.md5 === d.md5 });
  }
  const views = [];
  for (const v of VIEWS_RECONCILIACAO) {
    // collate "C": a ordem do string_agg não pode depender da collation do banco (PGlite usa C; o Supabase,
    // en_US.UTF-8). Sem isso, conteúdo idêntico dá MD5 diferente (falso positivo de 14/12/2026).
    const sql = `select count(*)::int as linhas, md5(coalesce(string_agg(t.j, E'\\n' order by t.j collate "C"), '')) as md5 from (select to_jsonb(v)::text as j from publico.${v} v) t`;
    const [o] = await rows(origem, sql);
    const [d] = await rows(destino, sql);
    views.push({ view: `publico.${v}`, origem: o.linhas, destino: d.linhas, igual: o.linhas === d.linhas && o.md5 === d.md5 });
  }
  return {
    recorte_lote10: plano.recorteLote10, fora_do_escopo: plano.foraDoEscopo, tabelas, views,
    completa: tabelas.every((t) => t.igual) && views.every((v) => v.igual),
  };
}
