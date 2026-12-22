// Enriquecimento das fichas ("Conhecendo a espécie"): fotografia, descrição enciclopédica e modo de vida da fauna,
// gerados OFFLINE e gravados num arquivo versionado (lib/conteudo/enriquecimento/especies.json), lido pela API do
// perfil. Não grava no banco (nem local, nem Supabase) e não usa serviço pago. Só APIs públicas e gratuitas:
//   1. GBIF (api.gbif.org/v1/species): chave do GBIF confirmada (espécie aceita, nome canônico IGUAL ao do Bem-te-vi);
//      sem chave pelas ocorrências, busca estrita por nome (species/match, matchType EXACT) com a mesma exigência;
//   2. Wikidata (query.wikidata.org): item com P846 = essa chave, P225 = nome aceito, P105 = espécie; imagem (P18) e
//      artigo da Wikipédia em português (sitelink do MESMO item);
//   3. Wikimedia Commons (imageinfo/extmetadata): licença, autor e miniatura da fonte (tamanho padrão);
//   4. GBIF ocorrências do iNaturalist (grau de pesquisa) com a MESMA chave: fotos com licença da MÍDIA aceita;
//   5. Wikipédia em português (REST page/summary): primeiro parágrafo, revisão e endereço do artigo;
//   6. CTFB v1.59 (arquivo local, speciesprofile.txt): hábitat e modo de vida das espécies da fauna com correspondência.
// Nenhuma associação por semelhança de nome. Espécie sensível: sem foto de observação (iNaturalist, que traz o local),
// nem arquivo do Commons com coordenadas ou que cite um lugar (Mato Grosso ou localidade mais precisa que o país). Licenças aceitas: CC0, domínio público, CC BY e CC BY-SA (exibição sem adaptação, com crédito
// completo e link da licença); NC, ND, GFDL e licenças ambíguas, nunca.
//
// Uso: node --use-system-ca scripts/enriquecimento/enriquecer.mjs <pasta-de-trabalho> [--todas]
//   <pasta>/especies.json   entrada (scripts/enriquecimento/exportar-especies.mjs)
//   <pasta>/cache/          respostas já obtidas (retomada sem repetir consultas externas)
//   <pasta>/decisoes.json   decisões por espécie (auditoria), resumo.json
import { createHash } from "node:crypto";
import { appendFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { unzipSync, strFromU8 } from "fflate";

const RAIZ = join(import.meta.dirname, "..", "..");
const PASTA = process.argv[2];
if (!PASTA) throw new Error("uso: node --use-system-ca scripts/enriquecimento/enriquecer.mjs <pasta-de-trabalho>");
const SAIDA = join(RAIZ, "lib", "conteudo", "enriquecimento", "especies.json");
const USER_AGENT = "BemTeVi-Enriquecimento/0.2 (https://bem-te-vi-zeta.vercel.app; https://github.com/NauamB/bem-te-vi) Node.js";
// Paralelismo: 3 por padrão (Wikimedia); ENRIQUECIMENTO_CONCORRENCIA eleva só o das consultas ao GBIF.
const CONCORRENCIA = 3;
const CONCORRENCIA_GBIF = Number(process.env.ENRIQUECIMENTO_CONCORRENCIA) || CONCORRENCIA;
const PAUSA_MS = 250;
const CONSULTADO_EM = new Date().toISOString().slice(0, 10);
const INAT_GBIF = "50c9509d-22c7-4a22-a47d-8c48425ef4a7"; // iNaturalist Research-grade Observations (GBIF)
const FOTOS_EXTRAS = 2;

// ---------- acesso ----------
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
let ativos = 0;
let limite = CONCORRENCIA; // muda por etapa (GBIF × Wikimedia)
const fila = [];
async function vaga() {
  if (ativos < limite) { ativos++; return; }
  await new Promise((r) => fila.push(r));
  ativos++;
}
function liberar() { ativos--; fila.shift()?.(); }

async function obterJson(url, { aceitar = "application/json" } = {}) {
  await vaga();
  try {
    for (let tentativa = 1; tentativa <= 6; tentativa++) {
      await dormir(PAUSA_MS);
      let r;
      try {
        r = await fetch(url, { headers: { "User-Agent": USER_AGENT, "Api-User-Agent": USER_AGENT, Accept: aceitar } });
      } catch (e) {
        if (tentativa === 6) throw new Error(`rede: ${e.message}`);
        await dormir(1000 * 2 ** tentativa);
        continue;
      }
      // 502/504: o serviço de consultas do Wikidata cai por instantes; vale repetir como o 429/503.
      if ([429, 502, 503, 504].includes(r.status)) {
        const espera = Number(r.headers.get("retry-after"));
        await dormir(Number.isFinite(espera) && espera > 0 ? espera * 1000 : 2000 * 2 ** tentativa);
        continue;
      }
      if (r.status === 404) return { __nao_encontrado: true };
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return await r.json();
    }
    throw new Error("limite de tentativas (429/502/503/504)");
  } finally {
    liberar();
  }
}

const hash = (t) => createHash("sha1").update(t).digest("hex");
async function emCache(tipo, chave, produzir) {
  const arq = join(PASTA, "cache", tipo, `${hash(chave)}.json`);
  try { return JSON.parse(await readFile(arq, "utf8")); } catch { /* sem cache */ }
  const valor = await produzir();
  await mkdir(join(PASTA, "cache", tipo), { recursive: true });
  await writeFile(arq, JSON.stringify(valor));
  return valor;
}
let falhas = 0;
async function falha(etapa, chave, erro) {
  falhas++;
  await appendFile(join(PASTA, "falhas.jsonl"), JSON.stringify({ etapa, chave, erro: String(erro?.message ?? erro), em: new Date().toISOString() }) + "\n");
}
async function emParalelo(itens, fn, rotulo) {
  let i = 0, feitos = 0;
  await Promise.all(Array.from({ length: limite }, async () => {
    while (i < itens.length) {
      const item = itens[i++];
      await fn(item);
      if (++feitos % 500 === 0) console.log(`  ${rotulo}: ${feitos}/${itens.length}`);
    }
  }));
}

// ---------- 1. GBIF: chave confirmada ----------
const especieGbif = (chave) => emCache("gbif", chave, async () => {
  const j = await obterJson(`https://api.gbif.org/v1/species/${chave}`);
  if (j.__nao_encontrado) return { chave, inexistente: true };
  return { chave, canonicalName: j.canonicalName ?? null, rank: j.rank ?? null, taxonomicStatus: j.taxonomicStatus ?? null, acceptedKey: j.acceptedKey ?? null, kingdom: j.kingdom ?? null };
});
const aceitaIgual = (g, nome) => g && !g.inexistente && g.rank === "SPECIES" && g.taxonomicStatus === "ACCEPTED" && g.canonicalName === nome;
const REINO = { flora: "Plantae", fauna: "Animalia", fungos: "Fungi" };

async function porNomeEstrito(e) {
  const reino = REINO[e.grupo] ?? e.reino;
  const j = await emCache("gbif-match", `${e.nome}|${reino}`, () =>
    obterJson(`https://api.gbif.org/v1/species/match?strict=true&name=${encodeURIComponent(e.nome)}${reino ? `&kingdom=${encodeURIComponent(reino)}` : ""}`));
  if (j.matchType === "EXACT" && j.rank === "SPECIES" && j.status === "ACCEPTED" && j.canonicalName === e.nome && (!reino || j.kingdom === reino) && j.usageKey)
    return { chave: String(j.usageKey), metodo: "gbif_match_estrito_nome_identico" };
  return { pendente: `busca estrita por nome no GBIF sem espécie aceita idêntica (${j.matchType ?? "?"}, ${j.status ?? "?"})` };
}

async function resolverChave(e) {
  if (e.referencia === "gbif-taxonomia") {
    const g = await especieGbif(e.taxon_id);
    return aceitaIgual(g, e.nome) ? { chave: String(e.taxon_id), metodo: "taxon_id_da_referencia_gbif" } : porNomeEstrito(e);
  }
  const chaves = (e.chaves_ocorrencias ?? []).map((c) => String(c.chave));
  if (chaves.length) {
    const infos = await Promise.all(chaves.map((c) => especieGbif(c)));
    const iguais = infos.filter((g) => aceitaIgual(g, e.nome));
    if (iguais.length === 1) return { chave: String(iguais[0].chave), metodo: "taxonkey_das_ocorrencias_confirmado" };
    if (iguais.length > 1) return { pendente: `conflito: ${iguais.length} chaves do GBIF aceitas com o mesmo nome` };
  }
  return porNomeEstrito(e);
}

// ---------- 2. Wikidata: item por P846, imagem e artigo em português ----------
async function wikidataPorChaves(chaves) {
  const resultado = new Map();
  for (let i = 0; i < chaves.length; i += 200) {
    const lote = chaves.slice(i, i + 200);
    const dados = await emCache("wikidata-v2", lote.join(","), async () => {
      const q = `SELECT ?gbif ?item ?nome ?rank ?img ?pt WHERE { VALUES ?gbif { ${lote.map((c) => `"${c}"`).join(" ")} } ?item wdt:P846 ?gbif .
        OPTIONAL { ?item wdt:P225 ?nome } OPTIONAL { ?item wdt:P105 ?rank } OPTIONAL { ?item wdt:P18 ?img }
        OPTIONAL { ?art schema:about ?item ; schema:isPartOf <https://pt.wikipedia.org/> ; schema:name ?pt } }`;
      const j = await obterJson("https://query.wikidata.org/sparql?query=" + encodeURIComponent(q), { aceitar: "application/sparql-results+json" });
      return j.results.bindings.map((b) => ({
        gbif: b.gbif.value, item: b.item.value.split("/").pop(), nome: b.nome?.value ?? null, rank: b.rank?.value.split("/").pop() ?? null,
        img: b.img ? decodeURIComponent(b.img.value.split("/").pop()).replace(/_/g, " ") : null, pt: b.pt?.value ?? null,
      }));
    }).catch(async (e) => { await falha("wikidata", `lote ${i / 200 + 1}`, e); return null; });
    for (const c of lote) resultado.set(c, dados ? { linhas: dados.filter((d) => d.gbif === c) } : { falha: true });
    if ((i / 200) % 5 === 0) console.log(`  Wikidata: ${Math.min(i + 200, chaves.length)}/${chaves.length}`);
  }
  return resultado;
}

// ---------- 3. Commons ----------
const texto = (html) => (html ?? "").replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/\s+/g, " ").trim();
const RE_HERBARIO = /herbari|exsic|herbarium sheet|specimen sheet/i;
const RE_ILUSTRACAO = /illustrat|drawing|lithograph|engraving|painting|\bplate\b|tafel|planche|desenho|ilustra|biodiversity heritage library|\bBHL\b|popular science monthly|iconograph|watercolou?r|aquarel/i;
const RE_MAPA = /\bmap\b|range map|distribution map|mapa de distribui/i;
const RE_FOTO = /photograph|photos? of|fotografia/i;

// Mesmo formato do cache do piloto de imagens de 14/12 (pasta de trabalho local): reaproveitado sem nova consulta.
async function metadadosCommons(titulos) {
  const saida = new Map();
  const faltam = [];
  for (const t of titulos) {
    try { saida.set(t, JSON.parse(await readFile(join(PASTA, "cache", "commons", `${hash(t)}.json`), "utf8"))); } catch { faltam.push(t); }
  }
  const lotes = [];
  for (let i = 0; i < faltam.length; i += 50) lotes.push(faltam.slice(i, i + 50));
  await emParalelo(lotes, async (lote) => {
    const url = "https://commons.wikimedia.org/w/api.php?action=query&format=json&formatversion=2&prop=imageinfo"
      + "&iiprop=url|size|mime|sha1|extmetadata|commonmetadata&iiurlwidth=640"
      + "&iiextmetadatafilter=LicenseShortName|LicenseUrl|License|UsageTerms|AttributionRequired|Copyrighted|Artist|Credit|ObjectName|Categories|Restrictions|GPSLatitude|ImageDescription|DateTimeOriginal"
      + "&titles=" + encodeURIComponent(lote.map((t) => `File:${t}`).join("|"));
    let j;
    try { j = await obterJson(url); } catch (e) { for (const t of lote) await falha("commons", t, e); return; }
    const normal = new Map((j.query?.normalized ?? []).map((n) => [n.to, n.from]));
    for (const p of j.query?.pages ?? []) {
      const titulo = (normal.get(p.title) ?? p.title).replace(/^File:/, "");
      const ii = p.imageinfo?.[0];
      let reg;
      if (p.missing || !ii) reg = { titulo, inexistente: true };
      else {
        const em = Object.fromEntries(Object.entries(ii.extmetadata ?? {}).map(([k, v]) => [k, v?.value ?? null]));
        const cm = Object.fromEntries((ii.commonmetadata ?? []).map((m) => [m.name, m.value]));
        // Categorias e descrição: lidas só aqui, para classificar; não vão para o cache nem para as saídas.
        const categorias = String(em.Categories ?? "");
        const pista = `${titulo} | ${categorias} | ${texto(em.ImageDescription)} | ${texto(em.ObjectName)}`;
        reg = {
          titulo,
          pagina: ii.descriptionurl ?? `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(titulo.replace(/ /g, "_"))}`,
          miniatura: ii.thumburl ?? null, miniatura_largura: ii.thumbwidth ?? null, miniatura_altura: ii.thumbheight ?? null,
          largura: ii.width ?? null, altura: ii.height ?? null, mime: ii.mime ?? null, sha1: ii.sha1 ?? null,
          licenca_curta: em.LicenseShortName ?? null, licenca_codigo: em.License ?? null, licenca_url: em.LicenseUrl ?? null,
          termos: texto(em.UsageTerms) || null, atribuicao_exigida: em.AttributionRequired ?? null, restricoes: em.Restrictions || null,
          autor: texto(em.Artist) || null, credito: texto(em.Credit) || null,
          tem_localizacao: Boolean(em.GPSLatitude || cm.GPSLatitude || /\{\{\s*(object\s+)?location/i.test(categorias)),
          tem_camera: Boolean(cm.Make || cm.Model),
          categorias_pd: categorias.split("|").filter((c) => /^PD[- ]|public domain|CC-Zero|CC0/i.test(c)).slice(0, 5),
          sinal_herbario: RE_HERBARIO.test(pista), sinal_ilustracao: RE_ILUSTRACAO.test(pista), sinal_mapa: RE_MAPA.test(pista), sinal_foto: RE_FOTO.test(pista),
        };
      }
      await mkdir(join(PASTA, "cache", "commons"), { recursive: true });
      await writeFile(join(PASTA, "cache", "commons", `${hash(titulo)}.json`), JSON.stringify(reg));
      saida.set(titulo, reg);
    }
  }, "Commons");
  return saida;
}

// Texto de cada arquivo (título, descrição e categorias), lido só em memória; guarda-se apenas o que a regra usa:
// - lugar: cita algum lugar? Vale Mato Grosso e qualquer localidade mais precisa que o país (unidade de conservação,
//   propriedade, via, rio, serra, município, unidade da federação, "type locality"…) ou o arquivo tem coordenadas.
//   Usado só para espécie sensível; na dúvida, recusa.
// - especime: esqueleto, crânio, animal taxidermizado ou peça de museu (não mostra a espécie viva, como a exsicata).
// - binomios: nomes científicos citados no título e na descrição, conferidos no GBIF (etapa 3c).
const RE_LUGAR_MT = /mato grosso(?! do sul)|\bMT\b|pantanal|encontro das [aá]guas|chapada dos guimar|cuiab|c[aá]ceres|pocon[eé]|bar[aã]o de melga[cç]o|alta floresta|cristalino|araguaia|xingu|nobres|rondon[oó]polis|sinop|ricardo franco|vila bela|transpantaneira|porto jofre|tangar[aá] da serra|sorriso|lucas do rio verde|primavera do leste|barra do gar[cç]as|nova xavantina|juruena|guapor[eé]|aripuan[aã]/i;
const palavra = (alternativas) => new RegExp(String.raw`(?<![\p{L}\p{N}])(?:${alternativas})(?![\p{L}\p{N}])`, "iu");
const RE_LUGAR_PRECISO = [
  palavra("parque|park|parc|reserva|reserve|refuge|refúgio|wildlife|rebio|resex|rppn|esec|flona|esta[cç][aã]o ecol[oó]gica|national forest|floresta nacional|fazenda|farm|ranch|estrada|rodovia|road|highway|hwy|trilha|trail|lagoa|lago|lake|esteros|wetland|rio|river|serra|chapada|cachoeira|ilha|island|munic[ií]pio|municipality|city|cidade|distrito|district|province|prov[ií]ncia|departamento|department|state of|estado de|near|perto|pr[oó]ximo|localidade|locality|location|type locality|holotype|hol[oó]tipo"),
  palavra("acre|alagoas|amap[aá]|amazonas|bahia|cear[aá]|distrito federal|esp[ií]rito santo|goi[aá]s|maranh[aã]o|minas gerais|par[aá]|para[ií]ba|paran[aá]|pernambuco|piau[ií]|rio de janeiro|rio grande do norte|rio grande do sul|rond[oô]nia|roraima|santa catarina|s[aã]o paulo|sergipe|tocantins"),
  /\bBR-[A-Z]{2}\b|\bBR-?\d{3}\b|\bkm\s?\d|\d{1,2}\s?°/i,
];
const citaLugar = (t) => RE_LUGAR_MT.test(t) || RE_LUGAR_PRECISO.some((re) => re.test(t));
const RE_ESPECIME = palavra("skeleton|esqueleto|skull|cr[aâ]nio|crânio|taxidermy|taxidermia|taxidermi[a-z]*|empalhad[oa]|stuffed|mounted specimen|preserved specimen|museum specimen|museum|museu|museo|mus[eé]um");
const binomios = (t) => [...new Set([...t.matchAll(/(?<![\p{L}])([A-Z][a-z]{2,})[ _]([a-z]{3,})(?![\p{L}])/gu)].map(([, g, ep]) => `${g} ${ep}`))].slice(0, 12);
const textoDe = new Map();
async function conferirTexto(titulos) {
  const faltam = [];
  for (const t of titulos) {
    try { textoDe.set(t, JSON.parse(await readFile(join(PASTA, "cache", "commons-texto", `${hash(t)}.json`), "utf8"))); } catch { faltam.push(t); }
  }
  const lotes = [];
  for (let i = 0; i < faltam.length; i += 50) lotes.push(faltam.slice(i, i + 50));
  await emParalelo(lotes, async (lote) => {
    const url = "https://commons.wikimedia.org/w/api.php?action=query&format=json&formatversion=2&prop=imageinfo|coordinates&iiprop=extmetadata"
      + "&iiextmetadatafilter=ImageDescription|ObjectName|Categories|GPSLatitude&titles=" + encodeURIComponent(lote.map((t) => `File:${t}`).join("|"));
    let j;
    try { j = await obterJson(url); } catch (err) { for (const t of lote) await falha("commons-texto", t, err); return; }
    const normal = new Map((j.query?.normalized ?? []).map((n) => [n.to, n.from]));
    for (const pg of j.query?.pages ?? []) {
      const titulo = (normal.get(pg.title) ?? pg.title).replace(/^File:/, "");
      const em = pg.imageinfo?.[0]?.extmetadata ?? {};
      const legenda = `${titulo.replace(/\.[a-z0-9]+$/i, "")} | ${texto(em.ImageDescription?.value)} | ${texto(em.ObjectName?.value)}`;
      const reg = {
        lugar: Boolean(pg.coordinates?.length || em.GPSLatitude?.value) || citaLugar(`${legenda} | ${em.Categories?.value ?? ""}`),
        especime: RE_ESPECIME.test(legenda),
        binomios: binomios(legenda),
      };
      await mkdir(join(PASTA, "cache", "commons-texto"), { recursive: true });
      await writeFile(join(PASTA, "cache", "commons-texto", `${hash(titulo)}.json`), JSON.stringify(reg));
      textoDe.set(titulo, reg);
    }
  }, "Commons (texto)");
}

// Nome científico citado no arquivo → espécie aceita no GBIF (speciesKey; o sinônimo aponta para a aceita). Só vale
// correspondência EXATA em nível de espécie ou abaixo; o resto (palavras comuns, gêneros) não conta.
const especieCitada = new Map();
async function conferirNomesCitados(nomes) {
  await emParalelo(nomes, async (n) => {
    try {
      const j = await emCache("gbif-match", `${n}|`, () => obterJson(`https://api.gbif.org/v1/species/match?strict=true&name=${encodeURIComponent(n)}`));
      const especie = j.matchType === "EXACT" && ["SPECIES", "SUBSPECIES", "VARIETY", "FORM"].includes(j.rank) && j.speciesKey ? String(j.speciesKey) : null;
      especieCitada.set(n, especie);
    } catch (err) { await falha("gbif-nome-citado", n, err); especieCitada.set(n, "falha"); }
  }, "GBIF (nomes citados)");
}

// Autor como a fonte informa, sem repetição ("Unknown author Unknown author") nem rótulo em inglês para autor desconhecido.
const autorDesconhecido = (autor) => /^(unknown|anonymous|unknown author|desconhecido|an[oô]nimo)$/i.test((autor ?? "").trim().replace(/^(.+?)\s+\1$/, "$1"));
function nomeDoAutor(autor) {
  const a = (autor ?? "").trim().replace(/^(.+?)\s+\1$/, "$1");
  return !a || autorDesconhecido(a) ? "autor desconhecido (obra em domínio público)" : a;
}

// ---------- licenças ----------
const URL_LICENCA = {
  "CC0-1.0": "https://creativecommons.org/publicdomain/zero/1.0/deed.pt-br",
  "dominio-publico": "https://creativecommons.org/publicdomain/mark/1.0/deed.pt-br",
};
const urlCc = (tipo, versao) => `https://creativecommons.org/licenses/${tipo}/${versao}/deed.pt-br`;
// Nível de preferência: 0 (CC0/domínio público), 1 (CC BY), 2 (CC BY-SA). null = recusada.
function licencaCommons(m) {
  const cod = (m.licenca_codigo ?? "").toLowerCase(), curta = m.licenca_curta ?? "";
  const tudo = `${cod} ${curta}`.toLowerCase();
  if (!cod && !curta) return null;
  if (/\bnc\b|-nc-|-nc$|noncommercial|non-commercial/.test(tudo) || /\bnd\b|-nd-|-nd$|noderiv/.test(tudo)) return null;
  if (/cc0|cc-zero/.test(tudo)) return { rotulo: "CC0 1.0", url: URL_LICENCA["CC0-1.0"], nivel: 0 };
  if (/^pd\b|^pd-|public domain|domínio público/.test(cod) || /^public domain$/i.test(curta.trim())) return { rotulo: "Domínio público", url: m.licenca_url || URL_LICENCA["dominio-publico"], nivel: 0 };
  const sa = tudo.match(/cc[- ]by[- ]sa[- ](\d\.\d)/);
  if (sa) return { rotulo: `CC BY-SA ${sa[1]}`, url: urlCc("by-sa", sa[1]), nivel: 2 };
  const by = tudo.match(/cc[- ]by[- ](\d\.\d)/);
  if (by) return { rotulo: `CC BY ${by[1]}`, url: urlCc("by", by[1]), nivel: 1 };
  return null;
}
function licencaMidia(url) {
  const u = String(url ?? "").toLowerCase();
  if (/publicdomain\/zero/.test(u)) return { rotulo: "CC0 1.0", url: URL_LICENCA["CC0-1.0"], nivel: 0 };
  const m = u.match(/licenses\/(by|by-sa)\/(\d\.\d)/);
  if (!m) return null; // by-nc, by-nd, by-nc-sa, sem licença…
  return m[1] === "by" ? { rotulo: `CC BY ${m[2]}`, url: urlCc("by", m[2]), nivel: 1 } : { rotulo: `CC BY-SA ${m[2]}`, url: urlCc("by-sa", m[2]), nivel: 2 };
}

function tipoMidia(m) {
  if (m.sinal_mapa && !m.sinal_foto && !m.tem_camera) return "mapa";
  if (m.sinal_herbario) return "exsicata";
  if (/svg|gif/.test(m.mime ?? "") || (m.sinal_ilustracao && !m.tem_camera)) return "ilustracao";
  if (m.tem_camera || m.sinal_foto) return "fotografia";
  if (/jpeg|webp|tiff|png/.test(m.mime ?? "")) return "fotografia";
  return "indeterminado";
}

// Miniatura em tamanho PADRÃO do Commons (960 ou 500 px; tamanhos fora do padrão são recusados para links externos).
function miniaturaPadrao(m) {
  if (!m.miniatura || !/\/\d+px-/.test(m.miniatura)) return null;
  const largura = m.largura ?? 0;
  const alvo = largura >= 960 ? 960 : largura >= 500 ? 500 : null;
  if (!alvo) return null;
  const proporcao = m.altura && m.largura ? m.altura / m.largura : null;
  return { url: urlCommons(m.miniatura.replace(/\/\d+px-/, `/${alvo}px-`)), largura: alvo, altura: proporcao ? Math.round(alvo * proporcao) : null };
}
// Endereço canônico da miniatura: upload.wikimedia.org, sem os parâmetros de rastreamento (utm_*) que a API acrescenta.
function urlCommons(url) {
  const u = new URL(url);
  return `https://upload.wikimedia.org${u.pathname}`;
}

// O título do arquivo não pode nomear OUTRA espécie conhecida (gênero da base) que não seja a própria ou um sinônimo dela.
function nomeiaOutraEspecie(titulo, e, generos) {
  // Sinônimos vêm com autoria ("Hymenaea courbaril var. villosa Y.T.Lee & Langenh."): vale o binômio.
  const proprios = new Set([e.nome, ...(e.sinonimos ?? [])].map((n) => n.split(/\s+/).slice(0, 2).join(" ").toLowerCase()));
  for (const [, g, ep] of titulo.matchAll(/\b([A-Z][a-z]{2,})[ _-]([a-z]{3,})\b/g)) {
    if (!generos.has(g)) continue;
    if (!proprios.has(`${g} ${ep}`.toLowerCase()) && !["sp", "spp", "cf", "aff"].includes(ep)) return `${g} ${ep}`;
  }
  return null;
}

// Título ou descrição citam nome que o GBIF resolve para OUTRA espécie aceita (ou a consulta falhou): há dúvida.
function citaOutraEspecie(t, e) {
  const chave = chaveDe.get(e.id)?.chave;
  const proprios = new Set([e.nome, ...(e.sinonimos ?? [])].map((n) => n.split(/s+/).slice(0, 2).join(" ").toLowerCase()));
  for (const n of t.binomios) {
    if (proprios.has(n.toLowerCase())) continue;
    const k = especieCitada.get(n);
    if (k === "falha") return `${n}, não conferido`;
    if (k && k !== chave) return n;
  }
  return null;
}

function avaliarCommons(e, m, generos) {
  if (m.inexistente) return { recusa: "arquivo inexistente no Commons" };
  const lic = licencaCommons(m);
  if (!lic) return { recusa: `licença recusada (${m.licenca_curta ?? m.licenca_codigo ?? "sem licença"})` };
  const tipo = tipoMidia(m);
  if (tipo === "exsicata" || tipo === "mapa" || tipo === "indeterminado") return { recusa: `tipo: ${tipo}` };
  if (tipo === "ilustracao" && lic.nivel !== 0) return { recusa: "ilustração fora do domínio público" };
  // CC BY e CC BY-SA exigem o nome do autor: "Unknown"/"Anonymous" não identifica ninguém (e o rótulo de autor
  // desconhecido diz "obra em domínio público", que só vale para CC0/domínio público).
  if (lic.nivel > 0 && (!m.autor || autorDesconhecido(m.autor))) return { recusa: "licença exige atribuição e o autor não está identificado" };
  // Espécie sensível (decisão de 14/12: "sensíveis sem localização", endurecida em 22/12): só arquivo sem coordenadas e
  // sem lugar citado (Mato Grosso ou localidade mais precisa que o país) no título, na descrição ou nas categorias.
  const t = textoDe.get(m.titulo);
  if (!t) return { recusa: "não foi possível conferir o texto do arquivo" };
  if (e.sensivel && m.tem_localizacao) return { recusa: "espécie sensível: o arquivo traz localização" };
  if (e.sensivel && t.lugar) return { recusa: "espécie sensível: o arquivo cita um lugar" };
  if (t.especime) return { recusa: "tipo: espécime de museu (esqueleto, crânio ou taxidermia)" };
  const outra = nomeiaOutraEspecie(m.titulo, e, generos) ?? citaOutraEspecie(t, e);
  if (outra) return { recusa: `o arquivo nomeia outra espécie (${outra})` };
  const mini = miniaturaPadrao(m);
  if (!mini) return { recusa: "sem miniatura de tamanho adequado" };
  return {
    // O vínculo com a espécie é dito pela fonte (lib/modulos/taxonomia/conhecer.ts, VINCULO).
    imagem: {
      url: mini.url, largura: mini.largura, altura: mini.altura, pagina: m.pagina, titulo: m.titulo.replace(/\.[a-z0-9]+$/i, ""),
      autor: nomeDoAutor(m.autor), licenca: lic.rotulo, licenca_url: lic.url, fonte: "wikimedia-commons", tipo,
    },
    nivel: lic.nivel * 2 + (tipo === "ilustracao" ? 1 : 0),
  };
}

// ---------- 4. iNaturalist (via GBIF) ----------
// --so-cache-inat: usa só as respostas do iNaturalist já guardadas (versão rápida, sem novas consultas a esse serviço).
const SO_CACHE_INAT = process.argv.includes("--so-cache-inat");
const fotosInat = async (chave) => {
  if (!SO_CACHE_INAT) return fotosInatConsultando(chave);
  try { return JSON.parse(await readFile(join(PASTA, "cache", "inat-gbif", `${hash(chave)}.json`), "utf8")); } catch { return []; }
};
const fotosInatConsultando = (chave) => emCache("inat-gbif", chave, async () => {
  const j = await obterJson(`https://api.gbif.org/v1/occurrence/search?taxonKey=${chave}&mediaType=StillImage&datasetKey=${INAT_GBIF}&limit=20`);
  return (j.results ?? []).map((r) => ({
    speciesKey: r.speciesKey ?? null, species: r.species ?? null, observacao: r.references ?? null, gbif: r.key,
    midias: (r.media ?? []).filter((m) => m.type === "StillImage").map((m) => ({ id: m.references ?? m.identifier, url: m.identifier, licenca: m.license, autor: m.creator || m.rightsHolder || null })),
  }));
});

function fotosDoInat(e, chave, linhas) {
  const fotos = [];
  for (const r of linhas) {
    if (String(r.speciesKey) !== chave || r.species !== e.nome) continue;
    for (const m of r.midias) {
      const lic = licencaMidia(m.licenca);
      if (!lic || !m.autor) continue;
      const u = String(m.url ?? "");
      if (!/^https:\/\/inaturalist-open-data\.s3\.amazonaws\.com\/photos\/\d+\/original\.(jpe?g|png)$/i.test(u)) continue;
      fotos.push({
        // Página da foto no próprio iNaturalist (o identificador da mídia às vezes aponta para o original no Flickr).
        imagem: {
          url: u.replace(/original\.(\w+)$/, "large.$1"), largura: null, altura: null, pagina: `https://www.inaturalist.org/photos/${u.match(/\/photos\/(\d+)\//)[1]}`, titulo: null,
          autor: m.autor, licenca: lic.rotulo, licenca_url: lic.url, fonte: "inaturalist", tipo: "fotografia", observacao: r.observacao ?? null,
        },
        nivel: lic.nivel * 2 + 1,
      });
    }
  }
  return fotos;
}

// ---------- 5. Wikipédia em português ----------
const resumoWikipedia = (titulo) => emCache("ptwiki", titulo, async () => {
  const j = await obterJson(`https://pt.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(titulo.replace(/ /g, "_"))}?redirect=false`);
  if (j.__nao_encontrado) return { inexistente: true };
  return { tipo: j.type ?? null, titulo: j.title ?? null, item: j.wikibase_item ?? null, texto: j.extract ?? null, revisao: j.revision ?? null, data: j.timestamp ?? null, url: j.content_urls?.desktop?.page ?? null };
});

// ---------- 6. CTFB: hábitat e modo de vida ----------
async function perfisCtfb() {
  const manifesto = JSON.parse(await readFile(join(RAIZ, "dados", "referencias", "ctfb.json"), "utf8"));
  const zip = unzipSync(new Uint8Array(await readFile(join(RAIZ, manifesto.arquivos[0].caminho_local))), { filter: (f) => f.name === "speciesprofile.txt" });
  const linhas = strFromU8(zip["speciesprofile.txt"]).split(/\r?\n/);
  const [cab, ...resto] = linhas;
  if (cab.trim() !== "id\tlifeForm\thabitat") throw new Error(`cabeçalho inesperado no speciesprofile do CTFB: ${cab}`);
  const mapa = new Map();
  for (const l of resto) {
    if (!l.trim()) continue;
    const [id, vida, habitat] = l.split("\t");
    const separar = (v) => (v ?? "").split(";").map((x) => x.trim()).filter(Boolean);
    mapa.set(id, { modos_de_vida: separar(vida), habitats: separar(habitat) });
  }
  return { mapa, versao: manifesto.versao, doi: manifesto.doi, licenca: manifesto.licenca, citacao: manifesto.citacao };
}

// ---------- execução ----------
const lista = JSON.parse(await readFile(join(PASTA, "especies.json"), "utf8"));
const { gerado_em: exportadoEm, origem } = lista;
const TODAS = process.argv.includes("--todas");
const especies = TODAS ? lista.especies : lista.especies.filter((e) => e.recorte_prioritario);
console.log(`espécies: ${especies.length}${TODAS ? " (base inteira)" : " (recorte prioritário: com registros públicos ou nome popular)"}`);
const generos = new Set(lista.especies.map((e) => e.nome.split(" ")[0]));

console.log("1. GBIF: chaves");
limite = CONCORRENCIA_GBIF;
const chaveDe = new Map();
await emParalelo(especies, async (e) => {
  try { chaveDe.set(e.id, await resolverChave(e)); } catch (err) { await falha("gbif", e.id, err); chaveDe.set(e.id, { pendente: "falha ao consultar o GBIF" }); }
}, "GBIF");

console.log("2. Wikidata");
limite = CONCORRENCIA;
// Ordenadas: os lotes (e o cache deles) ficam iguais de uma execução para outra.
const chaves = [...new Set([...chaveDe.values()].filter((c) => c.chave).map((c) => c.chave))].sort();
const porChave = await wikidataPorChaves(chaves);
const itemDe = new Map();
for (const e of especies) {
  const c = chaveDe.get(e.id);
  if (!c?.chave) continue;
  const w = porChave.get(c.chave);
  if (!w || w.falha) continue;
  const itens = [...new Set(w.linhas.map((l) => l.item))];
  if (itens.length !== 1) continue;
  const nomes = new Set(w.linhas.map((l) => l.nome).filter(Boolean));
  const ranks = new Set(w.linhas.map((l) => l.rank).filter(Boolean));
  if (!nomes.has(e.nome) || (ranks.size && !ranks.has("Q7432"))) continue;
  itemDe.set(e.id, { qid: itens[0], imagens: [...new Set(w.linhas.map((l) => l.img).filter(Boolean))], pt: w.linhas.find((l) => l.pt)?.pt ?? null });
}

console.log("3. Commons");
const meta = await metadadosCommons([...new Set([...itemDe.values()].flatMap((i) => i.imagens))]);

console.log("3b. Commons: texto dos arquivos (lugar, espécime, nomes citados)");
await conferirTexto([...meta.keys()]);
console.log("3c. GBIF: nomes científicos citados nos arquivos");
limite = CONCORRENCIA_GBIF;
const proprioDe = new Map(especies.map((e) => [e.id, new Set([e.nome, ...(e.sinonimos ?? [])].map((n) => n.split(/s+/).slice(0, 2).join(" ").toLowerCase()))]));
const citados = new Set();
for (const [id, i] of itemDe) for (const t of i.imagens) for (const n of textoDe.get(t)?.binomios ?? []) if (!proprioDe.get(id)?.has(n.toLowerCase())) citados.add(n);
console.log(`  nomes a conferir: ${citados.size}`);
await conferirNomesCitados([...citados]);
limite = CONCORRENCIA;

console.log("4. iNaturalist (GBIF)");
limite = CONCORRENCIA_GBIF;
const inat = new Map();
// Só para espécies sem foto aceita do Commons (o GBIF limita consultas simultâneas a esse serviço), começando pelas que
// têm mais registros em Mato Grosso; respostas já guardadas no cache valem para todas.
const temCommons = (e) => (itemDe.get(e.id)?.imagens ?? []).some((t) => meta.has(t) && avaliarCommons(e, meta.get(t), generos).imagem);
const paraInat = especies.filter((e) => !e.sensivel && chaveDe.get(e.id)?.chave && !temCommons(e)).sort((a, b) => b.registros - a.registros);
console.log(`  espécies sem foto aceita do Commons: ${paraInat.length}`);
await emParalelo(paraInat, async (e) => {
  const chave = chaveDe.get(e.id).chave;
  try { inat.set(e.id, fotosDoInat(e, chave, await fotosInat(chave))); } catch (err) { await falha("inat", chave, err); }
}, "iNaturalist");

console.log("5. Wikipédia");
limite = CONCORRENCIA;
const wiki = new Map();
await emParalelo([...itemDe.entries()].filter(([, i]) => i.pt), async ([id, i]) => {
  try {
    const r = await resumoWikipedia(i.pt);
    // Só o artigo do MESMO item (um redirecionamento para o gênero, por exemplo, tem outro item) e com texto.
    if (!r.inexistente && r.tipo === "standard" && r.item === i.qid && r.texto && r.texto.length >= 80) wiki.set(id, r);
  } catch (err) { await falha("ptwiki", i.pt, err); }
}, "Wikipédia");

console.log("6. CTFB");
const ctfb = await perfisCtfb();

// Fotos usadas em mais de uma espécie (mesmo arquivo ou mesma foto do iNaturalist) não identificam nenhuma: ficam de fora.
const candidatas = new Map();
const decisoes = [];
for (const e of especies) {
  const item = itemDe.get(e.id);
  const commons = (item?.imagens ?? []).map((t) => (meta.has(t) ? { arquivo: t, ...avaliarCommons(e, meta.get(t), generos) } : { arquivo: t, recusa: "falha ao consultar o Commons" }));
  const lista = [...commons.filter((c) => c.imagem), ...(inat.get(e.id) ?? [])].sort((a, b) => a.nivel - b.nivel);
  candidatas.set(e.id, lista);
  decisoes.push({ id: e.id, nome: e.nome, chave: chaveDe.get(e.id), qid: item?.qid ?? null, commons_recusadas: commons.filter((c) => c.recusa).map((c) => `${c.arquivo}: ${c.recusa}`) });
}
const usos = new Map();
for (const lista of candidatas.values()) for (const f of new Set(lista.map((c) => c.imagem.url))) usos.set(f, (usos.get(f) ?? 0) + 1);

const saida = {};
const contagem = { especies: especies.length, com_chave_gbif: 0, com_item_wikidata: 0, com_imagem: 0, imagem_commons: 0, imagem_inaturalist: 0, com_descricao: 0, com_perfil_ctfb: 0, sensiveis_sem_imagem_automatica: 0, por_grupo: {} };
for (const e of especies) {
  const g = (contagem.por_grupo[e.grupo] ??= { especies: 0, com_imagem: 0, com_descricao: 0, com_perfil_ctfb: 0 });
  g.especies++;
  const chave = chaveDe.get(e.id)?.chave ?? null;
  if (chave) contagem.com_chave_gbif++;
  const item = itemDe.get(e.id);
  if (item) contagem.com_item_wikidata++;
  const vistas = new Set();
  const fotos = (candidatas.get(e.id) ?? []).filter((c) => usos.get(c.imagem.url) === 1 && !vistas.has(c.imagem.url) && vistas.add(c.imagem.url)).map((c) => c.imagem);
  const w = wiki.get(e.id);
  const p = e.ctfb_taxon_id ? ctfb.mapa.get(String(e.ctfb_taxon_id)) : null;
  const perfil = p && (p.habitats.length || p.modos_de_vida.length)
    ? { ...p, taxon_id: String(e.ctfb_taxon_id), fonte: "Catálogo Taxonômico da Fauna do Brasil (JBRJ)", versao: ctfb.versao, licenca: "CC BY 4.0", doi: ctfb.doi, citacao: ctfb.citacao }
    : null;
  if (e.sensivel && !fotos.length) contagem.sensiveis_sem_imagem_automatica++;
  if (!fotos.length && !w && !perfil) continue;
  if (fotos.length) { contagem.com_imagem++; g.com_imagem++; contagem[fotos[0].fonte === "wikimedia-commons" ? "imagem_commons" : "imagem_inaturalist"]++; }
  if (w) { contagem.com_descricao++; g.com_descricao++; }
  if (perfil) { contagem.com_perfil_ctfb++; g.com_perfil_ctfb++; }
  saida[`${e.referencia}:${e.taxon_id}`] = {
    nome: e.nome,
    gbif: chave, wikidata: item?.qid ?? null,
    imagens: fotos.slice(0, 1 + FOTOS_EXTRAS),
    descricao: w ? { texto: w.texto, titulo: w.titulo, url: w.url, revisao: w.revisao, data: w.data?.slice(0, 10) ?? null, licenca: "CC BY-SA 4.0", licenca_url: urlCc("by-sa", "4.0") } : null,
    fauna: perfil,
  };
}

const arquivo = {
  gerado_em: CONSULTADO_EM,
  lista_de_especies: { exportada_em: exportadoEm, origem, recorte: TODAS ? "base inteira" : "com registros públicos ou nome popular" },
  metodo: "scripts/enriquecimento/enriquecer.mjs — ver docs/dados/COBERTURA_ENRIQUECIMENTO.md",
  especies: saida,
};
await mkdir(join(RAIZ, "lib", "conteudo", "enriquecimento"), { recursive: true });
await writeFile(SAIDA, JSON.stringify(arquivo));
await writeFile(join(PASTA, "decisoes.json"), JSON.stringify(decisoes, null, 1));
await writeFile(join(PASTA, "resumo.json"), JSON.stringify({ ...contagem, falhas_de_consulta: falhas, consultado_em: CONSULTADO_EM }, null, 1));
console.log(JSON.stringify({ ...contagem, falhas_de_consulta: falhas }, null, 1));
