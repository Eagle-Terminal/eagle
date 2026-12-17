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
| Centralizar leituras das caixas | Consulta por universo, data de corte, versão e cobertura | Implementado |
| Analytics | Avaliador existente por ID, janela, parâmetros, versão da fórmula e insumos | Integrado |
| Screener, Watchlist e Reports | Escopos e avaliação comum, histórico idempotente de listas filtradas | Integrado |

O motor expõe `marketData.history` e, quando habilitado, `marketData.daily`. Os demais módulos entram pelo mesmo ponto de composição quando tiverem consumidores. O servidor web e a interface não iniciam agendadores.

## Fluxo diário

1. Na inicialização, deduplicar os símbolos canônicos. Resolver separadamente o último pregão encerrado dos EUA e o último dia UTC encerrado de cripto. A mesma execução mantém essas datas até terminar.
2. Verificar a cobertura contígua da série diária. Se a janela já chega ao corte e cobre o início solicitado, dispensar a chamada. Para uma série nova, solicitar 400 dias corridos dos EUA ou 365 dias corridos de cripto. O objetivo é ter 260 pregões e 43 semanas quando o instrumento tiver histórico suficiente.
3. Na renovação, reler até cinco barras para conferir ajustes. Agrupar por mercado e início da faixa. Solicitar até 32 ativos dos EUA por lote inicial, 15 pares cripto ou 120 ativos em uma renovação curta. Seguir todos os tokens de paginação antes de gravar o lote. Há uma única consulta em lote ativa, com prioridade de fundo.
4. Validar o horário, a ordem, OHLCV, o fechamento esperado e as observações que já existiam na faixa. O período consultado pode incluir dias sem negociação. Não sintetizar barras, nem declarar que um IPO já possui 260 pregões. Se a resposta estiver incompleta no corte, manter a série anterior e indicar pendência.
5. Confirmar cada série em transação própria. Alteração apenas no volume atualiza a barra. Mudanças de preço na sobreposição exigem uma segunda consulta desde a observação mais antiga preservada. A troca da série e da revisão exige que todas as datas já salvas estejam presentes. Uma resposta malformada, falha de página ou falha da transação preserva os dados anteriores.
6. Invalidar a entrada em memória correspondente. Se o gráfico estiver gravando, ou tiver mudado a revisão ou a última data durante a consulta, adiar o ativo. Ao reiniciar, usar as faixas persistidas como ponto de retomada.

A sincronização é atômica por série, não por universo. A consulta de mercado identifica a composição, o pregão, a cobertura e os símbolos ausentes antes de calcular rankings. A prontidão das 260 barras não garante a continuidade de todos os pregões nem a validade de indicadores com janelas maiores. O gráfico pode solicitar períodos anteriores e intraday normalmente.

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

## Etapas 3 a 6 — leitura, Analytics e consumidores

### 3. Consulta diária compartilhada

- O serviço de histórico continua sendo o único escritor de OHLCV. A rota autenticada GET /api/market-daily apenas consulta a base, sem chamar a Alpaca.
- Parâmetros: symbols (até 64 símbolos canônicos), at (milissegundos UTC de uma consulta), bars (1–1600, até 20 mil linhas por pedido) e metrics (até 64 IDs canônicos). O proxy encaminha somente esses parâmetros e acrescenta o token no servidor. A rota funciona também pelo mesmo mapa em Vercel e no servidor web.
- A resposta informa o corte dos EUA e o corte UTC de cripto, a origem, revisão de ajuste e SHA-256 do conteúdo de cada série, profundidade, lacunas observáveis e estado ready, short, missing ou gapped. A consulta só retorna barras até o corte. Uma série que não chega ao corte é missing; uma janela menor permanece short. O calendário atual só permite confirmar lacunas de ações em 2026–2027.
- O adaptador createDailyReadRepository(store) implementa read(symbol, end, bars). createDailyQuery também aceita diretamente um repositório assíncrono que devolva span, bars, revision e source. Logo, um adaptador PostgreSQL pode preservar o contrato sem mudar os consumidores.
- O cliente deduplica símbolos, separa as requisições com métricas das de OHLCV puro e agrupa em 64 ativos, com três pedidos simultâneos por coleção. Publica a coleção após os lotes, rejeita cortes contraditórios e indica falhas parciais. O cache de coleções tem limite de quatro entradas e 550 mil barras estimadas; revalidação periódica de 15 minutos. Não há transação única do universo inteiro: uma alteração de mesmo pregão durante vários lotes é identificada pelas versões de série. Um snapshot preserva o corte.
- Em modo antigo ou sem SQLite, somente um pedido explícito pequeno (até 32 símbolos) pode voltar ao caminho sob demanda do gráfico. Não há carga automática de milhares de símbolos no modo legado. Quando houver uma caixa de universo e o serviço diário estiver totalmente indisponível, a calculadora pode obter até 32 símbolos explicitamente selecionados pelo caminho antigo, fora da coleção ampla; essas cotações não entram em breadth, rankings nem filtros.

### 4. Analytics

- O motor compõe createAnalytics, ligado à consulta diária. O avaliador existente do catálogo executa os IDs solicitados e reutiliza cálculos dentro de cada conjunto de insumos. A chave contém versão da fórmula, código canônico, corte, profundidade, hash dos dados e hash do benchmark SPY alinhado; a cache LRU é limitada a 256 avaliadores. Uma correção de preço ou volume invalida o resultado por conteúdo.
- O dashboard só solicita cálculos para os símbolos que os usam. Campos adicionais usam a mesma série e benchmark e o provedor de cadastro/fundamentos existente. A cache de detalhes é limitada e os pedidos são agrupados em três fluxos. Os gráficos e o painel de métricas detalhadas preservam as rotas interativas com janelas próprias.
- Métricas que precisam de insumos não disponíveis (intraday, opções, dados licenciados, mais histórico, ratings proprietários ou cobertura de universo próprio) continuam sem valor. Não são simuladas.
- Stage Analysis e Market Breadth compartilham as classificações calculadas por série enquanto a janela é a mesma.

### 5. Screener, Watchlist e Reports

- Uma coleção reúne os candidatos da watchlist ativa e de todos os Reports selecionados, seguindo fontes encadeadas e deduplicando símbolos. Formas de coluna e filtros usam os mesmos IDs de métricas e as regras existentes.
- screenResultFor separa aprovados, avaliados e sem dados suficientes. Watchlist e Reports consultam o mesmo resultado memorizado por projeção imutável. Reports indica contagens parciais quando faltam preços ou insumos; resultados incompletos não se tornam históricos de zero.
- O histórico de listas filtradas é registrado sob o corte efetivo somente com cobertura, avaliação e composição compatíveis. Se a configuração mudar durante o pedido, se datas de mercados forem diferentes, ou se faltar um insumo, preserva-se o registro existente. A gravação é idempotente e guarda somente tickers, sem salvar OHLCV ou resultados transitórios no workspace. Listas comuns e o modo antigo mantêm seu histórico original. A execução é do dashboard aberto; alertas persistentes no servidor e scans em segundo plano por usuário precisam de autenticação e armazenamento próprios.

### 6. Caixas com OHLCV diário

- Stage Analysis, Market Breadth, New Highs/Lows, Industry Ranks, Top Movers e Market Brief usam a mesma coleção de ações e ETFs do catálogo Eagle, sem misturar cripto nem listas salvas fora do universo.
- Heat Map, Bubble Chart, Performance Chart, Custom Index, Grotection, Theme Tracker, Position Size, Watchlist e Reports usam a coleção por escopo; o cabeçalho informa quantidade de séries e data de corte. Industry Ranks usa retornos médios de pesos iguais dos membros classificados, com comparação contra o pregão anterior e janela suficiente. Não se cria taxonomia artificial. Top Movers preserva sessões Pre/Regular/Post salvas; somente Daily é derivada de OHLCV diário. Mudança de universo ou classificação deve permanecer explícita.
- Market Close Massive é mantido como fallback quando a coleção diária não está disponível. News, COT, dados macro, calendário, operações de journal, crypto on-chain, alertas intraday e a sazonalidade de 5/10/20 anos mantêm seus contratos e fontes específicas. A janela de 260 sessões não substitui histórico plurianual.
- Os gráficos continuam independentes da consulta de universo, com cache, ajuste, intraday, prioridade e rotas originais.

### Validação

- npm test inclui testes unitários de cutoff, lacunas, revisão por conteúdo, cache, proxy, escopos e resultados comuns, histórico idempotente e rankings.
- node test/dailyUniverse.mjs carrega o catálogo completo em SQLite temporário, testa consulta de 260 barras por ativo, mede páginas de sincronização e exige zero páginas de provedor nas leituras. Os dados são sintéticos; a validação de velocidade, autorização SIP e lacunas reais exige credenciais e volume de homologação.
- A rotina continua opt-in por EAGLE_DAILY_SYNC=1. Para homologação, apontar o web para o serviço de teste com EAGLE_HISTORY_REMOTE_URL e EAGLE_HISTORY_TOKEN. Conferir respostas de cobertura, contagens e /stats.analytics. Não habilitar o agendador contra um volume de produção sem validação do operador.

## Etapa 7 — pesquisa e fontes específicas

### Fundamentos

O serviço de métricas e o importador scripts/sync-metrics.mjs usam publishInputs. Cada mudança de conteúdo ou origem produz uma observação com SHA-256 em EAGLE_METRICS_SNAPSHOT_DIR/versions/<ticker>. O arquivo <ticker>.json continua disponível para a tela atual. Publicar com um único escritor por diretório. A retenção das revisões é responsabilidade do operador. Monitorar espaço livre e incluir a pasta de versões nos backups.

- GET /api/metric-inputs?symbol=AAPL lê a cópia atual. Um pedido com asOf=AAAA-MM-DD seleciona a última revisão observada até o final desse dia UTC e exclui linhas com publicação posterior. A data fiscal sozinha não indica que um valor já era público. Quando falta publicação, vale a data de coleta. A precisão é diária, insuficiente para reconstruir o instante de uma divulgação intraday.
- A consulta de filtros usa symbols=AAPL,MSFT&asOf=AAAA-MM-DD. O serviço lê até 32 ativos sem iniciar coleta externa. Um ativo sem versão retorna {} e uma falha individual retorna null. Um lote acima de 3,9 MB é dividido pelo cliente. Uma cópia antiga sem histórico pode alimentar a visão atual. Ela não é retrodatada para preencher um filtro.
- EAGLE_RESEARCH_SYMBOLS aceita tickers separados por vírgula no serviço de métricas. A lista padrão é AAPL,MSFT,NVDA. O processo considera até 15 por rodada diária, rotaciona a lista e compartilha com os pedidos interativos o limite de 15 tentativas comerciais por dia já existente. Isso não fornece cobertura integral imediata. FMP, SEC e Massive mantêm as configurações e permissões existentes. O importador de linha de comando é uma operação separada, com orçamento próprio.

### Macro, notícias e on-chain

- GET /api/research?feed=clock combina as séries GDPC1 e GDPPOT por trimestre e CPIAUCSL com o mesmo mês do ano anterior. O hiato trimestral se aplica somente aos meses daquele trimestre. A rota credit usa o último spread mensal disponível de BAMLH0A0HYM2. Ambos usam CSV do FRED, excluem o mês aberto e exigem ao menos quatro meses consecutivos. São observações revisadas atuais, inadequadas para replay histórico ponto a ponto.
- EAGLE_NAAIM_FILE é um arquivo JSON opcional no servidor web, contendo uma lista ordenada de registros date e exposure. Os preços SPY e QQQ passam pelo motor diário quando não houver histórico salvo. Os conectores de notícias de empresas, bancos centrais, sentimento, COT e calendário compartilham pedidos por URL, preservando a origem e os estados de falha de cada painel.
- Os swaps e o volume horário do GeckoTerminal incluem a rede, endereço do pool, quantidade e intervalo observado. Uma amostra de swaps não estabelece cobertura contínua. A profundidade e as transferências usam GET /api/chain e arquivos próprios no servidor web em EAGLE_CHAIN_DIR, fornecidos por um indexador autorizado. Sem configuração, a rota responde 503 e os dados salvos continuam disponíveis.
- <TOKEN>.depth.json contém kind=depth, token, network, source, pool e book com token, price, at (ISO UTC) e steps de bps, bid e ask. Cada distância é única. A leitura é marcada como antiga após cinco minutos.
- <TOKEN>.transfers.json contém kind=transfers, token, network, source e events com id único por evento na rede, at (ISO UTC), usd e direction (toExchange, fromExchange ou between). O servidor deduplica, rejeita duplicatas conflitantes e agrupa em horas UTC pelos limites 100K, 500K ou 1M. Uma amostra sem eventos na última hora é marcada como antiga. Limites por arquivo de 8 MB, 50 mil eventos e 4 mil baldes horários. Publicar arquivos por substituição atômica. As chaves de acesso dos provedores nunca fazem parte desses arquivos.

## Etapa 8 — custo de leitura

O formato opcional format=tuple representa cada barra por [time, open, high, low, close, volume]. O formato padrão para clientes anteriores continua sendo objeto. O cliente aceita ambos, verifica os seis valores e interrompe lotes sem consumidores. O servidor guarda até 4.096 datas de calendário. /stats.dailyReads informa lotes, barras lidas e dias em cache.

A cache de pesquisa no navegador compartilha pedidos em curso, limita a 64 entradas e mantém até 8 MB estimados pelo texto JSON em UTF-16. Objetos já montados nos painéis e a memória real do processo são medidos à parte. Erros HTTP não ficam armazenados. A cache não atende a rota privada. A janela típica de reuso é de até 60 segundos, 15 minutos para COT e 10 segundos para resultados sinalizados como antigos.

## Etapa 9 — workspace privado e alertas

A persistência remota é opcional. O serviço de histórico continua funcionando com as duas variáveis privadas ausentes. Para testar, usar um volume separado e configurar as duas variáveis no processo duradouro.

- EAGLE_PRIVATE_DB aponta para outro arquivo SQLite. Proteger o diretório, os arquivos WAL e os backups. A aplicação não cifra o banco em disco. Usar armazenamento cifrado e acesso restrito. Manter um único processo escritor e testar a restauração do backup antes de liberar o acesso.
- EAGLE_PRIVATE_OWNERS é um objeto JSON que relaciona cada identificador estável de usuário ao SHA-256 hexadecimal de uma chave aleatória exclusiva (pelo menos 32 bytes de entropia, codificados em base64url ou hexadecimal). Distribuir a chave individual por canal seguro. O identificador nunca é fornecido pelo navegador. Trocar a chave mantendo o identificador preserva as cópias. Remover o identificador e reiniciar revoga o acesso e interrompe a avaliação daquele usuário. Não registrar o cabeçalho X-Eagle-Private, credenciais ou corpos das requisições.
- Usar HTTPS, salvo em loopback. A interface em Settings → Profile → Private workspace → Set up private access usa uma chave mantida em memória. A API GET/POST /api/private-workspace exige a credencial privada e o token interno acrescentado pelo proxy. GET com after entrega até 200 eventos por página daquele usuário. As respostas usam no-store.
- Save to server envia uma cópia explícita do workspace v4 (inclui Journal, notas, listas, layouts e alertas). Limite do pedido de 3.900.000 bytes. Cada gravação informa a revisão lida. HTTP 409 indica conflito e requer reconectar e revisar as duas cópias. Restore valida o formato, recusa a substituição se a cópia local mudou e guarda uma cópia de recuperação em sessionStorage antes de gravar. A recuperação permanece na aba. A chave original eagle.workspace.v1 continua local. Em computadores compartilhados, usar perfis de navegador separados. Desconectar não apaga os dados locais.
- Salvar de novo depois de alterar, pausar ou excluir alertas. O processo verifica a sessão ativa a cada minuto, com até 100 símbolos distintos no conjunto dos usuários e até 200 regras salvas por usuário. O fechamento do minuto cruza o limite de preço. As condições PRICE, OPEN, HIGH, LOW e VOLUME se referem à barra de um minuto. Regras sem cobertura ficam salvas e entram na contagem de incompatíveis. Ações usam o fluxo de minutos SIP existente com atraso de 16 minutos. Cripto usa UTC. Uma revisão tardia de minuto já processado não gera novo disparo.
- O cursor, o preço anterior e os eventos são transacionais. Apenas um evento por usuário, regra e minuto. Alertas de uso único são concluídos também no servidor. Uma sessão conectada após salvar ou restaurar consulta os eventos a cada 30 segundos. A entrega é no histórico do Eagle, com pop-up conforme a configuração. Não há envio externo. O serviço precisa estar ativo. O cursor sobrevive à reinicialização e recupera os minutos ainda disponíveis na sessão atual, sem garantia de reconstruir sessões já encerradas durante uma indisponibilidade.
- Para voltar ao uso local, desconectar a interface e retirar as duas variáveis privadas do serviço, preservando o volume. Para interromper o monitoramento de uma conta sem desligar o serviço, pausar seus alertas e salvar. Conferir /stats.alerts e /stats.live no ambiente de homologação.

### Verificação reproduzível

Com Node 24, executar npm run build, npm test e node test/dailyUniverse.mjs. Os testes server/engine/private.test.mjs, server/engine/research.test.mjs, src/PrivateWorkspace.test.tsx e src/dashboard/researchCache.test.ts cobrem isolamento, conflitos, reinício, revisão, corte temporal, agrupamento, transporte e restauração. Usam dados controlados. Homologar permissões, custos, cobertura, latência e qualidade com os serviços reais antes de integrar à main.
