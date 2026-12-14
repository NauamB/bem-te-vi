# Assistente Bem-te-vi

O Assistente conversa com o visitante sobre a espécie do perfil: características, registros em Mato Grosso e situação de conservação. Ele responde **só com os dados publicados no Bem-te-vi**.

Há dois provedores, com o mesmo contrato (`lib/assistente/tipos.ts`, `ProvedorAssistente`):

| Provedor | Quando é usado | Como responde |
|---|---|---|
| Google Gemini (`lib/assistente/gemini.ts`) | Com `GEMINI_API_KEY` definida no servidor | Texto livre, a partir de fatos numerados. Cada trecho cita os fatos, e a resposta só é mostrada se passar na verificação |
| Regras (`lib/assistente/regras.ts`) | Sem chave, com o Gemini indisponível ou com a resposta reprovada | Classifica a pergunta num tema fixo e responde com textos montados a partir dos dados |

**Situação em 02/12/2026:** o Gemini **nunca foi chamado de verdade**. Não há `GEMINI_API_KEY` no ambiente local, e todos os testes usam um `fetch` simulado. O piloto funciona só com o provedor por regras.

## Fluxo de uma pergunta

1. **Navegador.** O componente `components/especies/assistente.tsx` envia `POST /api/assistente` com `{ especie, pergunta, historico }`.
   - O histórico tem no máximo 8 mensagens e cada pergunta, no máximo 500 caracteres.
   - A conversa fica no `sessionStorage`, por espécie.
2. **Rota.** `app/api/assistente/route.ts` aplica o limite de requisições: 6 por minuto e 40 por hora por endereço, na memória de cada instância.
3. **Serviço.** `lib/assistente/servico.ts`:
   - valida a entrada;
   - lê o perfil e as contagens por município pelos **mesmos módulos da API pública**, com o papel de leitura e em transação somente leitura. O modelo nunca acessa o banco, e nada é gravado;
   - com o Gemini configurado, refaz as contagens por município **filtrando pela licença de cada registro** (só as licenças autorizadas; ver "Dados enviados ao Gemini").
4. **Fatos.** `lib/assistente/fatos.ts` monta 12 fatos numerados (F1–F12). Cada um tem tema, nível e fonte (título, endereço, licença e natureza):
   - identificação;
   - nomes populares;
   - características;
   - domínios declarados;
   - registros por município;
   - proteção;
   - avaliação global, nacional e estadual;
   - ameaças;
   - significado das categorias;
   - limites.
5. **Gemini.** Recebe:
   - as regras científicas no `system_instruction`;
   - os fatos, cada um com a fonte e a licença;
   - a pergunta, delimitada, marcada como texto não confiável e sem os dados pessoais detectáveis (e-mail, CPF, telefone, sequências longas de dígitos).

   O modelo responde em JSON (`trechos` com `nivel`, `texto` e `fatos`, mais `limites`).
6. **Verificação.** `lib/assistente/validar.ts` reprova a resposta inteira quando um trecho:
   - cita um fato inexistente ou não cita nenhum;
   - traz uma categoria que não está no fato do nível;
   - atribui à espécie uma categoria que ela não tem;
   - traz um número ou uma data fora dos fatos citados (ou da fonte deles);
   - traz um termo de ameaça fora dos fatos ou atribui uma ameaça à espécie;
   - contém um endereço (URL);
   - afirma risco em Mato Grosso;
   - apresenta NE ou DD como risco baixo ou ausência de ameaça;
   - afirma risco baixo ou "não ameaçada" sem uma categoria LC ou NT nos fatos.
7. **Referências.** São montadas pelo servidor a partir dos fatos citados (título, endereço, licença e natureza da fonte), nunca a partir do texto do modelo.
8. **Alternativa.** Em qualquer falha (chave ausente, erro HTTP, falha de rede, tempo limite de 20 s, bloqueio ou resposta reprovada), a resposta vem por regras, com um aviso.
   - Sem servidor (banco indisponível), o navegador responde por regras com os dados já carregados no perfil.

## Categorias de risco

Nomes usados em toda a interface, nas respostas por regras e nas instruções do modelo (`NOME_CATEGORIA` em `lib/assistente/fontes-de-conservacao.ts`):

| Código | Nome | Observação |
|---|---|---|
| NE | Não Avaliada | Não foi avaliada. **Nunca** indica risco baixo nem ausência de ameaça |
| DD | Dados Insuficientes | Foi avaliada sem dados suficientes. **Nunca** indica risco baixo nem ausência de ameaça; a espécie pode estar ameaçada |
| LC | Pouco Preocupante | Avaliada e fora das categorias de ameaça |
| NT | Quase Ameaçada | Perto de se qualificar como ameaçada |
| VU | Vulnerável | Categoria de ameaça |
| EN | Em Perigo | Categoria de ameaça |
| CR | Criticamente em Perigo | Categoria de ameaça |

O que mudou na auditoria de 02/12/2026:
- **LC** passou de "Menos Preocupante" para **"Pouco Preocupante"**. A API e a interface usam a tabela do código. A função do banco (`nome_categoria_conservacao`, migração `20261201140000`) ainda devolve "Menos Preocupante": a correção exige uma migração nova, **não criada** nesta etapa.
- **DD** dizia "Não é uma categoria de ameaça", o que podia ser lido como ausência de ameaça. Agora diz que DD não indica ausência de ameaça, e a situação passa a ser `dados_insuficientes`.
- **Risco em Mato Grosso, global sem categoria, NE ou DD:** antes, a resposta dizia só que "os registros não trazem categoria global de ameaça". Agora diz que a avaliação global não permite concluir sobre o risco e que isso não indica risco baixo nem ausência de ameaça.
- **Exemplo de Haasica balzani** (banco local: NE global em 1 registro; VU nacional pela Portaria GM/MMA nº 1.667/2026). As respostas por regras foram conferidas no banco local:
  - "NE — Não Avaliada: ainda não foi avaliada pelos critérios da IUCN; não significa risco baixo nem ausência de ameaça. Sem avaliação, não é possível dizer se a espécie está ou não ameaçada."
  - "A avaliação global não permite concluir sobre o risco: NE significa Não Avaliada. Isso não indica risco baixo nem ausência de ameaça, nem no mundo nem em Mato Grosso."

## Dados enviados ao Gemini

Inventário dos fatos e da sua origem. Licenças conferidas no banco local em 02/12/2026.

| Fato | Conteúdo | Fonte | Licença | Vai ao modelo? |
|---|---|---|---|---|
| — | Nome científico aceito e grupo | Referência taxonômica | — | Sim (nome e grupo, sem a classificação quando a referência não está autorizada) |
| F1 | Classificação e sinônimos | Flora e Funga do Brasil (57.960 espécies) ou GBIF Backbone Taxonomy (2.194 espécies, a fauna) | Flora e Funga: CC BY 4.0. GBIF Backbone: **termos não registrados no Bem-te-vi** | Flora e Funga: sim. GBIF Backbone: **não** |
| F2 | Nomes populares | Lote de cada nome | CC BY 4.0 (todos os 18.163 nomes) | Só os de licença autorizada |
| F3, F4 | Formas de vida, hábitats, vegetação, domínios | Referência taxonômica | Como F1 | Como F1 |
| F5 | Registros por município | Ocorrências do GBIF publicadas (conjuntos aprovados) + nomes de município do IBGE | Por registro: CC0 1.0 ou CC BY 4.0 hoje; CC BY-NC 4.0 possível no futuro | Só as contagens dos registros de licença autorizada, refeitas no banco |
| F6 | Proteção da localização | Regra do Bem-te-vi | Texto do projeto | Sim |
| F7 | Categoria global | Lista Vermelha da IUCN via GBIF | CC BY 4.0 no GBIF, mas os termos da IUCN restringem a redistribuição | **Não** (só com `ASSISTENTE_IUCN_NO_MODELO=sim`) |
| F8 | Categoria nacional | Listas do MMA de 2026 | CC BY 4.0 | Sim |
| F9, F10, F12 | Avaliação estadual, ameaças e limites | Situação das fontes (texto do projeto) | Texto do projeto | Sim |
| F11 | Significado das categorias | Resumo do Bem-te-vi dos Categorias e Critérios da IUCN | Texto do projeto | Sim |
| — | Pergunta e histórico | Visitante | — | Sim, sem os dados pessoais detectáveis |

**CC BY-NC no banco local (02/12/2026):**
- 174 conjuntos de dados CC BY-NC, com 92.493 ocorrências, estão **sem revisão** e não são publicados. Por isso, hoje nenhum dado CC BY-NC chega ao modelo.
- Os 119 conjuntos aprovados são CC BY 4.0 (102) e CC0 1.0 (17).

**Barreira de licença** (`montarFatos`, falha fechada):
- Licenças autorizadas por padrão: **CC0 1.0 e CC BY 4.0**.
- CC BY-NC não sai do servidor. No nível gratuito, o Google usa o conteúdo para melhorar produtos, e isso é uso comercial por um terceiro. Só entra com `ASSISTENTE_CC_BY_NC_NO_MODELO=sim`, que exige autorização registrada e nível pago.
- Licença ausente ou termos não registrados nunca saem.
- O dado retido **não perde a atribuição**: o fato continua com o título e a licença da fonte e diz ao modelo que o dado está no perfil mas não foi enviado.
- Sem as contagens filtradas por licença, nenhuma contagem de registros é enviada.

**Dados restritos:** nada do schema `protegido` sai do servidor, a não ser pelos módulos públicos. A marcação "sensível" é publicada no perfil. Ela é calculada com todos os registros carregados, inclusive os não publicados, mas só o resultado (sim ou não) é enviado.

## Privacidade e termos do Gemini

Conferido em 02/12/2026 nos Termos Adicionais da Gemini API (https://aistudio.google.com/docs/terms, vigentes desde 23/03/2026) e na página de registros (https://aistudio.google.com/docs/logs-datasets). Os trechos foram lidos por meio de uma ferramenta de busca: confira o texto original antes de citar formalmente.

| | Serviço não pago (sem faturamento) | Serviço pago (projeto Cloud com faturamento ativo) |
|---|---|---|
| Uso de perguntas e respostas | O Google usa o conteúdo enviado e as respostas para fornecer, melhorar e desenvolver produtos | Não usado para melhorar produtos |
| Revisão humana | Revisores humanos podem ler, anotar e processar entradas e saídas | — |
| Registro | Prazo não informado | Registro por tempo limitado, só para detectar abusos (prazo não informado) |
| Registros no AI Studio (logs) | Não existem | Para `generateContent`, ativados por padrão em projetos novos desde 26/10/2026. Retenção padrão de 55 dias (configurável: 7, 14, 28 ou 55). Os datasets salvos não expiram |
| Orientação do Google | "Do not submit sensitive, confidential, or personal information to the Unpaid Services" | — |

Outras condições dos termos:
- **Idade.** É preciso ter 18 anos ou mais para usar as APIs, e é proibido usá-las num serviço dirigido a menores de 18 anos ou provavelmente acessado por eles. Um site público de biodiversidade pode ser acessado por estudantes menores de idade: **isso precisa de decisão humana antes de ativar o Gemini.**
- **Europa.** No EEE, no Reino Unido e na Suíça, só o serviço pago pode ser oferecido a usuários.

**Dados pessoais que poderiam ser enviados:**
- **A pergunta e o histórico,** escritos pelo visitante. E-mail, CPF, telefone e sequências de 8 ou mais dígitos são trocados por "[dado pessoal removido]" antes do envio. Nomes, endereços e outros dados escritos por extenso **não são detectados**. A interface pede para não enviar dados pessoais.
- **O que nunca é enviado:** o endereço IP do visitante (a chamada parte do servidor), cookies e coordenadas de ocorrências.

**Configuração recomendada para o piloto demonstrativo:**
1. Manter o Gemini **desligado** (sem `GEMINI_API_KEY`) até as decisões humanas abaixo.
2. Se for ativar, usar só o **serviço pago**, num projeto Cloud próprio do piloto:
   - desligar os registros (logs) do AI Studio, ou reduzir a retenção para 7 dias e não compartilhar datasets;
   - restringir a chave à Gemini API;
   - configurar alerta de cobrança.
3. Manter `ASSISTENTE_IUCN_NO_MODELO` e `ASSISTENTE_CC_BY_NC_NO_MODELO` **vazios**.
4. Resolver a questão da idade mínima (público do site) antes de abrir o Assistente generativo ao público.

## Integração técnica

Conferida em 02/12/2026 na documentação do Google. A documentação agora fica em `aistudio.google.com/docs` e mostra por padrão a nova Interactions API. As páginas do `generateContent` aparecem com `?generate-content=true`.

| Ponto | Situação |
|---|---|
| Endpoint | `POST https://generativelanguage.googleapis.com/v1beta/models/{modelo}:generateContent`, cabeçalho `x-goog-api-key`. Confere com a documentação. O Google recomenda a Interactions API para desenvolvimento novo, mas diz que o `generateContent` "remains fully supported"; nenhuma data de desligamento foi encontrada |
| Instruções | `system_instruction` (snake_case, como no exemplo REST). Papéis `user` e `model` |
| Resposta estruturada | `generationConfig.responseFormat.text` com `mimeType: "APPLICATION_JSON"` e `schema`, como no exemplo REST oficial. Os SDKs ainda mostram `responseMimeType` + `responseJsonSchema`; a documentação não diz qual forma será descontinuada. `minItems`, `maxItems`, `enum` e `required` são aplicados pelo Google |
| Raciocínio | `gemini-3.5-flash-lite` (estável) raciocina por padrão no nível mínimo e não permite desligar. Enviamos `thinkingConfig.thinkingLevel: "minimal"`. As partes com `thought: true` são descartadas antes de ler o JSON |
| temperature | Não é enviado: a documentação manda manter o padrão nos Gemini 3, e os modelos 3.6 ou mais novos ignoram o valor |
| Erros | 400 (formato, faturamento desativado), 403 (chave, ou serviço gratuito indisponível na região), 404 (modelo), 429 (limite por minuto ou cota diária), 500, 503 e 504. Todos levam às regras, com aviso. O Google sugere nova tentativa com espera exponencial para 429 e 5xx; o Bem-te-vi **não tenta de novo**, por escolha: a resposta por regras é imediata e evita custo |
| Bloqueios | `promptFeedback.blockReason` e `finishReason` diferente de `STOP` (SAFETY, MAX_TOKENS, RECITATION, SPII…) levam às regras |
| Limites gratuitos | Os valores de RPM, RPD e TPM do flash-lite **não são publicados** na documentação; aparecem só no AI Studio, com uma conta |

**Não é possível confirmar sem uma chave válida:**
- se o `generateContent` aceita `responseFormat` **e** `thinkingConfig.thinkingLevel` juntos no `gemini-3.5-flash-lite`, sem erro 400;
- se a resposta vem em uma única parte de texto com JSON puro, ou cercada por crases (o código aceita as duas formas);
- se 1.500 tokens de saída bastam com o raciocínio mínimo;
- a taxa de respostas reprovadas pela verificação com perguntas reais;
- as mensagens e os códigos reais de erro do projeto (região, faturamento);
- os limites de uso do projeto.

Primeiro teste com chave (quando autorizado): faça uma pergunta e veja no registro do servidor se aparece "Assistente: provedor generativo não usado".

## Configuração local

No `.env.local` (nunca no Git, nunca com `NEXT_PUBLIC_`):

```
GEMINI_API_KEY=                 # vazio no piloto (ver Privacidade e termos)
GEMINI_MODELO=                  # opcional; padrão gemini-3.5-flash-lite
ASSISTENTE_IUCN_NO_MODELO=      # vazio: categoria IUCN não vai ao modelo
ASSISTENTE_CC_BY_NC_NO_MODELO=  # vazio: dados CC BY-NC não vão ao modelo
```

**Sobre a chave:**
- Ela vai no cabeçalho `x-goog-api-key`, nunca na URL.
- As mensagens de erro e o registro do servidor trazem só o motivo técnico (status HTTP), sem a chave, a pergunta ou o corpo da resposta.

## Pendências (decisões humanas)

1. **Ativar ou não o Gemini.** Decidir:
   - o nível (gratuito ou pago);
   - a idade mínima diante do público do site;
   - a configuração dos registros no AI Studio.
2. **Termos de uso do GBIF Backbone Taxonomy.** A fonte `gbif-taxonomia` está sem termos registrados. Enquanto isso, a classificação das 2.194 espécies de fauna não vai ao modelo. Registrar os termos é uma alteração de dados e fica fora desta etapa.
3. **Categoria global da IUCN no modelo.** A licença de redistribuição está pendente (ver `docs/dados/CONSERVACAO.md`).
4. **CC BY-NC.** Se conjuntos CC BY-NC forem aprovados para publicação, decidir se os dados podem ir a um provedor externo e registrar a autorização antes de usar `ASSISTENTE_CC_BY_NC_NO_MODELO=sim`.
5. **Nome de LC no banco.** Uma migração nova deve corrigir `nome_categoria_conservacao` para "Pouco Preocupante". Ela não foi criada nem aplicada. O teste `tests/banco/conservacao.test.mjs` ainda espera o nome antigo vindo do banco.
6. **Limite de requisições.** O limite por instância basta para um piloto. Uma cota global exigiria armazenamento compartilhado.
7. **Complemento com conteúdo de fontes externas.** Hoje o Assistente só indica o registro do táxon na referência (sem ler). Responder com conteúdo de fora (por exemplo, pesquisa na web do próprio Gemini) exigiria: autorização para o Gemini, termos de uso de cada fonte que permitam reutilização, e uma forma de verificar a resposta contra o texto da fonte, como `validar.ts` faz com os fatos. Nada disso foi feito; a pesquisa na web do Gemini não está ligada.

## Testes

- `tests/banco/assistente.test.mjs`: contrato científico do provedor por regras.
- `tests/banco/assistente-gemini.test.mjs`:
  - fatos;
  - requisição;
  - verificação (invenções reprovadas);
  - falhas do Gemini;
  - alternância para as regras;
  - rota (400, 404, 413, 429);
  - fronteira entre servidor e navegador.
- `tests/banco/assistente-auditoria.test.mjs` (Fase 17.1):
  - nomes das categorias;
  - NE e DD nunca tratadas como risco baixo ou ausência de ameaça, nas regras e na verificação do modelo;
  - barreira de licença: referência, nomes populares e registros CC BY-NC no banco sintético;
  - fontes e licenças vinculadas aos fatos e às referências;
  - partes de raciocínio descartadas e dados pessoais removidos;
  - falha de rede, 429, 403 e resposta reprovada, todas levando às regras.

  O `fetch` do Gemini é **simulado**: nenhum teste chama o Google.
- `tests/e2e/assistente.spec.ts` e `tests/e2e/fluxo-especie.spec.ts`: a conversa no perfil, com `/api/assistente` interceptado.

## Página única: ficha taxonômica e Assistente (04/12/2026)

**Onde fica.** Na página inicial, ao escolher uma espécie na exploração (resultado da pesquisa, ou `?especie=` na URL):
1. o painel ao lado do mapa mostra o cartão da espécie e a **ficha taxonômica** (`components/exploracao/especie-selecionada.tsx`);
2. o mapa passa a mostrar só os registros dela;
3. logo abaixo do mapa aparece o **Assistente Bem-te-vi** (`#assistente-exploracao`), com o contexto da mesma espécie.

Como a ficha entra acima da lista de resultados, escolher um resultado traz o cartão da espécie para a vista (desde 07/12/2026; antes, no celular, a ficha ficava fora da tela). O link "Perguntar ao Assistente" do cartão leva até ele **sem sair da página**. O perfil completo (`/especies/{id}`) continua como aprofundamento. Uma consulta só ao perfil da API alimenta o cartão, a ficha e o Assistente.

**Ficha taxonômica.** Blocos separados, cada um com a sua procedência. O que a fonte não traz aparece como "não informado"; "NA" da referência também.

| Bloco | Conteúdo |
|---|---|
| Classificação | Nome aceito e autoria; reino, filo, classe, ordem, família, gênero; espécie; identificador na referência (com link para o registro do táxon, quando documentado); sinônimos; fonte (referência, versão, licença, link) e natureza; aviso de referência provisória para a fauna (GBIF) |
| Nomes populares | Até 6 nomes (os em português primeiro), com fonte por extenso, natureza e a nota de associação derivada quando os nomes vêm do CTFB |
| Distribuição | Registros públicos em Mato Grosso, ou o aviso de que ausência de registro não é ausência da espécie; domínios declarados pela referência, à parte; fonte (GBIF, IBGE) e natureza (contagem = dado derivado) |
| Conservação | Global, nacional e Mato Grosso, separados, com o aviso de que são independentes; fontes carregadas e natureza (categorias originais, ligação derivada, resumos = interpretação) |

Até 07/12/2026 havia um bloco separado "Fonte da classificação" no fim da ficha; a fonte passou para dentro do bloco Classificação, e Distribuição e Conservação, que não diziam a fonte, passaram a dizer.

**Temas novos do provedor por regras.** Antes, o provedor por regras só respondia conservação, registros, proteção e fontes, e perguntas sobre classificação ou características caíam em "conservação". O contexto ganhou o bloco `taxonomia` (`lib/assistente/taxonomia.ts`, montado do perfil publicado no navegador e no servidor), e as regras ganharam três temas:

| Tema | O que responde | Sem dados |
|---|---|---|
| `identificacao` | Nome aceito, autoria, classificação nível a nível, sinônimos | "não informado" por nível; sem o bloco, diz que o dado não está na conversa |
| `nomes` | Nomes com idioma e região, fonte; associação derivada (CTFB) | "Nenhum nome popular… Isso não significa que ela não tenha nome popular" |
| `caracteristicas` | Formas de vida, hábitats, vegetação, domínios declarados e registros em MT | Diz que a referência não traz e que não há outra fonte (fauna: nenhuma fonte de características carregada) |

A regra de "caça" do classificador passou a valer só no início da palavra: "classificação", sem acento, contém "caca" e caía em "ameaças".

**Fontes externas.** O Assistente **não consulta a internet nem fontes não carregadas**. Esta é uma garantia do contrato (`lib/assistente/tipos.ts`) e da verificação do Gemini (`validar.ts`): toda afirmação cita um fato montado dos dados publicados, com fonte e licença. Para complementar com uma fonte externa, ela precisa antes ser carregada como fonte registrada (licença, versão, lote), como foi feito com o CTFB.

**Indicação de fonte externa (07/12/2026).** Sem ler fontes externas, o Assistente passou a **indicar** onde o visitante pode complementar: o registro do táxon na própria referência (`registroDoTaxon`, em `lib/assistente/taxonomia.ts`), no campo `consultar` da resposta, mostrado como "Para complementar fora do Bem-te-vi", com o aviso de que o Assistente não leu a página e nada da resposta vem dela.

| Referência | Endereço | Como foi verificado |
|---|---|---|
| Flora e Funga do Brasil | `http://reflora.jbrj.gov.br/reflora/listaBrasil/FichaPublicaTaxonUC/FichaPublicaTaxonUC.do?id=FB{taxon_id}` | Coluna `references` do `taxon.txt` (arquivo v393.433): o padrão vale para as 166.251 linhas |
| GBIF (referência provisória da fauna) | `https://www.gbif.org/species/{taxon_id}` | O `taxon_id` é o `speciesKey` do GBIF Backbone (`scripts/ingestao/gbif.mjs`) |
| CTFB e outras | nenhum | O `taxon.txt` do CTFB não traz coluna de endereço; nada é montado |

- Só os temas que a referência cobre (identificação, nomes, características, fontes) trazem a indicação; conservação, risco, registros e proteção não.
- No caminho do Gemini, o servidor acrescenta a indicação à resposta já verificada; o endereço **não** entra nos fatos enviados ao modelo.
- A ficha taxonômica usa o mesmo endereço no campo "Identificador".

**Gemini.** A integração existe (`lib/assistente/gemini.ts`, ativada só com `GEMINI_API_KEY` no servidor) e recebe os fatos de identificação, nomes, características e domínios, sob a barreira de licença. **Nunca foi testada ao vivo**: nesta etapa, nenhuma chamada real nem credencial. Sem chave, o servidor responde por regras; sem servidor (banco indisponível), o navegador responde por regras com o mesmo contexto e avisa.
