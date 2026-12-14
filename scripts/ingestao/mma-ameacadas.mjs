// Listas Nacionais Oficiais de Espécies Ameaçadas de Extinção (MMA, 2026): fauna aquática, demais fauna, flora e
// funga. Lê os arquivos do manifesto dados/referencias/mma-especies-ameacadas-2026.json (SHA-256 conferido) e grava no
// banco LOCAL um lote por arquivo, com a licença, o arquivo original e cada linha como recebida
// (protegido.avaliacao_nacional_recebida). A associação com as espécies é feita pela view publico.avaliacao_nacional.
//
//   node scripts/ingestao/mma-ameacadas.mjs carregar
//
// Idempotente: um arquivo já carregado (mesmo SHA-256, registrado em lote.filtros) não é carregado de novo.
// Não acessa a rede: os arquivos precisam estar em dados/originais/ (baixados com curl; ver o manifesto).
import { join } from "node:path";
import { abrirBancoLocal } from "../banco/local.mjs";
import { lerArquivo, lerManifesto, RAIZ, sha256 } from "./manifesto.mjs";

export const MANIFESTO = join(RAIZ, "dados", "referencias", "mma-especies-ameacadas-2026.json");
const VERSAO_CONECTOR = "mma-ameacadas@1";
const CATEGORIAS = new Set(["EX", "EW", "RE", "CR", "CR (PE)", "EN", "VU"]);

// Uma lista em Latin-1, separada por ';', com cabeçalho. Devolve as linhas como recebidas, mais o nome normalizado
// (espaços das pontas retirados e espaços repetidos reduzidos a um; nada mais muda).
export function lerLista(bytes, arquivo) {
  const texto = new TextDecoder("latin1").decode(bytes);
  const [, ...linhas] = texto.split(/\r?\n/).filter((l) => l.trim() !== "");
  const c = arquivo.colunas;
  return linhas.map((l, i) => {
    const v = l.split(";");
    const campo = (k) => (c[k] === undefined ? null : (v[c[k]] ?? "").trim() || null);
    const nome = campo("nome");
    const categoria = campo("categoria");
    if (!nome) throw new Error(`${arquivo.nome}, linha ${i + 2}: nome vazio`);
    if (!CATEGORIAS.has(categoria)) throw new Error(`${arquivo.nome}, linha ${i + 2}: categoria desconhecida "${categoria}"`);
    const numero = Number(campo("linha"));
    if (!Number.isSafeInteger(numero) || numero < 1) throw new Error(`${arquivo.nome}, linha ${i + 2}: número de ordem inválido`);
    return {
      linha: numero,
      nova_inclusao: campo("nova_inclusao") === "*",
      grupo_taxonomico: campo("grupo_taxonomico"),
      classe: campo("classe"),
      ordem: campo("ordem"),
      familia: campo("familia"),
      nome,
      nome_normalizado: nome.replace(/\s+/g, " ").trim(),
      categoria,
    };
  });
}

// arquivos: { [caminho_local]: bytes }. Com { transacaoAberta: true }, grava na transação do chamador (testes).
export async function carregarListas(db, { manifesto, arquivos, transacaoAberta = false }) {
  const relatorio = [];
  const emTransacao = transacaoAberta ? (fn) => fn(db) : (fn) => db.transaction(fn);
  await emTransacao(async (tx) => {
    await tx.query(
      `insert into protegido.fonte (codigo, nome, papel, url, termos_de_uso) values ($1, $2, $3, $4, $5) on conflict (codigo) do nothing`,
      [manifesto.fonte.codigo, manifesto.fonte.nome, manifesto.fonte.papel, manifesto.fonte.url, `${manifesto.licenca}. ${manifesto.licenca_evidencia}`],
    );
    for (const a of manifesto.arquivos.filter((x) => x.papel === "lista")) {
      const bytes = arquivos[a.caminho_local];
      if (!bytes) throw new Error(`${a.nome}: arquivo não fornecido`);
      if (sha256(bytes) !== a.sha256) throw new Error(`${a.nome}: SHA-256 difere do manifesto`);
      const ja = (await tx.query("select id from protegido.lote where fonte_codigo = $1 and filtros->>'sha256' = $2", [manifesto.fonte.codigo, a.sha256])).rows[0];
      if (ja) {
        relatorio.push(`${a.nome}: já carregado (lote ${ja.id})`);
        continue;
      }
      const linhas = lerLista(bytes, a);
      const porCategoria = {};
      for (const l of linhas) porCategoria[l.categoria] = (porCategoria[l.categoria] ?? 0) + 1;
      const lote = (
        await tx.query(
          `insert into protegido.lote (fonte_codigo, descricao, filtros, citacao, versao_fonte, versao_conector, obtido_em, situacao, concluido_em,
                                       recebidos, aceitos, rejeitados, relatorio)
           values ($1, $2, $3, $4, $5, $6, $7, 'ok', now(), $8, $8, 0, $9) returning id`,
          [
            manifesto.fonte.codigo, a.nome,
            JSON.stringify({ arquivo: a.url, sha256: a.sha256, grupo: a.grupo, ato_normativo: a.ato_normativo }),
            manifesto.citacao, `${a.ato_normativo}; arquivo de ${a.last_modified_servidor}`, VERSAO_CONECTOR, manifesto.obtido_em,
            linhas.length, JSON.stringify({ por_categoria: porCategoria, novas_inclusoes: linhas.filter((l) => l.nova_inclusao).length }),
          ],
        )
      ).rows[0].id;
      await tx.query("insert into protegido.licenca_do_lote (lote_id, licenca, evidencia) values ($1, $2, $3)", [lote, manifesto.licenca, manifesto.licenca_evidencia]);
      await tx.query("insert into protegido.arquivo_original (lote_id, caminho, tipo, tamanho_bytes, sha256) values ($1, $2, 'text/csv', $3, $4)", [lote, a.url, a.tamanho_bytes, a.sha256]);
      for (const l of linhas) {
        await tx.query(
          `insert into protegido.avaliacao_nacional_recebida
             (lote_id, linha, grupo_lista, grupo_taxonomico, classe, ordem, familia, nome_recebido, nome_normalizado, categoria, nova_inclusao, ato_normativo, ato_publicado_em)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
          [lote, l.linha, a.grupo, l.grupo_taxonomico, l.classe, l.ordem, l.familia, l.nome, l.nome_normalizado, l.categoria, l.nova_inclusao, a.ato_normativo, a.ato_publicado_em],
        );
      }
      relatorio.push(`${a.nome}: ${linhas.length} linhas (lote ${lote}) ${JSON.stringify(porCategoria)}`);
    }
  });
  return relatorio;
}

if (import.meta.main) {
  if (process.argv[2] !== "carregar") {
    console.log("uso: node scripts/ingestao/mma-ameacadas.mjs carregar");
    process.exit(1);
  }
  const manifesto = await lerManifesto(MANIFESTO);
  const arquivos = {};
  for (const a of manifesto.arquivos) {
    const bytes = await lerArquivo(a).catch(() => null);
    if (!bytes) throw new Error(`${a.caminho_local} ausente: baixe os arquivos do manifesto antes`);
    if (sha256(bytes) !== a.sha256 || bytes.byteLength !== a.tamanho_bytes) throw new Error(`${a.caminho_local}: SHA-256 ou tamanho difere do manifesto`);
    arquivos[a.caminho_local] = bytes;
  }
  const db = await abrirBancoLocal();
  try {
    console.log((await carregarListas(db, { manifesto, arquivos })).join("\n"));
    const { rows } = await db.query(
      "select grupo_lista, escopo, metodo_associacao, count(*)::int as n from publico.avaliacao_nacional group by 1, 2, 3 order by 1, 3",
    );
    for (const r of rows) console.log(`  associadas: ${r.grupo_lista} · ${r.metodo_associacao}: ${r.n}`);
  } finally {
    await db.close();
  }
}
