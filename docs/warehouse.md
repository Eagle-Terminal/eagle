# EAGLE · Armazém de preços e abertura dos gráficos

Implementação local na branch `feature/eagle-smart-data-warehouse`, a partir de `integration/eagle-performance-v2` em e130d7e. O [registro de revisão](warehouse-progress.md) acompanha as rodadas. A [análise do gráfico](warehouse-chart.md) contém a matriz de requisições e o caso CVX. Todos os ensaios desta implementação usaram dados simulados ou inventários locais previamente autorizados.

## O que acontecia em 24 de dezembro

O histórico consolidado ainda terminava em 23/12. Em 24/12/2026 às 13h25 de Nova York, o pregão regular já havia terminado e o pós-mercado continuava. Se a sessão chegasse depois do histórico, o primeiro preço no painel vinha da série anterior. A entrada da sessão anexava o último dia ou mudava o OHLCV do agrupamento já exibido. Em AAPL simulado, 1m passou de 390 para 600 velas, 1D de 750 para 751 e o volume semanal de 2.378.070 para 2.808.602. O defeito ocorreu nos 20 períodos da main e da V2 ao reter a sessão. Isso reproduz o mecanismo, sem identificar o instante ou a rede do episódio original.

A composição agora reúne o histórico da visão, o aquecimento e a primeira resposta aplicável da sessão antes de publicar o preço. As buscas começam em paralelo. Uma resposta em cache válida pode satisfazer a espera. A troca de ativo ou período descarta respostas obsoletas. Com a sessão fechada conhecida, a atualização periódica aguarda a próxima janela. O serviço ainda precisa informar o estado na primeira consulta. Depois de pronto o histórico, a espera inicial pela sessão é limitada a três segundos. Em falha ou demora excessiva admite-se o histórico consolidado com aviso e recuperação. Esse estado é degradado e não conta como abertura completa. O gráfico continua recebendo novas barras. Estudos que buscam outras fontes podem terminar depois do preço.

## Cobertura planejada

| Base | Períodos atendidos | Prioridades de bolsa | Prioridades cripto |
|---|---|---|---|
| 1m | 1m | 2 pregões | 2 dias |
| 5m | 5m, 15m | 20 pregões | 20 dias |
| 30m | 30m, 1h, 2h, 4h, 6h, 8h, 12h | 252 pregões | 365 dias |
| 1D | 1D, 2D, 3D, 1W, 2W, 1M, 2M, 3M, 6M, 12M | 1.600 barras, depois até o início disponível | mesma política |

A política usa o catálogo existente e considera o pré e o pós-mercado para a cobertura intradiária. A sessão em formação fica em memória, separada dos trechos confirmados. O diário se aplica aos 2.017 instrumentos. Fora das prioridades, as bases intradiárias continuam sob demanda. A execução inicial passa pelo fechamento, profundidade diária, intradiário, diário completo e validação. A execução recorrente atualiza fechamento, intradiário e validação recente. Uma série curta pode ter chegado ao início disponível. Falta de negócios ou de confirmação exige inspeção. A prova de cobertura por trechos não detecta toda omissão interna do provedor.

- **A · 48 ações** — SNOW CSCO AAPL ZM IBM PLTR ASML MSFT QCOM INTC NVDA AVGO AMD MSTR ARM DIS T META GOOG NFLX SPCX GM MCD RACE SBUX GME AMZN BABA TSLA NKE KO WMT PFE AZN JNJ BRK.B V JPM BAC DB LMT RTX FDX GE BA XOM CVX TTE.
- **B · 15 pares USD** — BTC ETH SOL XRP ADA DOGE LTC BCH DOT UNI XTZ GRT AVAX AAVE LINK. A grafia do provedor inclui a barra. Os apelidos AVAUSD, AAVUSD e LNKUSD da planilha exigem confirmação do nome e da classe.
- **C · 3 ETFs** — SPY QQQ IBIT.
- **D · 1.951 instrumentos** — demais símbolos do catálogo. Alterações na política exigem nova versão e validação antes de enfileirar.

### Cobertura noturna

Desde 06/12/2026 o SIP também negocia das 21h às 4h de Nova York, com pausa das 20h às 21h ([aviso UTP 2026-24](https://www.nasdaqtrader.com/TraderNews.aspx?id=UTP2026-24), [Alpaca](https://docs.alpaca.markets/us/docs/nms-exchanges-235-overnight-dec-6-2026)). As barras noturnas gravadas vêm do próprio feed SIP. BOATS e overnight são feeds separados e não são consultados.

- **Fim de uma sessão de bolsa:** a busca e a cobertura terminam no fim do pós-mercado (20h, ou 17h no fechamento antecipado), nunca além do atraso da fonte. O resultado é o mesmo a qualquer hora da noite ou da madrugada.
- **A noite pertence à sessão seguinte:** a próxima busca continua das 20h e traz o trecho das 21h às 4h junto com o novo dia, inclusive depois de fim de semana e feriado. Janela, tamanho dos blocos, validação e inventário usam a mesma abertura (`sessionOpen` em `server/warehousePolicy.mjs`): 21h da véspera desde a sessão de 07/12/2026, 4h antes disso, meia-noite UTC em cripto. Uma janela começa na abertura da sua sessão mais antiga, ou no início da listagem, se for mais recente.
- **Sem negócios × incompleto:** minutos sem negócio dentro de um trecho pedido até o fim não geram barra e ficam cobertos. Se a sessão inteira não trouxe barra, a cobertura para na última barra conhecida e a sessão é pedida de novo; só uma barra posterior confirma que ali não houve negócio.
- **Coberturas antigas:** a versão anterior marcava o dia como coberto até a meia-noite. Ao abrir o banco pela primeira vez, esta versão registra em `unverified`, por série intradiária de bolsa, do primeiro ao último trecho gravado a partir de 07/12/2026 às 20h. Os buracos entre trechos continuam sendo buracos. Um banco que já tinha a primeira versão da marca, restrita ao trecho mais novo, é marcado mais uma vez. Nenhuma barra ou trecho muda e o gráfico continua lendo tudo sem nova consulta. Só a manutenção pede o trecho de novo, compara com o que está gravado e retira a marca. A versão anterior ignora a tabela: se ela voltar a operar e gravar à noite, apagar a linha de `history_marks` com o serviço parado faz a marcação rodar outra vez.
- **Gráfico:** os horários exibidos não mudaram (Regular e Extended, das 4h às 20h). Cripto continua por dia UTC, 24 horas.

### Identidade do instrumento

A Alpaca identifica uma série pelo ticker. Quando um ticker é reaproveitado, a consulta pode devolver também as velas da empresa anterior, e em alguns casos velas planas sem volume para dias sem negócio. `server/instrumentIdentity.mjs` trata isso em dois níveis, valendo para carga, gráficos sob demanda e cotações em lote (Watchlist, Screener e indicadores).

- **Casos revistos (`LISTINGS`):** cada entrada tem a data da listagem atual e a evidência está no [relatório](warehouse-preload-report.md). Nada anterior é pedido ou servido. As velas anteriores já gravadas ficam no arquivo; apagar a entrada volta a mostrá-las. `continuous` marca a mesma empresa depois de suspensão ou troca de nome, sem corte. `delisted` marca o último pregão, para a manutenção não cobrar velas que não existirão.
- **Casos não revistos:** no 1D de bolsa, uma lacuna de mais de 45 dias ou pelo menos 20 velas planas sem volume seguidas de negócios interrompe a ampliação naquele ponto e grava uma pendência em `identity_reviews`. Salto de preço sozinho nunca interrompe. Se já havia velas mais antigas gravadas, nada é cortado: só a ampliação para. O restante do catálogo segue normalmente.
- **Resolver uma pendência:** confirmar em fonte pública e acrescentar o ticker a `LISTINGS`, com `since` ou como `continuous`. A entrada prevalece sobre a pendência na próxima inicialização. Depois, `retryFailed` reabre as tarefas bloqueadas.

### Pendências de identificação e cobertura

A seleção veio de SCREENER e SCREENER ETF da planilha local de 04/12/2026, acrescida de SPY. Manter as grafias de origem na investigação.

- Ações fora da seleção atual — BMWKY MBGAF ADDYY LVMHF VLKAF BAYRY ALIZY SIEGY AFLYY IBDRY.
- Cripto a confirmar — XLMUSD DASHUSD XMRUSD ALGUSD BARUSD NEOUSD ETCUSD NERUSD ICPUSD VECUSD BNBUSD MANUSD GALUSD SANUSD IMXUSD.
- Moedas e commodities — 6C 6B 6E 6J DX 6A CC ZS SB ZW ZC KC PA GC PL SI HG CL NG. A soja, o cobre e o petróleo WTI da planilha têm códigos iguais aos das ações ZS, HG e CL. Os futuros exigem contrato, vencimento e regra de rolagem.
- Referências — AI100 FTMO PDP SPMO MTUM VLUE QUAL USMV SIZE BND. Verificar catálogo, histórico e direitos para DIA IWM TLT RSP QQQE MDY SPSM XLK XLC XLY XLP XLE XLF XLV XLI XLB XLRE XLU. SPX VIX TNX TYX exigem tratamento próprio.
- Conferir a base antiga LLY 1h com 24.222 barras sem metadado correspondente, as 52 separações em séries de 1m. As lacunas de DRAM FLY JAN LIFE MSGR NBIS NP PS VIA e o estado de IRDM estão resolvidos no registro de identidade.

## Custo e dimensão

A referência é a auditoria de 26/12/2026. Ocupação de 422,62 MB em 5.000 MB decimais, ou 8,45%. Com 83,14 bytes por barra, o cenário até o intradiário acrescenta cerca de 221 MB e o cenário com diário completo acrescenta cerca de 403 MB, levando o volume a 16,5%. São alternativas. À tarifa da auditoria de US$ 0,15 por GB/mês, o acréscimo estimado é de US$ 0,033 ou US$ 0,060 por mês. Não inclui WAL, fila, arquivos de revisões, índices adicionais, backup, CPU, memória ou tráfego. Nenhum recurso foi contratado.

A simulação vazia tem 8.464 tarefas. No inventário disponível, 1.990 fechamentos e 1.830 déficits de profundidade diária somavam necessidades sobrepostas. Havia 63, 61 e 57 séries com pendências em 1m, 5m e 30m. A estimativa original de 2.160 páginas até o intradiário e 4.028 com diário completo pressupõe lotes de fechamento eficientes. A 60 páginas por minuto seriam no mínimo 36 ou 67 minutos de vazão sustentada. Sem âncoras confiáveis, só a fase de fechamento pode chegar a 1.990 pedidos individuais antes de paginação e repetição. Latência, concorrência e confirmações ampliam o tempo. Recalcular com `estimatePlan` e inventário recente antes de autorizar cada fase.


## Integridade e retorno à versão anterior

Na correção final `4c84ebc`, o agrupamento de 1m ou 5m passa pela mesma verificação transacional da revisão e das sobreposições da base de destino. Uma derivação incompatível não autoriza aposentar preços. A consulta da base solicitada deve comprovar a sobreposição e confirmar a divergência em duas respostas concordantes. Se a alteração for apenas de volume, a leitura recomeça após invalidar o cache para devolver os dados com a nova revisão.

Para certificar o início disponível, o serviço exige uma página válida e um término explícito com `next_page_token: null`. Só aceita continuação com texto não vazio e sem repetição. Limites de página, símbolo, ordem, horário diário e consistência de preços continuam obrigatórios. Isso permite um ativo com uma única vela confirmada. Uma página inválida não estende a cobertura. O cancelamento é conferido antes da derivação síncrona, após esperas de rede e antes das gravações. Uma transação já confirmada permanece válida.

Na sessão atual, `failedSymbols` também pode acompanhar barras conhecidas. Após falha de atualização, o gráfico mantém os minutos, o diário provisório e o último limite confirmado, exibe o aviso e volta à situação normal quando uma atualização válida chega. A consulta periódica da sessão de um gráfico aberto é independente da manutenção automática do armazém.

1. Uma divergência de preço na sobreposição exige confirmação por nova resposta concordante. Falha, página inválida, série contraditória ou ausência da sobreposição esperada não autorizam a substituição. Correções de volume avançam a revisão sem descartar a série.
2. Em mudança de ajuste confirmada, as três bases intradiárias irmãs são arquivadas juntas na transação de substituição. O diário tem revisão própria. A cobertura da nova versão pode ficar temporariamente menor até o preenchimento. O arquivo cresce dentro do mesmo banco. Ele protege contra troca lógica incorreta, mas não contra perda do volume. Não há limpeza automática de históricos.
3. Antes de uma futura carga autorizada, verificar capacidade e identidade do ambiente, fazer backup consistente pela API de backup do SQLite com WAL, registrar a soma de verificação, restaurar em local isolado e conferir integridade, metadados, revisões, trechos e amostras de OHLCV. Não copiar apenas o arquivo principal em uso. Não houve backup real.
4. Para recuperação lógica, parar o serviço e demais escritores, preservar uma cópia consistente e ensaiar nela. Inspecionar `store.generations()`, conferir o conjunto de séries e usar `store.restore(generation)` na cópia. A restauração arquiva o que estava ativo. Registrar a geração de retorno. Repetir `PRAGMA integrity_check`, comparar os trechos e conferir se o período restaurado precisa de reconciliação. Remover a causa da divergência antes de voltar a consultar o provedor. A operação real depende de autorização.
5. Para reverter a aplicação, desabilitar manutenção, drenar requisições e usar o artefato anterior compatível com o banco, mantendo as tabelas aditivas. Preservar todas as cópias. A versão anterior pode conter o comportamento de exclusão que motivou a correção. Em corrupção física, interromper escritas e restaurar em volume separado. Validar e reconciliar os dados posteriores antes de trocar o serviço.

## Integração futura com a Performance V2

O ponto comum é e130d7e. A V2 havia avançado a bfe56fe. Em uma futura branch de integração autorizada, verificar novamente a base e as alterações da V2. Trazer na ordem os commits da branch dedicada posteriores ao ponto comum, evitando duplicar a história da V2. A main da auditoria estava 80 commits antes do ponto de partida. Não aplicar esta série diretamente na main sem integrar a V2.

| Commit local | Responsabilidade |
|---|---|
| 3a7ea9f | Plano e limites |
| 6490cd2 | Sessão e composição inicial |
| a8c73a1 | Confirmação, arquivo de revisões e restauração |
| ceaaa22 | Histórico inicial dimensionado, rota e relay |
| 09ddc81 | Dimensão na pré-carga existente do dashboard |
| 28280ba | Respostas curtas, recuo e investigação de cauda |
| 88be2c0 | Política, calendário e simulação |
| 4afe806 | Prioridade e orçamento de páginas |
| e312684 | Renovação em lote e propagação de erros |
| 51966ff | Fila SQLite, controle de posse e retomada |
| 360febe | Registro de revisão e bloqueios antes da troca de executor |
| 0c65428 | Execução incremental, recuo e cancelamento |
| 4cf0227 | Desenho semanal sem aguardar reserva fora da tela |
| a40186d | Agendamento no serviço e suspensão por capacidade |
| 5ac3f0b | Leitura administrativa, inventário, diagnóstico e tela do Monitor |
| 6cf5bbc | Retomada de pausa, duração por mercado e acesso no Vite |
| 4c84ebc | Proteções de derivação, paginação, sessão desatualizada e cancelamento |

Reconciliar especialmente `src/dashboard/DashboardGrid.tsx` na pré-carga, `src/chart/ChartPanel.tsx`, `historyPilot.ts`, `liveSession.ts`, `server/historyPilot.mjs`, `historyProxy.mjs`, `historyRelay.mjs`, `historyRoute.mjs` e `historyStore.mjs`. Os testes de avisos e de desempenho de mercado também foram adaptados. Preservar a inicialização, autenticação, perfil React, montagem, motor de desenho e primeira interação da V2. Revalidar tipos, testes de acesso e regressão, a matriz dos 20 períodos e cinco painéis. Para medir a cauda real será necessário rastreamento autorizado por consulta em ambiente representativo. O Preview atual compartilha o histórico com produção.

## Operação do serviço

O processo de `server/history-service.mjs` continua sendo o único responsável por gravar no volume. O agendador usa a conexão, a instância do histórico e o limitador já existentes. Nenhum navegador precisa ficar aberto. O serviço principal permanece funcional com a manutenção desligada. As configurações abaixo descrevem o código para uma futura implantação autorizada. Nesta entrega não houve mudança de ambiente ou banco real.

| Configuração do servidor | Efeito |
|---|---|
| `EAGLE_WAREHOUSE_MODE` ausente ou `off` | Sem fila nova, trabalhador ou temporizador de manutenção. O diagnóstico continua disponível com os dados existentes. |
| `recurring` | Só a manutenção: fechamentos, janelas intradiárias prioritárias e validação recente. Não continua, não espera e não repete uma carga inicial, que aparece como interrompida se não terminou. |
| `initial` | Só a carga inicial identificada por `EAGLE_WAREHOUSE_LOAD_ID`. Continua após queda ou reinício, registra o fim no banco e para sozinha. Depois de concluída, reinício, deploy, nova sessão ou nova versão não a repetem. Nunca inicia a manutenção recorrente. |
| `EAGLE_WAREHOUSE_LOAD_ID` | Nome da autorização da carga: letras minúsculas, números e hífen, padrão `initial-1`. Um nome novo é uma autorização nova: aproveita o que está gravado e tenta de novo o que ficou sem solução. |
| `EAGLE_WAREHOUSE_PAGES_PER_MINUTE` | Inteiro de 60 a 90, padrão 60. A cota faz parte do limite compartilhado. |
| `EAGLE_WAREHOUSE_VOLUME_MB` | Capacidade contratada em MB decimais (5000 no plano atual). Exigida para habilitar a manutenção. |
| `EAGLE_HISTORY_DB` e `EAGLE_HISTORY_MAX_LOADS` | Arquivo persistente local e pelo menos duas vagas. Padrão de quatro vagas. |
| `EAGLE_HISTORY_AVAILABLE_AFTER_MINUTES` | Mesma margem da consulta interativa de bolsa. Padrão de 30 minutos após o pós-mercado. |

### Falhas isoladas dos gráficos

Um valor `EAGLE_WAREHOUSE_*` inválido, capacidade ausente, ilegível ou acima de 85%, fila que não abre e erros internos repetidos (5 seguidos) suspendem somente o armazém. O serviço dos gráficos continua, o motivo aparece no Monitor como um código fixo e o registro do processo não traz valores, caminhos ou credenciais. Nenhuma carga começa sem capacidade confirmada. Um registro de carga vazio, ilegível, incoerente ou de outro identificador suspende só a carga que o usaria, antes de qualquer gravação, e nunca é sobrescrito. O banco principal ausente ou irreconhecível e as demais configurações obrigatórias continuam impedindo a inicialização.

### Ciclo e limites

1. Ao iniciar ou cruzar a próxima consolidação, detectar a última sessão de cada mercado. A bolsa segue Nova York, normalmente 20h30, com 17h30 no fechamento antecipado de 24/12/2026. A cripto segue 00h05 UTC inclusive em feriados e fins de semana. Confirmar margens e calendário antes de ativar. A cobertura de datas correntes termina em 2027. Atualizar antes da última janela desse ano.
2. Planejar em blocos de 200 tarefas. A chave combina versão, fase, série e sessão. Uma sessão nova substitui pendências incrementais antigas da mesma série. Preservar aprofundamento diário já autorizado. Uma carga inicial que atravessa a virada de sessão é replanejada para a nova sessão, e o que já está gravado não gasta página. Cada passo reavalia lacunas e metadados. Sem pendências, o serviço aguarda a janela seguinte.
3. Executar uma reserva exclusiva de trabalho por vez. Validade de 60 s com renovação a cada 20 s e rejeição de resultados de posse vencida. Lotes de até 100 fechamentos do mesmo mercado conferem até cinco barras de sobreposição recente. Séries sem uma referência confiável ou em conflito voltam para consulta individual. Cada passo individual limita o pedido a 5.000 barras e libera a vaga antes do próximo bloco. A pausa entre passos ativos é de 250 ms, com verificação em repouso no máximo a cada 30 s.
4. Priorizar sessão, gráficos e antecipações interativas. A manutenção cede com fila, ocupação próxima ao limite ou 75% do orçamento global consumido. O limite padrão de 180 páginas por minuto reserva dez para a sessão. Uma página já em andamento pode atrasar uma consulta simultânea da mesma série. A cota do limitador é local ao processo. Operar com uma única réplica escritora.
5. Se o limite local impedir a próxima página, aguardar sem cobrar tentativa. As páginas já recebidas são gravadas e a tarefa continua abaixo delas. Reduzir blocos individuais interrompidos sem nenhum avanço, até o piso de 100 barras ou o tamanho menor já solicitado. Sem progresso nesse piso, limitar as tentativas. No 429 aplicar uma pausa global à manutenção de pelo menos 60 s, respeitando o prazo maior da fonte, com recuo exponencial e variação. Erros recuperáveis têm até cinco tentativas por tarefa. HTTP 401 e 403 pausam a fila. A validação de uma série com lacunas pode solicitar reparo em tarefa própria.
6. Confirmar os trechos antes de liquidar o trabalho na fila. Se houver queda entre as transações, reavaliar os trechos confirmados no retorno. Páginas consumidas antes de interrupção brusca ou cancelamento podem faltar no contador persistido. O estado da fila não substitui a conferência de cobertura. Uma pausa já gravada impede o planejamento no reinício.

### Capacidade e administração

O serviço considera o maior percentual entre ocupação do sistema de arquivos e uso de banco, WAL e SHM em relação à capacidade declarada. Até 60% é normal, acima de 60% há alerta, acima de 75% cabe reavaliar a retenção, acima de 85% ou com leitura inválida a manutenção não começa novos blocos. Uma transação em curso pode terminar. O volume físico pode conter outros arquivos. A medida de espaço livre é conservadora. Não há exclusão automática de velas. O serviço mantém até 31 amostras diárias de tamanho quando há manutenção ativa e capacidade válida.

Para operação local com o serviço **parado**, abrir apenas o banco de destino já verificado via `openHistoryStore`. Usar `warehouseControl(store, action)` de `server/warehouseService.mjs` e fechar a conexão no final. Nenhuma operação de controle foi exposta pela web.

| Ação | Resultado |
|---|---|
| `pause` | Preserva tarefas e impede novas reservas. |
| `cancel` | Revoga a posse e cancela tarefas inacabadas sem remover barras. |
| `resume` | Reabilita as tarefas válidas pausadas ou canceladas. Cada modo continua executando só as próprias fases. |
| `retryFailed` | Reabre tarefas bloqueadas e esgotadas. Investigar a causa antes de usar. Não desfaz pausa nem reabre uma carga concluída, que exige um novo `EAGLE_WAREHOUSE_LOAD_ID`. |

Para interromper uma carga sem perder nada, mudar o modo para `off`: o registro fica como interrompido e `initial` com o mesmo identificador continua de onde parou. Em caso de mudança de política, atualizar a versão, executar simulação sem escrita com `estimatePlan` em uma cópia e revisar o custo. Ler em páginas pelo `nextOffset`, com o mesmo instante em todas as chamadas. Abrir o banco cria estruturas do histórico se faltarem. Para preservar a origem, usar sempre uma cópia isolada.

O [Monitor](monitor.md) traz os controles de leitura. O [relatório de revisão](warehouse-handoff.md) registra testes, limites e os pontos de integração com a V2.
