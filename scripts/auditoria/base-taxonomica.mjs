// Auditoria da base taxonômica, dos nomes populares e da conservação (Etapa 2, 07/12/2026). Só leitura: recebe uma
// função de consulta de fora e não grava nada.
//
// Uso:
//   - testes: auditarBase(consultar) sobre bancos em memória (tests/banco/auditoria-base.test.mjs e afins);
//   - banco local: node scripts/auditoria/base-taxonomica.mjs [--json arquivo]   (PGlite em dados/banco-local);
//   - Supabase: só com autorização explícita, pelo roteiro de docs/operacao/VALIDACAO_REMOTA.md.
//
// Cada verificação tem um nível:
//   falha   — o dado contraria uma regra do projeto (proveniência, unicidade, escopo); precisa de correção;
//   alerta  — situação real e documentada que exige decisão ou cuidado na interface (não é erro de carga);
//   info    — medida de cobertura, sem juízo.
// Nenhuma verificação corrige nada: as amostras servem de evidência para a decisão humana.

const AMEACA = "('CR', 'CR (PE)', 'EN', 'VU')";
const AMOSTRA = 5;

const VERIFICACOES = [
  // ── Taxonomia ──────────────────────────────────────────────────────────────────────────────────────────────────
  {
    id: "T01", grupo: "taxonomia", nivel: "falha",
    titulo: "Espécie com identificador da referência ausente",
    explicacao: "Toda espécie precisa do taxon_id da sua referência (único por lote, garantido por restrição).",
    sql: "select id, nome, lote_id from protegido.especie where taxon_id is null or btrim(taxon_id) = ''",
  },
  {
    id: "T02", grupo: "taxonomia", nivel: "falha",
    titulo: "Espécie sem exatamente um nome aceito de rank espécie",
    explicacao: "O nome aceito é a âncora da ficha; zero ou dois aceitos tornam a identificação ambígua. Espécie substituída numa versão nova da referência (id preservado, aponta para a substituta) não entra.",
    sql: `select e.id, e.nome, count(c.id) filter (where c.status = 'aceito' and c.rank = 'especie')::int as aceitos
          from protegido.especie e left join protegido.nome_cientifico c on c.especie_id = e.id
          where not exists (select 1 from protegido.especie_substituida s where s.especie_id = e.id)
          group by e.id, e.nome having count(c.id) filter (where c.status = 'aceito' and c.rank = 'especie') <> 1`,
  },
  {
    id: "T03", grupo: "taxonomia", nivel: "falha",
    titulo: "Identificador da espécie inexistente nos nomes recebidos do mesmo lote",
    explicacao: "O taxon_id precisa remeter ao registro original da referência (rastreabilidade).",
    sql: `select e.id, e.nome, e.taxon_id from protegido.especie e
          where e.taxon_id is not null
            and not exists (select 1 from protegido.nome_recebido r where r.lote_id = e.lote_id and r.taxon_id = e.taxon_id)`,
  },
  {
    id: "T04", grupo: "taxonomia", nivel: "falha",
    titulo: "Nome científico ligado a espécie de outra referência",
    explicacao: "Nomes de uma referência só podem apontar para espécies da mesma referência (fonte; lotes sucessivos da mesma fonte são a mesma referência).",
    sql: `select c.id, c.nome, lc.fonte_codigo as fonte_do_nome, le.fonte_codigo as fonte_da_especie from protegido.nome_cientifico c
          join protegido.lote lc on lc.id = c.lote_id
          join protegido.especie e on e.id = c.especie_id join protegido.lote le on le.id = e.lote_id
          where lc.fonte_codigo <> le.fonte_codigo`,
  },
  {
    id: "T05", grupo: "taxonomia", nivel: "falha",
    titulo: "Sinônimo ligado a espécie diferente da do seu nome aceito",
    explicacao: "Um sinônimo pertence à espécie do nome aceito para o qual a referência o remete.",
    sql: `select s.nome as sinonimo, s.especie_id, a.nome as aceito, a.especie_id as especie_do_aceito
          from protegido.nome_cientifico s join protegido.nome_cientifico a on a.id = s.nome_aceito_id
          where s.status = 'sinonimo' and s.especie_id is not null and s.especie_id is distinct from a.especie_id`,
  },
  {
    id: "T06", grupo: "taxonomia", nivel: "alerta",
    titulo: "Sinônimos de espécie ou táxon infraespecífico sem espécie",
    explicacao: "A própria referência remete o sinônimo a um nome sem taxonomicStatus (ou sem espécie aceita); o Bem-te-vi não escolhe espécie por ele, e o nome fica fora da busca. Sinônimos de gênero e família não entram aqui.",
    sql: `select s.nome as sinonimo, s.rank, a.nome as aceito_indicado, a.status as situacao_do_aceito
          from protegido.nome_cientifico s left join protegido.nome_cientifico a on a.id = s.nome_aceito_id
          where s.status = 'sinonimo' and s.especie_id is null and s.rank in ('especie', 'sub_especie', 'variedade', 'forma')`,
  },
  {
    id: "T07", grupo: "taxonomia", nivel: "alerta",
    titulo: "Sinônimo que aponta para outro sinônimo (cadeia resolvida na mesma espécie)",
    explicacao: "A referência encadeia sinônimos; a espécie final é a mesma, mas a cadeia deve ser preservada como recebida.",
    sql: `select s.nome as sinonimo, a.nome as sinonimo_intermediario from protegido.nome_cientifico s
          join protegido.nome_cientifico a on a.id = s.nome_aceito_id
          where s.status = 'sinonimo' and a.status = 'sinonimo' and s.especie_id = a.especie_id`,
  },
  {
    id: "T08", grupo: "taxonomia", nivel: "alerta",
    titulo: "Espécies com o mesmo nome na mesma referência",
    explicacao: "Duplicatas na fonte (mesma espécie com autoria grafada de dois modos) ou homônimos verdadeiros; a interface avisa e não funde.",
    sql: `select e.lote_id, e.nome, string_agg(coalesce(c.autoria, '(sem autoria)'), ' | ' order by e.id) as autorias, string_agg(e.taxon_id, ' | ' order by e.id) as identificadores
          from protegido.especie e left join protegido.nome_cientifico c on c.especie_id = e.id and c.status = 'aceito' and c.rank = 'especie'
          where (e.lote_id, e.nome) in (select lote_id, nome from protegido.especie group by 1, 2 having count(*) > 1)
          group by e.lote_id, e.nome`,
  },
  {
    id: "T09", grupo: "taxonomia", nivel: "alerta",
    titulo: "Nome que é sinônimo de uma espécie e aceito de outra na mesma referência",
    explicacao: "Homônimos nomenclaturais (autores diferentes) ou inconsistência da fonte (mesma autoria); na busca, a autoria distingue os dois.",
    sql: `select s.nome_canonico, s.autoria as autoria_do_sinonimo, a.autoria as autoria_do_aceito, (s.autoria is not distinct from a.autoria) as mesma_autoria
          from protegido.nome_cientifico s
          join protegido.nome_cientifico a on a.lote_id = s.lote_id and a.nome_canonico = s.nome_canonico and a.status = 'aceito' and a.especie_id <> s.especie_id
          where s.status = 'sinonimo'`,
  },
  {
    id: "T10", grupo: "taxonomia", nivel: "alerta",
    titulo: "Família diferente entre a classificação da fauna (GBIF) e o CTFB na mesma associação",
    explicacao: "As duas referências classificam a mesma espécie em famílias diferentes (ex.: Characidae × Acestrorhamphidae); a ficha mostra a família da referência da espécie.",
    sql: `select familia_especie as familia_gbif, familia_fonte as familia_ctfb, count(*)::int as especies
          from protegido.associacao_por_nome_cientifico where familia_fonte is distinct from familia_especie
          group by 1, 2 order by 3 desc`,
    contar: "select count(*)::int as n from protegido.associacao_por_nome_cientifico where familia_fonte is distinct from familia_especie",
  },
  // ── Nomes populares ────────────────────────────────────────────────────────────────────────────────────────────
  {
    id: "N01", grupo: "nomes", nivel: "falha",
    titulo: "Nome popular público sem procedência completa",
    explicacao: "Todo nome mostrado precisa de fonte, licença, lote, identificador na fonte e método de associação.",
    sql: `select especie_id, nome from publico.nome_popular
          where fonte_codigo is null or licenca is null or lote_id is null or taxon_id_fonte is null or metodo_associacao is null or natureza is null`,
  },
  {
    id: "N02", grupo: "nomes", nivel: "falha",
    titulo: "Nome popular do CTFB sem associação registrada",
    explicacao: "Nome do CTFB ligado por binômio só aparece com a associação derivada (evidência dos dois lados) em associacao_por_nome_cientifico; os demais chegam pelo taxonID do próprio CTFB (espécie da referência).",
    sql: `select n.especie_id, n.nome, n.taxon_id_fonte from publico.nome_popular n
          where n.fonte_codigo = 'ctfb' and n.metodo_associacao = 'binomio_identico_aceito_unico' and not exists (
            select 1 from protegido.associacao_por_nome_cientifico a
            where a.especie_id = n.especie_id and a.lote_id = n.lote_id and a.taxon_id = n.taxon_id_fonte)`,
  },
  {
    id: "N03", grupo: "nomes", nivel: "falha",
    titulo: "Associação com o CTFB que não é única nem de táxon aceito",
    explicacao: "Critério binomio_identico_aceito_unico: o táxon é aceito de rank espécie, todos os táxons com o binômio levam a ele e há uma só espécie com esse nome.",
    sql: `with cand as (
            select r.lote_id, r.genero || ' ' || r.especifico as binomio,
                   case when r.status = 'accepted' then r.taxon_id else coalesce(r.accepted_name_usage_id, 'sem-alvo:' || r.taxon_id) end as alvo
            from protegido.nome_recebido r
            where r.lote_id in (select distinct lote_id from protegido.associacao_por_nome_cientifico)
              and r.rank = 'species' and r.genero is not null and r.especifico is not null and r.infraespecifico is null),
          alvos as (select lote_id, binomio, count(distinct alvo)::int as n from cand group by 1, 2),
          nomes as (select lote_id, nome, count(*)::int as n from protegido.especie group by 1, 2)
          select a.taxon_id, a.binomio, a.nome_especie, (r.status = 'accepted' and r.rank = 'species') as aceito_especie,
                 coalesce(al.n, 0) as alvos, coalesce(nm.n, 0) as especies_com_o_nome
          from protegido.associacao_por_nome_cientifico a
          join protegido.especie e on e.id = a.especie_id
          left join protegido.nome_recebido r on r.lote_id = a.lote_id and r.taxon_id = a.taxon_id
          left join alvos al on al.lote_id = a.lote_id and al.binomio = a.binomio
          left join nomes nm on nm.lote_id = e.lote_id and nm.nome = a.nome_especie
          where r.id is null or r.status <> 'accepted' or r.rank <> 'species' or coalesce(al.n, 0) <> 1 or coalesce(nm.n, 0) <> 1`,
  },
  {
    id: "N04", grupo: "nomes", nivel: "falha",
    titulo: "Nomes populares originais diferentes do contado na carga",
    explicacao: "Os nomes recebidos são imutáveis: a contagem atual tem de ser a do relatório do lote.",
    sql: `select l.id as lote_id, (l.relatorio -> 'validacao' ->> 'nomes_populares_recebidos')::int as na_carga,
                 (select count(*) from protegido.nome_popular_recebido n where n.lote_id = l.id)::int as agora
          from protegido.lote l
          where l.relatorio -> 'validacao' ? 'nomes_populares_recebidos'
            and (l.relatorio -> 'validacao' ->> 'nomes_populares_recebidos')::int <> (select count(*) from protegido.nome_popular_recebido n where n.lote_id = l.id)`,
  },
  {
    id: "N05", grupo: "nomes", nivel: "falha",
    titulo: "Nome tratado público sem o original preservado",
    explicacao: "Um tratamento nunca altera o original: o nome recebido mostrado ao lado do tratado tem de existir como recebido.",
    sql: `select n.especie_id, n.nome, n.nome_recebido from publico.nome_popular n
          where n.natureza = 'tratado'
            and not exists (select 1 from protegido.nome_popular_recebido r where r.lote_id = n.lote_id and r.nome = n.nome_recebido)`,
  },
  {
    id: "N06", grupo: "nomes", nivel: "falha",
    titulo: "Tratamento de nome popular sem decisão humana registrada",
    explicacao: "Tratamentos exigem decisão registrada (quem, quando, justificativa).",
    sql: `select t.id, t.tipos from protegido.tratamento_nome_popular t
          where not exists (select 1 from protegido.decisao_tratamento_nome_popular d where d.tratamento_id = t.id)`,
  },
  {
    id: "N07", grupo: "nomes", nivel: "alerta",
    titulo: "Nomes associados recebidos como lista num só campo (vírgula ou ponto e vírgula)",
    explicacao: "Mantidos como recebidos; dividir é tratamento que exige decisão humana (docs/dados/NOMES_AGRUPADOS_CTFB.md).",
    sql: `select a.especie_id, a.nome_especie, n.nome, n.idioma, n.localidade from protegido.associacao_por_nome_cientifico a
          join protegido.nome_popular_recebido n on n.lote_id = a.lote_id and n.taxon_id = a.taxon_id
          where n.nome ~ '[,;]' order by n.nome`,
  },
  // ── Conservação ────────────────────────────────────────────────────────────────────────────────────────────────
  {
    id: "C01", grupo: "conservacao", nivel: "falha",
    titulo: "Avaliação nacional sem ato, data, fonte, licença ou linha original",
    explicacao: "Cada categoria nacional cita a portaria, a data de publicação e a linha do arquivo oficial.",
    sql: `select especie_id, categoria, ato_normativo from publico.avaliacao_nacional
          where ato_normativo is null or ato_publicado_em is null or fonte is null or licenca is null or lote_id is null or linha_original is null`,
  },
  {
    id: "C02", grupo: "conservacao", nivel: "falha",
    titulo: "Avaliação global sem fonte, licença ou DOI",
    explicacao: "A categoria global (IUCN via GBIF) cita a checklist e os downloads de origem.",
    sql: "select especie_id, categoria from publico.avaliacao_iucn where fonte is null or licenca is null or doi_fonte is null",
  },
  {
    id: "C03", grupo: "conservacao", nivel: "falha",
    titulo: "Escopo da avaliação trocado",
    explicacao: "Global e nacional nunca se misturam: cada view só tem o seu escopo, e não há avaliação estadual carregada.",
    sql: `select 'iucn' as origem, escopo, count(*)::int as n from publico.avaliacao_iucn where escopo <> 'global' group by 2
          union all select 'nacional', escopo, count(*)::int from publico.avaliacao_nacional where escopo <> 'nacional' group by 2`,
  },
  {
    id: "C04", grupo: "conservacao", nivel: "falha",
    titulo: "Marca de ameaça ou de avaliação incoerente com a categoria",
    explicacao: `Só ${AMEACA} são categorias de ameaça; NE não é avaliação (nunca risco baixo).`,
    sql: `select 'nacional' as escopo, especie_id, categoria, ameacada, avaliada from publico.avaliacao_nacional
            where ameacada is distinct from (categoria in ${AMEACA})
          union all
          select 'global', especie_id, categoria, ameacada, avaliada from publico.avaliacao_iucn
            where ameacada is distinct from (categoria in ${AMEACA}) or avaliada is distinct from (categoria <> 'NE')`,
  },
  {
    id: "C05", grupo: "conservacao", nivel: "falha",
    titulo: "Linha da lista nacional associada a mais de uma espécie",
    explicacao: "Nome que corresponde a mais de uma espécie não é associado (sem escolha automática).",
    sql: `select lote_id, linha_original, count(distinct especie_id)::int as especies from publico.avaliacao_nacional
          group by 1, 2 having count(distinct especie_id) > 1`,
  },
  {
    id: "C06", grupo: "conservacao", nivel: "alerta",
    titulo: "Espécie ameaçada na lista nacional e Pouco Preocupante (LC) na global",
    explicacao: "Divergência esperada entre escopos; nenhuma categoria é transportada de um escopo para o outro.",
    sql: `select distinct n.especie_id, n.taxon_avaliado, n.categoria as nacional, g.categoria as global
          from publico.avaliacao_nacional n join publico.avaliacao_iucn g on g.especie_id = n.especie_id
          where n.ameacada and g.categoria = 'LC'`,
  },
  {
    id: "C07", grupo: "conservacao", nivel: "alerta",
    titulo: "Espécies com categorias globais divergentes entre registros",
    explicacao: "O GBIF pareou registros da mesma espécie a nomes diferentes; todas as categorias são mostradas.",
    sql: "select distinct especie_id from publico.avaliacao_iucn where concordancia = 'divergente'",
  },
  {
    id: "C08", grupo: "conservacao", nivel: "info",
    titulo: "Linhas das listas nacionais sem espécie correspondente na base",
    explicacao: "A espécie avaliada não está na referência carregada (na fauna, quase sempre fora do recorte do GBIF) ou o nome é ambíguo.",
    sql: `select r.lote_id, r.grupo_lista, count(*)::int as linhas,
                 count(*) filter (where not exists (select 1 from publico.avaliacao_nacional a where a.lote_id = r.lote_id and a.linha_original = r.linha))::int as sem_especie
          from protegido.avaliacao_nacional_recebida r group by 1, 2 order by 1`,
  },
  // ── Originais e licenças ───────────────────────────────────────────────────────────────────────────────────────
  {
    id: "O01", grupo: "originais", nivel: "alerta",
    titulo: "Lote sem arquivo original com SHA-256",
    explicacao: "Sem o arquivo original arquivado, a carga não pode ser refeita nem conferida byte a byte.",
    sql: `select l.id, l.fonte_codigo, l.descricao from protegido.lote l
          where not exists (select 1 from protegido.arquivo_original a where a.lote_id = l.id and a.sha256 is not null)`,
  },
  {
    id: "O02", grupo: "originais", nivel: "alerta",
    titulo: "Fonte de taxonomia, nomes ou conservação sem termos de uso registrados",
    explicacao: "Sem termos registrados, o dado não pode ir a terceiros (ex.: modelo de linguagem) nem ter a licença afirmada.",
    sql: "select codigo, nome, papel from protegido.fonte where papel in ('taxonomia', 'nomes_populares', 'conservacao') and termos_de_uso is null",
  },
];

// Cobertura por grupo: espécies conhecidas pela referência, com nome popular e com registro público.
const COBERTURA = `
  with grupo as (
    select e.id, case e.reino when 'Plantae' then 'flora' when 'Fungi' then 'fungos' when 'Animalia' then 'fauna' else coalesce(e.reino, 'outro') end as grupo
    from protegido.especie e),
  com_nome as (select distinct especie_id from publico.nome_popular),
  com_registro as (select distinct especie_id from publico.ocorrencia),
  nacional as (select distinct especie_id from publico.avaliacao_nacional),
  global as (select distinct especie_id from publico.avaliacao_iucn where categoria <> 'NE')
  select g.grupo, count(*)::int as especies,
         count(*) filter (where g.id in (select especie_id from com_nome))::int as com_nome_popular,
         count(*) filter (where g.id in (select especie_id from com_registro))::int as com_registro_publico,
         count(*) filter (where g.id in (select especie_id from nacional))::int as na_lista_nacional,
         count(*) filter (where g.id in (select especie_id from global))::int as com_avaliacao_global
  from grupo g group by 1 order by 1`;

export async function auditarBase(consultar, { amostra = AMOSTRA } = {}) {
  const verificacoes = [];
  for (const v of VERIFICACOES) {
    const linhas = await consultar(v.sql);
    const total = v.contar ? (await consultar(v.contar))[0].n : v.id === "C08" ? linhas.reduce((s, l) => s + l.sem_especie, 0) : linhas.length;
    verificacoes.push({
      id: v.id, grupo: v.grupo, nivel: v.nivel, titulo: v.titulo, explicacao: v.explicacao,
      total, situacao: v.nivel === "falha" ? (total === 0 ? "ok" : "falha") : v.nivel,
      amostra: v.id === "C08" || v.id === "T10" ? linhas.slice(0, 25) : linhas.slice(0, amostra),
    });
  }
  const cobertura = await consultar(COBERTURA);
  return { verificacoes, cobertura, falhas: verificacoes.filter((v) => v.situacao === "falha").length };
}

export const IDS_VERIFICACOES = VERIFICACOES.map((v) => v.id);

if (import.meta.main) {
  const { abrirBancoLocal } = await import("../banco/local.mjs");
  const { writeFile } = await import("node:fs/promises");
  const destino = process.argv.includes("--json") ? process.argv[process.argv.indexOf("--json") + 1] : null;
  const db = await abrirBancoLocal();
  await db.exec("begin read only");
  try {
    const r = await auditarBase(async (sql, p = []) => (await db.query(sql, p)).rows);
    for (const v of r.verificacoes) console.log(`${v.situacao.padEnd(6)} ${v.id} ${String(v.total).padStart(6)}  ${v.titulo}`);
    console.log("\ncobertura:");
    for (const c of r.cobertura) console.log(`  ${c.grupo.padEnd(7)} ${JSON.stringify(c)}`);
    console.log(`\nfalhas: ${r.falhas}`);
    if (destino) await writeFile(destino, JSON.stringify({ gerado_em: new Date().toISOString(), ...r }, null, 2));
    process.exitCode = r.falhas ? 1 : 0;
  } finally {
    await db.exec("rollback");
    await db.close();
  }
}
