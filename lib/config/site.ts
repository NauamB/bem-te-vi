// Identidade e navegação do Bem-te-vi. Fonte única para textos institucionais repetidos.

export const site = {
  nome: "Bem-te-vi",
  titulo: "Bem-te-vi — Plataforma de Inteligência da Biodiversidade",
  assinatura: "Mato Grosso · Flora · Fauna · Fungos",
  descricao:
    "Encontre espécies de Mato Grosso pelo nome científico ou popular, conheça suas características e veja onde foram registradas, sempre com fonte e licença.",
  // Domínio oficial de produção (Vercel). Usado em metadados absolutos, robots.txt e sitemap.xml.
  url: "https://bem-te-vi-zeta.vercel.app",
  versao: "0.2.0",
  fase: "Projeto piloto em desenvolvimento — Mato Grosso",
  aviso:
    "Projeto independente em desenvolvimento. Não é serviço oficial de órgão público ou instituição. Os registros publicados vêm de fontes abertas citadas em cada página.",
} as const;

// Página única: abertura com a busca e, logo abaixo (#exploracao), resultados e mapa. /explorar e /mapa redirecionam
// para ela, com os mesmos parâmetros (next.config.ts): ?q=&grupo=&especie=&municipio=&de=&ate=&camada=.
export const rotas = {
  inicio: "/",
  exploracao: "/#exploracao",
  fontes: "/api/v1/fontes",
} as const;

// Endereço da exploração com uma busca, uma espécie no mapa ou um município (perfil, links de volta), já na área
// da exploração (#exploracao), abaixo da abertura.
export function enderecoExploracao(p: { q?: string; grupo?: string; especie?: number; municipio?: string } = {}) {
  const u = new URLSearchParams();
  if (p.q) u.set("q", p.q);
  if (p.grupo) u.set("grupo", p.grupo);
  if (p.especie) u.set("especie", String(p.especie));
  if (p.municipio) u.set("municipio", p.municipio);
  const s = u.toString();
  return s ? `/?${s}#exploracao` : "/#exploracao";
}

// Páginas públicas e indexáveis que existem hoje. Os perfis de espécie são alcançados pela busca.
// Não incluir rotas futuras.
export const rotasIndexaveis = [rotas.inicio] as const;
