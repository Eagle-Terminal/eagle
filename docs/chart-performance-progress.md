# Performance do gráfico: andamento

Branch `feature/chart-performance`, worktree próprio, a partir de `b7c3bd4` (`origin/main`).

## Estado inicial (25/12/2026)

- Testes da base: 1197 de 1197 passam (server 217, geral 759, gráfico 221).
- `npm run build`: `tsc` passa; o Vite exige a configuração de acesso do Supabase, uma proteção intencional que não foi tocada.
- Máquina das medições: Intel i5-8265U, UHD 620, 16 GB, tela a 60 Hz. 120/144/240 Hz não podem ser observados nela.

## Etapas

- [x] 0 e 1: worktree e leitura do código
- [x] 2: régua (`scripts/chart-bench`) e linha de base (`docs/chart-performance/main-b7c3bd4.json`)
- [x] 3: gargalos confirmados por perfil
- [x] 5 e 7: redesenho por camada e barra viva incremental (`src/chart/engine`), contador fora do React
- [x] 8: máxima da linha de RS em tempo linear (169 ms com 8.000 barras antes)
- [x] 9: pré-carga dos vizinhos da watchlist e setas ↑/↓ (`src/chart/symbolPrefetch.ts`)
- [x] 11: barras de outro tempo gráfico pedidas quando o mouse para no botão
- [x] 12: serviço medido com rota, piloto e SQLite reais (`scripts/chart-bench/service.mjs`): sem mudança necessária
- [x] 10 e 13: IndexedDB e tecnologias avançadas avaliadas e descartadas
- [x] 14 a 16: carga, comparação alternada com a `main`, suíte completa (1220 testes) e navegador
- [x] 19: `docs/chart-performance.md`

Pendente: conferir com dados reais, numa tela de 120 Hz ou mais, e o consumo da Alpaca com a pré-carga.

## Gargalos confirmados na base

| Gargalo | Evidência |
|---|---|
| Ativo fora do cache espera a rede inteira; não há pré-carga | 141 ms de mediana com 120 ms de latência simulada; ~8–16 ms quando está em cache |
| `futureTime` percorre os dias um a um para cada barra futura (quadrático) | 35% do quadro com a vista aberta; 21 de 42 quadros atrasados no pan |
| Desenhos salvos com os campos em outra ordem recarregam sem parar | 17 ms de CPU por quadro. Na ordem normal o custo é 5,7 ms; a primeira medição usava a ordem trocada |
| Layout e escalas recalculados em cada movimento do crosshair | ~20% do quadro do crosshair |
| Contador: regrava a série e refaz tudo a cada segundo | 5 redesenhos completos em 5 s, 10 ms de CPU por segundo com 20 indicadores |
| Barra viva refaz tudo e renderiza o painel duas vezes | 19 ms de CPU por atualização com 20 indicadores |
| O teto de 60 séries expulsa ativos com só 30% das barras permitidas | 40 expulsões com 45 mil de 150 mil barras |

## Hipóteses que as medições não sustentaram

- Recalcular indicadores não domina a troca de ativo: em cache ela custa ~8–16 ms no total.
- O agrupamento de timeframes também não: 13–18 ms por troca em cache.

## Navegação pelo histórico (25/12/2026, referência `326fe4e`)

- [x] Mecanismo investigado e linha de base medida
- [x] Carregamento durante o gesto, reserva e blocos adaptativos (`src/chart/historyTravel.ts`)
- [x] Cache, falhas e sincronização; 23 testes em `historyTravel.test.tsx`
- [x] Serviço medido por tamanho de bloco: sem mudança necessária
- [x] Comparação alternada, latências, vários gráficos, uso repetido e regressão
- [x] `docs/chart-history-performance.md`

Pendente: conferir com a Alpaca real, em 120 Hz ou mais e num tablet.
