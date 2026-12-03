# Serviço de histórico do piloto

Serviço Node separado que entrega o histórico fechado de AAPL e MSFT nos intervalos 1D e 1h a partir das barras SIP da Alpaca. A lógica de agrupamento, paginação e validação foi portada do middleware do Vite (`vite.config.mjs`). As respostas mantêm o formato `{ AAPL: Bar[], MSFT: Bar[] }` do middleware.

- `historyPilot.mjs`: calendário de sessões fechadas, cache, carga compartilhada e contadores.
- `historyProxy.mjs`: middleware do modo conectado do Vite, que encaminha `/api/chart-history` a este serviço.
- `chartTime.mjs`: a mesma conversão de horário de `exchangeChartTime` (`src/chart/demoBars.ts`), sem carregar os dados de demonstração.
- `history-service.mjs`: servidor HTTP.
- `historyPilot.test.mjs`: testes com uma Alpaca simulada e relógio controlado (incluídos no `npm test`).
- A configuração do serviço no Railway está na seção Railway, abaixo.

## Política de cache

- Um lote por intervalo, com os dois ativos. Ficam no máximo dois lotes em memória, e uma renovação substitui o lote anterior.
- Pedidos simultâneos do mesmo intervalo compartilham uma única carga na Alpaca.
- O lote cobre até a última sessão da NYSE considerada fechada, segundo o calendário de `src/dashboard/marketSessions.ts`, que já inclui feriados e pregões reduzidos.
- **Política do piloto: uma sessão é considerada fechada às 20:30 ET.** Isso equivale ao fim do pós-mercado (20:00 ET) mais 30 min de margem. Num pregão reduzido, o pós-mercado termina às 17:00 ET e a sessão fecha às 17:30 ET. A margem é uma hipótese ainda não medida na Alpaca e pode ser ajustada em `EAGLE_HISTORY_AVAILABLE_AFTER_MINUTES`.
- O lote é reutilizado até a próxima sessão ser considerada fechada. Em fim de semana e feriado não há chamadas.
- O cabeçalho `X-Eagle-History-TTL` informa quanto falta para a próxima renovação.
- Um lote só é completo quando AAPL e MSFT trazem a última barra esperada da sessão. No 1D é a barra do dia. No 1h é a hora final do pós-mercado: a barra das 19:00 ET num pregão normal, ou das 16:00 ET num reduzido. Ter uma barra com a data certa não basta.
- Um lote incompleto é servido, e a carga é repetida após 15 min. Cada intervalo e sessão tem no máximo três cargas incompletas: a inicial e duas novas tentativas.
- Depois da terceira, o lote continua disponível, sinalizado como incompleto, e não há novas chamadas à Alpaca até a próxima sessão esperada. A mudança de sessão reinicia o limite.
- Falhas de conexão não consomem tentativas, porque não produzem lote. Elas seguem a regra de falha descrita abaixo.
- Se a Alpaca falhar, o serviço continua servindo o lote anterior (`stale`) e só tenta de novo após 30 s.
- As consultas terminam pelo menos 16 min no passado. Sem plano pago, a Alpaca recusa dados SIP mais recentes que 15 min (HTTP 403).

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
| `/api/chart-history?interval=1D` ou `1h` | Lote do intervalo. Cabeçalhos: `X-Eagle-History-Cache` (`hit`, `miss`, `joined` ou `stale`), `X-Eagle-History-Session`, `X-Eagle-History-Complete`, `X-Eagle-History-Attempts` (cargas da sessão atual), `X-Eagle-History-TTL`, `X-Eagle-Alpaca-Requests` e `X-Eagle-Alpaca-Requests-Interval` |
| `/stats` | Contadores por intervalo (`requests`, `hits`, `misses`, `joined`, `stale`, `refused`, `loads`, `incomplete`, `exhausted` (sessões que esgotaram as tentativas), `failures`, `upstreamCalls`), lotes retidos, recusas por token e memória do processo |

## Variáveis

| Variável | Uso |
|---|---|
| `ALPACA_API_KEY_ID`, `ALPACA_API_SECRET` | Credenciais da Alpaca, apenas no ambiente do servidor |
| `EAGLE_HISTORY_TOKEN` | Token de acesso, com 32 caracteres ou mais |
| `PORT` | Porta (padrão 8787; o Railway define a sua) |
| `HOST` | Interface (padrão `127.0.0.1`; no Railway, `::`) |
| `EAGLE_HISTORY_AVAILABLE_AFTER_MINUTES` | Margem após o pós-mercado (padrão 30, que dá as 20:30 ET da política do piloto) |

## Railway

O Railway não aceita mais `railway.json` (config-as-code). As configurações abaixo ficam na própria instância do serviço `history-pilot`, no ambiente `production`:

- **Fonte:** `Eagle-Terminal/eagle`, branch `pilot/history-service`, com o builder Railpack.
- **Build:** `node --test server/historyPilot.test.mjs`.
- **Início:** `node server/history-service.mjs`.
- **Healthcheck:** `/health`, com 30 s de tempo limite.
- **Reinício:** `ON_FAILURE`, até 3 vezes.
- **Réplicas:** 1.
- **Arquivos observados:** `server/**`, `src/dashboard/marketSessions.ts`, `package.json` e `package-lock.json`.
- **Variáveis:** `ALPACA_API_KEY_ID=${{dashboard.ALPACA_API_KEY_ID}}` e `ALPACA_API_SECRET=${{dashboard.ALPACA_API_SECRET}}` (referências), `EAGLE_HISTORY_TOKEN` (só no servidor), `HOST=::` e `EAGLE_HISTORY_AVAILABLE_AFTER_MINUTES=30`.

## Executar localmente

```sh
EAGLE_HISTORY_TOKEN=<token local> railway run --service dashboard --environment production --no-local -- npm run history:service
curl -H "Authorization: Bearer <token local>" http://127.0.0.1:8787/stats
```

## Conectar o Eagle local

Com `EAGLE_HISTORY_PILOT=1` e `EAGLE_HISTORY_REMOTE_URL`, o Vite deixa de chamar a Alpaca. Ele passa a encaminhar `/api/chart-history` ao serviço:

- O token é lido de `EAGLE_HISTORY_TOKEN` no ambiente do servidor local e enviado como `Authorization: Bearer`. Ele não entra no `define` nem no bundle.
- A resposta mantém o corpo e os cabeçalhos `X-Eagle-History-*` e `X-Eagle-Alpaca-*`, incluindo cache e TTL. Outros cabeçalhos do serviço não são repassados.
- Qualquer erro do serviço (HTTP diferente de 200, conexão recusada ou tempo esgotado em 20 s) vira 502 `{"error":"Chart history unavailable"}`. O log registra só o intervalo e o tipo de falha.
- O endereço precisa ser HTTPS, ou HTTP no loopback para testes, e conter só a origem.
- Sem `EAGLE_HISTORY_REMOTE_URL`, o piloto continua chamando a Alpaca localmente, como antes.

```sh
EAGLE_HISTORY_PILOT=1 EAGLE_HISTORY_REMOTE_URL=https://history-pilot-production.up.railway.app \
  railway run --service history-pilot --environment production --no-local -- \
  node ./node_modules/vite/bin/vite.js --host 127.0.0.1 --port 5184 --strictPort
```

O Vite 8 impede dois servidores de desenvolvimento com o mesmo `cacheDir`. Para rodar ao lado de outro piloto do mesmo projeto, use uma configuração que só troque o `cacheDir`.
