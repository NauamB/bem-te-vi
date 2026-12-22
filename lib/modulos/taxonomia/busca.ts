// Busca de espécies por nome científico, sinônimo ou nome popular, pelo início de qualquer palavra do nome.
// A chave é normalizada por chaveBusca (scripts/ingestao/texto.mjs), equivalente à função SQL que montou o índice
// (publico.busca_palavra): sem acento nem caixa, com hífen e espaço equivalentes.
// Ordem (Fase 18):
//   1. correspondência: exata, início do nome, início de outra palavra;
//   2. tipo do nome encontrado: nome científico aceito, nome popular, sinônimo (antes, um sinônimo como
//      "Tabebuia calderonii" vinha antes do nome aceito "Tabebuia aurea" só pela ordem alfabética da espécie);
//   3. espécies com registro público em Mato Grosso antes das sem registro. É presença de registro (sim ou não),
//      nunca a quantidade: o número de registros mede coleta, não abundância, e não ordena a lista;
//   4. nome científico e id.
// Cada espécie aparece uma vez, com o melhor nome encontrado segundo essa mesma ordem, e a ORIGEM desse nome: a fonte e
// a versão do nome popular encontrado, ou a referência taxonômica da espécie para nome científico e sinônimo.
import { chaveBusca } from "../../../scripts/ingestao/texto.mjs";
import type { Consultar } from "../../banco/tipos.ts";
import { numero } from "../valores.ts";
import { temViewsDaReferencia } from "./especie.ts";

// Cursor: [correspondência, tipo, sem registro (0 ou 1), nome, id], na ordem da lista.
export type CursorBusca = [number, number, number, string, number];
export type FiltroBusca = { termo: string; grupo?: string; limite: number; apos?: CursorBusca };

export const TERMO_MINIMO = 3;
export const CORRESPONDENCIA = ["exata", "inicio", "palavra"] as const;

// Letras do termo depois da normalização (sem os separadores): "i-p" tem 2, "---" tem 0.
export const letrasDoTermo = (termo: string) => chaveBusca(termo).replace(/ /g, "").length;

export const ehCursorBusca = (v: unknown): v is CursorBusca =>
  Array.isArray(v) && v.length === 5 && [0, 1, 2].includes(v[0]) && [0, 1, 2].includes(v[1]) && [0, 1].includes(v[2]) &&
  typeof v[3] === "string" && Number.isSafeInteger(v[4]) && v[4] > 0;

// Escapa os curingas do LIKE: o termo é sempre literal.
const prefixoLike = (termo: string) => `${termo.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

// Espécies com nome popular no índice de busca, por grupo (só o que a base tem; grupo sem nomes vale 0). Serve para a
// interface dizer, a partir dos dados, que um grupo não tem nomes populares (hoje, a fauna: a única fonte carregada é
// a Flora e Funga do Brasil; ver docs/dados/NOMES_POPULARES_FAUNA.md).
export async function coberturaNomesPopulares(consultar: Consultar) {
  const linhas = await consultar(
    `select e.grupo, count(distinct b.especie_id)::int as especies
     from publico.busca b join publico.especie e on e.id = b.especie_id
     where b.tipo = 'popular' group by e.grupo`,
  );
  const cobertura: Record<string, number> = { flora: 0, fauna: 0, fungos: 0 };
  for (const l of linhas) cobertura[String(l.grupo)] = numero(l.especies);
  return cobertura;
}

export async function buscarEspecies(consultar: Consultar, f: FiltroBusca) {
  const termo = chaveBusca(f.termo);
  // Família da classificação VIGENTE (a mesma da ficha e do perfil); a de publico.especie é a da referência anterior
  // (ex.: Astyanax, Characidae × Acestrorhamphidae). Onde a view não existe, fica a de publico.especie.
  const vigente = await temViewsDaReferencia(consultar);
  const linhas = await consultar(
    // Registros públicos contados UMA vez, só para as espécies encontradas (agregado de publico.ocorrencia). A coluna
    // publico.especie.ocorrencias é uma subconsulta por espécie: usada na ordem, custava ~70 ms por espécie encontrada
    // no banco local (10,6 s para "cactus", 149 espécies; Fase 19). O agregado custa ~140 ms qualquer que seja o termo.
    // A autoria do nome aceito é lida só para as linhas da página (lateral fora do limit).
    `with encontrados as (
       select distinct on (b.especie_id) b.especie_id, b.texto, b.tipo,
              case when b.chave = $1 then 0 when b.posicao = 0 then 1 else 2 end as correspondencia,
              case b.tipo when 'cientifico' then 0 when 'popular' then 1 else 2 end as ordem_tipo
       from publico.busca_palavra b
       where b.sufixo like $2 escape '\\'
       order by b.especie_id, correspondencia, ordem_tipo, b.texto
     ),
     registros as (
       select po.especie_id, count(*)::int as n
       from publico.ocorrencia po
       where po.especie_id in (select especie_id from encontrados)
       group by po.especie_id
     )
     select p.*, aceito.autoria, popular.nome as popular_nome, popular.idioma_iso as popular_idioma,
            popular.fonte_codigo as popular_fonte, popular.licenca as popular_licenca,
            origem_popular.fonte_codigo as origem_fonte, origem_popular.versao_fonte as origem_versao
     from (
       select e.id::int8 as id, e.nome, ${vigente ? "coalesce((select cv.familia from publico.classificacao_vigente cv where cv.especie_id = e.id limit 1), e.familia)" : "e.familia"} as familia, e.grupo, e.referencia, e.referencia_versao, e.sensivel, coalesce(r.n, 0) as ocorrencias_publicas,
              a.texto as nome_encontrado, a.tipo as tipo_encontrado, a.correspondencia, a.ordem_tipo, (coalesce(r.n, 0) = 0)::int as sem_registro
       from encontrados a
       join publico.especie e on e.id = a.especie_id
       left join registros r on r.especie_id = a.especie_id
       where ($3::text is null or e.grupo = $3)
         and ($4::int is null or (a.correspondencia, a.ordem_tipo, (coalesce(r.n, 0) = 0)::int, e.nome, e.id) > ($4::int, $5::int, $6::int, $7::text, $8::bigint))
       order by a.correspondencia, a.ordem_tipo, (coalesce(r.n, 0) = 0)::int, e.nome, e.id
       limit $9
     ) p
     left join lateral (
       select n.autoria from publico.nome_cientifico n where n.especie_id = p.id and n.status = 'aceito' order by n.id limit 1
     ) aceito on true
     -- Um nome popular documentado para mostrar junto do científico, com fonte e licença; só da associação registrada
     -- em publico.nome_popular, nunca por semelhança de texto. Se a busca achou a espécie por um nome popular, é esse
     -- nome (sem diferenciar maiúsculas); senão, português primeiro e ordem alfabética.
     left join lateral (
       select n.nome, n.idioma_iso, n.fonte_codigo, n.licenca from publico.nome_popular n
       where n.especie_id = p.id
       order by (p.tipo_encontrado = 'popular' and lower(n.nome) = lower(p.nome_encontrado)) desc,
                (n.idioma_iso = 'pt') desc nulls last, n.nome
       limit 1
     ) popular on true
     -- Origem do nome popular encontrado (o mesmo nome efetivo, sem diferenciar maiúsculas).
     left join lateral (
       select n.fonte_codigo, n.versao_fonte from publico.nome_popular n
       where p.tipo_encontrado = 'popular' and n.especie_id = p.id and lower(n.nome) = lower(p.nome_encontrado) limit 1
     ) origem_popular on true
     order by p.correspondencia, p.ordem_tipo, p.sem_registro, p.nome, p.id`,
    [termo, prefixoLike(termo), f.grupo ?? null, ...(f.apos ?? [null, null, null, null, null]), f.limite + 1],
  );
  const pagina = linhas.slice(0, f.limite).map((l) => ({
    id: numero(l.id),
    nome: String(l.nome),
    autoria: l.autoria === null ? null : String(l.autoria),
    familia: l.familia === null ? null : String(l.familia),
    grupo: String(l.grupo),
    referencia: String(l.referencia),
    sensivel: Boolean(l.sensivel),
    ocorrencias_publicas: numero(l.ocorrencias_publicas),
    nome_encontrado: String(l.nome_encontrado),
    tipo_encontrado: String(l.tipo_encontrado) as "cientifico" | "sinonimo" | "popular",
    correspondencia: CORRESPONDENCIA[numero(l.correspondencia)],
    origem_nome:
      l.tipo_encontrado === "popular"
        ? { fonte: l.origem_fonte === null || l.origem_fonte === undefined ? null : String(l.origem_fonte), versao: l.origem_versao === null || l.origem_versao === undefined ? null : String(l.origem_versao) }
        : { fonte: String(l.referencia), versao: l.referencia_versao === null ? null : String(l.referencia_versao) },
    nome_popular: l.popular_nome === null || l.popular_nome === undefined
      ? null
      : { nome: String(l.popular_nome), idioma: l.popular_idioma === null ? null : String(l.popular_idioma), fonte: String(l.popular_fonte), licenca: l.popular_licenca === null ? null : String(l.popular_licenca) },
  }));
  // Total de espécies encontradas (todas as páginas), só na primeira página: as seguintes reaproveitam o número.
  const total = f.apos
    ? null
    : numero(
        (
          await consultar(
            `select count(distinct b.especie_id)::int as n
             from publico.busca_palavra b join publico.especie e on e.id = b.especie_id
             where b.sufixo like $1 escape '\\' and ($2::text is null or e.grupo = $2)`,
            [prefixoLike(termo), f.grupo ?? null],
          )
        )[0]?.n ?? 0,
      );
  const ultimo = linhas.length > f.limite ? linhas[f.limite - 1] : undefined;
  return {
    termo_normalizado: termo,
    total,
    especies: pagina,
    proximo: ultimo
      ? ([numero(ultimo.correspondencia), numero(ultimo.ordem_tipo), numero(ultimo.sem_registro), String(ultimo.nome), numero(ultimo.id)] as CursorBusca)
      : null,
  };
}
