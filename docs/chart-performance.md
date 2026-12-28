# Performance do gráfico

Branch `feature/chart-performance`, comparada com `b7c3bd4` (a `main` quando o trabalho começou), em 25/12/2026.

## Condições das medições

- Notebook Intel i5-8265U, UHD 620, 16 GB, Chrome com janela visível, 1920×1080, **tela a 60 Hz**. 120, 144 e 240 Hz não puderam ser observados.
- Terminal real em build de produção, com **dados sintéticos** e API local com **120 ms de latência simulada**. Não houve medição com Alpaca, Supabase, login ou a internet.
- As duas versões rodaram alternadas, em três rodadas; a tabela traz a mediana das rodadas. Números completos em `docs/chart-performance/compare.json` e `compare-charts.json`.
- Uma mesma versão varia até 2× entre execuções nesse notebook. Diferenças pequenas estão marcadas como "igual".

## Antes e depois

| Métrica | Antes | Depois | Melhoria |
|---|---|---|---|
| Abrir o terminal até as velas (mediana) | 828 ms | 583 ms | 30% |
| Troca de ativo pela watchlist, ativo novo (mediana) | 145 ms | 11 ms | 92% |
| Idem, p95 | 174 ms | 23 ms | 87% |
| Troca para ativo já em cache | 8,9 ms | 7,5 ms | igual |
| 40 ativos a cada 40 ms: espera pelo último | 151 ms | 12 ms | 92% |
| Troca com 2 / 4 / 8 gráficos | 152 / 151 / 158 ms | 12 / 22 / 18 ms | 86% a 92% |
| Tempo gráfico já em cache | 10,0 ms | 10,5 ms | igual |
| Primeira ida a 1h / 5m, com o mouse parado 250 ms no botão | 280 / 154 ms | 88 / 10 ms | 69% / 94% |
| Primeira ida a 1h / 5m, sem essa pausa | 304 / 162 ms | 280 / 148 ms | igual |
| Quadro no pan, 20 indicadores (mediana) | 5,6 ms | 4,2 ms | 25% |
| Quadro no pan, gráfico todo afastado (p95) | 28,9 ms | 12,9 ms | 55% |
| Quadros atrasados no zoom, gráfico afastado | 15 | 0 | eliminados |
| Quadros atrasados no pan, gráfico afastado | 19 | 17 | igual |
| FPS com 5 e 20 indicadores | 60 (limite da tela) | 60 | igual |
| Trabalho por movimento do mouse, 5 indicadores | 1,1 ms | 0,9 ms | igual |
| CPU do contador regressivo, 20 indicadores | 8,5 ms/s | 3,8 ms/s | 55% |
| CPU por atualização da barra viva, 5 / 20 indicadores | 7,0 / 21,1 ms | 8,5 / 18,8 ms | igual |
| CPU por troca de ativo | 31 ms | 23 ms | 24% |
| Memória depois de 140 trocas | 14,4 MiB | 14,3 MiB | igual |
| Pedidos em 99 trocas seguidas | 99 | 98 | igual |
| Pedidos ao abrir um gráfico e não sair dele | 1 | 2 | 1 a mais |
| Linha de RS, 8.000 barras de 5m | 169 ms | 3,7 ms | 98% |

As linhas de barra viva vêm de uma segunda comparação, de quatro rodadas. "Primeira ida" e RS são medições únicas. Nenhum gráfico mostrou o preço de um ativo com o nome de outro e não houve erro no console. A tela aberta é idêntica nas duas versões, pixel a pixel.

## Metas

| Meta | Resultado |
|---|---|
| Troca pré-carregada < 100 ms | Atingida: 11 ms |
| Troca de tempo gráfico em cache < 100 ms | Atingida: cerca de 10 ms |
| Resposta ao mouse < 8 ms | Atingida em uso normal (0,9 ms de mediana). Com o gráfico todo afastado o pan leva 9,3 ms |
| Vela incremental < 5 ms | O quadro fica em 1,6 a 4,3 ms; somando o React, a CPU fica em 8 a 19 ms por atualização, uma vez por minuto |
| Abertura aquecida < 200 ms | **Não atingida**: 583 ms. Quase 300 ms são carregar e iniciar 2 MB de JavaScript |
| 120/144/240 Hz | **Não verificada**: a tela é de 60 Hz. O quadro mediano no pan com 20 indicadores (4,2 ms) está no limite de 240 Hz (4,17 ms) |

## Gargalos e mudanças

| Gargalo confirmado | Mudança |
|---|---|
| Todo ativo novo esperava a rede | Os vizinhos na watchlist são carregados antes (`src/chart/symbolPrefetch.ts`), e o ativo clicado é pedido ao pressionar o botão do mouse |
| O React segura por até 300 ms o conteúdo que substitui um aviso de `Suspense` | O código do gráfico é carregado sem `lazy`, junto com as velas (`DashboardGrid.tsx`) |
| Rótulos futuros do eixo do tempo em tempo quadrático | Cálculo direto (`timeTicks.ts`) |
| Máxima da linha de RS em tempo quadrático | Máxima móvel em tempo linear (`rs.ts`) |
| O crosshair refazia layout, escalas e velas | Só a camada do cursor é refeita (`chart.ts`, `model.ts`, `controller.ts`) |
| O contador refazia tudo e renderizava o React a cada segundo | Só a faixa do eixo é redesenhada |
| 1h pela primeira vez faz dois pedidos em sequência | As barras são pedidas quando o mouse para no botão |

As setas ↑ e ↓ da watchlist não existiam e foram criadas. As setas do gráfico não mudaram.

**Defeito corrigido, já presente na `main`:** se um desenho salvo tivesse os campos em outra ordem, o gráfico recarregava todos os desenhos sem parar. Os desenhos gravados pelo próprio gráfico não têm esse problema. Não verifiquei se algum caminho de sincronização muda a ordem.

## Profundidade da pré-carga

Mediana e ativos mostrados antes do passo seguinte:

| À frente | 120 ms por ativo, latência 120 ms | 250 ms por ativo, latência 120 ms | 120 ms por ativo, latência 400 ms |
|---|---|---|---|
| 0 | 0 de 40 | 139 ms | não medido |
| 1 | 29 ms | 9,7 ms | não medido |
| 3 | 8,8 ms | 11,2 ms | 12 de 40 |
| 5 | 7,1 ms | 7,9 ms | 40 de 40, 8,3 ms |
| 10 (8 na última coluna) | 13,3 ms | 10,0 ms | 40 de 40, 8,8 ms |

Escolha: 1 com a lista parada, 3 ao percorrer e 5 abaixo de 200 ms por ativo, quando também sobe de 3 para 5 pedidos simultâneos. Acima de 5 não há ganho. Há limite de 12 séries e 3.000 barras, cancelamento do que ficou para trás, pausa de um minuto após falha e nada com a aba oculta.

**Custo:** cada parada na lista pode carregar ativos que o usuário nunca abre. Percorrendo a lista o total de pedidos é o mesmo, mas em séries que o serviço ainda não guarda isso usa o limite da Alpaca (180 páginas por minuto). Convém acompanhar esse consumo depois de publicar.

## Backend

Rota, serviço e SQLite reais, sobre a Alpaca simulada dos testes, sem rede: 3 a 6 ms lendo do SQLite, 0,1 ms da memória, e 1,4 ms de `JSON.parse` para 186 kB (5m). O serviço não é gargalo e não foi alterado. A primeira carga de uma série depende da Alpaca, que não foi medida.

## Avaliado e descartado

| Ideia | Motivo |
|---|---|
| IndexedDB | Com latência zero a abertura não melhora (542 contra 521 ms). Traria risco de dado antigo, splits e separação por usuário sem ganho medido |
| Aumentar o cache de 60 séries | A pré-carga já cobre a volta pela lista e a memória fica estável |
| Workers e cálculo incremental de indicadores | Até 2,6 ms por indicador com 750 barras e até 6,4 ms com 8.000 |
| WebGL, WebGPU, OffscreenCanvas ou outro motor | Exigiria refazer o motor. O único caso acima do quadro de 60 Hz é o pan com o gráfico todo afastado |
| Prioridade de segundo plano para a carga inicial no serviço | Mudaria o serviço de produção. O limite no navegador bastou |

## Testes

- 1220 testes passam: os 1197 existentes, sem alteração, e 23 novos. `tsc` sem erros.
- 500 trocas com dois gráficos e 10 indicadores: memória estável entre 15,9 e 16,7 MiB, sem crescimento de elementos ou listeners.
- `npm run build` exige a configuração do Supabase, ausente nesta máquina; não foi contornado. O benchmark faz o próprio build de produção do mesmo código.

## Como repetir

```
node scripts/chart-bench/compare.mjs --rounds=3   # sai com erro se algo piorar mais de 30%
node scripts/chart-bench/serve.mjs                # abre a main e a branch para comparar à mão
```

Os outros cenários estão em `scripts/chart-bench/README.md`.
