# Fluidez do motor gráfico

Branch `feature/chart-engine-performance`, comparada com `99b1a73` (ponta de `integration/eagle-performance`), em 26/12/2026.

**Resumo.** Neste notebook, em velocidade normal, a versão anterior já ficava perto de 60 fps em quase tudo. O que mudou à vista foi o redimensionamento do painel, que tremia em todos os passos do arrasto, e o gráfico com centenas de desenhos. Nos demais gestos o ganho é folga de processador, visível em máquinas mais lentas.

## Antes e depois

Notebook Intel i5-8265U, UHD 620, 16 GB, Chrome 159 com janela visível, 1920×1080, tela a 60 Hz. Build de produção, versões alternadas, mediana de três rodadas (oito onde indicado). "4×" é o processador quatro vezes mais lento, simulado pelo Chrome. "Trabalho" é o tempo do gráfico por quadro: tratadores do evento mais desenho.

| Métrica | Antes | Depois | Melhoria | Meta |
|---|---|---|---|---|
| Arrastar a borda do painel: passos com painel e gráfico fora de sincronia | 65 de 65 | 0 de 64 | eliminado | sim |
| Idem, dashboard reaberto: quadros com um segundo pulo das velas | 85 | 0 | eliminado | sim |
| Idem, divisória entre 4 gráficos | 148 de 148 | 0 de 136 | eliminado | sim |
| Redimensionar com 20 indicadores e 100 desenhos, 4× | 31,7 fps | 44,5 fps | +41% | não (60 fps) |
| Redimensionar 4 gráficos pela divisória, 4× | 40,5 fps | 50,2 fps | +24% | não |
| Zoom com 500 desenhos | 52,6 fps, p95 33,3 ms | 60 fps, p95 16,9 ms | +14% | sim |
| Crosshair com 500 desenhos, trabalho | 12,7 ms | 1,1 ms | −91% | sim |
| Crosshair com 100 desenhos, 4× | 25,1 fps | 43,1 fps | +72% | não |
| Pan com 100 desenhos, 4× | 25,4 fps | 36,6 fps | +44% | não |
| Crosshair com 500 desenhos, 4× | 9,5 fps | 27,4 fps | 2,9 vezes | não |
| Pan, 5 indicadores | 60 fps, 1,5 ms | 60 fps, 1,4 ms | igual | sim |
| Pan, milhares de velas na tela, trabalho | 5,3 ms | 4,5 ms | −15% | sim |
| Zoom, milhares de velas na tela, trabalho | 4,1 ms | 3,3 ms | −20% | sim |
| Pan, milhares de velas, 4× (8 rodadas) | 19,9 fps, 49,5 ms | 21,1 fps, 40,3 ms | −19% de trabalho | não |
| Pan, 20 indicadores, 4× | 32,7 fps | 35,7 fps | +9% | não |
| Histórico, arrasto sem soltar | 60 fps, 0 salto, 0 vazio | 60 fps, 0 salto, 0 vazio | igual | sim |
| Histórico longo, 5m, 20 indicadores, p99 do quadro | 33,3 ms | 17,2 ms | −48% | quase |
| Histórico 5m, 4× | 54,3 fps | 58,0 fps | +7% | não |
| Histórico longo, 20 indicadores, 4×: quadros acima de 33 ms | 109 | 66 | −39% | não |
| Crosshair com 16 gráficos | 60 fps, 6,0 ms de CPU | 60 fps, 5,3 ms | −12% | sim |
| Crosshair com 16 gráficos, 4× (8 rodadas) | 24,0 fps | 23,1 fps | igual | não |
| 8 gráficos sincronizados, CPU por quadro | 5,3 ms | 4,6 ms | −13% | sim |
| Barras reais, 1D, pan, trabalho | 3,1 ms | 2,5 ms | −19% | sim |
| Dashboard misto de 25 painéis, rolar enquanto carrega | 58,3 fps | 57,9 fps | igual | quase |
| Dashboard misto de 50 painéis, idem | 53,7 fps | 53,4 fps | igual | não |
| CPU parado, 25 painéis | 0,5% | 0,6% | igual | sim |
| Memória depois de 500 trocas de ativo | 19,9 MiB | 20,1 MiB | igual | sim |
| Troca de ativo novo | 4,9 ms | 4,8 ms | igual | sim |
| Abrir até as velas | 395 ms | 413 ms | igual | sim |

Números completos em `docs/chart-engine-performance/`: `compare-1x.json`, `compare-4x.json`, `compare-4x-repeat.json`, `dashboards.json` e `memory.json`.

Na primeira medição a 4×, o crosshair com 16 gráficos saiu pior nas três rodadas da versão nova (30,7 → 44,7 ms de CPU por quadro). Repetido isolado, cinco rodadas, saiu melhor (43,3 → 36,3 ms). As oito juntas empatam. A mesma versão varia até 2× entre rodadas nesse notebook, e diferenças menores que isso, sem repetição, não valem como ganho nem como perda.

## Redimensionar o painel

![Cinco imagens seguidas do Chrome em cada versão: em cima, a anterior, com a escala de preços sumindo em alguns quadros; embaixo, a nova](chart-engine-performance/resize-frames.png)

A 60 fps constantes o gráfico tremia. Eram três causas:

1. **Um quadro de atraso.** O `ResizeObserver` só avisava, e o canvas era redesenhado no `requestAnimationFrame` seguinte. A cada passo o navegador pintava a moldura nova com o desenho antigo: faixa vazia ao alargar, escala de preços cortada ao estreitar. Agora o gráfico é desenhado dentro do próprio `ResizeObserver`, antes da pintura.
2. **Um segundo pulo.** Um dashboard reaberto mantém a extensão salva de cada gráfico. Ela era reposta depois do desenho, e as velas iam 53 px para um lado e voltavam 20 px no quadro seguinte. O evento novo `width` recoloca a vista antes do desenho.
3. **Um pixel de tremor.** A largura era arredondada sozinha. Ao puxar a borda esquerda, as velas, que deviam ficar paradas, andavam 1 px. O canvas agora vai de borda a borda da caixa, em pixels inteiros.

Os desenhos dos indicadores do Builder (`PineOverlay`) também passam a acompanhar no mesmo quadro. Não há debounce: cada passo é desenhado. O arrasto só da escala de preços já era sincronizado e continua igual.

O painel continua andando de célula em célula da grade, cerca de 53 px por passo numa tela de 1920 px. É a regra de encaixe do dashboard e não foi alterada.

## Demais mudanças

| Gargalo | Evidência | Mudança |
|---|---|---|
| Velas e volume desenhados como um caminho enorme de retângulos | o caminho domina o quadro com muitas velas; `fillRect` é barato na GPU | `fillRect` quando a cor é opaca ou as colunas não se cruzam |
| Mover o mouse redesenhava todos os desenhos | 12,7 ms por quadro com 500 | desenhos numa camada própria; os que estão fora da tela são pulados |
| Mínimo e máximo recalculados barra a barra em cada quadro | perfil do pan | blocos de 64 barras com o resultado guardado |
| Cada bloco de histórico recalculava todos os indicadores várias vezes | 20 cálculos por indicador numa viagem intraday | recalcula só quando uma entrada muda: 4 cálculos; chegada de bloco de 390–417 para 118 ms |
| Conversões de tempo e preço e marcas das escalas refeitas por ponto | perfil do pan | reta calculada uma vez por quadro; marcas guardadas |

Fórmulas, aquecimento e precisão dos indicadores não mudaram, e os testes comparam os resultados com os do cálculo anterior.

## Estratégias descartadas

- Deslocar a imagem pronta durante o pan: a escala automática muda a cada quadro e obrigaria a redesenhar.
- Camada ou contenção de CSS na legenda: sem ganho mensurável.
- Juntar eventos do mouse à mão: o Chrome já entrega um por quadro.
- Indicadores ao vivo incrementais: risco nas fórmulas recursivas, para um ganho pequeno.
- Trocar o motor gráfico: nada nas medições justifica.

## O que foi verificado

- 1307 testes passam: os 1289 anteriores e 18 novos. Três dos anteriores foram ajustados à nova estrutura (uma camada a mais, `fillRect`). Os do redimensionamento falham na versão anterior.
- TypeScript sem erros; `bench:check` dentro dos seis limites; `bench:verify` com as quatro verificações.
- Comparação visual de 12 páginas, com pan, zoom, escala, histórico e crosshair. 11 são iguais: dez a 1920 px de largura e a de 4 gráficos a 1916 px. A tolerância é de 2 níveis de cor em 255, por arredondamento de transparência. A 1920 px, os gráficos da direita na página de 4 ficam 1 px mais largos, pela correção 3. A página de 20 indicadores difere em três passos, com a mesma diferença que a versão anterior tem consigo mesma: o volume acumulado depende de quantas barras já chegaram.
- Memória estável em 500 trocas de ativo, 100 de tempo gráfico e 6 idas e voltas no histórico; os ouvintes de eventos não crescem.

## De onde vêm os dados

- **Sintéticos:** todos os cenários, menos os `real-…`. A API é local, com 120 ms de latência simulada.
- **Barras reais já gravadas:** cenários `real-…`, de um arquivo local que não foi versionado. 1D de AAPL, SPY e QQQ (2.755 barras), 1W, 5m de MSFT (1.920), 1m de SPY (960) e BTC/USD (435).
- **Atualização ao vivo:** simulada (`live-…`). Não é um pregão.
- **Não testado:** rede real da Alpaca, pregão em andamento, login e Supabase. Faltam credenciais neste ambiente (`ALPACA_API_KEY_ID` e `ALPACA_API_SECRET`, ou `EAGLE_HISTORY_REMOTE_URL` e `EAGLE_HISTORY_TOKEN`).
- **Build de produção:** compila com valores de acesso **fictícios**. Não é uma validação de produção. Sem valores, o build para, como deve.

## Limitações

- Um gráfico com desenhos usa um canvas a mais: cerca de 4 bytes por pixel, 6 MB num gráfico de 1500×1000. Sem desenhos, não usa.
- Só a tela de 60 Hz com densidade 1 foi medida. Em telas com escala de 125%, o tremor de 1 px ao puxar a borda oposta pode não sumir por completo.
- Raramente (cerca de 1 em 1.000 redesenhos) o Chrome deixa um bloco de 8×4 px errado no canvas neste driver Intel. Acontece igual na versão anterior.
- A 4×, muitas velas, 16 gráficos e 500 desenhos ainda ficam bem abaixo de 60 fps.

## Próximos gargalos

1. Milhares de velas na tela em máquina lenta: juntar as velas que caem no mesmo pixel.
2. Crosshair sincronizado em muitos gráficos: o custo é do navegador ao compor dezenas de camadas.
3. Histórico longo com 20 indicadores: levar o cálculo dos nativos para um worker. Nas duas versões houve, a 4×, travada única de mais de 1,5 s em parte das rodadas.
4. Dashboards de 50 painéis: o custo está na carga dos painéis, fora do motor.

## Como repetir

```
node scripts/chart-bench/compare.mjs --base=99b1a73 --rounds=3 --only=engine,resize,history-held,history-5m
node scripts/chart-bench/compare.mjs --base=99b1a73 --rounds=3 --throttle=4 --only=engine-base,resize-heavy
node scripts/chart-bench/visual.mjs --tolerance=2 --tries=4
node scripts/chart-bench/visual.mjs --tolerance=2 --only=charts4 --width=1916
```

Janela visível e computador parado. Os cenários estão em `scripts/chart-bench/README.md`.
