# Bem-te-vi — Plataforma de Inteligência da Biodiversidade

*Mato Grosso · Flora · Fauna · Território*

Plataforma de inteligência da biodiversidade que conectará informações sobre espécies, ocorrências e territórios, com origem identificada para cada informação. Território inicial: Mato Grosso; arquitetura preparada para expansão nacional.

> **Estado: v0.2.0 — piloto (Fase 14).** Busca de espécies, perfil com o Assistente Bem-te-vi, mapa de registros e API pública, com dados reais de Mato Grosso (Flora e Funga do Brasil, GBIF, IBGE). Sem login nem área interna: estão fora do escopo do projeto.
>
> Projeto independente em desenvolvimento. Não é serviço oficial da SEMA-MT, do Governo de Mato Grosso, de universidade ou de qualquer instituição.

## O que existe

| Rota | Conteúdo |
|---|---|
| `/` | Página única. Abertura: fotografia de paisagem de Mato Grosso (com crédito e licença), título, busca por nome científico ou popular e sugestões. Logo abaixo (`#exploracao`): a mesma pesquisa com resultados e mapa; ao escolher uma espécie, ficha taxonômica no painel e Assistente Bem-te-vi abaixo do mapa; filtros de grupo, período, município e camada (municípios ou células de 0,1°); estado na URL: `?q=`, `grupo=`, `especie=`, `municipio=`, `de=`, `ate=`, `camada=celulas`. Fonte, licença e procedência ficam junto de cada dado (resultados, mapa, perfil e `/api/v1/fontes`), sem página institucional à parte |
| `/especies/{id}` | Perfil da espécie: nomes (com proveniência e tratamentos), características, classificação, registros por município, situação de conservação em três níveis, Assistente Bem-te-vi (`lib/assistente/`), fontes |
| `/explorar`, `/mapa` | Redirecionam (307) para `/`, com os mesmos parâmetros |
| `/api/v1/*` | API pública somente leitura (ver `docs/api/API_PUBLICA_V1.md`) |

## Requisitos e comandos

Node.js 26.x (definido em `.nvmrc` e em `engines` do `package.json`; testado com 26.13.0) e npm.

```bash
npm ci           # instala exatamente as versões do package-lock.json
npm run dev      # desenvolvimento em http://localhost:3000
npm run lint     # ESLint
npm run build    # build de produção
npm run start    # serve o build
npm run decoracao:gerar      # regenera as curvas de nível decorativas (public/decoracao/)
npm run decoracao:verificar  # confere se os SVGs decorativos estão atualizados (código 1 se não)
```

### Testes de ponta a ponta (Playwright)

Os testes rodam contra o servidor de produção local (`next start` em `127.0.0.1:3200`), nunca contra a implantação pública.

```bash
npm run test:e2e:instalar  # instala o Chromium do Playwright (uma vez por máquina)
npm run test:e2e           # faz o build de produção e executa a suíte (tests/e2e/)
npm run test:e2e:report    # abre o relatório HTML da última execução (playwright-report/)
```

Resultados e relatórios (`test-results/`, `playwright-report/`) não são versionados.

### Integração contínua

`.github/workflows/ci.yml` executa, em cada push e pull request para `main`: `npm ci`, lint, verificação das decorações, build e a suíte de ponta a ponta. Não faz deploy; a publicação continua pela integração Git/Vercel.

Variáveis de ambiente: ver `.env.example` (nenhuma é obrigatória nesta fase; nunca versione `.env.local`).

## Tecnologia

Next.js 16.4 (App Router, Turbopack, Cache Components) · React 19.3 · TypeScript 5 · Tailwind CSS 4.3 · ESLint 9. Previstos: Supabase (Auth com Google, PostgreSQL + PostGIS, RLS) e hospedagem na Vercel.

## Estrutura

```
app/                  rotas (App Router)
  (publico)/          apresentação e observatório público (com cabeçalho e rodapé)
  (interno)/          ambiente interno (futuro: autenticação e perfis)
components/           layout/, navigation/, presentation/, ui/
lib/config/           identidade e navegação
lib/supabase/         configuração pública e organização prevista dos clientes
types/                tipos de domínio (natureza da informação)
supabase/migrations/  reservado; sem migrações nesta fase
public/brand/         marca (SVG próprio)
public/decoracao/     curvas de nível decorativas (SVG gerado por scripts/gerar-decoracao.mjs)
scripts/              utilitários de desenvolvimento (sem dependências)
tests/                e2e/ (testes Playwright) e support/ (fixtures e larguras de tela)
.github/workflows/    integração contínua (ci.yml)
app/robots.ts, app/sitemap.ts   robots.txt e sitemap.xml (só páginas públicas existentes)
docs/                 produto/, arquitetura/, governanca/, dados/, RELATORIO_FASE_10C.md
```

## Documentação

- [Visão do produto](docs/produto/VISAO_PRODUTO.md)
- [Arquitetura inicial](docs/arquitetura/ARQUITETURA_INICIAL.md)
- [Princípios de governança](docs/governanca/PRINCIPIOS_DE_GOVERNANCA.md)
- [Estratégia de dados](docs/dados/ESTRATEGIA_DE_DADOS.md)
- [Relatório da Fase 10C](docs/RELATORIO_FASE_10C.md)

## Licença

**Não definida.** Até a decisão dos titulares, nenhum direito de uso é concedido a terceiros.
