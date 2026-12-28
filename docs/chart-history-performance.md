# Navegação pelo histórico

Branch `feature/chart-performance`, comparada com `326fe4e` (a mesma branch antes deste trabalho), em 25/12/2026. As regras estão em `docs/requirements.md`, "Navegação pelo histórico".

## Condições das medições

- Notebook Intel i5-8265U, UHD 620, 16 GB, Chrome com janela visível, 1920×1080, **tela a 60 Hz**.
- Terminal real em build de produção, **dados sintéticos** e API local com latência simulada. Mouse, roda, teclado e toque são eventos reais do navegador. **Não houve medição com Alpaca, Supabase ou a internet.**
- Salvo indicação, 250 ms de latência e mediana de três rodadas, com as duas versões alternadas. Números completos em `docs/chart-performance/compare-history.json`, `compare-history-2.json` e `compare-history-regression.json`.
- "Tela vazia": tempo com a esquerda do gráfico sem velas embora existam velas mais antigas. "Sem aquecimento": há velas, mas faltam as anteriores de que os indicadores precisam.

## Como era

1. Um arrasto só avisava o painel ao soltar o botão, e o painel ainda esperava 120 ms sem eventos. **Nada era pedido enquanto o gesto continuava**, mesmo sem latência.
2. A reserva era fixa (60 velas no diário, uma tela no intraday), sem considerar velocidade nem conexão.
3. Cada bloco recalculava todos os indicadores, duas vezes com a linha RS (as velas do ativo e depois as do SPY).
4. Um gráfico movido pela sincronização não pedia o próprio histórico durante o gesto.

## Antes e depois

| Métrica | Antes | Depois | Melhoria |
|---|---|---|---|
| Interrupções (telas vazias) numa viagem longa logo após abrir | 7 | 0 | eliminadas |
| Espera total com tela vazia: logo após abrir / anos de diário | 3.217 / 3.368 ms | 0 / 0 ms | eliminada |
| Idem: roda horizontal / toque / zoom | 9.532 / 2.268 / 1.566 ms | 0 / 0 / 0 ms | eliminada |
| Idem: arrasto sem soltar / 1m / 5m longo com 20 indicadores | 933 / 900 / 717 ms | 0 / 0 / 0 ms | eliminada |
| Maior interrupção (roda horizontal) | 9.532 ms | 0 ms | eliminada |
| Indicadores sem aquecimento: arrasto rápido / 20 indicadores / 1m | 2.034 / 1.583 / 3.434 ms | 0 / 0 / 0 ms | eliminado |
| Tempo para carregar um bloco | a latência da rede | a latência da rede | igual: o pedido só sai mais cedo |
| Da resposta às velas na tela: arrasto rápido / 20 indicadores / 5m | 14 / 13 / 14 ms | 60 / 25 / 60 ms | **maior de propósito**: espera o gráfico parar |
| Recálculo dos indicadores por viagem (uma ou duas vezes por bloco), blocos com 20 indicadores | 25 pedidos | 6 pedidos | 76% menos blocos |
| Quadro mediano / p95 na viagem | 16,7 / 17 ms | 16,7 / 17 ms | igual (limite da tela) |
| Quadros atrasados, 5m longo com 20 indicadores (seis rodadas) | 7 a 33 | 4 a 16, e uma rodada com 104 | inconclusivo |
| CPU por quadro: 20 indicadores / 1m / 5m | 4,1 / 3,1 / 3,0 ms | 3,6 / 2,5 / 2,4 ms | 14% a 20% |
| CPU por quadro: roda horizontal / zoom | 1,0 / 1,4 ms | 1,6 / 1,8 ms | **maior**: antes havia menos velas a desenhar |
| Memória depois de 12 viagens de ida e volta | 13,0 MiB | 12,4 MiB | igual |
| Pedidos: arrasto rápido / 20 indicadores / 1m / 5m longo | 11 / 25 / 17 / 22 | 2 / 6 / 4 / 9 a 11 | 50% a 82% |
| Pedidos: roda horizontal / zoom | 1 / 2 | 3 / 3 | **1 a 2 a mais**: antes a viagem parava na tela vazia |
| Velas carregadas e não vistas ao fim: arrasto rápido / 1m / zoom | 265 / 592 / 360 | 665 / 2.109 / 3.330 | **maior**: é o preço da antecipação |
| Pedidos ao repetir a viagem cinco vezes | 0 | 0 | igual |
| Velas que mudaram de lugar sem gesto | 0 | 0 | igual |

### Por latência

Tela vazia numa viagem extrema logo após abrir, uma passagem por versão:

| Latência | Diário | 1 minuto |
|---|---|---|
| 0 ms | 1.500 → 0 ms | 300 → 0 ms |
| 50 ms | 1.917 → 0 ms | 367 → 0 ms |
| 120 ms | 2.318 → 0 ms | 500 → 0 ms |
| 500 ms | 3.867 → 0 ms | 5.668 → 0 ms |
| 1.000 ms | 7.333 → **467 ms** | 12.650 → 0 ms |
| 40 a 900 ms | 2.784 → **183 ms** | 1.185 → 0 ms |

Os indicadores ainda ficam sem aquecimento por 150 ms (diário a 500 ms), 400 ms (diário a 1.000 ms) e 217 a 300 ms (latência variável).

## O que mudou

- **Pedido durante o gesto** (`historyTravel.ts`). O motor avisa cada passo do gesto sem renderizar o React, e no máximo a cada 40 ms verifica-se a reserva de velas à esquerda.
- **Reserva adaptativa.** Uma tela além do aquecimento, ou o dobro do que passa, na velocidade atual, até um bloco chegar. O tempo de chegada vem dos pedidos anteriores. Só conta o movimento para o passado.
- **Tamanho do bloco.** Pelo menos duas telas, o que passa em 2 s, ou metade do que já está carregado.
- **Incorporação.** Com folga, o bloco espera o gráfico parar por 50 ms (no máximo 1,5 s) e entra junto com o do SPY. Se a borda está perto, entra na hora. Velas sem sobreposição são concatenadas, sem reordenar a série.
- **Indicadores.** Continuam recalculados por inteiro quando chega um bloco, nunca na rolagem. Por isso EMA e outros recursivos são iguais a um cálculo completo, o que os testes conferem com 5, 10 e 20 indicadores.
- **Prioridade.** A antecipação usa `priority=background`. Se a borda seria alcançada antes da resposta, o pedido vale como o de um gráfico aberto.
- **Cache.** O limite de 150.000 velas não mudou. Séries que nenhum gráfico mostra cedem espaço, da usada há mais tempo para a mais recente.
- **Falhas.** A mesma página não é pedida de novo com outro tamanho. Sem isso, o carregamento durante o gesto fazia 16 pedidos em 14 arrastos a um serviço em falha; agora são no máximo 5. Há pausa de 2 s a 60 s, e "Retry" retoma.

## Serviço, SQLite e Alpaca

Rota, serviço e SQLite reais, com um substituto local da Alpaca (`scripts/chart-bench/pages.mjs`), para 2.000 velas antigas:

| Tamanho do bloco | Páginas da Alpaca, primeira vez | Segunda vez | SQLite e rota, viagem inteira (1D) |
|---|---|---|---|
| 160 | 13 | 0 | 16,9 ms |
| 500 | 4 | 0 | 14,1 ms |
| 1.000 | 2 | 0 | 11,5 ms |
| 2.000 | 1 | 0 | 12,0 ms |

Blocos maiores gastam menos do limite de 180 páginas por minuto. O serviço já responde em poucos milissegundos, então **nada foi mudado nele**: nem contrato, nem banco, nem índices.

## Estratégias descartadas

| Ideia | Motivo |
|---|---|
| Bloco fixo em telas | 3 pedidos em vez de 1, e 433 ms de tela vazia com latência variável, contra 217 ms |
| Só velocidade e latência, sem crescer com o histórico | Resultado parecido, sem vantagem medida |
| `flushSync` ao chegar um bloco | Não mudou o tempo de chegada |
| Mostrar cada bloco assim que chega | Recalcula os indicadores no meio do arrasto |
| IndexedDB | Revisitar já não faz pedidos, e depois de recarregar a página o SQLite responde em milissegundos mais a rede |
| Workers | Nenhuma tarefa longa com 5 indicadores e zero a três com 20; copiar as séries teria custo próprio |

## Regressão

Abertura, troca de ativo e de timeframe, setas da watchlist, crosshair, pan, zoom, 40 desenhos, vela viva, contador e 4 gráficos: nada passou do limite do comparador (30% e 2 ms). A CPU por ativo com a seta pressionada, num gráfico, foi de 14,2 para 17,4 ms; as rodadas se sobrepõem (14,0 a 17,7 contra 17,2 a 19,5), então pode ser ruído ou um aumento pequeno. Com 4 gráficos ela não subiu.

Gráficos sincronizados (2 e 8, uma passagem): nenhuma tela vazia e nenhum salto nas duas versões.

## Limitações

- Conexão muito lenta ou irregular e um arrasto extremo logo após abrir ainda mostram a borda uma vez, antes da primeira resposta.
- Um período ausente do SQLite depende da Alpaca e da fila de 180 páginas por minuto. Isso não foi medido com a Alpaca real.
- 120 Hz ou mais, tablets e outros computadores não foram medidos. O toque foi simulado no Chrome do notebook.
- Uma rodada em seis de 5m com 20 indicadores teve 104 quadros atrasados. Não se repetiu e a causa não foi identificada.
- As primeiras comparações escondiam velas carregadas durante o zoom inicial e foram descartadas. Os números acima contam desde o primeiro gesto.

## Repetir

```
node scripts/chart-bench/compare.mjs --base=326fe4e --latency=250 --only=history-cold,history-held,history-years,history-touch,history-deep20
node scripts/chart-bench/run.mjs --only=history-cold,history-1m --latencies=0,50,120,500,1000,varies
node --import ./test/register-tsx.mjs --test src/chart/historyTravel.test.tsx
```

O comparador sai com erro se uma viagem passar a ter 100 ms a mais de tela vazia ou sem aquecimento. O tempo da resposta à tela aparece no resultado, mas não reprova.
