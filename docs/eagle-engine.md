# Eagle Engine

O processo de histórico do Eagle reúne o carregamento sob demanda, as atualizações da sessão e a sincronização diária. Os três caminhos usam a mesma política de mercado e a mesma fila de chamadas à Alpaca. O serviço continua funcionando sem a carga automática quando a opção está desligada.

## Limites dos módulos

| Responsabilidade | Código ou contrato | Estado |
| --- | --- | --- |
| Compor o motor e controlar início e parada | [server/engine/index.mjs](../server/engine/index.mjs) | Implementado |
| Autenticar, servir HTTP e controlar o arquivo | [server/history-service.mjs](../server/history-service.mjs) | Integrado |
| Resolver pregões, ajustes, prioridade e páginas da Alpaca | [server/historyPilot.mjs](../server/historyPilot.mjs) e catálogo de [instrumentos](../src/chart/historyUniverse.ts) | Reutilizado |
| Agendar, agrupar, sincronizar e medir o progresso | [marketData/dailySync.mjs](../server/engine/marketData/dailySync.mjs) | Implementado |
| Planejar a leitura e confirmar a gravação da série | [marketData/historyAdapter.mjs](../server/engine/marketData/historyAdapter.mjs) e [historyStore.mjs](../server/historyStore.mjs) | SQLite |
| Centralizar leituras das caixas | Consulta por universo, data de corte, versão e cobertura | Próxima etapa |
| Analytics | Avaliador existente por ID, janela, parâmetros, versão da fórmula e insumos | Integração futura |
| Screener e alertas | Seleção por usuário e versão, histórico e eventos idempotentes | Integração futura |

O motor expõe `marketData.history` e, quando habilitado, `marketData.daily`. Os demais módulos entram pelo mesmo ponto de composição quando tiverem consumidores. O servidor web e a interface não iniciam agendadores.

## Fluxo diário

1. Na inicialização, deduplicar os símbolos canônicos. Resolver separadamente o último pregão encerrado dos EUA e o último dia UTC encerrado de cripto. A mesma execução mantém essas datas até terminar.
2. Verificar a cobertura contígua da série diária. Se a janela já chega ao corte e cobre o início solicitado, dispensar a chamada. Para uma série nova, solicitar 400 dias corridos dos EUA ou 365 dias corridos de cripto. O objetivo é ter 260 pregões e 43 semanas quando o instrumento tiver histórico suficiente.
3. Na renovação, reler até cinco barras para conferir ajustes. Agrupar por mercado e início da faixa. Solicitar até 32 ativos dos EUA por lote inicial, 15 pares cripto ou 120 ativos em uma renovação curta. Seguir todos os tokens de paginação antes de gravar o lote. Há uma única consulta em lote ativa, com prioridade de fundo.
4. Validar o horário, a ordem, OHLCV, o fechamento esperado e as observações que já existiam na faixa. O período consultado pode incluir dias sem negociação. Não sintetizar barras, nem declarar que um IPO já possui 260 pregões. Se a resposta estiver incompleta no corte, manter a série anterior e indicar pendência.
5. Confirmar cada série em transação própria. Alteração apenas no volume atualiza a barra. Mudanças de preço na sobreposição exigem uma segunda consulta desde a observação mais antiga preservada. A troca da série e da revisão exige que todas as datas já salvas estejam presentes. Uma resposta malformada, falha de página ou falha da transação preserva os dados anteriores.
6. Invalidar a entrada em memória correspondente. Se o gráfico estiver gravando, ou tiver mudado a revisão ou a última data durante a consulta, adiar o ativo. Ao reiniciar, usar as faixas persistidas como ponto de retomada.

A sincronização é atômica por série, não por universo. Uma futura consulta de mercado precisa identificar a composição, o pregão, a cobertura e os símbolos ausentes antes de calcular rankings. A prontidão das 260 barras não garante a continuidade de todos os pregões nem a validade de indicadores com janelas maiores. O gráfico pode solicitar períodos anteriores e intraday normalmente.

## Operação e validação

- No serviço que possui o volume persistente, manter as variáveis de [configuração do histórico](../server/README.md) e definir `EAGLE_DAILY_SYNC=1`. É necessário `EAGLE_HISTORY_DB`. Usar um único processo escritor por arquivo. Não apontar outro serviço para esse volume.
- O comando continua sendo `npm run history:service` com Node 24. A opção padrão é desligada. O processo inicia a carga após abrir a porta e acorda no próximo corte dos EUA ou de cripto. Os valores padrão são 20h30 em Nova York no pregão normal, 17h30 no fechamento antecipado às 13h e 00h05 UTC para cripto. Conferir a vigência do calendário dos EUA antes de 2028.
- O limite global e a reserva da sessão em curso são os mesmos dos gráficos. Falhas deixam os símbolos pendentes. A execução tenta novamente após 15 e 30 minutos, limitada a três tentativas por combinação de datas. HTTP 401, 402 e 403 interrompem o lote até a próxima mudança de sessão. HTTP 429 respeita a espera pedida pelo fornecedor. Três falhas de lote seguidas interrompem a rodada.
- Em `GET /stats` autenticado, consultar `dailySync`. Desligado retorna `null`. Ao rodar, conferir `running`, `startedAt`, `finishedAt`, `nextRun`, `attempt` e `result`. Em cada mercado, `current + updated` conta as séries com o último fechamento. `short` é o subconjunto com menos de 260 barras na faixa. `pending` é o total restante. `rows` inclui a sobreposição regravada e `pages` conta chamadas. `issues` mostra até 20 exemplos de pendências. `blocked` registra interrupções.
- Antes de ativar em produção, testar em volume separado com acesso autorizado à Alpaca. Conferir atraso, lacunas, duração, uso de disco, taxa de chamadas e o comportamento dos gráficos. Para voltar ao modo sob demanda, desligar `EAGLE_DAILY_SYNC` e reiniciar o serviço. A base permanece disponível no formato atual.
- Para testar sem rede ou credenciais, executar `node --test server/engine/dailySync.test.mjs` e `node test/dailyUniverse.mjs`. O segundo exercício usa todo o catálogo com respostas sintéticas, reabre um SQLite temporário entre pregões, exige zero chamadas na repetição e verifica a integridade antes de remover o arquivo de teste.

## Evolução para PostgreSQL e Supabase

O agendador recebe `calendar(at)`, `source({ symbols, date, from, signal, onPage })` e um repositório com `plan(symbol, session)` e `commit(job, session, bars)`. Os dois métodos aceitam resultados assíncronos. O primeiro devolve o trabalho necessário ou um estado. O segundo confirma a versão observada e devolve o resultado ou uma solicitação de nova verificação. A chave de uma barra inclui fornecedor, feed, ajuste, instrumento, período e instante. Os tempos de gráfico dos EUA representam o horário local de Nova York codificado em segundos. Preservar essa convenção no adaptador ou converter explicitamente antes de usar um instante UTC.

Para migrar, implementar um adaptador PostgreSQL, uma restrição de unicidade e transações por série com revisão. Antes de usar múltiplas réplicas, coordenar os escritores e o orçamento de API. Comparar leituras com SQLite antes da troca. O histórico interativo também usa operações de intervalo síncronas e requer adaptação própria. Para Supabase, separar os dados privados por usuário e manter as credenciais de serviço fora do navegador. Esta etapa não instala dependências nem migra dados.

## Referências de desenho

- [System Design Primer](https://github.com/donnemartin/system-design-primer#refresh-ahead) orientou a atualização antecipada com limites de trabalho em segundo plano.
- [VectorBT, fábrica de indicadores](https://github.com/polakowo/vectorbt/blob/master/vectorbt/indicators/factory.py) orientou a deduplicação de entradas equivalentes e os critérios de reuso futuro.
- [Barras históricas da Alpaca](https://docs.alpaca.markets/reference/stockbars) documenta a paginação compartilhada pelos símbolos de uma consulta.
