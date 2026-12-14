# Etapa 3: ficha taxonômica e integração funcional

**Data:** 07/12/2026. **Escopo:** código do site, API pública e testes, só local.
- Banco local: só leitura (nenhuma migração nova, nenhuma carga; a migração 20 não foi criada).
- Nada foi feito no Supabase, na Vercel ou no Git. O Gemini não foi chamado, e nenhuma candidata foi efetivada.

## 1. Arquivos

**Novos:**
- `components/especies/situacao-taxonomica.tsx`: blocos compartilhados (aviso de nome substituído, classificação provisória, distribuição declarada, motivo da proteção).
- `tests/e2e/etapa3-ficha.spec.ts`: critérios de aceite, em computador e celular.
- `scripts/auditoria/evidencias-etapa3.mjs` e o resultado `docs/dados/EVIDENCIAS_ETAPA3.json`: dados reais, só leitura.
- Este relatório.

**Alterados:**

| Arquivo | Mudança |
|---|---|
| `lib/modulos/taxonomia/especie.ts` | Perfil com `classificacao_vigente`, `distribuicao_declarada`, `protecao` e `substituicao`, só se as views da migração 19 existirem (conferência por função de consulta). Sem elas: `null` ou vazio, sem erro |
| `lib/modulos/taxonomia/busca.ts` | `origem_nome` (fonte e versão do nome encontrado) |
| `components/exploracao/especie-selecionada.tsx` | Ficha reescrita: avisos de nome substituído e de classificação provisória; classificação vigente com fonte; família anterior; sinônimos com autoria; "Registros em Mato Grosso" separado de "Distribuição declarada"; "Localização protegida" |
| `components/exploracao/exploracao.tsx` | Origem do nome nos resultados; motivo da proteção enviado ao mapa |
| `components/mapa/explorador-mapa.tsx` | Aviso "Visualização limitada ao município" com o motivo, para a espécie escolhida |
| `components/especies/perfil-especie.tsx` | Perfil completo com os mesmos blocos |
| `lib/assistente/{tipos,fatos,regras,taxonomia,conservacao}.ts` | Contexto com classificação vigente, distribuição declarada e proteção. Regras separam registro de declaração, reconhecem a classificação provisória e explicam a proteção sem categoria global. Fatos F13 (distribuição declarada) e F14 (situação da classificação), sem renumerar os anteriores |
| `docs/api/API_PUBLICA_V1.md` | Campos novos documentados |
| `tests/support/api-sintetica.ts`, `tests/e2e/{ficha-assistente,fase18}.spec.ts`, `tests/banco/{ctfb-referencia,etapa22}.test.mjs` | Fixtures e testes para os campos novos |

## 2. Funcionalidades

- **Ficha (página única):**
  - nome aceito e autoria da classificação vigente;
  - reino a gênero, identificador e link do táxon na fonte;
  - sinônimos e nomes científicos alternativos com autoria;
  - nomes populares com fonte, versão, licença e natureza;
  - registros em Mato Grosso (contagem, com a frase de que ausência não é ausência);
  - distribuição declarada pelo CTFB (texto, "não é registro de ocorrência e não aparece no mapa");
  - conservação por escopo;
  - localização protegida, com o motivo;
  - avisos de classificação provisória e de nome substituído (com link para a espécie atual);
  - fonte e natureza em cada bloco.
- **Busca:** origem do nome encontrado ("nome popular segundo o CTFB v1.59"; "encontrado como sinônimo: X (Flora e Funga do Brasil)").
  - Normalização de acentos, hífens, espaços e caixa já existente, conferida com dados reais.
  - Só associações efetivas: as candidatas não entram (ex.: "Bario cosmops" não encontra nada).
- **Mapa:** continua alimentado só por ocorrências.
  - A espécie protegida mostra "Visualização limitada ao município" e o motivo.
  - A distribuição declarada nunca vira camada, ponto ou contagem.
  - Coordenadas exatas nunca são publicadas.
  - Nenhuma telemetria.
- **Assistente** (sem Gemini, por regras; com Gemini, fatos F13 e F14):
  - "onde ocorre?" separa "Registros de ocorrência" de "Distribuição declarada";
  - a identificação diz quando a classificação é provisória e qual era a família anterior;
  - a proteção explica o motivo sem a categoria global da IUCN.

## 3. Os 12 critérios de aceite

| # | Critério | Resultado | Evidência |
|---|---|---|---|
| A1 | Onça: declarada em MT e nenhum registro; mapa sem célula nem município | **atendido** | E2E (sintético) + dados reais: *Panthera onca*, 0 registros, 0 células, 0 municípios, BR-MT declarada (CTFB v1.59) |
| A2 | A declaração nunca é dita como "ocorre", "registrada" ou "presente"; nunca no mapa | **atendido** | E2E confere o texto do bloco e o mapa vazio |
| A3 | Selo de classificação provisória (GBIF) | **atendido** | E2E; dados reais: *Moenkhausia cosmops* e *Astyanax xavante* com `provisoria: true` |
| A4 | Família alterada: as duas famílias, com fontes | **atendido** | E2E; banco: *Piscis communis* (sintético) Piscidae, antes Characidae |
| A5 | Nome substituído: aviso com link; busca pelo nome antigo leva à substituta | **atendido** | E2E; dados reais: "Pleurophora anomala" → *Discarpella anomala* (sinônimo, Flora e Funga v393.434) |
| A6 | Proteção só pela lista nacional: motivo com portaria, data e versão da regra; mapa só por município | **atendido** | E2E; dados reais: espécie VU nacional com 19 registros, 0 células, 19 por município |
| A7 | Proteção pela IUCN sem a categoria global | **atendido** | E2E (linha do motivo global sem categoria); `protecao` não tem categoria global; `avaliacao_iucn` continua sem leitura pública |
| A8 | Fonte, versão e natureza em todo bloco | **atendido** | E2E confere "Fonte:" e "Natureza:" em cada bloco |
| A9 | Candidata pendente não aparece | **atendido** | Banco (*Velhus nomen* segue provisória; "Novus nomen" sem resultado); real: *Astyanax xavante* provisória, "Bario cosmops" sem resultado |
| A10 | Casos bloqueados sem efeito | **atendido** | Sem efetivação; conferido no fechamento da Etapa 2.2 e pelo A9 |
| A11 | Celular (390 px) e computador (1366 px), sem rolagem horizontal | **atendido** | E2E nos dois tamanhos e captura de tela conferida |
| A12 | Assistente separa registros de distribuição declarada, com fontes | **atendido** | E2E (regras no navegador) e banco (regras e fatos F13/F14) |

**Casos pedidos:**

| Caso | Onde foi verificado |
|---|---|
| Onça pelo nome popular | dados reais: "onça-pintada", "onca pintada" e "ONÇA PINTADA" → *Panthera onca* (popular: Onça-pintada, CTFB v1.59) |
| Onça com distribuição declarada em MT e nenhuma ocorrência | idem |
| Espécie com ocorrência real | *Hoplias malabaricus*, 65 registros, 34 municípios, 50 células |
| Classificação provisória do GBIF | *Moenkhausia cosmops* |
| Nome científico substituído | *Pleurophora anomala* |
| Espécie com sinônimo | *Rupisalda ventralis*, encontrada pelo sinônimo do CTFB *Acanthia ventralis* |
| Proteção geográfica | espécie VU nacional com registros (Fabaceae, 19 registros só por município) |
| Espécie sem avaliação | E2E e banco |
| Busca com e sem acento | dados reais (onça), banco ("onça-de-teste", "onca de teste", "ONÇA DE TESTE") e E2E |
| Nome científico alternativo documentado | *Acanthia ventralis* → *Rupisalda ventralis* (real); *Felis veteris* → *Felis sinteticus* (banco) |

## 4. Testes

| Verificação | Resultado |
|---|---|
| TypeScript | sem erros |
| ESLint | sem erros |
| Testes de banco (PGlite) | **591**: 588 aprovados, **0 falhas**, 3 pendentes já documentados |
| Build (`next build`) | concluído |
| E2E (Playwright) | **199 de 199** aprovados, inclusive os critérios em computador e celular |
| Evidências com dados reais (`scripts/auditoria/evidencias-etapa3.mjs`) | `docs/dados/EVIDENCIAS_ETAPA3.json` |

## 5. Problemas encontrados e correções

| Problema | Correção |
|---|---|
| **O resumo de conservação (ficha e Assistente) afirmava, para espécie protegida só pela lista nacional, que "ao menos um registro informa categoria CR, EN ou VU"**: falso desde a regra v1 | O texto global só aparece quando a proteção vem da avaliação global (`sensivelPelaGlobal`); teste E2E impede a volta |
| **Pequi e outras 17 espécies:** a lista nacional avalia uma **subespécie ou variedade** (ex.: *Caryocar brasiliense* subsp. *intermedium*, EN), e o motivo da proteção dizia "EN na Lista Nacional", como se fosse a espécie | O motivo agora diz "EN para o táxon infraespecífico … (não para a espécie inteira)" na ficha, no mapa, no perfil e no Assistente. **A regra continua protegendo a espécie inteira** (conservador); mudar isso é decisão sua (seção 6) |
| Bloco "Distribuição declarada" vazio em espécie de flora sem declaração | O bloco só aparece com conteúdo |
| Testes de contrato (`fase19-auditoria`) e fixtures desatualizados com os campos novos | Fixtures alinhadas à API real (`origem_nome`, classificação vigente) |
| Perfis sintéticos herdando a classificação vigente de outro perfil (nome errado na ficha) | Cada perfil sintético com a sua classificação vigente |

## 6. Pendências e decisões

1. **Regra v1 e avaliações infraespecíficas:** 18 espécies são protegidas só porque uma subespécie ou variedade está ameaçada; são 7 registros públicos (pequi: 4). Manter (conservador, como hoje) ou restringir a regra à avaliação da espécie (versão 2 da regra, com impacto medido).
2. **As 19 candidatas e a migração 20:** não criadas, como pedido. Hoje a ficha mostra essas espécies como provisórias (GBIF).
3. **A ficha não lista as espécies substituídas pela espécie atual** (ex.: *Discarpella anomala* não diz "antes *Pleurophora anomala*" além do sinônimo). Basta o sinônimo, ou acrescentar um aviso?
4. **Supabase:** a API funciona sem a migração 19 (campos vazios). Os blocos novos só aparecem com a 19 publicada; tudo segue bloqueado até autorização.
5. **Gemini:** F13 e F14 foram testados só com o provedor simulado. Nenhuma chamada real.
6. **Visual:** foram conferidas a hierarquia e a legibilidade em celular e computador. Nenhuma animação nova.

## 7. Encerramento e decisões (07/12/2026)

A Etapa 3 foi **aprovada localmente** pelo responsável pelo projeto, com quatro decisões:

| # | Decisão | Como ficou no código |
|---|---|---|
| 1 | Manter a regra de proteção v1 para espécies cuja subespécie ou variedade esteja ameaçada, por precaução. Deixar explícito que a categoria pertence ao táxon infraespecífico e que a restrição da espécie inteira é preventiva; não apresentar a espécie inteira como ameaçada | Resumo nacional "A espécie não é avaliada; X: EN (táxon infraespecífico)"; texto "A espécie inteira não é avaliada… restringida por precaução"; motivo da proteção "para o táxon infraespecífico X (a espécie inteira não é avaliada; restrição preventiva da localização)" na ficha, no mapa, no perfil e no Assistente; o selo do perfil diz "Brasil: EN só para X", sem a cor de ameaça; o Assistente não diz que a espécie é ameaçada (`lib/assistente/conservacao.ts`, `regras.ts`, `components/especies/situacao-taxonomica.tsx`, `perfil-especie.tsx`) |
| 2 | As 19 candidatas continuam pendentes; sem migração 20, sem efetivar associações, sem alterar classificações nem ocorrências | Nada efetivado; `dados/referencias/decisoes-correspondencia.json` continua "aguardando_decisao" |
| 3 | Aviso "Nome anteriormente aceito" na ficha quando houver relação documentada (nome anterior, nome atual e fonte), nunca para candidatas | Campo `nomes_anteriores` no perfil (só de `especie_substituida`); aviso na ficha e no perfil. Ex.: *Discarpella anomala* mostra "*Pleurophora anomala* era o nome aceito na Flora e Funga do Brasil (JBRJ) até a versão v393.433; na versão v393.434…" |
| 4 | Publicação da migração 19 e dos dados no Supabase sem autorização | Nada remoto; diagnóstico em `docs/infra/ETAPA4_DIAGNOSTICO.md` |

Testes acrescentados: banco (`nomes_anteriores` no perfil, nunca de candidata) e E2E (aviso de nome anterior; resumo nacional por táxon infraespecífico sem apresentar a espécie como ameaçada).
