# EAGLE · Correções após a revisão do Codex — relatório final

28/12/2026 · Branch local `fix/eagle-warehouse-preload` · Revisado: `123fc55` · Código final: `5b91f36`

Os três defeitos estão corrigidos. Os três testes independentes falhavam em `123fc55` e passam agora, sem alteração neles. Nada foi feito em produção, na `main` ou na worktree do API Monitor. Nenhum provedor real foi consultado.

## Correções

| Commit | Defeito | Correção |
|---|---|---|
| `7b1b8c7` | A janela intradiária começava às 4h da sessão mais antiga e perdia a primeira noite: 420 velas de 1m, com a validação aprovando | Uma única definição de abertura (`sessionOpen`, `openSessions`) para janela, tamanho dos blocos, validação e inventário. Política `w3`. |
| `342433d` | A migração marcava só o trecho mais novo de cada série | A marca vai do primeiro ao último trecho suspeito. Ela só retira trechos da cobertura confirmada, então buracos continuam buracos. |
| `5b91f36` | Registro de carga ilegível aparecia como "nunca executada" | Todas as leituras ocorrem antes do diagnóstico. Código fixo `load-unread` e campo `loadUnavailable`. |

**Abertura da sessão.** 21h da véspera desde a sessão de 07/12/2026, 4h antes disso, meia-noite UTC em cripto. Se a listagem é mais recente que a janela, vale o início da listagem. Os horários exibidos nos gráficos não mudaram.

**Migração.** Um banco que já recebeu a primeira versão da marca é marcado de novo, uma única vez. O que já tinha sido confirmado nele é pedido mais uma vez. Preços, trechos e o mecanismo de revisão não mudam, e os gráficos seguem lendo sem consulta nova.

**Monitor.** "Armazém suspenso" só aparece se a execução parou. Fora disso, o aviso é "Diagnóstico incompleto". Um registro danificado impede a carga `initial`, não impede a recorrente e nunca é sobrescrito. Um serviço de versão anterior aparece como "não informada".

A primeira correção resolveu também uma limitação do relatório anterior: pular um dia de manutenção não deixa mais a noite de fora na janela de 1m.

## Testes

| Verificação | Resultado |
|---|---|
| Testes independentes do Codex | antes 0 de 3, depois **3 de 3** |
| Suíte completa em `5b91f36` | **1.602 testes, 0 falhas, 0 ignorados** (398 + 513 + 291 + 400) |
| Build, TypeScript e pacote da Vercel | aprovados, com configurações fictícias |
| `npm run registry:check` | aprovado, 1.004 campos |
| Integridade do SQLite nas cinco simulações | `ok` |

Regressões oficiais, que falham em `123fc55` nos pontos esperados:

- `warehousePolicy.test.mjs`: abertura em 1m, 5m e 30m, com fim de semana, feriado, fechamento antecipado, mudança de regime, listagem recente e cripto
- `historyNight.test.mjs`: carga fria comparada à consulta direta, em janelas reduzidas que cruzam a mudança de regime. Validação e inventário recusam a janela sem a primeira noite.
- `historyNight.test.mjs`: série em três trechos, com e sem a marca antiga, reinício, preços e zero consultas do gráfico
- `warehouseService.test.mjs`: registro ausente, seis formas de dano e registro válido
- `WarehouseMonitor.test.tsx`: textos da tela e serviço anterior

Dois testes desta branch mudaram de expectativa: a marca residual do 1m termina às 21h de 27/12, não às 4h de 28/12, e "nunca executada" passou a exigir `load: null` do serviço.

## Estimativas, simuladas

| Cenário | Páginas | Duração | Espaço | Mudança |
|---|---|---|---|---|
| Otimista | 3.698 | 79 min | +229 MB | nenhuma |
| Provável | 3.710 | 83 min | +261 MB | nenhuma |
| Pessimista | 3.949 | 208 min | +260 MB | nenhuma |
| Provável com negociação noturna | 3.757 → 3.742 | 83 min | +263 MB | 2.691 velas a mais, da primeira noite |
| Noturno, cruzando a virada da sessão | 3.827 → 3.810 | 93 → 92 min | +266 MB | |

Páginas desperdiçadas: zero em todos. Recorrente: 88 páginas por dia útil, sem mudança. Ocupação final estimada de 660 a 816 MB e custo de até US$ 0,06 por mês, como antes. O planejamento de cada tarefa intradiária custa cerca de 0,2 ms a mais.

A latência dos gráficos não foi medida de novo, porque o caminho deles não mudou.

## Riscos remanescentes

- **Não há backup do volume**, segundo a auditoria. Ele deve existir, com restauração conferida, antes da publicação: a versão nova cria tabelas auxiliares na primeira abertura, mesmo em `off`.
- A latência das consultas durante a fase intradiária da carga segue sem medição.
- Os tempos da Alpaca são premissas, e o consumo dos outros serviços com a mesma chave é desconhecido.
- Uma geração arquivada antes desta versão, se restaurada manualmente, volta sem a marca de cobertura duvidosa.
- A origem de cada barra antiga de LB, VOLT e ZBIO no banco real não foi verificada. O Codex encontrou registros dos usos anteriores desses tickers. Nenhuma barra é apagada.
- Publicar muda os gráficos de 16 tickers reaproveitados, que passam a começar na listagem atual.
- A retenção de velas intradiárias fica para decisão do proprietário. Nenhuma exclusão automática existe no código.

## Veredito

**Carga inicial: GO técnico, NO-GO para executar agora.** Falta a revisão final do Codex, o backup conferido, a publicação em modo desligado e a autorização expressa.

**Manutenção recorrente: GO técnico, NO-GO para ativar agora.** Falta concluir a carga, rever o espaço ocupado, agendar backups, autorizar e conferir a primeira noite com dados reais.

Os procedimentos continuam nas seções 7 e 8 do [relatório de preparação](warehouse-preload-report.md).
