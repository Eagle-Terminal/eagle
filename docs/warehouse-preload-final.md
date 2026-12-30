# EAGLE · Correções após as revisões do Codex — relatório final

30/12/2026 · Branch local `fix/eagle-warehouse-preload` · Revisões: `123fc55` e `7dd4fc1` · Código final: `6b3dbc0`

O último ponto aberto, a integridade do registro de carga, está corrigido em `6b3dbc0`. As sete verificações da segunda revisão passam (antes, 2 de 7), e os três testes da primeira também, todos sem alteração. Nada foi feito em produção, na `main` ou na worktree do API Monitor. Nenhum provedor real foi consultado.

## Integridade do registro de carga (segunda revisão)

| Defeito em `7dd4fc1` | Correção |
|---|---|
| Registro vazio era tratado como ausente e sobrescrito por uma carga nova | Só a falta da linha conta como ausência. Qualquer valor inválido suspende a carga antes de criar tabela, gravar, reabrir tarefas ou consultar o provedor. |
| O `id` dentro do registro decidia onde gravar, e a carga `other` perdeu os totais | O `id` precisa corresponder à chave. A gravação vai só para a chave autorizada, e só se a linha ainda for a que esta carga leu ou gravou. Se ela mudou durante a execução, o trabalhador para na gravação seguinte, sem sobrescrever. |
| Campos ausentes ou incoerentes eram aceitos, e a falta de `pages` derrubava a tela | Todos os campos são conferidos: versão, estado, horários, contagens e sessões por mercado. |

- **Coerência exigida.** Em andamento: sem fim e sem contagem final. Concluída: fim igual ou posterior ao início, contagem de tarefas sem solução e uma sessão válida para cada mercado da carga.
- **Preservados:** retomada, carga concluída, versões anteriores da política, subconjuntos e adoção legada. A adoção já encerrada é o único caso aceito sem contagem e sem sessões. Marcas legadas danificadas não são adotadas.
- **`off` e `recurring`:** o aviso de leitura indisponível continua, a manutenção segue e os gráficos não são afetados.
- **Monitor:** a carga recusada aparece como suspensa com `load-unread`, não mais como fila indisponível. Só campos conhecidos e válidos saem no diagnóstico.
- **Para prosseguir após um dano:** investigar o registro. Um novo `EAGLE_WAREHOUSE_LOAD_ID` é outra autorização e não depende dele. Enquanto houver um registro danificado, o aviso permanece em `off` e `recurring`.

## Correções da primeira revisão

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
| Verificações da segunda revisão | antes 2 de 7, depois **7 de 7** |
| Testes da primeira revisão | **3 de 3** |
| Suíte completa em `6b3dbc0` | **1.608 testes, 0 falhas, 0 ignorados** |
| Build, TypeScript e pacote da Vercel | aprovados, com configurações fictícias |
| `npm run registry:check` | aprovado, 1.004 campos |
| Integridade do SQLite nas cinco simulações, em `5b91f36` | `ok` |

Regressões oficiais do registro de carga, que falham em `7dd4fc1`:

- `warehouseRunner.test.mjs`: 33 formas de dano recusadas com o banco idêntico antes e depois, nenhuma tabela criada, marcas legadas danificadas e troca do registro durante a execução
- `warehouseRunner.test.mjs`: controles de retomada, conclusão, versão anterior, adoção e subconjunto. Em `7dd4fc1` falha só a recusa final, de um subconjunto com sessão de outro mercado.
- `warehouseService.test.mjs`: danos em `off`, `recurring` e `initial`, gráficos funcionando, nenhum dado interno exposto e parada com o motivo

Dois testes desta branch mudaram: o exemplo de carga concluída passou a trazer as sessões e um fim posterior ao início, como o código sempre grava, e a carga recusada passou a exigir `load-unread`.

Regressões da primeira revisão, que falham em `123fc55` nos pontos esperados:

- `warehousePolicy.test.mjs`: abertura em 1m, 5m e 30m, com fim de semana, feriado, fechamento antecipado, mudança de regime, listagem recente e cripto
- `historyNight.test.mjs`: carga fria comparada à consulta direta, em janelas reduzidas que cruzam a mudança de regime. Validação e inventário recusam a janela sem a primeira noite.
- `historyNight.test.mjs`: série em três trechos, com e sem a marca antiga, reinício, preços e zero consultas do gráfico
- `warehouseService.test.mjs`: registro ausente, seis formas de dano e registro válido
- `WarehouseMonitor.test.tsx`: textos da tela e serviço anterior

Na primeira revisão, dois testes desta branch mudaram de expectativa: a marca residual do 1m termina às 21h de 27/12, não às 4h de 28/12, e "nunca executada" passou a exigir `load: null` do serviço.

## Estimativas, simuladas

Medidas em `5b91f36` e não repetidas: `6b3dbc0` não altera planejamento, blocos, política nem consultas.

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
