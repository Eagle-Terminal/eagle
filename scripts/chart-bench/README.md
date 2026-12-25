# Benchmark do gráfico

Mede o gráfico real do Eagle (dashboard, Watchlist e `ChartPanel`) num build de produção, no Chrome instalado, com GPU.
Os dados são sintéticos e fixos (`market.mjs`), e a API é um servidor local com latência simulada (120 ms). Nada daqui entra em `npm run build`.

```
node scripts/chart-bench/run.mjs                                  # a árvore de trabalho, todos os cenários
node scripts/chart-bench/run.mjs --ref=origin/main                # outro commit, com a mesma régua
node scripts/chart-bench/run.mjs --only=switch,timeframe          # só alguns: open, switch, rapid, timeframe, live,
                                                                  # gestures, gestures-20, zoomed-out, drawings, charts
node scripts/chart-bench/run.mjs --only=gestures-5 --profile      # tempo por função, num build sem minificação
node scripts/chart-bench/run.mjs --out=resultado.json --latency=250
```

Deixe a janela do Chrome visível e a máquina parada, e compare apenas medições feitas na mesma máquina e em seguida uma da outra.

- `time` (troca de ativo e de timeframe): do clique ao fim do quadro em que **todos** os gráficos mostram o ticker e o fechamento novos.
- `work`: tratadores do evento mais o quadro que o mostra. `response`: o mesmo, com a espera pela tela (até 16,7 ms a 60 Hz).
- `cpuPer…`: tempo total da thread principal (React, estilo e layout incluídos).
- `clears`: quantas vezes cada camada do canvas foi refeita por inteiro.
- `mismatches`: gráfico com o ticker de um ativo e o preço de outro. Tem de ser vazio.

Fora do alcance: composição na GPU e tempo do monitor, latência real da Alpaca e do Supabase, e login.
