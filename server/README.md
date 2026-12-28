# Serviço de histórico do piloto

Serviço Node separado que entrega o histórico fechado de 2.017 instrumentos (2.002 ações e fundos a partir das barras SIP da Alpaca e 15 pares de cripto a partir das barras de cripto da Alpaca), carregando cada série (ativo e intervalo) sob demanda. O universo fica em `src/chart/historyUniverse.ts` e é compartilhado com o gráfico:

- **1D, 1m, 5m e 30m:** todos os 2.017 instrumentos. As bases intraday (1m, 5m e 30m) guardam o horário estendido, e o gráfico agrupa delas os dez intervalos intraday (`docs/requirements.md`, "Gráfico — intervalos intraday").
- **1h:** só os 17 ativos do piloto (AAPL, MSFT, NVDA, AMZN, GOOGL, META, TSLA, AVGO, JPM, V, LLY, XOM, COST, NFLX, AMD, SPY e QQQ).
- **Catálogo:** os 1.999 ativos do cruzamento do Deep Price.xlsx (SCREENER UNIVERSE e SECTORS) com o catálogo da Alpaca de 04/12/2026, ativos e negociáveis, com o símbolo da Alpaca. O serviço só aceita o símbolo da Alpaca. A Berkshire usa a grafia da Alpaca nas duas classes (BRK.A e BRK.B) também no app, sem alias (`OWN_SPELLING` no gerador). Os quatro tickers que a planilha grafa de outro jeito (BF-B, BH-A, MOG-A e UHAL-B) ficam em `HISTORY_ALIASES`, e o gráfico os abre pela série do símbolo da Alpaca (`historySymbolFor`); a watchlist e o resto do app mantêm o ticker da planilha. GOOGL, SPY e QQQ estão fora do cruzamento e entram pelo piloto. A lista é gerada em `src/chart/historyCatalog.ts` por `node scripts/history-catalog.mjs <alpaca-cobertura-screener-universe.csv> <alpaca-cobertura-sectors.csv>`, que acrescenta a cada geração as adições explícitas `ADDITIONS` (BRK.B, USO e UNG): 1.996 do cruzamento mais as três.
- **Cripto:** 15 pares em dólar (`CRYPTO_PAIRS`: AAVE, ADA, AVAX, BCH, BTC, DOGE, DOT, ETH, GRT, LINK, LTC, SOL, UNI, XRP e XTZ), pedidos com o símbolo da Alpaca (BTC/USD) a `/v1beta3/crypto/us/bars`, sem feed nem ajuste. O dia UTC é a sessão, inclusive no fim de semana: o dia fecha 5 min depois da meia-noite UTC (`CRYPTO_AVAILABLE_MINUTES`), sem atraso SIP, e o tempo do gráfico é o instante UTC. No app, o ticker é o par sem barra (BTCUSD), mostrado e salvo assim; a barra só vai à Alpaca. Regras em `docs/requirements.md`, "Gráfico — cripto".
- O serviço carrega apenas os ativos solicitados pelos gráficos e pelas consultas do Builder. Uma consulta pode percorrer o catálogo em lotes.

- `historyPilot.mjs`: calendário de sessões fechadas, cache por série, carga compartilhada, descarte e contadores.
- `batchQuotes.mjs` e `dailyWindows.mjs` agrupam pedidos de cotações e reutilizam as barras diárias disponíveis.
- `historyRoute.mjs`: validação e resposta de `/api/chart-history`, usada pelo serviço e pelo modo local do Vite.
- `historyProxy.mjs`: middleware do modo conectado do Vite, que encaminha `/api/chart-history` e `/api/chart-live` a este serviço.
- `chartTime.mjs`: a mesma conversão de horário de `exchangeChartTime` (`src/chart/barAggregation.ts`).
- `history-service.mjs`: servidor HTTP.
- `historyPilot.test.mjs`: testes com uma Alpaca simulada e relógio controlado (incluídos no `npm test`).
- `historyProxy.test.mjs`: testes do encaminhamento.
- A configuração do serviço no Railway está na seção Railway, abaixo.

## Política de cache

- Uma série por ativo e intervalo, com a chave `v1|sip|split|<ATIVO>|<INTERVALO>`, ou `v1|crypto|us|<PAR>|<INTERVALO>` num par de cripto. Mercado, feed e ajuste fazem parte da chave para que uma mudança futura não misture dados, e `v1` permite invalidar o formato.
- Pedidos simultâneos da mesma série e sessão compartilham a carga. Os lotes diários agrupam ativos do mesmo mercado quando precisam da mesma quantidade de barras.
- Um pedido feito depois da virada da sessão nunca se junta a uma carga da sessão anterior ainda em andamento: ele inicia a carga da sessão nova. Se a carga antiga terminar depois, ela só responde a quem a pediu e não substitui a série mais nova no cache.
- **Quantidade provisória de velas** (`HISTORY_INITIAL_BARS`): 750 no 1D (cerca de dois anos mais 200 de aquecimento) e 380 no 1h (cerca de dez sessões com pré e pós-mercado mais 200 de aquecimento). A consulta pede as velas mais recentes primeiro (`sort=desc`), até completar a quantidade. Numa próxima rodada, a faixa visível ou o zoom salvo e os indicadores ativos definem a quantidade (`docs/requirements.md`).
- **Limite de memória:** 24 MiB de séries serializadas (`EAGLE_HISTORY_CACHE_MB`). Ao passar do limite, saem primeiro as séries de uma sessão anterior e depois as menos usadas recentemente. Uma série em carga nunca sai, e a recém-carregada fica mesmo que sozinha passe do limite. O descarte remove a série inteira.
- **Concorrência:** no máximo 4 consultas à Alpaca ao mesmo tempo (`EAGLE_HISTORY_MAX_LOADS`); as demais esperam a vez, pela prioridade (sessão em curso, gráficos abertos, busca antecipada com `priority=background`) e depois por ordem de chegada. Cada página também espera vaga no limite por minuto (`EAGLE_HISTORY_PAGES_PER_MINUTE`, padrão 180, todas as consultas juntas), e as 10 últimas de cada minuto ficam para a sessão em curso. A sessão em curso não ocupa vaga entre as cargas. O tempo limite (15 s) vale por página, sem contar a espera; o proxy do Vite espera até 90 s. `/stats` mostra em `alpaca.pagesByPriority` as páginas, as atrasadas e a maior espera de cada prioridade. Só as consultas à Alpaca ocupam vaga: o que já está no SQLite ou no cache responde mesmo com a fila cheia. Com o SQLite, um pedido que encontra uma busca em andamento na mesma série espera por ela e relê o banco, em vez de consultar a Alpaca de novo; as buscas de uma série correm uma de cada vez. `/stats` mostra a fila em `alpaca` (`running`, `waiting`, `peakRunning`, `peakWaiting`) e as esperas por série em `sharedFetches`; o `Server-Timing` traz `queue` com o tempo de espera.
- A série cobre até a última sessão da NYSE considerada fechada, segundo o calendário de `src/dashboard/marketSessions.ts`, que já inclui feriados e pregões reduzidos.
- **Política do piloto: uma sessão é considerada fechada às 20:30 ET.** Isso equivale ao fim do pós-mercado (20:00 ET) mais 30 min de margem. Num pregão reduzido, o pós-mercado termina às 17:00 ET e a sessão fecha às 17:30 ET. A margem é uma hipótese ainda não medida na Alpaca e pode ser ajustada em `EAGLE_HISTORY_AVAILABLE_AFTER_MINUTES`.
- Uma série completa pode ser reutilizada até o fechamento da próxima sessão. Quando chega um pedido para a nova sessão, o serviço aproveita os trechos já verificados no SQLite. Sem o banco, o serviço busca de novo a janela solicitada.
- O cabeçalho `X-Eagle-History-TTL` informa quanto falta para a próxima renovação.
- Uma série só é completa quando traz a última barra esperada da sessão. No 1D é a barra do dia. No 1h é a hora final do pós-mercado: a barra das 19:00 ET num pregão normal, ou das 16:00 ET num reduzido. Ter uma barra com a data certa não basta.
- Uma série incompleta é servida, e a carga é repetida após 15 min. Cada série e sessão tem no máximo três cargas incompletas: a inicial e duas novas tentativas.
- Depois da terceira, a série continua disponível, sinalizada como incompleta, e não há novas chamadas à Alpaca até a próxima sessão esperada. A mudança de sessão reinicia o limite.
- A contagem de tentativas fica num registro por série e sessão, separado das velas, e sobrevive ao descarte. Uma série descartada e pedida de novo continua a contagem; por exemplo, a segunda carga é a tentativa 2, mesmo antes dos 15 min.
- Uma série que esgotou as tentativas e foi descartada precisa ser carregada de novo para ser servida. Essa recarga não abre tentativas novas: a série fica marcada como incompleta, é mantida até a próxima sessão e aparece no contador `reloads`.
- Falhas de conexão não consomem tentativas, porque não produzem série. Elas seguem a regra de falha descrita abaixo.
- Se a Alpaca falhar, o serviço continua servindo a série anterior, se ainda estiver no cache (`stale`), e só tenta de novo essa série após 30 s.
- As consultas terminam pelo menos 16 min no passado. Sem plano pago, a Alpaca recusa dados SIP mais recentes que 15 min (HTTP 403).

### Hipóteses medidas em 03/12/2026

- **Páginas:** no 1D, 750 velas vieram sempre em 1 página. No 1h, a Alpaca pagina por fatias de tempo, com cerca de 167 velas por página, qualquer que seja a janela ou o `limit`: 380 velas custam 2 ou 3 páginas (média 2,5 nos 17 ativos). Uma quantidade maior no 1h exige mais páginas (`MAX_PAGES` é 4 hoje).
- **Memória:** as 34 séries ocupam 1,79 MB serializadas (cerca de 70 KB no 1D e 35 KB no 1h), e o processo foi de 81 MiB a frio para 101 MiB de RSS.
- **Ainda hipóteses:** o limite de 24 MiB, a concorrência de 4 cargas, o limite por minuto do plano da Alpaca (nenhum 429 observado) e a margem das 20:30 ET.

### Barra diária: preços e volume

Na barra 1D da Alpaca, preços e volume não cobrem o mesmo período. Comparação feita em 01/12/2026, 02/12/2026 e no pregão reduzido de 27/11/2026:

- **Preços (OHLC):** seguem o pregão regular. A máxima e a mínima são as do regular, não as do pré ou do pós-mercado. A abertura e o fechamento ficam próximos do primeiro e do último minuto do regular, mas não são idênticos, o que é compatível com os preços oficiais de abertura e fechamento. Exemplo: a máxima de AAPL em 01/12 foi 351,72 no diário, igual à do regular, enquanto a do dia inteiro foi 354,885.
- **Volume:** é o do dia inteiro, com pré e pós-mercado. Em 01/12, o diário de AAPL teve 38,63 M, contra 38,41 M na soma das barras de 1h das 04:00 às 20:00 ET e 23,8 M só no regular.

Por isso a barra diária continua mudando depois das 16:00 ET, e o 1D também espera a política das 20:30 ET.

O calendário cobre 2026 e 2027. Fora disso o serviço recusa a consulta (HTTP 502) até o calendário ser atualizado.

## Rotas

As rotas do serviço de histórico usam `GET`, exceto `POST /api/chart-notice`. Com exceção de `/health`, exigem `Authorization: Bearer <EAGLE_HISTORY_TOKEN>`.

| Rota | Resposta |
|---|---|
| `/health` | `{"ok":true}`, sem dados |
| `/api/chart-history?symbol=NVDA&interval=1D` | Uma série: `{ symbol, interval, session, complete, reachedStart, bars }`, com as barras da mais antiga para a mais recente. Cabeçalhos: `X-Eagle-History-Cache` (`hit`, `miss`, `joined` ou `stale`), `-Symbol`, `-Interval`, `-Session`, `-Complete`, `-Attempts` (cargas da sessão atual), `-Bars`, `-TTL`, `X-Eagle-Alpaca-Requests` (total), `X-Eagle-Alpaca-Requests-Series`, `X-Eagle-Alpaca-Pages` (páginas da carga atual) e `Server-Timing` (`cache`, `total` e, numa carga, `alpaca`) |
| `/api/chart-history?heads=NVDA,AAPL&interval=1D` | **Só no proxy** (site e modo conectado do Vite), não neste serviço. De 1 a 25 séries numa única conexão e numa única verificação de acesso. O proxy pede cada série ao serviço como um pedido comum, no máximo seis por vez, e escreve cada resposta assim que chega: uma linha por série, com `{ symbol, status, headers }` em JSON, uma tabulação e o corpo que o pedido individual teria. Uma série lenta ou com erro não segura as outras. Se o servidor não conhecer `heads`, o navegador volta aos pedidos individuais |
| `/api/chart-history?symbol=NVDA&interval=30m&before=<tempo>&bars=<n>&source=stored` | Só o que o SQLite já guarda, contíguo abaixo de `before`; nunca chama a Alpaca. `X-Eagle-History-Cache` vale `stored` |
| `/api/chart-live?symbols=SPY,ZTS[&after=<tempo>]` | A sessão em curso de até 40 símbolos: `{ session, symbols: { SYMBOL: { session, bars, provisional, through } } }`, cada símbolo com a sua sessão (o dia UTC de um par de cripto, todos os dias), com as barras de 1m posteriores a `after` e o diário provisório. A rotina do serviço atualiza a cada minuto, numa só chamada à Alpaca, os símbolos pedidos nos últimos 3 minutos, relendo os últimos 15 minutos. O `session` de fora é o das ações: `null` fora de pregão ou depois que o dia foi guardado (20:30 ET), e então só os pares de cripto respondem. Nada disso vai ao SQLite |
| `/api/chart-history?symbol=NVDA&interval=1D&before=<tempo>&bars=<n>[&after=<tempo>]` | Uma faixa: até `n` barras (1 a 5000) anteriores a `before` e, com `after`, posteriores a ele, dentro das sessões fechadas: `{ symbol, interval, session, before, after, coveredUntil, reachedStart, bars }`. `coveredUntil` é o limite (exclusivo) até onde nenhuma barra falta: `before`, ou o fim da sessão fechada. `reachedStart` indica que a Alpaca não tem barras mais antigas na janela. Os tempos são os das barras (horário de Nova York escrito como segundos UTC). Faixas não ficam em cache no servidor; pedidos iguais simultâneos dividem a carga. `X-Eagle-History-Cache` vale `range` ou `joined` |
| `/stats/bars?symbol=AAPL[&interval=1D]` | Diagnóstico sob demanda, com o mesmo token: as velas gravadas no SQLite por ativo e intervalo, `{ series: [{ symbol, interval, bars, first, last }], ms }`. `first` e `last` são a primeira e a última vela, na data (1D) ou na hora de Nova York (1h). `symbol` é obrigatório: sem ele, 400, e nenhuma chamada conta o banco inteiro. Sem `interval`, traz os dois intervalos do ativo. Conta as linhas dessas séries a cada chamada. Sem SQLite, 404 |
| `POST /api/chart-notice` | Um aviso de gráfico, gravado no SQLite (ver "Avisos dos gráficos"). Corpo JSON de até 2 KB; 202 `{ ok, count }`, 400 quando não confere com o catálogo, 413 acima do limite e 404 sem SQLite. É a única rota que grava e a única que aceita POST |
| `/stats/notices[?kind=empty\|failure][&symbol=BRK.A][&limit=100]` | Os avisos gravados, do visto mais recentemente ao mais antigo, com o mesmo token: `{ notices: [{ id, kind, ticker, symbol, timeframe, session, base, range, reason, count, first, last }], rows, maxRows, windowMinutes }`. `limit` vai de 1 a 1000. Sem SQLite, 404 |
| `/stats` | Cache (`series`, `bytes`, `maxBytes`, `evictions`, `bars`), cargas em andamento e na fila, totais e contadores por série (`requests`, `hits`, `misses`, `joined`, `stale`, `refused`, `loads`, `incomplete`, `exhausted`, `failures`, `upstreamCalls`, `evictions`, `reloads`, a sessão com a contagem de tentativas e a série em cache), recusas por token e memória do processo |

Ativos fora da lista e intervalos que não são séries guardadas (por exemplo 15m ou 4h, que o gráfico agrupa) recebem 400; 1h fora dos 17 ativos do piloto também.

Uma faixa inválida e os antigos `from`/`to` recebem 400. A faixa sem limite inferior começa em 2015 (o histórico SIP começa em 2016) e recebe páginas na proporção das barras pedidas, até 40. `/stats` conta por série `ranges`, `rangeJoined` e `rangeBars`.

Uma série sem nenhuma vela na janela recebe 404 `{"error":"No chart history","reason":"no-bars"}`, com `X-Eagle-History-TTL`; o gráfico mostra "No <timeframe> bars for <ativo>" e só pergunta de novo depois do TTL. Uma falha recebe 502 `{"error":"Chart history unavailable","reason":"<código>"}`, com `alpaca-http-<status>`, `timeout`, `page-limit`, `invalid-response`, `adjustment` ou `unavailable`, nunca o texto do erro.

### Cotações em lote no Builder

`GET /api/chart-history?symbols=AAPL,MSFT&interval=1D&fields=price,sma50,rsi14` aceita de 1 a 100 símbolos do catálogo e até 32 campos diários canônicos. A resposta contém `rows`. Cada linha tem `symbol`, `asOf` (data da sessão encerrada no mercado do ativo) e `values` (somente os campos pedidos). A validade em milissegundos vem em `X-Eagle-History-TTL`. Uma série sem fechamento da sessão fica fora do resultado. O cabeçalho `X-Eagle-History-Retry` indica em milissegundos quando consultar apenas os símbolos ausentes. Para sessões incompletas, a espera padrão é de 15 minutos, limitada pela troca de sessão. Falhas parciais de transporte têm espera padrão de 30 segundos. Um indicador sem barras suficientes retorna `null`.

O serviço reaproveita o histórico do gráfico e o SQLite. Pedidos simultâneos compartilham a carga de cada ativo. O servidor agrupa as consultas restantes por mercado e profundidade, em lotes de até 100 símbolos. As páginas usam a fila de baixa prioridade e o limite comum de chamadas à Alpaca. Um único pedido pode exigir várias páginas. Os indicadores de maior profundidade usam até 1.600 barras por ativo.

Os valores calculados ficam em memória por ativo, campo, sessão e revisão. Depois de uma correção de preços ou volume no SQLite, a linha inclui `revision`. A ausência do campo equivale a zero.

Quando o SQLite confirma a gravação, gráficos e lotes reutilizam as barras do banco. Sem SQLite ou quando a gravação é recusada, por exemplo por falta de sobreposição, uma janela separada mantém as barras diárias por até cinco minutos. O limite total dessas janelas é de 8 MiB. O diagnóstico `/stats` informa o consumo em `quoteWindows`.

Na mudança de pregão, o lote procura o último fechamento completo no SQLite. Solicita o trecho novo com até cinco barras de sobreposição e busca a parte anterior no banco. Se a sobreposição exigir mais de 31 dias ou faltar histórico local, o serviço pode ampliar a consulta. Uma correção de volume incrementa a revisão e preserva a série. Correções anteriores ao trecho lido só são detectadas quando esse trecho é consultado novamente. Se um preço conflitar com o banco, o lote verifica a janela por uma nova leitura em ordem decrescente antes de substituir a série na mesma transação. Um conflito sem confirmação deixa o ativo pendente.

O SQLite mantém o esquema existente. A coluna `series.resets` serve de revisão persistente, inclusive para correções sem descarte. Uma resposta vencida durante a leitura pode trazer `X-Eagle-History-TTL` igual a zero. O consumidor deve revalidá-la antes de exibir os valores como atuais.

Uma estimativa por dias corridos pode deixar de fora barras de uma série com lacunas longas. Para as séries curtas com fechamento atual, o serviço amplia a consulta até o início do histórico usado pelo gráfico, mantendo a data final da sessão. O trecho recente precisa coincidir. Uma série que já chegou ao início disponível no SQLite pode ser usada mesmo com menos barras do que a janela solicitada.

`GET /api/metric-inputs?universe=1` lê somente classificações disponíveis nos arquivos locais do serviço de métricas. A leitura não dispara coletas. O cabeçalho `X-Eagle-History-TTL` informa a validade restante da classificação em milissegundos, até cinco minutos. Listas do usuário, ordenação e filtros ficam no cliente. Um índice sem composição conhecida retorna cobertura indisponível. A cobertura representa o cadastro elegível do Eagle.

No SDK, `eagle.quotes` e `eagle.scan` com um universo nomeado permitem até 5.000 ativos e 120.000 valores de mercado por painel, com páginas de até 500 linhas. `eagle.history` tem orçamento separado de 120.000 barras, até 128 combinações de ativo e intervalo e até 5.000 barras por combinação. Estes limites continuam sujeitos ao tamanho máximo da resposta do SDK. A consulta em lote usa sessões encerradas. A sessão em andamento continua em `/api/chart-live`.

Em instalações com serviços separados, atualize o histórico e as métricas antes do cliente web. As rotas de um único ativo continuam compatíveis. O serviço de histórico precisa incluir os módulos compartilhados em `src/eagle`, `src/metrics`, `src/builder`, `src/chart`, `src/stage` e `src/dashboard` no pacote de execução e nas regras de detecção de mudanças.

### Verificação da publicação

1. Prepare uma cópia consistente do volume SQLite e registre a versão anterior. Valide o novo serviço com a cópia em ambiente isolado, usando Node 24. Não monte o volume de produção simultaneamente em duas instâncias.
2. Atualize primeiro o serviço de histórico e o de métricas. Confira a origem de cada implantação. O serviço `history-sqlite` pode exigir uma publicação separada, mesmo quando o cliente e as métricas acompanham a main. Para evitar uma corrida entre implantações automáticas, valide a versão candidata de cada serviço antes de promover o site.
3. Execute as verificações diretas e depois a do proxy na prévia. Confira a origem exata de homologação antes de fornecer a sessão. O modo web verifica a recusa anônima com HTTP 401 e desafio Bearer em cada rota antes de enviar o token de acesso de uma conta de teste aprovada. Forneça somente o JWT de curta duração pela entrada padrão, por um pipe de um processo confiável. Não use o refresh token. As credenciais dos serviços ficam restritas a seus próprios destinos. Não grave tokens no repositório, em logs, no endereço do site ou nos argumentos.

| Comando | Variáveis de ambiente |
|---|---|
| `node scripts/verify-market-services.mjs history` | `EAGLE_HISTORY_REMOTE_URL`, `EAGLE_HISTORY_TOKEN` |
| `node scripts/verify-market-services.mjs metrics` | `EAGLE_METRICS_REMOTE_URL`, `EAGLE_METRICS_REMOTE_TOKEN` |
| `node scripts/verify-market-services.mjs web` | `EAGLE_WEB_URL` e sessão de teste pela entrada padrão |

O verificador faz apenas GET. O histórico individual de AAPL e o lote de AAPL e MSFT devem concordar em sessão, preço e revisão. A resposta precisa incluir valores válidos de SMA9, SMA50 e RSI14 e ter validade positiva. Para comprovar a disponibilidade das classificações, o verificador exige pelo menos uma classificação de AAPL ou MSFT. Um diretório vazio é possível numa instalação nova, porém não comprova a disponibilidade dos dados. Falhas resultam em código de saída 1.

Promova o proxy e o cliente juntos e repita o modo web pelo domínio publicado. Se for preciso reverter, retorne primeiro o site e o proxy à versão anterior. Os serviços novos aceitam a consulta individual usada pelo cliente antigo.

### Avisos dos gráficos

O gráfico grava dois tipos de aviso, sem consultar a Alpaca para isso:

- `empty`: uma abertura que terminou sem nenhuma vela, em qualquer timeframe. `reason` é `no-bars` quando a série guardada não tem velas, ou `none-in-session` quando tem, mas nenhuma na sessão escolhida (Regular ou Extended).
- `failure`: uma consulta de histórico que falhou e deixou o aviso de falha na tela, na abertura (`range` = `head`) ou na rolagem (`range` = `before <data>`). `reason` é o código do 502 (acima), `http-<status>` sem código, `network` ou `timeout` no navegador.

Ficam de fora as cargas em andamento, as canceladas (troca de ativo ou gráfico fechado), o fim normal do histórico na rolagem e as buscas antecipadas que o gráfico não exibe como falha.

Cada linha guarda o ticker exibido (`BF-B`), o símbolo consultado (`BF.B`), o timeframe, a sessão, a base (`1m`, `5m`, `30m` ou `1D`), a faixa, o motivo, a primeira e a última ocorrência e a contagem. Um aviso igual em todos esses campos, visto até `EAGLE_HISTORY_NOTICES_WINDOW_MINUTES` (padrão 60) depois da última ocorrência, soma na mesma linha; o navegador também não reenvia o mesmo aviso por 10 minutos. Acima de `EAGLE_HISTORY_NOTICES_MAX` linhas (padrão 2000), saem as vistas há mais tempo. Os avisos ficam no mesmo arquivo do `EAGLE_HISTORY_DB` e continuam lá depois de um reinício; no Railway, isso depende do volume persistente, a confirmar na publicação. Sem SQLite (modo local do Vite), o aviso é aceito e descartado.

Para consultar:

```sh
curl -H "Authorization: Bearer <token>" "http://127.0.0.1:8787/stats/notices?limit=50"
curl -H "Authorization: Bearer <token>" "http://127.0.0.1:8787/stats/notices?kind=failure&symbol=BRK.A"
```

**Só no Eagle local:** `EAGLE_HISTORY_INITIAL_BARS` (por exemplo `1D=300`) encurta a primeira resposta do modo local do Vite, para testar visões que ela não cobre.

## Variáveis

| Variável | Uso |
|---|---|
| `ALPACA_API_KEY_ID`, `ALPACA_API_SECRET` | Credenciais da Alpaca, apenas no ambiente do servidor |
| `EAGLE_HISTORY_TOKEN` | Token de acesso, com 32 caracteres ou mais |
| `PORT` | Porta (padrão 8787; o Railway define a sua) |
| `HOST` | Interface (padrão `127.0.0.1`; no Railway, `::`) |
| `EAGLE_HISTORY_AVAILABLE_AFTER_MINUTES` | Margem após o pós-mercado (padrão 30, que dá as 20:30 ET da política do piloto) |
| `EAGLE_HISTORY_CACHE_MB` | Limite das séries em cache, em MiB (padrão 24) |
| `EAGLE_HISTORY_MAX_LOADS` | Cargas simultâneas na Alpaca (padrão 4) |
| `EAGLE_HISTORY_PAGES_PER_MINUTE` | Páginas da Alpaca em qualquer minuto, todas as consultas juntas (padrão 180; o plano permite 200) |
| `EAGLE_HISTORY_DB` | Arquivo SQLite num volume persistente; sem ela, nada é gravado (em teste) |
| `EAGLE_HISTORY_DB_CACHE_KB` | Cache de páginas do SQLite (padrão 2048) |
| `EAGLE_HISTORY_NOTICES_MAX` | Avisos de gráfico guardados no SQLite (padrão 2000, de 100 a 100000) |
| `EAGLE_HISTORY_NOTICES_WINDOW_MINUTES` | Janela em que um aviso igual soma na mesma linha (padrão 60, de 1 a 1440) |

## Histórico persistente (SQLite, em teste)

Com `EAGLE_HISTORY_DB`, o serviço grava as velas num SQLite (`historyStore.mjs`, `node:sqlite`). É a variante B do ensaio da branch `pilot/history-sqlite`. Sem a variável, o serviço funciona como antes.

- **Chave:** cada série é gravada com a chave do cache (`v1|sip|split|ATIVO|INTERVALO`, ou `v1|crypto|us|PAR|INTERVALO`). Mercado, feed e ajuste fazem parte dela, então velas de outro feed ou ajuste nunca se misturam.
- **Trechos completos:** a tabela `spans` guarda os trechos `[início, fim)` sem velas faltando.
- **Leitura:** cada pedido lê do banco só a faixa pedida, pela chave primária. Só os trechos que faltam vão à Alpaca, e as velas já gravadas continuam servindo.
- **Renovação:** quando uma sessão fecha, só as sessões novas vêm da Alpaca, mais 5 velas já gravadas de sobreposição.
- **Fim da cobertura:** a busca de uma sessão termina no fim do pós-mercado (20h ET, ou 17h no fechamento antecipado) e nunca a menos de 16 min do relógio (atraso do SIP). Com a última vela esperada gravada, o trecho fica coberto até ali, nunca além do que foi pedido; só o 1D, que tem uma única vela por dia, fica coberto até o fim do dia. Assim, repetir a faixa mais recente não volta à Alpaca, à noite ou depois da meia-noite, e o que o SIP negocia a partir das 21h entra na busca da sessão seguinte, que continua desse ponto. Detalhes em `docs/warehouse.md`, "Cobertura noturna".
- **Sessão incompleta:** se a sessão mais recente veio incompleta, ela fica gravada só até a última vela recebida e continua elegível para nova tentativa.
- **Ajuste por split:** cada busca traz de novo até 5 velas gravadas de cada lado do trecho que falta (`overlapBars`). Se algum preço vier diferente, o ajuste mudou. A série é apagada do banco e carregada de novo, e velas do ajuste antigo nunca entram numa resposta. Se só o volume mudar, a vela é corrigida sem apagar a série.
- **Falha da Alpaca:** nada é gravado. A série mais recente continua servida do banco como `stale`, mesmo depois de reiniciar o serviço. Uma faixa que já tinha parte das velas no banco volta com essas velas e `reachedStart: false`, para o navegador pedir de novo. Sem nenhuma vela, a resposta é 502.
- **Revisão de ajuste:** toda resposta traz `revision`, o número de vezes que a série foi recarregada por um novo ajuste. Quando a revisão muda, o serviço também tira a série recente da RAM. O navegador descarta tudo o que guardava da série e pede de novo o que os gráficos mostram, então nunca junta velas de revisões diferentes. Uma carga que esperava a Alpaca durante uma recarga é refeita.
- **Contrato:** é o mesmo da rota, mais o campo `revision`. O `Server-Timing` ganha `sqlite;dur`, e `X-Eagle-Alpaca-Pages` vale 0 quando tudo veio do banco.
- **Node:** 24 (`engines` no `package.json`). O serviço não inicia com outra versão.
- **Contadores em `/stats`:**
  - por série: `populatePages`, `renewalPages`, `resets`, `corrections`, `partial` e `storeReads`;
  - em `store`: leituras, escritas, tamanho do arquivo e do WAL. Não conta as velas gravadas, o que exigiria ler o banco inteiro a cada `/stats`: a contagem fica em `/stats/bars`, um ativo por vez;
  - em `memoryMiB.container`: a RAM do contêiner (cgroup).
- **RAM:** o cache em RAM continua limitado por `EAGLE_HISTORY_CACHE_MB`. O cache de páginas do SQLite é limitado por `EAGLE_HISTORY_DB_CACHE_KB` (padrão 2 MiB), sem mmap.

## Railway

O Railway não aceita mais `railway.json` (config-as-code). As configurações abaixo ficam na própria instância do serviço `history-pilot`, no ambiente `production`, que ainda roda a versão com lotes de AAPL e MSFT. Para a versão com cotações em lote, inclua os módulos compartilhados do SDK entre os arquivos observados.

- **Fonte:** `Eagle-Terminal/eagle`, branch `pilot/history-service`, com o builder Railpack.
- **Build:** `node --test server/historyPilot.test.mjs`.
- **Início:** `node server/history-service.mjs`.
- **Healthcheck:** `/health`, com 30 s de tempo limite.
- **Reinício:** `ON_FAILURE`, até 3 vezes.
- **Réplicas:** 1.
- Os arquivos observados para esta versão incluem `server/**`, `src/eagle/**`, `src/metrics/**`, `src/builder/**`, `src/chart/**`, `src/stage/**`, `src/dashboard/**`, `package.json` e `package-lock.json`.
- **Variáveis:** `ALPACA_API_KEY_ID=${{dashboard.ALPACA_API_KEY_ID}}` e `ALPACA_API_SECRET=${{dashboard.ALPACA_API_SECRET}}` (referências), `EAGLE_HISTORY_TOKEN` (só no servidor), `HOST=::` e `EAGLE_HISTORY_AVAILABLE_AFTER_MINUTES=30`.

## Executar localmente

```sh
EAGLE_HISTORY_TOKEN=<token local> railway run --service dashboard --environment production --no-local -- npm run history:service
curl -H "Authorization: Bearer <token local>" http://127.0.0.1:8787/stats
```

## Conectar o site ao histórico

O build e o servidor web exigem a [configuração de acesso do mesmo ambiente](../docs/eagle-access.md#ambiente), inclusive `EAGLE_ACCESS_ENV`, as duas variáveis públicas do Supabase e `EAGLE_DATABASE_URL`. Em homologação, defina também `EAGLE_STAGING_PROJECT_REF` com a referência do projeto isolado. Sem configuração válida, o build falha e as APIs do servidor respondem HTTP 503. Mantenha os segredos do banco apenas no serviço web, fora dos serviços de histórico e métricas.

No serviço web do Railway, use `npm run build` para gerar `dist/` e `npm start` para servir o site. Configure `HOST=0.0.0.0` e use o `PORT` fornecido pelo Railway. Defina `EAGLE_HISTORY_REMOTE_URL` com a origem HTTPS do serviço de histórico e `EAGLE_HISTORY_TOKEN` com o token desse serviço. Configure e atualize o `history-sqlite` separadamente.

Na Vercel, a função `api/[route].js` exige autenticação em todas as rotas do mercado. Use `EAGLE_ACCESS_ENV=staging` no Preview da branch a validar. Defina `EAGLE_HISTORY_REMOTE_URL` e `EAGLE_HISTORY_TOKEN` e confira a configuração de métricas para essa branch. Valide o acesso anônimo e autenticado na prévia antes de gerar o build com `EAGLE_ACCESS_ENV=production` e as credenciais de produção separadas.

`npm run build` e `npm test` executam `node --test server/vercelPackage.test.mjs`. O teste inicia a função numa pasta temporária com os módulos do servidor e os arquivos selecionados por `includeFiles` em `vercel.json`. Usa credenciais fictícias e espera HTTP 401 nas quatro rotas privadas verificadas. Se faltar uma dependência de execução, ajuste o padrão de arquivos, respeitando o limite de 256 caracteres. A simulação local usa as dependências instaladas e não substitui a validação do pacote publicado pela Vercel.

Para testar o build localmente, rode `npm run build` e `npm run preview` com as mesmas variáveis de acesso e histórico no processo. Se usar `.env.local`, inicie o servidor com `node --env-file=.env.local server/web.mjs`. O endereço padrão é `http://127.0.0.1:4173`. Em `npm run dev`, configure as variáveis de histórico no processo. Apenas o desenvolvimento local sem configuração de acesso dispensa o login. As três rotas do gráfico ficam na mesma origem do site em `/api/chart-history`, `/api/chart-live` e `/api/chart-notice`.

- O token é lido de `EAGLE_HISTORY_TOKEN` no ambiente do servidor local e enviado como `Authorization: Bearer`. Ele não entra no `define` nem no bundle.
- Só `symbol` e `interval` validados são encaminhados. A resposta mantém o corpo e os cabeçalhos `X-Eagle-History-*`, `X-Eagle-Alpaca-*` e `Server-Timing`, incluindo cache e TTL. Outros cabeçalhos do serviço não são repassados.
- Uma série sem velas passa como 404 `{"error":"No chart history","reason":"no-bars"}`, com o TTL. Qualquer outro erro do serviço (HTTP diferente de 200, conexão recusada ou tempo esgotado) vira 502 `{"error":"Chart history unavailable"}`, com o `reason` do serviço só quando é um código curto (`[a-z0-9-]`). O log registra só a série, o status e o código.
- `POST /api/chart-notice` é encaminhado ao serviço com o token, até 2 KB; o serviço valida o aviso.
- O endereço precisa ser HTTPS, ou HTTP no loopback para testes, e conter só a origem.
- Sem serviço de histórico configurado, o gráfico mostra falha de carregamento e permite tentar novamente. Para usar a Alpaca diretamente apenas em desenvolvimento, configure `EAGLE_HISTORY_PILOT=1` e as duas credenciais no ambiente do Vite, sem URL remota.

### No navegador

- Cada gráfico pede a série do seu ativo e intervalo; no 1h também pede a série diária do mesmo ativo, usada pela linha de dados e pelos estudos diários, e a linha de RS pede a série do benchmark.
- Gráficos que mostram a mesma série compartilham a consulta, e um Retry que recupera a série recupera todos eles.
- O navegador usa dois limites, 34 séries e 25.000 velas retidas. Ao ultrapassar o orçamento, saem primeiro as séries fora de uso, em ordem de acesso. Se for preciso liberar mais velas, preserva a faixa visível e o aquecimento de todos os gráficos abertos e libera as datas extras. A demanda ativa pode ultrapassar o orçamento enquanto estiver na tela. Uma faixa descartada pode ser solicitada de novo. Uma série vencida continua na tela até a renovação chegar.
- Medição de 03/12/2026, com 4 gráficos (dois em 1D e dois em 1h), 4 voltas pelos 17 ativos e o `history-ondemand` no Railway: com 34 séries, as 51 voltas vieram do navegador, com mediana de 43 ms e nenhuma consulta ao Railway. Com 24, só 21 vieram do navegador; a mediana foi de 335 ms, com 60 consultas e 70 descartes. O custo foi de cerca de 0,6 MiB de heap.
- Se o universo ou as quantidades de velas crescerem, o limite deve passar a ser contado em velas ou bytes, em vez de séries.

### Visão do painel e carga por faixa

Implementa a seção "Gráfico — restauração da visão e carga de velas" de `docs/requirements.md`.

- **Salvamento:** cada painel guarda no workspace (`panel.chartView`, separado de `chartSettings`) uma visão por intervalo. Ela é salva 120 ms depois que o usuário termina um zoom ou uma rolagem (roda, arrasto, teclado ou duplo clique no eixo do tempo) ou muda a escala de preço (arrasto, roda ou duplo clique no eixo de preço). Dados novos, ajustes automáticos e mudanças de largura não salvam.
- **Formato:** símbolo, intervalo, `follow` (o centro da última vela estava na área do gráfico), `bars` (velas visíveis antes da folga), `offset` (a folga: velas vazias à direita) e as datas `from`/`to` visíveis. Também `scale` (`auto` ou `manual`), com `priceLow`/`priceHigh` na manual.
- **Reabertura (abrir o gráfico, F5):** a visão vai para o presente, com a folga configurada (Right margin, padrão 10 barras) e o zoom salvo, mesmo que estivesse num trecho antigo ou com outra folga (decisão de 10/12/2026). A escala de preço volta no mesmo modo. A manual volta com a faixa salva, ajustada o mínimo necessário para a última vela caber, e é aplicada depois que as velas chegam. Esse ajuste só acontece durante a abertura, incluindo a primeira resposta da sessão em curso; depois, a faixa manual fica fixa, mesmo quando velas novas saem dela. Enquanto faltam velas, a visão é recolocada a cada página que chega.
- **Painel novo:** abre no padrão do Eagle ou na janela do template (`template.view`, só quando o gráfico de origem acompanhava a última vela). Templates e dashboards antigos, sem visão, continuam válidos.
- **Quantidade:** as velas visíveis mais o aquecimento dos indicadores ativos (período − 1 nas médias; nos estudos, o maior período mais as suavizações; na RS diária, também a janela de máximas). O navegador guarda trechos contínuos por série, pede primeiro a série padrão para uma visão na última vela e só as velas que faltam antes dela. Um trecho antigo é pedido diretamente, e lacunas entre trechos são pedidas com `after`. A cobertura é reaproveitada enquanto estiver no cache.
- **Histórico auxiliar:** a série diária do 1h e o benchmark da RS usam o lote mais recente neste piloto. Quando o lote auxiliar fica fora da faixa consultada, o gráfico avisa que o estudo está indisponível para a faixa.
- **Limite:** se o histórico começa antes de cobrir a visão, o painel mostra "History starts AAAA-MM-DD" e mantém a visão; enquanto carrega, mostra "Loading bars…".
- **Troca de ativo e de intervalo, na mesma aba (regra das 300 velas):** o zoom é o salvo para o intervalo de destino ou o da tela; a posição e a folga vêm da tela. Com a última vela visível, a folga em barras e o espaçamento continuam; um destino com poucas velas deixa o espaço restante vazio à esquerda. Num trecho antigo, a vela visível mais à direita vai para junto da régua se estiver entre as 300 mais recentes do destino (a última é a nº 1, contadas no intervalo exibido); se for mais antiga, vai a 300ª. Antes da primeira vela de uma série com menos de 300: se ela couber inteira no zoom com a folga configurada, aparece inteira; se não, a primeira vela fica na borda esquerda, no mesmo zoom. O navegador pede primeiro as 300 velas mais recentes do destino e depois só o que falta para a visão e o aquecimento.
- **Velas novas no pregão:** com a última vela visível, consomem a folga acima da configurada e depois fazem o gráfico andar; com ela fora da tela, nada se mexe. A vela em formação e as velas antigas não mexem na visão.
- **Fora desta etapa:** a série diária do 1h e o benchmark da RS continuam vindo só da série padrão; Supabase, PostgreSQL e login ficam para depois.

```sh
EAGLE_HISTORY_PILOT=1 EAGLE_HISTORY_REMOTE_URL=https://history-pilot-production.up.railway.app \
  railway run --service history-pilot --environment production --no-local -- \
  node ./node_modules/vite/bin/vite.js --host 127.0.0.1 --port 5184 --strictPort
```

O Vite 8 impede dois servidores de desenvolvimento com o mesmo `cacheDir`. Para rodar ao lado de outro piloto do mesmo projeto, use uma configuração que só troque o `cacheDir`.
