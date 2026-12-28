# Benchmark do gráfico

Mede o gráfico real do Eagle (dashboard, Watchlist e `ChartPanel`) num build de produção, no Chrome instalado, com GPU.
Os dados são sintéticos e fixos (`market.mjs`), e a API é um servidor local com latência simulada (120 ms). Nada daqui entra em `npm run build`.

```
node scripts/chart-bench/run.mjs                                  # a árvore de trabalho, todos os cenários
node scripts/chart-bench/run.mjs --ref=origin/main                # outro commit, com a mesma régua
node scripts/chart-bench/run.mjs --only=switch,timeframe          # só alguns: open, switch, rapid, walk, keys, timeframe,
                                                                  # live, gestures, gestures-20, zoomed-out, drawings, charts, soak
node scripts/chart-bench/run.mjs --only=walk --ahead=0,1,3,5,10 --pace=120,250   # profundidade da pré-carga
node scripts/chart-bench/compare.mjs --rounds=3                   # main e árvore de trabalho alternadas, mediana das
                                                                  # rodadas; sai com erro se algo piorar mais de 30%
node scripts/chart-bench/serve.mjs                                # abre as duas versões para comparar à mão
node --import ./test/register-tsx.mjs scripts/chart-bench/indicators.mjs 8000   # cálculo de cada indicador
node --import ./test/register-tsx.mjs scripts/chart-bench/service.mjs           # rota, serviço e SQLite reais
node --import ./test/register-tsx.mjs scripts/chart-bench/pages.mjs             # custo de uma viagem por tamanho de bloco
node scripts/chart-bench/run.mjs --only=history-cold --latencies=0,120,500,varies   # navegação pelo histórico
node scripts/chart-bench/compare.mjs --base=326fe4e --latency=250 --only=history-cold,history-held
node scripts/chart-bench/run.mjs --only=gestures-5 --profile      # tempo por função, num build sem minificação
node scripts/chart-bench/run.mjs --out=resultado.json --latency=250
```

Deixe a janela do Chrome visível e a máquina parada, e compare apenas medições feitas na mesma máquina e em seguida uma da outra.

- `time` (troca de ativo e de timeframe): do clique ao fim do quadro em que **todos** os gráficos mostram o ticker e o fechamento novos.
- `work`: tratadores do evento mais o quadro que o mostra. `response`: o mesmo, com a espera pela tela (até 16,7 ms a 60 Hz).
- `cpuPer…`: tempo total da thread principal (React, estilo e layout incluídos).
- `clears`: quantas vezes cada camada do canvas foi refeita por inteiro.
- `blank`: tempo com a esquerda do gráfico vazia embora existam velas mais antigas. `cold`: há velas, mas falta o aquecimento dos indicadores.
- `jumps`: quadros em que as velas mudaram de lugar sem gesto. Tem de ser zero.
- `mismatches`: gráfico com o ticker de um ativo e o preço de outro. Tem de ser vazio.

Viagens (`history-…`): `slow`, `steady` (com volta e repetição), `fast`, `held` (sem soltar), `cold`, `zoom`, `wheel`, `keys`, `touch`, `years`, `20ind`, `1W`, `5m`, `1m`, `deep`, `deep20`, `sync2`, `sync8` (gráficos sincronizados), `soak` (idas e voltas repetidas, memória). `--provider=ms` simula o que não está no SQLite; `--travel=JSON` troca a política de `historyTravel.ts`.

Redimensionar o painel (`resize-…`, com o mouse real: devagar, rápido e voltando de repente): `east`, `west`, `south`, `north`, `corner`, `saved` (dashboard reaberto, com a vista salva), `touched` (já movido pela pessoa), `wide` (muitas velas), `heavy` (20 indicadores e 100 desenhos), `draw500`, `shared4`, `shared4-row` e `shared8` (divisória entre gráficos) e `axis` (só a escala de preços). Cada quadro é lido depois do layout e antes da pintura:

- `apart`: quadros em que o canvas não ocupa o painel (faixa vazia ou escala cortada), a maior diferença em px e a maior sequência. Tem de ser zero.
- `again`: quadros em que as velas mudaram de lugar com o painel já parado. Tem de ser zero.
- `shake`: quanto a última vela anda na tela, em px, ao arrastar a borda do lado oposto. Tem de ser zero.
- `--frames=prefixo` grava a leitura de cada quadro em JSON.

Motor isolado (`engine-…`): `--throttle=4` deixa o processador 4× mais lento, `--data=arquivo.sqlite` usa barras reais de um arquivo privado (cenários `engine-real-…`) e `--trace` soma coleta de lixo, pintura e rasterização.

`node scripts/chart-bench/visual.mjs` compara pixel a pixel os gráficos de `99b1a73` e da árvore de trabalho (`--base`, `--tolerance`, `--tries`, `--only`); com `--work=99b1a73`, a base com ela mesma.

Fora do alcance: composição na GPU e tempo do monitor, latência real da Alpaca e do Supabase, e login.
