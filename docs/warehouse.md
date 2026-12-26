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

### Pendências de identificação e cobertura

A seleção veio de SCREENER e SCREENER ETF da planilha local de 04/12/2026, acrescida de SPY. Manter as grafias de origem na investigação.

- Ações fora da seleção atual — BMWKY MBGAF ADDYY LVMHF VLKAF BAYRY ALIZY SIEGY AFLYY IBDRY.
- Cripto a confirmar — XLMUSD DASHUSD XMRUSD ALGUSD BARUSD NEOUSD ETCUSD NERUSD ICPUSD VECUSD BNBUSD MANUSD GALUSD SANUSD IMXUSD.
- Moedas e commodities — 6C 6B 6E 6J DX 6A CC ZS SB ZW ZC KC PA GC PL SI HG CL NG. A soja, o cobre e o petróleo WTI da planilha têm códigos iguais aos das ações ZS, HG e CL. Os futuros exigem contrato, vencimento e regra de rolagem.
- Referências — AI100 FTMO PDP SPMO MTUM VLUE QUAL USMV SIZE BND. Verificar catálogo, histórico e direitos para DIA IWM TLT RSP QQQE MDY SPSM XLK XLC XLY XLP XLE XLF XLV XLI XLB XLRE XLU. SPX VIX TNX TYX exigem tratamento próprio.
- Conferir o estado incompleto de IRDM, a base antiga LLY 1h com 24.222 barras sem metadado correspondente, as 52 separações em séries de 1m e as lacunas de DRAM FLY JAN LIFE MSGR NBIS NP PS VIA. Verificar datas de listagem, suspensões e reutilização do ticker antes de atribuir falha.

## Custo e dimensão

A referência é a auditoria de 26/12/2026. Ocupação de 422,62 MB em 5.000 MB decimais, ou 8,45%. Com 83,14 bytes por barra, o cenário até o intradiário acrescenta cerca de 221 MB e o cenário com diário completo acrescenta cerca de 403 MB, levando o volume a 16,5%. São alternativas. À tarifa da auditoria de US$ 0,15 por GB/mês, o acréscimo estimado é de US$ 0,033 ou US$ 0,060 por mês. Não inclui WAL, fila, arquivos de revisões, índices adicionais, backup, CPU, memória ou tráfego. Nenhum recurso foi contratado.

A simulação vazia tem 8.464 tarefas. No inventário disponível, 1.990 fechamentos e 1.830 déficits de profundidade diária somavam necessidades sobrepostas. Havia 63, 61 e 57 séries com pendências em 1m, 5m e 30m. A estimativa original de 2.160 páginas até o intradiário e 4.028 com diário completo pressupõe lotes de fechamento eficientes. A 60 páginas por minuto seriam no mínimo 36 ou 67 minutos de vazão sustentada. Sem âncoras confiáveis, só a fase de fechamento pode chegar a 1.990 pedidos individuais antes de paginação e repetição. Latência, concorrência e confirmações ampliam o tempo. Recalcular com `estimatePlan` e inventário recente antes de autorizar cada fase.


## Integridade e retorno à versão anterior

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

Reconciliar especialmente `src/dashboard/DashboardGrid.tsx` na pré-carga, `src/chart/ChartPanel.tsx`, `historyPilot.ts`, `liveSession.ts`, `server/historyPilot.mjs`, `historyProxy.mjs`, `historyRelay.mjs`, `historyRoute.mjs` e `historyStore.mjs`. Os testes de avisos e de desempenho de mercado também foram adaptados. Preservar a inicialização, autenticação, perfil React, montagem, motor de desenho e primeira interação da V2. Revalidar tipos, testes de acesso e regressão, a matriz dos 20 períodos e cinco painéis. Para medir a cauda real será necessário rastreamento autorizado por consulta em ambiente representativo. O Preview atual compartilha o histórico com produção.

## Estado de entrega parcial

A fila existe e só cria tabelas quando habilitada. O serviço ainda não instancia um trabalhador. O protótipo do trabalhador em `server/warehouseRunner.mjs` e seus testes permanecem locais em revisão. Não há instrução de ativação nesta versão. Ainda faltam a revisão das tentativas e permissões, a integração com o serviço, proteção de capacidade, Monitor e validação final integrada. Acompanhar o [registro de progresso](warehouse-progress.md).
