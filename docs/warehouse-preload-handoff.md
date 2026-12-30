# Passagem para a revisão do Codex

> **Revisão final:** comece por [warehouse-preload-final.md](warehouse-preload-final.md). Commits novos: `7b1b8c7` (abertura da janela), `342433d` (migração fragmentada), `5b91f36` (diagnóstico do Monitor) e `6b3dbc0` (integridade do registro de carga, o único ainda sem revisão).

Branch local `fix/eagle-warehouse-preload` sobre `0324853`. Sem push, PR ou deploy. Contexto, números e vereditos em [warehouse-preload-report.md](warehouse-preload-report.md). Funcionamento em [warehouse.md](warehouse.md).

## Ordem sugerida

| Commit | Olhar primeiro |
|---|---|
| `aa0dedb` cobertura | `sessionEnd` e `coverEnd` em `server/historyPilot.mjs`. `confirmedSpans`, `settleUnverified` e a marcação única em `server/historyStore.mjs`. |
| `f657f2f` identidade | `server/instrumentIdentity.mjs` inteiro. `splitIdentity` no piloto. `floorOf` e `clip` no banco. |
| `a665002` modos | `createLoad`, `adoptLegacy`, `finishLoad` e `step` em `server/warehouseRunner.mjs`. `claim` e `progress` na fila. |
| `462fdb5` isolamento | `warehouseSettings`, `activityOf` e `snapshot` em `server/warehouseService.mjs` |
| `7b09c07` Monitor | `src/monitor/WarehouseMonitor.tsx`, `server/warehouseAdmin.mjs` |
| `46bc81e` páginas | `keepPartial` em `fetchBars`. Ramo `WarehouseDeferred` em `execute`. `evaluateDepth` na política. |

## Invariantes a tentar quebrar

1. Nenhum trecho é declarado além do que foi pedido à fonte. Exceção: o 1D, com uma vela por dia, cobre o dia.
2. Nenhuma barra é apagada pela marcação de cobertura nem pela identidade.
3. Um gráfico nunca gasta página por causa de cobertura "a confirmar". Só leituras com `strict` (armazém) a tratam como ausente.
4. Uma carga concluída não reabre com reinício, sessão nova ou versão nova da política. Só com outro `EAGLE_WAREHOUSE_LOAD_ID`.
5. `recurring` nunca reserva tarefas de `daily-depth`, `daily-full` ou `validate`.
6. Nenhum valor `EAGLE_WAREHOUSE_*` impede o serviço de iniciar. As demais configurações continuam impedindo.
7. Diagnóstico e registro só trazem códigos fixos ou resultados do SQLite, nunca mensagens.
8. Uma página recebida é gravada antes de a carga ceder a vez, e o trecho começa na barra mais antiga recebida.
9. Um registro de carga inválido ou de outro `id` nunca é sobrescrito, e a recusa não altera nada no banco. `parseLoad`, `createLoad` e `saveLoad` em `server/warehouseRunner.mjs`.

## Mudanças persistentes

- Tabelas novas, criadas na primeira abertura mesmo em `off`: `unverified`, `history_marks`, `identity_reviews`.
- Registro `load|<id>|<conjunto>` em `warehouse_runner`. Marcadores antigos `grant|` e `initial|` são adotados na primeira carga `initial-1`.
- Política `w3`. Variável nova e opcional `EAGLE_WAREHOUSE_LOAD_ID`.

## Pontos que merecem segunda opinião

- LB, VOLT e ZBIO: a listagem atual está confirmada em fonte, a empresa anterior não.
- Limites do detector: 45 dias de lacuna e 20 velas sem negócio. Vieram das séries já gravadas.
- P99 das consultas com a carga ativa: 20,5 ms, contra 8,4 ms no código antigo. Aceitei em troca de 2.500 páginas a menos.
- Testes existentes alterados: tabela na seção 5 do relatório.

## Reproduzir

```
npm test
npm run registry:check
npm run build        # exige as variáveis fictícias de server/accessBuild.test.mjs
node --test server/historyNight.test.mjs server/instrumentIdentity.test.mjs
node --test server/warehouseRunner.test.mjs server/warehouseService.test.mjs server/warehouseBudget.test.mjs
```

Os simuladores não fazem parte do repositório. Cópias e resultados estão em `C:\Users\mathe\Documents\ChatGPT\Eagle-preparacao-armazem-2026-12-28\`.
