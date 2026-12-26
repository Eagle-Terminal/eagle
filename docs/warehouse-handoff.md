# EAGLE · Entrega do armazém à Performance V2

**Etapa local encerrada em 26/12/2026.** A conversa da Performance V2 fica responsável pela integração e pela validação final. A manutenção automática está desligada por padrão. O trabalho ficou na branch local `feature/eagle-smart-data-warehouse`, na worktree `Eagle-smart-data-warehouse`. O executor concluiu a revisão própria e tratou os quatro apontamentos independentes. Nenhum merge, push, deploy, acesso operacional à Railway, alteração de produção, carga de mercado ou contratação foi realizado nesta etapa.

## Referência de integração

A base comum é `e130d7e97592feec00b6ee39def12948ac87f64f`. A referência revisada da Performance V2 é `bfe56fe`. A main da auditoria, `b5b387e`, antecedia essa base em 80 commits. Revisar a série posterior ao ponto comum na ordem original. A [tabela de commits](warehouse.md#integração-futura-com-a-performance-v2) detalha os 17 commits até o código final `4c84ebc`. O commit seguinte reúne este relatório e os registros de encerramento.

- A interseção dos caminhos alterados com a V2 até `bfe56fe` é limitada a `server/access.mjs` e `server/access.test.mjs`. Manter os tempos de autenticação e conta em `handle` e o teste de inicialização da V2. Aqui entram o import e a leitura administrativa de `monitor` após conferir conta ativa, papel e habilitação, com os testes correspondentes.
- Em `DashboardGrid.tsx` a pré-carga existente recebe a dimensão. Preservar a ordem de montagem da V2. Revalidar a composição em `ChartPanel`, o cache de série e a entrega do histórico pelo proxy. O tamanho integra a chave do relay. A autorização precede o acesso ao cache.
- A série mantém intactos `src/access/session.ts`, `src/access/startup.ts`, `src/main.tsx`, `src/eagleTimings.ts` e `scripts/bench`. A V2 responde pela autenticação, inicialização, perfil do React e primeira interação. A comparação local com o início da V2 usou uma entrada em memória.

## Decisões e revisão final

O histórico fechado persiste no SQLite. A sessão em curso fica em memória, com substituição por horário e precedência do consolidado. O painel espera as entradas necessárias à primeira composição. Após três segundos com histórico pronto e sessão pendente, pode mostrar o consolidado com aviso. O diagnóstico considera esse estado degradado. A visão salva e os estudos dimensionam o bloco intradiário dentro dos limites existentes. Sem dimensão, vale o bloco padrão. Na primeira troca semanal, a reserva fora da tela pode terminar depois se a visão em cache estiver completa e os critérios de segurança forem satisfeitos.

A fila do serviço usa o mesmo banco, posse renovável, tarefas incrementais, prioridade inferior à interação, orçamento comum de páginas e suspensão por capacidade. `EAGLE_WAREHOUSE_MODE` ausente ou `off` evita o agendamento. O [Monitor](monitor.md#armazém-de-dados) é de leitura sob demanda. A política, janelas, configuração, custos estimados, administração local, backup e reversão constam do [guia de operação](warehouse.md).

| Apontamento | Evidência de encerramento em 4c84ebc |
|---|---|
| Mistura de ajustes entre bases | Reproduzida a sobreposição de 37 barras de 5m em 384, preços 100 e 50. Com a fonte indisponível, as 384 originais e a revisão ficam intactas. Com duas confirmações concordantes, as bases irmãs são arquivadas juntas e a resposta carrega só a nova revisão. Correção exclusiva de volume conserva a série e avança a revisão. |
| Histórico curto falsamente completo | Token falso, ausente, vazio, inválido ou cíclico, símbolo alheio, série nula ou horário diário inválido não certificam cobertura. Uma única diária legítima com término explícito permite concluir fechamento, profundidade, histórico completo e validação. Lotes inválidos não renovam símbolos. |
| Atualização com 503 | A rota devolve os dados retidos e inclui o símbolo em `failedSymbols`. O cliente preserva o preço e informa desatualização. A próxima atualização válida recupera os minutos e limpa o aviso automaticamente. |
| Manutenção cancelada | Cancelamento prévio impede a derivação síncrona. Cancelamento durante a confirmação impede troca de revisão mesmo com uma fonte simulada que ignora o sinal. Transações já concluídas permanecem válidas. |

## Evidência local

- **Testes de revisão**. Oito casos novos reproduziram falhas no código anterior. Passaram dez testes direcionados, incluindo estado no cliente e rejeição de lote inválido. Estão incluídos na regressão.
- **Regressão final**. Na execução única em 4c84ebc, passaram 1.484 de 1.484 testes em 104 suítes e 181 arquivos, sem falhas, cancelamentos, testes ignorados ou pendentes. Duração de 531,3 segundos com concorrência de três arquivos.
- **Tipos e build**. TypeScript sem erros. Vite em memória gerou 87 arquivos com configuração fictícia e sem os marcadores privados no resultado. Houve avisos de SQLite experimental e de `act` do React durante os testes.
- **Última vela e 1W**. Na conferência após as correções, o Chrome abriu os 20 períodos de 1m a 12M, com 20 desenhos e zero amostras parciais em 1.273 quadros. O OHLCV final e o horário já estavam corretos no primeiro quadro de preço. Em 1W, 152 semanas em 20,5 ms, conclusão da consulta adicional aos 54,1 ms e expansão para 303 sem alterar a vela. O ensaio anterior havia registrado 492,2 ms antes da correção e 31,3 ms depois. Nas 20 trocas de período anteriores, o máximo passou de 198,6 para 32,7 ms. Na troca de ativo, a mediana permaneceu 16,1 ms acima da V2.
- **Desempenho anterior preservado no caminho de abertura**. As quatro correções mantêm o dimensionamento e o relay. Em 1h regular, SMA 50 e EMA 21, as visões de 78, 79, 150 e 300 velas usaram 640, 645, 1.000 e 1.750 barras de 30m. A matriz de 24 casos e os oito de SQLite estão no [estudo do gráfico](warehouse-chart.md). Na comparação local de 100 aberturas por versão de CVX, P50/P75/P95/máximo do layout ao gráfico completo foram de 415/473/584/678 para 269/295/337/401 ms. O controle posterior em 6cf5bbc registrou 333,7/352,1/414,1/573 ms, sem complementos ou divergências nas 199 barras. São medições simuladas anteriores a 4c84ebc. O encerramento verificou funcionalidade e ordem de desenho sem repetir a campanha. O evento real de 7.719 ms no Preview permanece sem causa comprovada.
- **Serviço e Monitor**. CVX, SPY e BTC/USD simulados completaram 30 tarefas iniciais em 26 páginas e 24 tarefas de atualização em cinco páginas. Os dois reinícios tiveram zero página e zero gravação adicionais. Validados controle de acesso, capacidade, pausa, cancelamento e resposta local protegida. A interface foi conferida em 1.280 e 390 px.
- **Integridade e memória**. O ensaio isolado de falha transacional, backup e restauração nos dois sentidos passou com `integrity_check` válido. Com 480 mil barras artificiais, após 100 mil observações e mil leituras paginadas, heap de 14,07 para 14,17 MiB e RSS de 135,07 para 135,56 MiB. A leitura inicial levou 694,65 ms. Nenhuma dessas medições estima consumo ou latência em produção.

## Validação para a integração

Com Node 24.14.1 e as dependências do projeto na worktree, manter a manutenção desligada e usar somente os simuladores locais. Conferir a base e os dois arquivos compartilhados antes de integrar. Em PowerShell, os comandos abaixo verificam a série entregue e executam os testes sem usar dados de mercado reais.

```powershell
git merge-base HEAD bfe56fe
git log --reverse --oneline e130d7e..HEAD
git diff --stat e130d7e HEAD
git diff --check e130d7e HEAD
git diff e130d7e HEAD -- server/access.mjs server/access.test.mjs
git diff e130d7e bfe56fe -- server/access.mjs server/access.test.mjs
node node_modules/typescript/bin/tsc --noEmit
node --import ./test/register-tsx.mjs --test --test-concurrency=3 server/historyRevisions.test.mjs server/historyIntraday.test.mjs server/warehouseDaily.test.mjs server/warehousePolicy.test.mjs src/chart/liveAvailability.test.tsx src/chart/openingSession.test.tsx
$cases = @(Get-ChildItem src,server,scripts/bench -File -Recurse | Where-Object { $_.Name -match '\.test\.(ts|tsx|mjs)$' } | ForEach-Object { $_.FullName })
node --import ./test/register-tsx.mjs --test --test-concurrency=3 --test-reporter=spec @cases
```

Na futura integração, confirmar a sessão ativa e as permissões do Monitor, a manutenção desligada sem temporizador, a composição nos 20 períodos e a troca 1D → 1W sem esperar pela reserva fora da tela. Conferir o bloco dimensionado pelos estudos, a igualdade de OHLCV e os pedidos de sessão e histórico separados no dashboard de cinco painéis. Comparar as marcas de autorização e primeira interação da V2 com a referência da própria V2.

Os registros em `artifacts/coordination/` ficam somente na worktree local, fora do Git. Principais arquivos de encerramento em `reviewRed.txt`, `reviewTarget.txt`, `reviewFull.txt`, `reviewBuild.txt`, `reviewRunner.txt` e `review20.json`. Os roteiros locais correspondentes incluem `isolatedBuild-input.txt`, `runnerProbe.txt`, `review20-input.txt` e `warehouseMemory-input.txt`. Os testes versionados independem desses arquivos. Os resultados de desempenho e cenários estão documentados no repositório.

## Limites e manutenção futura

- Uma única réplica escritora. Limites por processo. O orçamento persistido pode subcontar páginas se houver interrupção antes da confirmação na fila. O inventário pode refletir momentos distintos ao longo de cinco minutos. O Monitor não mede a primeira pintura do usuário.
- Validar calendário, margem de publicação e capacidade antes de uma futura ativação. Calendário atual até 2027. A autorização inicial registrada no banco persiste por versão e escopo. O modo recorrente pode retomar essa carga. A configuração desligada evita a retomada.
- Arquivos de revisão consomem espaço. A cobertura ativa pode cair temporariamente após troca de ajuste. Não há exclusão automática. A correção protege gravações futuras. Não houve varredura ou reparo de banco real. O backup real e sua restauração de prova continuam necessários antes de qualquer carga autorizada. Preview compartilha o serviço com produção.
- Ficam adiadas a retomada automática após reversão de versão da política, otimizações de infraestrutura, observabilidade adicional e investigações extensas de latência isolada sem causa demonstrada. Os dados disponíveis não permitem atribuir os 6.894 ms entre layout e gráfico a um componente.

## Arquivos da entrega

Os caminhos abaixo abrangem todas as alterações desde e130d7e, incluindo os testes e este relatório.
- **docs** — `monitor.md`, `warehouse-chart.md`, `warehouse-handoff.md`, `warehouse-progress.md`, `warehouse.md`
- **Raiz** — `vite.config.mjs`
- **server** — `access.mjs`, `access.test.mjs`, `history-service.mjs`, `historyIntraday.test.mjs`, `historyPilot.mjs`, `historyProxy.mjs`, `historyRelay.mjs`, `historyRevisions.mjs`, `historyRevisions.test.mjs`, `historyRoute.mjs`, `historySizedHead.test.mjs`, `historyStore.mjs`, `liveAvailability.test.mjs`, `warehouseAdmin.mjs`, `warehouseBudget.test.mjs`, `warehouseDaily.test.mjs`, `warehouseMonitor.mjs`, `warehouseMonitor.test.mjs`, `warehousePolicy.mjs`, `warehousePolicy.test.mjs`, `warehouseQueue.mjs`, `warehouseQueue.test.mjs`, `warehouseRunner.mjs`, `warehouseRunner.test.mjs`, `warehouseService.mjs`, `warehouseService.test.mjs`
- **src/chart** — `ChartPanel.tsx`, `historyNotices.test.tsx`, `historyPilot.ts`, `initialHead.test.tsx`, `initialHead.ts`, `liveAvailability.test.tsx`, `liveSession.ts`, `openingSession.test.tsx`, `openingSession.ts`, `realMarketPerformance.test.tsx`, `sizedHead.test.tsx`
- **src/dashboard** — `DashboardGrid.tsx`
- **src/monitor** — `monitor.css`, `Monitor.test.tsx`, `Monitor.tsx`, `WarehouseMonitor.tsx`
