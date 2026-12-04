# Serviço de histórico do piloto

Serviço Node separado que entrega o histórico fechado de 17 ativos nos intervalos 1D e 1h a partir das barras SIP da Alpaca, carregando cada série (ativo e intervalo) sob demanda. Ativos: AAPL, MSFT, NVDA, AMZN, GOOGL, META, TSLA, AVGO, JPM, V, LLY, XOM, COST, NFLX, AMD, SPY e QQQ, definidos em `src/chart/historyUniverse.ts` e compartilhados com o gráfico.

- `historyPilot.mjs`: calendário de sessões fechadas, cache por série, carga compartilhada, descarte e contadores.
- `historyRoute.mjs`: validação e resposta de `/api/chart-history`.
- `chartTime.mjs`: a mesma conversão de horário de `exchangeChartTime` (`src/chart/demoBars.ts`), sem carregar os dados de demonstração.
- `history-service.mjs`: servidor HTTP.
- `historyPilot.test.mjs`: testes com uma Alpaca simulada e relógio controlado (incluídos no `npm test`).
- A configuração do serviço no Railway está na seção Railway, abaixo.

## Política de cache

- Uma série por ativo e intervalo, com a chave `v1|sip|split|<ATIVO>|<INTERVALO>`. Feed e ajuste fazem parte da chave para que uma mudança futura não misture dados, e `v1` permite invalidar o formato.
- A série só é carregada quando algum gráfico a pede. Pedidos simultâneos da mesma série e sessão compartilham uma única carga; séries diferentes carregam separadamente.
- Um pedido feito depois da virada da sessão nunca se junta a uma carga da sessão anterior ainda em andamento: ele inicia a carga da sessão nova. Se a carga antiga terminar depois, ela só responde a quem a pediu e não substitui a série mais nova no cache.
- **Quantidade provisória de velas** (`HISTORY_INITIAL_BARS`): 750 no 1D (cerca de dois anos mais 200 de aquecimento) e 380 no 1h (cerca de dez sessões com pré e pós-mercado mais 200 de aquecimento). A consulta pede as velas mais recentes primeiro (`sort=desc`), até completar a quantidade. Numa próxima rodada, a faixa visível ou o zoom salvo e os indicadores ativos definem a quantidade (`docs/requirements.md`).
- **Limite de memória:** 24 MiB de séries serializadas (`EAGLE_HISTORY_CACHE_MB`). Ao passar do limite, saem primeiro as séries de uma sessão anterior e depois as menos usadas recentemente. Uma série em carga nunca sai, e a recém-carregada fica mesmo que sozinha passe do limite. O descarte remove a série inteira.
- **Concorrência:** no máximo 4 cargas na Alpaca ao mesmo tempo (`EAGLE_HISTORY_MAX_LOADS`); as demais esperam a vez.
- A série cobre até a última sessão da NYSE considerada fechada, segundo o calendário de `src/dashboard/marketSessions.ts`, que já inclui feriados e pregões reduzidos.
- **Política do piloto: uma sessão é considerada fechada às 20:30 ET.** Isso equivale ao fim do pós-mercado (20:00 ET) mais 30 min de margem. Num pregão reduzido, o pós-mercado termina às 17:00 ET e a sessão fecha às 17:30 ET. A margem é uma hipótese ainda não medida na Alpaca e pode ser ajustada em `EAGLE_HISTORY_AVAILABLE_AFTER_MINUTES`.
- A série é reutilizada até a próxima sessão ser considerada fechada e só é renovada quando volta a ser pedida, recarregada inteira. Em fim de semana e feriado não há chamadas.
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

Todas as rotas aceitam só `GET`. Com exceção de `/health`, exigem `Authorization: Bearer <EAGLE_HISTORY_TOKEN>`.

| Rota | Resposta |
|---|---|
| `/health` | `{"ok":true}`, sem dados |
| `/api/chart-history?symbol=NVDA&interval=1D` | Uma série: `{ symbol, interval, session, complete, bars }`, com as barras da mais antiga para a mais recente. Cabeçalhos: `X-Eagle-History-Cache` (`hit`, `miss`, `joined` ou `stale`), `-Symbol`, `-Interval`, `-Session`, `-Complete`, `-Attempts` (cargas da sessão atual), `-Bars`, `-TTL`, `X-Eagle-Alpaca-Requests` (total), `X-Eagle-Alpaca-Requests-Series`, `X-Eagle-Alpaca-Pages` (páginas da carga atual) e `Server-Timing` (`cache`, `total` e, numa carga, `alpaca`) |
| `/stats` | Cache (`series`, `bytes`, `maxBytes`, `evictions`, `bars`), cargas em andamento e na fila, totais e contadores por série (`requests`, `hits`, `misses`, `joined`, `stale`, `refused`, `loads`, `incomplete`, `exhausted`, `failures`, `upstreamCalls`, `evictions`, `reloads`, a sessão com a contagem de tentativas e a série em cache), recusas por token e memória do processo |

Ativos fora da lista e intervalos diferentes de 1D e 1h recebem 400.

**Faixas personalizadas (próxima rodada):** os parâmetros `bars` (quantidade calculada pela faixa visível e pelo aquecimento dos indicadores) e `from`/`to` (`YYYY-MM-DD`) estão reservados e hoje recebem 400. Uma visão histórica deve poder pedir uma faixa de datas diretamente, por exemplo `?symbol=NVDA&interval=1D&from=2019-01-02&to=2020-12-31`, sem carregar as velas seguintes até a sessão atual.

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

## Railway

O Railway não aceita mais `railway.json` (config-as-code). As configurações abaixo ficam na própria instância do serviço de teste `history-ondemand`, no ambiente `production`. O `history-pilot`, com os lotes de AAPL e MSFT da branch `pilot/history-service`, segue separado.

- **Fonte:** `Eagle-Terminal/eagle`, branch `pilot/history-service-on-demand`, com o builder Railpack.
- **Build:** `node --test server/historyPilot.test.mjs`.
- **Início:** `node server/history-service.mjs`.
- **Healthcheck:** `/health`, com 30 s de tempo limite.
- **Reinício:** `ON_FAILURE`, até 3 vezes.
- **Réplicas:** 1.
- **Arquivos observados:** `server/**`, `src/dashboard/marketSessions.ts`, `src/chart/historyUniverse.ts`, `package.json` e `package-lock.json`.
- **Variáveis:** `ALPACA_API_KEY_ID=${{dashboard.ALPACA_API_KEY_ID}}` e `ALPACA_API_SECRET=${{dashboard.ALPACA_API_SECRET}}` (referências), `EAGLE_HISTORY_TOKEN` (próprio deste serviço, só no servidor), `HOST=::` e `EAGLE_HISTORY_AVAILABLE_AFTER_MINUTES=30`. `EAGLE_HISTORY_CACHE_MB` e `EAGLE_HISTORY_MAX_LOADS` ficam nos padrões (24 e 4).

## Executar localmente

```sh
EAGLE_HISTORY_TOKEN=<token local> railway run --service dashboard --environment production --no-local -- npm run history:service
curl -H "Authorization: Bearer <token local>" http://127.0.0.1:8787/stats
```

O Eagle se conecta a este serviço pelo modo conectado do Vite, que encaminha `/api/chart-history` e acrescenta o token no servidor. Esse lado fica na branch do frontend.
