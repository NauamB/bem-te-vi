// Blocos da ficha que separam o que a base sabe sobre a espécie (Etapa 3): classificação vigente (e se é provisória),
// nome substituído numa versão nova da referência, distribuição DECLARADA pelo catálogo (texto, nunca mapa) e motivo
// da proteção geográfica. Usados na ficha da página única e no perfil completo. Dados de /api/v1/especies/{id}
// (migração 20261207120000); numa API sem esses campos, os blocos não aparecem.
import Link from "next/link";
import { Selo } from "@/components/ui/selo";

export type ClassificacaoVigente = {
  nome: string;
  autoria: string | null;
  classificacao: Record<"reino" | "filo" | "classe" | "ordem" | "familia" | "genero", string | null>;
  referencia: string;
  referencia_nome: string;
  referencia_versao: string | null;
  taxon_id: string | null;
  provisoria: boolean;
  familia_na_referencia_anterior: string | null;
};
export type DistribuicaoDeclarada = { uf: string; estabelecimento: string | null; natureza: "declarada"; fonte: string; fonte_nome: string; versao_fonte: string | null; licenca: string | null };
export type Protecao = {
  escopo: "global" | "nacional";
  categoria_nacional: string | null;
  fonte: string;
  versao_fonte: string | null;
  ato_normativo: string | null;
  data_ato: string | null;
  regra_versao: number | null;
  nivel_divulgacao: string | null;
};
export type Substituicao = { substituta_id: number; substituta_nome: string | null; fonte: string; fonte_nome: string; versao_fonte: string | null };
export type NomeAnterior = { especie_id: number; nome: string; aceito_ate: string | null; fonte: string; fonte_nome: string; versao_fonte: string | null };
export type ReferenciaVigente = {
  classificacao_vigente: ClassificacaoVigente | null;
  distribuicao_declarada: DistribuicaoDeclarada[];
  protecao: Protecao[];
  substituicao: Substituicao | null;
  // Nomes que eram aceitos e passaram a sinônimo DESTA espécie numa versão nova da referência (relação documentada).
  nomes_anteriores: NomeAnterior[];
};

// Espécie atual que substituiu outra(s): o nome anterior, o atual e a fonte. Nunca vem de candidata não aprovada.
export function AvisoNomeAnterior({ anteriores, atual }: { anteriores: NomeAnterior[]; atual: string }) {
  if (!anteriores.length) return null;
  return (
    <div role="note" className="rounded-xl border border-linha bg-papel-50 px-3 py-2 text-sm leading-relaxed text-tinta-800">
      <p className="font-semibold text-tinta-950">Nome anteriormente aceito</p>
      {anteriores.map((a) => (
        <p key={a.especie_id}>
          <i>{a.nome}</i> era o nome aceito na {a.fonte_nome}
          {a.aceito_ate ? ` até a versão ${a.aceito_ate}` : ""}; na versão {a.versao_fonte ?? "atual"}, o nome aceito é <i>{atual}</i>, e <i>{a.nome}</i> passou a sinônimo.
        </p>
      ))}
    </div>
  );
}

export const UF: Record<string, string> = {
  "BR-AC": "Acre", "BR-AL": "Alagoas", "BR-AP": "Amapá", "BR-AM": "Amazonas", "BR-BA": "Bahia", "BR-CE": "Ceará", "BR-DF": "Distrito Federal",
  "BR-ES": "Espírito Santo", "BR-GO": "Goiás", "BR-MA": "Maranhão", "BR-MT": "Mato Grosso", "BR-MS": "Mato Grosso do Sul", "BR-MG": "Minas Gerais",
  "BR-PA": "Pará", "BR-PB": "Paraíba", "BR-PR": "Paraná", "BR-PE": "Pernambuco", "BR-PI": "Piauí", "BR-RJ": "Rio de Janeiro", "BR-RN": "Rio Grande do Norte",
  "BR-RS": "Rio Grande do Sul", "BR-RO": "Rondônia", "BR-RR": "Roraima", "BR-SC": "Santa Catarina", "BR-SP": "São Paulo", "BR-SE": "Sergipe", "BR-TO": "Tocantins",
};
const dataBr = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");

export const SELO_PROVISORIA = "Classificação provisória (GBIF)";

// Espécie cujo nome aceito passou a sinônimo numa versão nova da referência: o id continua, a substituta é o caminho.
export function AvisoSubstituicao({ substituicao, nome, href }: { substituicao: Substituicao; nome: string; href: string }) {
  return (
    <div role="note" className="rounded-xl border border-laranja-300 bg-laranja-50 px-3 py-2 text-sm leading-relaxed text-tinta-800">
      <p className="font-semibold text-tinta-950">Nome substituído</p>
      <p>
        <i>{nome}</i> passou a sinônimo de <i>{substituicao.substituta_nome ?? "outra espécie"}</i> na {substituicao.fonte_nome}
        {substituicao.versao_fonte ? ` (${substituicao.versao_fonte})` : ""}. Os registros e os nomes desta espécie estão na espécie atual.
      </p>
      <Link href={href} className="inline-flex min-h-11 items-center font-semibold text-verde-800 underline underline-offset-2">
        Ver <i className="px-1">{substituicao.substituta_nome ?? "a espécie atual"}</i>
      </Link>
    </div>
  );
}

export function AvisoProvisoria() {
  return (
    <p className="rounded-xl bg-agua-50 px-3 py-2 text-xs leading-relaxed text-tinta-800">
      <Selo tom="laranja">{SELO_PROVISORIA}</Selo>{" "}
      Esta espécie ainda não tem correspondência exata no Catálogo Taxonômico da Fauna do Brasil: a classificação é a atribuída pelo GBIF às
      ocorrências, sem autoria.
    </p>
  );
}

// Distribuição DECLARADA: o que o catálogo afirma, não registro. Nunca vira ponto, contagem ou camada de mapa.
export function TextoDistribuicaoDeclarada({ lista }: { lista: DistribuicaoDeclarada[] }) {
  if (!lista.length) return null;
  const porFonte = new Map<string, DistribuicaoDeclarada[]>();
  for (const d of lista) porFonte.set(`${d.fonte_nome}|${d.versao_fonte ?? ""}`, [...(porFonte.get(`${d.fonte_nome}|${d.versao_fonte ?? ""}`) ?? []), d]);
  return (
    <div data-natureza="declarada">
      {[...porFonte.values()].map((ds) => (
        <p key={ds[0].fonte}>
          O {ds[0].fonte_nome}
          {ds[0].versao_fonte ? ` (${ds[0].versao_fonte})` : ""} declara a espécie em {[...new Set(ds.map((d) => UF[d.uf] ?? d.uf))].join(", ")}
          {ds.some((d) => d.estabelecimento === "introduced") ? " (como introduzida)" : ""}.
        </p>
      ))}
      <p className="mt-1 text-xs text-tinta-600">
        Natureza: distribuição declarada pelo catálogo (dado original, licença {lista[0].licenca ?? "não registrada"}). Não é registro de ocorrência
        e não aparece no mapa.
      </p>
    </div>
  );
}

// Linha da lista nacional associada à espécie (perfil, bloco conservacao.nacional): diz se a avaliação é de um táxon
// infraespecífico (subespécie ou variedade), e não da espécie inteira.
export type AvaliacaoNacionalResumo = { categoria: string; taxon_avaliado: string; metodo_associacao: string };

// Por que a localização dos registros é aproximada. A categoria global (IUCN) não é publicada: só o escopo.
export function textoProtecao(p: Protecao, nacional: AvaliacaoNacionalResumo[] = []) {
  if (p.escopo === "nacional") {
    const linhas = nacional.filter((n) => n.categoria === p.categoria_nacional);
    const infra = linhas.length > 0 && linhas.every((n) => n.metodo_associacao === "nome_exato_infraespecifico");
    const quem = infra ? ` para o táxon infraespecífico ${[...new Set(linhas.map((n) => n.taxon_avaliado))].join(", ")} (a espécie inteira não é avaliada; restrição preventiva da localização)` : "";
    return `${p.categoria_nacional ?? "categoria de ameaça"}${quem} na Lista Nacional Oficial de Espécies Ameaçadas${p.ato_normativo ? ` (${p.ato_normativo}` : ""}${p.data_ato ? `, publicada em ${dataBr(p.data_ato)})` : p.ato_normativo ? ")" : ""}`;
  }
  return "avaliação global com categoria de ameaça (Lista Vermelha da IUCN; a categoria não é publicada pelo Bem-te-vi)";
}

// semRegistros: a espécie não tem nenhum registro na base; a restrição é dita no condicional, sem sugerir registros ocultos.
export function MotivoProtecao({ protecao, nacional = [], semRegistros = false }: { protecao: Protecao[]; nacional?: AvaliacaoNacionalResumo[]; semRegistros?: boolean }) {
  if (!protecao.length) return null;
  const regra = protecao.find((p) => p.regra_versao)?.regra_versao;
  return (
    <div className="space-y-1" data-bloco="protecao">
      {semRegistros ? (
        <p>
          Caso existam registros aprovados desta espécie, eles serão apresentados <strong className="font-semibold">somente por município</strong>,
          sem célula, sem data exata e sem link para o registro de origem, porque ela tem:
        </p>
      ) : (
        <p>
          Os registros desta espécie aparecem <strong className="font-semibold">só por município</strong>, sem célula, sem data exata e sem link
          para o registro de origem, porque ela tem:
        </p>
      )}
      <ul className="list-disc space-y-0.5 pl-5">
        {protecao.map((p, i) => (
          <li key={i}>{textoProtecao(p, nacional)}</li>
        ))}
      </ul>
      <p className="text-xs text-tinta-600">
        Regra de divulgação geográfica{regra ? ` v${regra}` : ""} do Bem-te-vi: CR, EN ou VU na avaliação global ou nacional. Coordenadas exatas nunca são
        publicadas.
      </p>
    </div>
  );
}
