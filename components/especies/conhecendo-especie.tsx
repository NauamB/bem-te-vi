"use client";

// "Conhecendo a espécie": fotografia em destaque, nome popular e científico, características, hábitat, distribuição,
// descrição e fontes, a partir do perfil publicado pela API. Cada bloco vem de uma fonte identificada, com licença e
// natureza; o que nenhuma fonte traz é dito com clareza, nunca preenchido. Fotografias, descrição (Wikipédia) e modo de
// vida da fauna (CTFB) vêm de `conhecer` (arquivo de enriquecimento lido pelo servidor); forma de vida, substrato, vegetação e
// domínios da flora, da Flora e Funga do Brasil, já no perfil.
import { useState } from "react";
import type { Perfil } from "@/components/especies/perfil-especie";
import { UF } from "@/components/especies/situacao-taxonomica";
import { SimboloGrupo, visualDoGrupo } from "@/components/ui/grupo";
import { formatoNumero, valorInformado } from "@/lib/cliente/api-publica";
import { imagens as paisagens, type ImagemPaisagem } from "@/lib/conteudo/imagens";
import { nomeParaExibir, partesDoNome } from "@/lib/conteudo/nomes-populares";
import type { ImagemEspecie } from "@/types/conhecer";

const ROTULO = "font-mono text-[0.68rem] font-medium uppercase tracking-[0.14em]";
// Links com 44 px de altura para toque. Nos créditos, os dados (obra, autoria e fonte, licença) ficam cada um numa linha
// de mesma altura (LINHA_COM_LINK), em vez de links no meio do texto, que abriam espaços irregulares entre as linhas.
const LINK = "inline-flex min-h-11 items-center font-semibold text-verde-800 underline underline-offset-2 hover:text-verde-950";
const LINHA_COM_LINK = "flex min-h-11 flex-wrap items-center gap-x-1";
const LINK_LONGO = `${LINK} min-w-0 break-words [overflow-wrap:anywhere]`;

const NOME_FONTE_IMAGEM: Record<ImagemEspecie["fonte"], string> = { "wikimedia-commons": "Wikimedia Commons", inaturalist: "iNaturalist" };

// Rótulos legíveis dos códigos do CTFB (speciesprofile: lifeForm e habitat), sem acrescentar informação.
const MODO_DE_VIDA: Record<string, string> = {
  VIDA_LIVRE_INDIVIDUAL: "Vida livre", COLONIAL: "Colonial", SESSIL: "Séssil (fixo ao substrato)", EUSSOCIAL: "Eussocial",
  HERBIVORO: "Herbívoro", PREDADOR: "Predador", ONIVORO: "Onívoro", DETRITIVORO: "Detritívoro", HEMATOFAGO: "Hematófago",
  ENDOPARASITO: "Endoparasita", ECTOPARASITO: "Ectoparasita", ENDOPARASITOIDE: "Endoparasitoide", ECTOPARASITOIDE: "Ectoparasitoide",
  SIMBIONTE: "Simbionte", COMENSAL: "Comensal", MUTUALISTA: "Mutualista", PARASITOIDE: "Parasitoide",
};
const AMBIENTE: Record<string, { rotulo: string; texto: string }> = {
  TERRESTRE: { rotulo: "Terrestre", texto: "vive em ambiente terrestre" },
  AGUA_DOCE: { rotulo: "Água doce", texto: "rios, lagos e outras águas continentais" },
  MARINHO: { rotulo: "Marinho", texto: "ambiente marinho" },
  ARBOREO: { rotulo: "Arborícola", texto: "vive sobre árvores" },
  FOSSORIAL: { rotulo: "Fossorial", texto: "vive no solo ou sob ele" },
  SALOBRO: { rotulo: "Água salobra", texto: "estuários e águas de salinidade intermediária" },
};
const legivel = (codigo: string, mapa: Record<string, string>) => mapa[codigo] ?? codigo.charAt(0) + codigo.slice(1).toLowerCase().replace(/_/g, " ");

// Paisagens ilustrativas (Mato Grosso) dos domínios declarados: nunca registro da espécie.
const PAISAGEM_DO_DOMINIO: Record<string, ImagemPaisagem> = { Amazônia: paisagens.amazonia, Cerrado: paisagens.cerrado, Pantanal: paisagens.pantanal };

const endemismo = (v: string) => (/^n[aã]o/i.test(v) ? "Não endêmica do Brasil" : /^endemica|^endêmica/i.test(v) ? "Endêmica do Brasil" : v);

// Nome popular em destaque: entre os nomes que a REFERÊNCIA traz (cada parte de uma lista do CTFB conta como um
// nome), o que aparece primeiro na abertura do artigo da Wikipédia da MESMA espécie (o mais conhecido, quando há
// artigo); senão, o primeiro em português da referência. O texto da enciclopédia só escolhe entre nomes já
// documentados; nunca cria um. Exibido com inicial maiúscula e, se a fonte traz as duas grafias, com acento.
const comparavel = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z]+/g, " ").trim();
export function nomePopularPrincipal(perfil: Perfil) {
  const e = perfil.especie;
  const d = perfil.conhecer?.descricao;
  const abertura = d ? ` ${comparavel(d.texto.slice(0, 160))} ` : "";
  const posicao = (nome: string) => (comparavel(nome).length >= 3 ? abertura.indexOf(` ${comparavel(nome)} `) : -1);
  const todos = e.nomes_populares.map((n) => n.nome);
  const partes = e.nomes_populares.flatMap((n) => partesDoNome(n.nome));
  const pelaEnciclopedia = partes.filter((p) => posicao(p) >= 0).sort((a, b) => posicao(a) - posicao(b))[0];
  const escolhido = pelaEnciclopedia ?? (e.nomes_populares.find((n) => n.idioma_iso === "pt") ?? e.nomes_populares[0])?.nome;
  return escolhido ? nomeParaExibir(escolhido, { alternativas: todos }) : null;
}

function Cartao({ titulo, children, className = "" }: { titulo: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={`min-w-0 break-words rounded-2xl border border-linha bg-white p-4 shadow-cartao sm:p-5 ${className}`}>
      <h3 className={`${ROTULO} text-laranja-600`}>{titulo}</h3>
      <div className="mt-3">{children}</div>
    </section>
  );
}

function Fonte({ children }: { children: React.ReactNode }) {
  return <p className="mt-3 text-xs leading-relaxed text-tinta-600">{children}</p>;
}

function Ausente({ children }: { children: React.ReactNode }) {
  return <p className="rounded-xl bg-papel-100 px-3 py-2.5 text-sm leading-relaxed text-tinta-600">{children}</p>;
}

function Caracteristica({ titulo, valor, detalhe }: { titulo: string; valor: string; detalhe?: string }) {
  return (
    <div className="rounded-xl bg-papel-50 p-3">
      <dt className="flex items-center gap-2 text-xs font-semibold text-tinta-600">
        <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-laranja-400" />
        {titulo}
      </dt>
      <dd className="mt-1 font-semibold leading-snug text-verde-950">{valor}</dd>
      {detalhe && <dd className="mt-0.5 text-xs leading-snug text-tinta-600">{detalhe}</dd>}
    </div>
  );
}

// Crédito completo da fotografia: obra (link), autor, fonte, licença (link), como foi ligada à espécie e a exibição.
function CreditoFoto({ imagem }: { imagem: ImagemEspecie }) {
  return (
    <div className="mt-2 text-xs leading-relaxed text-tinta-600" data-credito-foto>
      <p className={LINHA_COM_LINK}>
        <span>{imagem.tipo === "ilustracao" ? "Ilustração" : "Foto"}:</span>{" "}
        <a href={imagem.pagina} rel="noopener" target="_blank" className={LINK_LONGO}>
          {imagem.titulo ? `“${imagem.titulo}”` : "ver na fonte"}
        </a>
      </p>
      <p className={LINHA_COM_LINK}>
        de {imagem.autor}, via {NOME_FONTE_IMAGEM[imagem.fonte]}
      </p>
      <p className={LINHA_COM_LINK}>
        <span>Licença:</span>{" "}
        <a href={imagem.licenca_url} rel="license noopener" target="_blank" className={LINK}>
          {imagem.licenca}
        </a>
      </p>
      <p>Exibida inteira, sem cortes nem outras alterações, na miniatura fornecida pela própria fonte.</p>
      {imagem.curadoria?.cativeiro && (
        <p className="mt-0.5 font-medium text-tinta-700" data-cativeiro>
          Animal em cativeiro{imagem.curadoria.local ? ` (${imagem.curadoria.local})` : ""}: a foto não indica onde a espécie vive na natureza.
        </p>
      )}
      <p className="mt-0.5 text-tinta-500">
        Ligação com a espécie: {imagem.vinculo}
        {imagem.curadoria ? "." : "; feita automaticamente, sem revisão individual."}
      </p>
    </div>
  );
}

export function FotoEspecie({ perfil, nome }: { perfil: Perfil; nome: string }) {
  const lista = perfil.conhecer?.imagens ?? [];
  const [atual, setAtual] = useState(0);
  const [falhas, setFalhas] = useState<string[]>([]);
  const visiveis = lista.filter((i) => !falhas.includes(i.url));
  const imagem = visiveis[Math.min(atual, visiveis.length - 1)];
  const e = perfil.especie;
  if (!imagem) {
    const motivo = e.sensivel
      ? "Espécie com localização protegida: só entram fotografias sem coordenadas e sem nenhum lugar citado mais preciso que o país, e nenhuma com licença aberta foi encontrada nas fontes consultadas."
      : perfil.conhecer?.disponivel === false
        ? "As fontes de fotografia ainda não foram consultadas para esta espécie."
        : "Nenhuma fotografia com licença aberta e identificação confirmada pelo identificador do táxon foi encontrada nas fontes consultadas (Wikimedia Commons, via Wikidata, e iNaturalist, via GBIF).";
    return (
      <div className="flex aspect-[4/3] w-full min-w-0 flex-col items-center justify-center gap-4 rounded-2xl border border-dashed border-linha bg-papel-100 p-6 text-center" data-sem-foto>
        <SimboloGrupo grupo={e.grupo} tamanho="h-20 w-20" />
        <p className="max-w-sm text-sm leading-relaxed text-tinta-600">{motivo}</p>
      </div>
    );
  }
  return (
    <figure className="min-w-0">
      <div className="relative aspect-[4/3] w-full overflow-hidden rounded-2xl bg-papel-100 shadow-cartao">
        {/* Miniatura servida pela própria fonte (Commons ou iNaturalist): sem cópia no Bem-te-vi. Mostrada inteira (object-contain),
            sem recorte: nenhuma adaptação da obra, e a cláusula "compartilha igual" da CC BY-SA não é acionada. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          key={imagem.url}
          src={imagem.url}
          alt={`${imagem.tipo === "ilustracao" ? "Ilustração" : "Fotografia"} de ${nome}`}
          referrerPolicy="no-referrer"
          className={`h-full w-full object-contain ${imagem.tipo === "ilustracao" ? "p-2" : ""}`}
          onError={() => setFalhas((f) => [...f, imagem.url])}
          data-foto-especie
        />
      </div>
      {visiveis.length > 1 && (
        <ul className="mt-2 flex gap-2" aria-label="Outras imagens da espécie">
          {visiveis.map((i, n) => (
            <li key={i.url}>
              <button
                type="button"
                onClick={() => setAtual(n)}
                aria-label={`Imagem ${n + 1} de ${visiveis.length}`}
                aria-pressed={i.url === imagem.url}
                className={`block h-14 w-16 overflow-hidden rounded-lg ring-2 transition ${i.url === imagem.url ? "ring-laranja-500" : "ring-transparent hover:ring-verde-300"}`}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={i.url} alt="" referrerPolicy="no-referrer" loading="lazy" className="h-full w-full bg-papel-100 object-contain" onError={() => setFalhas((f) => [...f, i.url])} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <figcaption>
        <CreditoFoto imagem={imagem} />
      </figcaption>
    </figure>
  );
}

function CreditoPaisagem({ imagem }: { imagem: ImagemPaisagem }) {
  return (
    <div className="mt-1.5 text-[0.7rem] leading-snug text-tinta-600">
      <p>Paisagem ilustrativa ({imagem.local}), não registro da espécie.</p>
      <p className={LINHA_COM_LINK}>
        <a href={imagem.fonte} rel="noopener" target="_blank" className={LINK_LONGO}>
          “{imagem.obra}”
        </a>
      </p>
      <p className={LINHA_COM_LINK}>de {imagem.autor}, via Wikimedia Commons</p>
      <p className={LINHA_COM_LINK}>
        <span>Licença:</span>{" "}
        <a href={imagem.urlLicenca} rel="license noopener" target="_blank" className={LINK}>
          {imagem.licenca}
        </a>
      </p>
      <p>{imagem.alteracoes}.</p>
    </div>
  );
}

// Características, hábitat, distribuição, descrição e fontes (sem foto nem nomes): usado também no perfil completo.
export function BlocosConhecer({ perfil, mapaHref }: { perfil: Perfil; mapaHref?: string }) {
  const e = perfil.especie;
  const c = perfil.conhecer;
  const referencia = `${perfil.referencia.nome ?? perfil.referencia.codigo}${perfil.referencia.versao ? `, versão ${perfil.referencia.versao}` : ""}`;
  const flora = e.grupo === "flora" || perfil.referencia.codigo === "flora-funga-brasil";
  const formas = e.perfil?.formas_de_vida ?? [];
  const substratos = e.perfil?.habitats ?? [];
  const vegetacao = e.perfil?.vegetacao ?? [];
  const dominios = [...new Set(e.distribuicao.flatMap((d) => d.dominios))];
  const origens = [...new Set(e.distribuicao.map((d) => d.origem).filter((v): v is string => Boolean(v)))];
  const endemismos = [...new Set(e.distribuicao.map((d) => d.endemismo).filter((v): v is string => Boolean(v)))];
  const fauna = c?.fauna ?? null;
  const modos = fauna?.modos_de_vida ?? [];
  const ambientes = fauna?.habitats ?? [];
  const ufsFlora = [...new Set(e.distribuicao.map((d) => d.local).filter((l) => /^BR-[A-Z]{2}$/.test(l)))];
  const ufsDeclaradas = [...new Set((e.distribuicao_declarada ?? []).map((d) => d.uf))];
  const ufs = ufsFlora.length ? ufsFlora : ufsDeclaradas;
  const fonteUfs = ufsFlora.length ? referencia : (e.distribuicao_declarada?.[0]?.fonte_nome ?? null);
  const fonteCtfb = fauna ? `${fauna.fonte}, ${fauna.versao} (${fauna.licenca}, doi:${fauna.doi})` : null;

  const caracteristicas: { titulo: string; valor: string; detalhe?: string }[] = [];
  if (formas.length) caracteristicas.push({ titulo: "Forma de vida", valor: formas.join(", ") });
  if (substratos.length) caracteristicas.push({ titulo: "Onde cresce (substrato)", valor: substratos.join(", ") });
  if (origens.length) caracteristicas.push({ titulo: "Origem no Brasil", valor: origens.join(", ") });
  if (endemismos.length) caracteristicas.push({ titulo: "Endemismo", valor: endemismos.map(endemismo).join(", ") });
  if (modos.length) caracteristicas.push({ titulo: "Modo de vida", valor: modos.map((m) => legivel(m, MODO_DE_VIDA)).join(", ") });

  return (
    <div className="grid items-start gap-4 lg:grid-cols-2">
      <Cartao titulo="Características">
        {caracteristicas.length ? (
          <>
            <dl className="grid gap-2 sm:grid-cols-2">
              {caracteristicas.map((x) => (
                <Caracteristica key={x.titulo} {...x} />
              ))}
            </dl>
            <Fonte>
              Fonte: {[formas.length || substratos.length || origens.length || endemismos.length ? referencia : null, modos.length ? fonteCtfb : null].filter(Boolean).join("; ")}.
              Natureza: dado original da referência, com rótulos legíveis no lugar dos códigos.
            </Fonte>
          </>
        ) : (
          <Ausente>
            {flora
              ? `A ${referencia} não informa forma de vida, substrato, origem nem endemismo desta espécie.`
              : fauna === null
                ? `Nenhuma característica disponível nas fontes consultadas: a espécie não tem perfil no Catálogo Taxonômico da Fauna do Brasil, e a referência taxonômica desta espécie (${perfil.referencia.nome ?? perfil.referencia.codigo}) não traz características.`
                : "O Catálogo Taxonômico da Fauna do Brasil não informa o modo de vida desta espécie."}{" "}
            Medidas e aparência só aparecem aqui quando uma fonte identificável as traz.
          </Ausente>
        )}
      </Cartao>

      <Cartao titulo="Hábitat">
        {vegetacao.length || dominios.length || ambientes.length ? (
          <>
            {ambientes.length > 0 && (
              <ul className="grid gap-2 sm:grid-cols-2">
                {ambientes.map((a) => {
                  const x = AMBIENTE[a];
                  return (
                    <li key={a} className="rounded-xl bg-agua-50 p-3">
                      <p className="font-semibold text-verde-950">{x?.rotulo ?? legivel(a, {})}</p>
                      {x && <p className="text-xs text-tinta-600">{x.texto}</p>}
                    </li>
                  );
                })}
              </ul>
            )}
            {dominios.length > 0 && (
              <div>
                <p className="text-xs font-semibold text-tinta-600">Domínios fitogeográficos (Brasil)</p>
                <ul className="mt-1.5 flex flex-wrap gap-1.5">
                  {dominios.map((d) => (
                    <li key={d} className="rounded-full bg-verde-50 px-2.5 py-0.5 text-sm font-semibold text-verde-950">
                      {d}
                    </li>
                  ))}
                </ul>
                {/* Paisagens de Mato Grosso só para os domínios que têm foto no site; as demais ficam só no nome. */}
                {dominios.some((d) => PAISAGEM_DO_DOMINIO[d]) && (
                  <ul className="mt-3 grid gap-3 sm:grid-cols-3 lg:grid-cols-2 xl:grid-cols-3">
                    {dominios.filter((d) => PAISAGEM_DO_DOMINIO[d]).map((d) => {
                      const foto = PAISAGEM_DO_DOMINIO[d];
                      return (
                        <li key={d} className="min-w-0">
                          <div className="relative aspect-[4/3] overflow-hidden rounded-xl">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={foto.arquivo} alt={foto.alt} loading="lazy" className="h-full w-full object-cover" />
                            <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent px-3 pb-2 pt-6 text-sm font-semibold text-white">{d}</span>
                          </div>
                          <CreditoPaisagem imagem={foto} />
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            )}
            {vegetacao.length > 0 && (
              <div className="mt-3">
                <p className="text-xs font-semibold text-tinta-600">Tipos de vegetação</p>
                <ul className="mt-1.5 flex flex-wrap gap-1.5">
                  {vegetacao.map((v) => (
                    <li key={v} className="rounded-full bg-verde-50 px-2.5 py-0.5 text-sm text-verde-900">
                      {v}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <Fonte>
              Fonte: {[dominios.length || vegetacao.length ? `${referencia} (domínios fitogeográficos e vegetação no Brasil)` : null, ambientes.length ? fonteCtfb : null].filter(Boolean).join("; ")}.
              Natureza: dado original declarado pela referência para o Brasil; não é registro de ocorrência.
            </Fonte>
          </>
        ) : (
          <Ausente>
            {flora
              ? `A ${referencia} não informa domínios nem tipos de vegetação desta espécie.`
              : "Nenhuma informação de hábitat nas fontes consultadas para esta espécie (Catálogo Taxonômico da Fauna do Brasil e taxonomia do GBIF)."}
          </Ausente>
        )}
      </Cartao>

      <Cartao titulo="Distribuição">
        <ul className="space-y-2 text-sm leading-relaxed text-tinta-800">
          <li>
            {/* O Bem-te-vi carregou das referências só a declaração para Mato Grosso (21/12/2026: todas as linhas são BR-MT);
                por isso não se contam estados: ausência de outros estados aqui não quer dizer que a espécie não ocorra neles. */}
            {ufs.length ? (
              <>
                {ufs.includes("BR-MT") ? "Declarada para Mato Grosso" : `Declarada para ${ufs.map((u) => UF[u] ?? u).join(", ")}`}
                {fonteUfs ? ` (fonte: ${fonteUfs}).` : "."}
                <span className="block text-xs text-tinta-600">
                  Natureza: distribuição declarada (dado original), não registro. O Bem-te-vi traz da referência só a declaração para Mato Grosso; a
                  distribuição nos outros estados está na própria fonte.
                </span>
              </>
            ) : (
              "Nenhuma declaração de ocorrência em Mato Grosso nas referências carregadas (ou a espécie não tem correspondência nelas)."
            )}
          </li>
          <li>
            {e.ocorrencias_publicas > 0 ? (
              <>
                Em Mato Grosso: {formatoNumero.format(e.ocorrencias_publicas)} {e.ocorrencias_publicas === 1 ? "registro público" : "registros públicos"} em{" "}
                {formatoNumero.format(e.municipios_com_registro)} {e.municipios_com_registro === 1 ? "município" : "municípios"}.
                {mapaHref && (
                  <span className="block">
                    <a href={mapaHref} className={LINK}>
                      mapa dos registros
                    </a>
                  </span>
                )}
              </>
            ) : (
              "Em Mato Grosso: nenhum registro público desta espécie na base do Bem-te-vi (o que não significa que ela não ocorra no estado)."
            )}
            <span className="block text-xs text-tinta-600">Fonte: registros do GBIF aprovados. Natureza: contagem derivada.</span>
          </li>
        </ul>
      </Cartao>

      <Cartao titulo="Descrição">
        {c?.descricao ? (
          <>
            <blockquote className="border-l-4 border-verde-200 pl-3 text-sm leading-relaxed text-tinta-800">{c.descricao.texto}</blockquote>
            <div className="mt-3 text-xs leading-relaxed text-tinta-600">
              <p className={LINHA_COM_LINK}>
                <span>Fonte: Wikipédia em português, artigo</span>{" "}
                <a href={c.descricao.url} rel="noopener" target="_blank" className={LINK_LONGO}>
                  “{c.descricao.titulo}”
                </a>
              </p>
              {c.descricao.revisao && (
                <p className={LINHA_COM_LINK}>
                  Revisão {c.descricao.revisao}
                  {c.descricao.data ? `, de ${c.descricao.data.split("-").reverse().join("/")}` : ""}
                </p>
              )}
              <p className={LINHA_COM_LINK}>
                <span>Licença:</span>{" "}
                <a href={c.descricao.licenca_url} rel="license noopener" target="_blank" className={LINK}>
                  {c.descricao.licenca}
                </a>
              </p>
              <p>
                Natureza: texto de enciclopédia colaborativa, reproduzido sem alteração; não é referência científica revisada nem foi conferido
                pelo Bem-te-vi. Ligado à espécie pelo item do Wikidata ({c.wikidata}).
              </p>
            </div>
          </>
        ) : (
          <Ausente>
            Descrição ainda não disponível nas fontes consultadas: nenhum artigo da Wikipédia em português ligado ao mesmo item do Wikidata
            desta espécie, e as referências taxonômicas carregadas não trazem descrição morfológica.
          </Ausente>
        )}
      </Cartao>
    </div>
  );
}

// Fontes de tudo o que a seção mostra, numa lista só e uma linha por fonte: o CTFB, quando é também a referência
// taxonômica, não se repete, e as licenças das fotos de uma mesma fonte ficam juntas.
function FontesConhecer({ perfil }: { perfil: Perfil }) {
  const c = perfil.conhecer;
  const r = perfil.referencia;
  const imagens = c?.imagens ?? [];
  const licencas = (fonte: ImagemEspecie["fonte"]) => [...new Set(imagens.filter((i) => i.fonte === fonte).map((i) => i.licenca))].join(", ");
  const viaCommons = [imagens.some((i) => i.fonte === "wikimedia-commons" && !i.curadoria) && "via Wikidata", imagens.some((i) => i.curadoria) && "aprovação humana individual"].filter(Boolean).join(" e ");
  const faunaNaReferencia = Boolean(c?.fauna) && r.codigo === "ctfb";
  const fontes = [
    `${r.nome ?? r.codigo}${r.versao ? `, versão ${r.versao}` : ""}${r.termos_de_uso ? ` (${r.termos_de_uso.split(". ")[0]})` : ""}: nomes, classificação, características${faunaNaReferencia ? ", hábitat, modo de vida" : ""} e distribuição declarada.${faunaNaReferencia ? ` ${c!.fauna!.citacao}` : ""}`,
    ...(c?.fauna && !faunaNaReferencia ? [`${c.fauna.citacao} (${c.fauna.licenca}): hábitat e modo de vida.`] : []),
    ...(licencas("wikimedia-commons") ? [`Wikimedia Commons: fotografias (${licencas("wikimedia-commons")}, ${viaCommons}).`] : []),
    ...(licencas("inaturalist") ? [`iNaturalist: fotografias (${licencas("inaturalist")}, observações com grau de pesquisa, via GBIF).`] : []),
    ...(c?.descricao ? ["Wikipédia em português (CC BY-SA 4.0): descrição."] : []),
    "GBIF: registros de ocorrência em Mato Grosso (downloads com DOI).",
  ];
  return (
    <section className="min-w-0 break-words rounded-2xl border border-linha bg-papel-50 p-4 sm:p-5">
      <h3 className={`${ROTULO} text-laranja-600`}>Fontes</h3>
      <ul className="mt-2 list-disc space-y-1 pl-4 text-xs leading-relaxed text-tinta-800">
        {fontes.map((f) => (
          <li key={f}>{f}</li>
        ))}
      </ul>
      <p className="mt-2 text-xs italic text-tinta-600">
        Conteúdo reunido de fontes abertas por identificadores do táxon (GBIF e Wikidata){c?.consultado_em ? `, consultadas em ${c.consultado_em.split("-").reverse().join("/")}` : ""}. Nada foi
        escrito pelo Bem-te-vi para completar lacunas.
      </p>
    </section>
  );
}

// Seção completa da exploração: foto em destaque e identificação lado a lado, depois os blocos.
export function ConhecendoEspecie({ perfil, popular, mapaHref, perfilHref }: { perfil: Perfil; popular?: string | null; mapaHref?: string; perfilHref?: string }) {
  const e = perfil.especie;
  // O nome que casou com a pesquisa (já tratado para exibição) ou o principal da espécie; com acento se a fonte o traz.
  const nomePopular = popular ? nomeParaExibir(popular, { alternativas: e.nomes_populares.map((n) => n.nome) }) : nomePopularPrincipal(perfil);
  const aceito = e.nomes_cientificos.find((n) => n.status === "aceito");
  const nome = e.classificacao_vigente?.nome ?? e.nome;
  const v = visualDoGrupo(e.grupo);
  const familia = valorInformado(e.classificacao_vigente?.classificacao.familia ?? e.classificacao.familia);
  return (
    <article aria-labelledby="conhecer-titulo" className="rounded-painel border border-linha bg-papel-50 p-4 shadow-cartao sm:p-6" data-especie-conhecer={e.id}>
      <p className={`${ROTULO} text-verde-700`}>Conhecendo a espécie</p>
      <div className="mt-3 grid gap-5 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <FotoEspecie key={e.id} perfil={perfil} nome={nomePopular ?? nome} />
        <div className="flex min-w-0 flex-col gap-4">
          <div className="break-words rounded-2xl border border-linha bg-white p-5 shadow-cartao">
            <p className={`${ROTULO} text-laranja-600`}>Nome popular</p>
            <h2 id="conhecer-titulo" className="mt-1 font-display text-3xl font-extrabold leading-tight tracking-[-0.02em] text-verde-950 sm:text-4xl">
              {nomePopular ?? <span className="text-xl font-semibold text-tinta-600">Sem nome popular nas fontes carregadas</span>}
            </h2>
            <p className={`${ROTULO} mt-4 text-laranja-600`}>Nome científico</p>
            <p className="mt-1 font-display text-xl italic text-verde-800 sm:text-2xl">
              {nome}
              {aceito?.autoria && <span className="ml-2 font-sans text-sm not-italic text-tinta-600">{aceito.autoria}</span>}
            </p>
            <p className="mt-3 flex flex-wrap items-center gap-2 text-sm text-tinta-600">
              <SimboloGrupo grupo={e.grupo} tamanho="h-7 w-7" />
              {v.rotulo}
              {familia ? ` · ${familia}` : ""}
            </p>
            {perfilHref && (
              <a href={perfilHref} className={`mt-3 text-sm ${LINK}`}>
                Abrir o perfil da espécie
              </a>
            )}
          </div>
          <FontesConhecer perfil={perfil} />
        </div>
      </div>
      <div className="mt-5">
        <BlocosConhecer perfil={perfil} mapaHref={mapaHref} />
      </div>
    </article>
  );
}

// Enquanto o perfil da espécie escolhida carrega: nada da espécie anterior fica na tela.
export function ConhecendoCarregando({ nome }: { nome?: string | null }) {
  return (
    <div role="status" className="rounded-painel border border-linha bg-papel-50 p-6 text-sm text-tinta-600">
      Carregando {nome ? <i>{nome}</i> : "a espécie"}…
    </div>
  );
}
