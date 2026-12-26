# EAGLE | Coordenação do armazém de preços

## 26/12/2026 · Escopo autorizado

- Base aprovada e conferida em origin, integration/eagle-performance-v2 e130d7e97592feec00b6ee39def12948ac87f64f. Branch exclusiva feature/eagle-smart-data-warehouse. Os 80 commits além da main b5b387e precisam de revisão própria ao integrar a V2.
- Claude Code executa o código em modo restrito na worktree, sem shell, MCP, navegador, configurações do projeto ou variáveis de produção. Codex define etapas, revisa os diffs, executa validações independentes e faz commits locais. Se houver limite ou indisponibilidade, pausar e informar o usuário antes de substituir o executor. Não iniciar segundo executor.
- Sem push, deploy, merge, alteração de ambiente, credenciais, serviços, custos de infraestrutura, backup real ou carga de mercado. Somente testes locais e dados simulados. A homologação remota compartilha o histórico com produção.
- Plano detalhado fora do Git em ../Eagle-plano-armazem-20261226.html. Prompts e andamento local em artifacts/coordination. Dependências instaladas com npm ci --ignore-scripts --no-audit --no-fund --prefer-offline.

## Sequência e critérios

1. Abertura. Corrigir a composição de histórico e sessão dos 20 períodos. Medir a primeira série completa, mudanças, avisos e pintura. Garantir navegação, consultas em paralelo, nenhuma espera quando desnecessária e falhas com saída limitada.
2. Integridade. Rever reset intradiário, resposta truncada, confirmação de ajustes, isolamento e promoção ou recuperação atômica. Testar banco descartável.
3. Política. Identidade e conflitos, 48 ações + 15 pares USD + 3 ETFs, quatro bases, calendário, demanda e simulação sem escrita.
4. Execução. Fila com prioridade e limites compartilhados, estado persistente, pausa, cancelamento e recuperação. Atualização de sessão dentro do serviço, desabilitada por padrão.
5. Observabilidade. Capacidade, uso e latências por origem com controle administrativo. Testar a separação de ambientes.
6. Validação. Comparação local com e130d7e, navegador e quadros, testes, documentação de operação, integração V2 e reversão.

## Execução

- 01-opening em andamento. Claude Code 2.1.358. A auditoria reproduziu com SQLite em memória e simulação de 24/12 às 13h25 NY duas composições em 20/20 períodos tanto na main como na V2. Referência em 1m de 390 para 600 barras e em 1D de 750 para 751.

### Rodada 01 · evidência intermediária

- Leitura do diff do primeiro executor. Arquivos compartilhados com a V2 em src/chart: ChartPanel.tsx, historyPilot.ts, liveSession.ts e realMarketPerformance.test.tsx. Novos openingSession.ts e openingSession.test.tsx. O teste de ordens foi atualizado para exigir o paralelismo também no diário e cripto. Aguardar validação do restante antes de aprovar.
- Chrome headless local com renderização real de ChartPanel montado isoladamente. Relógio do servidor simulado em 24/12/2026 às 13h25 NY, AAPL, SQLite em memória, cache do servidor já preparado, cliente reiniciado a cada período, atraso de resposta adicional de 15 ms de histórico e 200 ms de sessão. O teste mede o desenho do preço e amostra a cada requestAnimationFrame o horário, fechamento e volume da última barra em relação à composição estabilizada. Não inclui login, startup ou rede pública. Scripts de medição independentes fornecidos ao Node via stdin e armazenados como registro em artifacts/coordination/measurement-input.txt. Resultados locais base20.json e opening20.json.
- No conjunto dos 20 períodos, a referência e130d7e apresentou 231 quadros parciais em 785 amostras e 48 desenhos de preço. Rodada 01 com 0 em 782 amostras e 20 desenhos. Mediana até o primeiro quadro com última barra correta de 247,65 para 236,75 ms. Percentil 95 de 352,9 para 277,3 ms. Um caso por período, sem inferência estatística de ganho em produção. Última barra e espaçamento finais coincidiram nos 20. Cenários adicionais com 4, 8 e 16 painéis, sessão antes do histórico, BTCUSD e SPY também sem quadros parciais.
- Primeira execução dos 37 novos testes aprovada. Revisão simulou 429 em pilot.live e identificou que uma falha era indistinguível de sessão fechada em resposta HTTP 200. Solicitada rodada 01b para correção, tratamento de Retry pendente e aproveitamento da janela de mercado fechado. Teste anterior historyNotices.test.tsx usa uma fila de respostas única para dois endpoints agora paralelos. Corrigir a simulação e manter as asserções de falha.
- Rodadas 01b e 01c. Após a correção de falhas por símbolo, espera limitada com Retry e pausa do polling de ações confirmadas como fechadas, o teste de BTCUSD em virada UTC evidenciou uma assinatura que podia ficar pendente após reset. Corrigido e revalidado. O teste de falha passou a simular a sessão em uma resposta separada, mantendo as asserções.
- Aceite técnico da composição principal para continuidade local. TypeScript sem erros. 100 testes em 18 suítes e sete cenários de regressão selecionados em chartRules aprovados. A primeira rodada maior de 184 havia revelado três falhas, todas reexecutadas com sucesso. Um aviso React sobre act em teste de virada UTC. Resta a bateria final e conferir o custo de troca (uma rodada mostrou cerca de um quadro adicional em trocas de ativo, sem composições parciais). Os estudos com outras fontes ainda podem chegar depois do preço. A informação de fechamento da bolsa só é conhecida após a primeira resposta do serviço. Antes de ativar, validar margens e medir em ambiente representativo isolado. Arquivos adicionais compartilhados: server/historyPilot.mjs, server/historyRoute.mjs e src/chart/historyNotices.test.tsx. Sem mudanças no motor, autenticação ou startup.
- Próxima etapa 02. Integridade de revisões e recuperação.
