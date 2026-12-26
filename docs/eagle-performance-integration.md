# Integração de desempenho do Eagle

Branch `integration/eagle-performance`, criada de `origin/main`. Reúne `feature/chart-performance` e `feature/dashboard-performance` e acrescenta uma rodada de otimização sobre as duas juntas. Nada foi publicado em produção nem levado para a `main`.

| Letra | Versão | Commit |
|---|---|---|
| A | `origin/main` | `07bef8a` |
| B | `feature/chart-performance` | `5cd7753` |
| C | `feature/dashboard-performance` | `b442b27` |
| D | Integrada, antes da nova rodada | `3c55073` |
| E | Integrada final | ponta desta branch |

## Resultado

Medianas de rodadas alternadas, com **dados sintéticos e latência simulada de 120 ms** num servidor local. Nenhum número vem da Alpaca, do Supabase ou de produção. `p8` e `p25` têm 8 e 25 painéis; `mix25` e `mix50` têm 25 e 50 painéis com 4 e 8 gráficos ligados à Watchlist. "Tudo" é a chegada da última resposta.

| Métrica | A | D | E | E sobre A |
|---|---:|---:|---:|---:|
| Abertura fria p8: interface / velas | 767 / 1101 ms | 658 / 890 ms | 650 / 891 ms | 15% / 19% |
| Abertura fria p25: interface / velas | 1178 / 2071 ms | 1019 / 1827 ms | 787 / 1488 ms | 33% / 28% |
| Abertura fria mix25: interface / velas | 1177 / 1640 ms | 928 / 1578 ms | 654 / 1026 ms | 44% / 37% |
| Abertura fria mix25: tudo | 5343 ms | 5164 ms | 1735 ms | 68% |
| Abertura quente p25: interface / velas ¹ | 1003 / 1744 ms | 834 / 1648 ms | 872 / 1500 ms | 13% / 14% |
| Abertura quente mix25: interface / velas ¹ | 796 / 1070 ms | 681 / 1023 ms | 645 / 864 ms | 19% / 19% |
| CPU da abertura quente, mix25 ¹ | 4978 ms | 4214 ms | 1434 ms | 71% |
| Consultas na abertura, p25 | 115 | 115 | 20 | 83% |
| Voltar para p8 | 150 ms | 124 ms | 138 ms | 8% |
| Voltar para p25 | 288 ms | 224 ms | 184 ms | 36% |
| Voltar para mix25 | 211 ms | 218 ms | 176 ms | 17% |
| Voltar para mix50 | 420 ms | 406 ms | 330 ms | 21% |
| CPU por volta, p25 | 838 ms | 647 ms | 278 ms | 67% |
| Consultas por volta, p25 | 32 | 33 | 10 | 69% |
| Trocar o ativo de 4 gráficos | 70 ms | 55 ms | 56 ms | 21% |
| Mover painel p25: FPS / CPU | 28 / 88% | 58 / 19% | 58 / 19% | 2,1 vezes / 79% |
| Arrastar o gráfico durante a carga, mix25: FPS / CPU | 38 / 99% | 53 / 97% | 56 / 31% | 47% / 69% |
| Arrastar o gráfico durante a carga, mix50: FPS / CPU | 23 / 99% | 26 / 99% | 47 / 40% | 2 vezes / 60% |
| Preços renovados, mix25: CPU | 87% | 71% | 23% | 73% |
| Watchlist 5.000: selecionar / ordenar | 1461 / 1781 ms | 33 / 32 ms | 33 / 32 ms | 98% |
| Watchlist 5.000: memória | 147 MB | 14 MB | 14 MB | 90% |

¹ Chrome com janela e placa de vídeo. As demais linhas usam o Chrome sem janela (`--headless`).

CPU é o tempo da thread principal da página, não do computador inteiro.

### O que ficou pior ou empatado

- **Abertura quente p25 no Chrome sem janela:** velas em 1652 ms, contra 1279 ms em D e 1346 ms em A. Repetiu-se em três de quatro baterias e entrou com o pedido em lote. A página fica quase ociosa e o Chrome passa de 200 a 420 ms sem entregar quadros. Num Chrome com janela a diferença não aparece (1500 contra 1648 ms, 8 rodadas), por isso o lote foi mantido.
- **Interface da abertura quente p25:** 872 contra 834 ms em D, 5% mais lenta. Continua à frente de A.
- **Voltar para p8:** 138 contra 124 ms em D. Tudo já está em cache e entra no mesmo quadro, em vez de aparecer depois.
- **Primeira visita ao mix50:** 461 contra 432 ms em D (8 rodadas), dentro da variação. No mix25 é 9% mais rápida.
- **CPU 4 vezes mais lenta:** velas em 5966 ms, contra 5665 ms em D e 6812 ms em A.
- **Memória numa sessão longa:** 23,3 MB depois de 100 trocas de dashboard e 500 de ativo, contra 19,2 MB em D. É o cache maior; as duas estabilizam.
- **Sem ganho sobre D:** seleção, ordenação e pesquisa na Watchlist, mover e redimensionar painéis, abrir painel e menu.

## Metas

| Meta | Resultado |
|---|---|
| Interface em menos de 500 ms | **Não atingida:** 604 a 872 ms. É o tempo de iniciar o JavaScript principal (cerca de 400 KB gzip) e montar os painéis |
| Abertura quente em menos de 500 ms | **Não atingida:** velas em 775 ms (p8), 864 ms (mix25) e 1500 ms (p25) |
| Primeiras velas em menos de 300 ms com os dados disponíveis | **Não atingida na abertura**, porque o código e as respostas chegam depois disso. Atingida ao trocar de ativo |
| Troca de dashboard em menos de 200 ms | Atingida ao voltar para p8, p25 e mix25. **Não atingida** no mix50 (330 ms) nem na primeira visita de mix25 e mix50 |
| Seleção em menos de 50 ms | Atingida na Watchlist, 33 ms até 10.000 ativos. Com 4 gráficos ligados, todos mudam em 56 ms |
| Ordenação em menos de 100 ms | Atingida: 32 a 34 ms até 10.000 ativos |
| Troca pré-carregada em menos de 30 ms | Atingida: 5 ms, e 14 ms com 8 gráficos (60 Hz, um quadro é 16,7 ms) |
| Menus em menos de 50 ms | Atingida: 32 ms |
| Histórico sem interrupções | Atingida: nenhuma tela vazia, salto ou quadro atrasado ao percorrer 1D e 5m |
| Movimento fluido | Atingida: 58 FPS ao mover painéis numa tela de 60 Hz. **Não atingida** com 50 painéis ainda carregando (47 FPS) nem com CPU 4 vezes mais lenta (28 FPS) |
| CPU mínima em repouso | Atingida: 0,1% e nenhum pedido |
| Memória estável | Atingida: 21,7 MB após 20 trocas de dashboard e 23,3 MB após 100 |

## Integração

Os dois merges estão em `47989ba` (gráfico) e `3c55073` (dashboard). O do gráfico não teve conflito anotado. No do dashboard, cada conflito foi resolvido juntando as duas intenções:

| Arquivo | Conflito | Solução |
|---|---|---|
| `src/App.tsx` | O dashboard guardou `team` em `useMemo`; a `main` passou a incluir o tema | O valor memorizado leva o tema e depende dele |
| `src/dashboard/DashboardGrid.tsx` | O dashboard envolveu a grade em `memo` e reaproveita o corpo dos painéis; o gráfico deixou de usar `lazy`; a `main` acrescentou `guestJournal` | `memo` com as propriedades novas, e o gráfico sem `lazy` dentro do corpo reaproveitado |
| `src/dashboard/WatchlistTable.tsx` | O gráfico criou as setas ↑ e ↓; o dashboard passou a montar só as linhas visíveis | A seta calcula a rolagem e recebe o foco depois que a linha é montada |
| Diário para convidados | A `main` importava o Journal no pacote principal | Entra no pacote separado do Journal |

## O que mudou na nova rodada

| Gargalo encontrado | Mudança |
|---|---|
| Uma consulta por ativo das listas: 115 na abertura, cada uma com sua verificação de acesso no Supabase | Um pedido traz até 25 séries, linha a linha (`src/chart/historyHeads.ts`, `server/historyProxy.mjs`). Se o servidor não aceitar, a página volta às consultas individuais |
| O cache guardava 60 séries, e voltar a um dashboard de 100 ativos buscava 40 de novo | Limite de 300 séries. O limite de 150.000 barras, que é o que ocupa memória, não mudou |
| O lote chegava junto com as velas, e as listas eram desenhadas antes | O gráfico tem prioridade (`startTransition` em `historyPilot.ts`) |
| Com a seta segurada, cada ativo intermediário entrava na fila: 1,2 s de atraso ao soltar com 4 gráficos e 5,2 s com 8 | Só a escolha mais nova é desenhada (`useNewestChoice.ts`): 20 e 149 ms |
| Trocar de dashboard calculava a posição da página duas vezes | A grade começa pela última altura medida |
| A data de cada vela era convertida a cada uso | Uma vez por dia do calendário (`utcDate`) |
| O App só começava a baixar depois da verificação da conta | Baixa durante a verificação quando há sessão salva. A verificação continua obrigatória para mostrar qualquer coisa |

Nenhuma fórmula, precisão ou contrato existente mudou, e nenhuma dependência foi adicionada. O parâmetro `heads` é novo, e as consultas antigas continuam iguais.

### Requisições e provedores

| Cenário | A | E |
|---|---:|---:|
| Abertura p8 / p25 / mix25 | 108 / 115 / 114 | 13 / 20 / 19 |
| Voltar para p25 / mix50 | 32 / 34 | 10 / 17 |
| Preços renovados, mix25 | 266 | 48 |
| Todos os serviços fora do ar, p25 | 114 | 21 |

O lote economiza conexões e verificações de acesso: 25 séries fazem uma verificação em vez de 25. **Ele não reduz as consultas à Alpaca na primeira busca**, porque o proxy ainda pede série por série ao serviço de histórico. Para os provedores, a economia vem do cache maior, que evita repetir séries ao voltar a um dashboard.

## Condições testadas

**Tudo aqui é emulado num único notebook** (i5-8265U, 16 GB, Windows 11). Nenhum celular, tablet ou outro computador foi usado.

| Condição | A | D | E |
|---|---:|---:|---:|
| CPU 4 vezes mais lenta, mix25: tudo | 17079 ms | 13080 ms | 6984 ms |
| CPU 4 vezes mais lenta: mover painel | 3 FPS | 29 FPS | 28 FPS |
| CPU 4 vezes mais lenta: atraso ao soltar a seta | ² | **reprovada, mais de 15 s** | 567 ms |
| Tablet 1024×768, densidade 2, p8: velas / mover | 1271 ms / 31 FPS | 1073 ms / 59 FPS | 972 ms / 59 FPS |
| Tela 1920×1080, mix50: tudo / mover | 6013 ms / 31 FPS | 6046 ms / 55 FPS | 2577 ms / 55 FPS |
| Três janelas: CPU de uma ao escolher na outra | 95 ms | 90 ms | 74 ms |

² Na `main` a seta não troca o ativo.

| Latência, abertura quente mix25 | 0 ms | 50 ms | 250 ms | 500 ms | 1000 ms | 40 a 900 ms |
|---|---:|---:|---:|---:|---:|---:|
| Tudo, A | 2,6 s | 4,2 s | 8,0 s | 14,6 s | 28,1 s | 9,0 s |
| Tudo, E | 1,3 s | 1,6 s | 2,7 s | 4,8 s | 8,7 s | 3,0 s |
| Velas, A | 1248 ms | 1574 ms | 1311 ms | 1227 ms | 1732 ms | 1255 ms |
| Velas, E | 1145 ms | 1316 ms | 1060 ms | 1345 ms | 1631 ms | 1051 ms |

As linhas de latência têm uma rodada de três aberturas; servem para a tendência, não para diferenças pequenas.

Estabilidade: 500 trocas de ativo e 100 de dashboard com falha do serviço no meio, 100 trocas de timeframe (memória de 6,9 para 11,7 MB, nenhum preço de um ativo mostrado em outro), três janelas sincronizadas sem erro e todos os serviços fora do ar sem repetição de pedidos em 8 s.

### Gráfico: E contra B

Régua própria do gráfico, no Chrome com janela, 3 rodadas alternadas. Todos os ganhos da branch do gráfico foram mantidos, sem nenhuma medida reprovada e sem erros no console.

| Medida | B | E |
|---|---:|---:|
| Página aberta até as primeiras velas, 1 gráfico | 388 ms | 372 ms |
| Trocar o ativo, 100 novos com pré-carga | 6,8 ms | 5,1 ms |
| Trocar o ativo, em cache | 5,9 ms | 4,3 ms |
| Trocar o ativo de 2 / 4 / 8 gráficos | 9,6 / 11,9 / 14,8 ms | 6,7 / 9,2 / 13,7 ms |
| Trocar o tempo gráfico, em cache | 7,1 ms | 6,5 ms |
| Trabalho por quadro ao arrastar, 5 indicadores | 1,3 ms | 1,4 ms |
| Tela vazia, saltos e quadros atrasados no histórico | 0 | 0 |
| Memória depois de 140 trocas | 14,3 MB | 17,3 MB |

A régua do gráfico clicava direto na linha do ativo. Como a Watchlist agora monta só as linhas próximas da área visível, ela passou a rolar até a linha antes de cronometrar, nas duas versões.

## Aparência e comportamento

- **Comparação de pixels entre A e E:** nenhuma diferença perceptível em 15 telas (abertura, ativo selecionado e menu; p8, p25 e mix25 em 1440×900; p8 e mix25 em 1024×768 com densidade 2). A tolerância é de 24 na soma dos três canais.
- **`npm run bench:check`:** aprovado nos seis limites de contagem.
- **`npm run bench:verify`:** rolagem, foco, arraste de linha e toque aprovados.
- **Testes:** 1275 de 1275 no código final, mais 5 da proteção da régua.
- **Tipos e build de produção:** aprovados. O build usou valores de acesso **fictícios**, só para provar que compila; não valida o ambiente real. Sem eles, a verificação de ambiente interrompe o build, como deve.
- **`npm run dev`:** abre sem erros no console, sem chaves de mercado.

## Avaliado e descartado

- **Baixar o código do gráfico junto com o App:** ajudava cerca de 8% a frio e atrasava a abertura quente. Desfeito em `e5414aa`.
- **Prever a altura inicial da grade na abertura:** sem ganho.
- **`contain` e `content-visibility` nos painéis:** sem ganho medido.
- **Medir o tamanho do gráfico numa microtask:** quebrava quem lê o tamanho logo depois de montar.
- **Workers, OffscreenCanvas e WebGL:** nenhum gargalo medido justifica.
- **Vários ativos por chamada à Alpaca, dentro do serviço de histórico:** reduziria as consultas ao provedor, mas o serviço é publicado à parte e a mudança mexe em como os dados são gravados. Fica como próximo passo.

## Limitações

- Dados sintéticos e rede simulada. O ganho em produção depende da latência real e do cache do serviço.
- A composição na placa de vídeo e telas acima de 60 Hz não foram medidas.
- O login real não entra nas medições.
- O ganho do lote depende de o proxy (`server/historyProxy.mjs`) ser publicado junto com a página. Com um proxy antigo, a página usa as consultas individuais.

## Preview da Vercel

**Não validado.** Não há CLI da Vercel nem acesso ao painel neste ambiente, então o log do build não pôde ser lido. A causa provável está em [eagle-access.md](eagle-access.md): as variáveis de Preview são configuradas por branch, e esta é nova. O `buildCommand` começa por `scripts/verify-release-environment.mjs vercel`, que interrompe o build sem elas, e isso está correto.

Falta configurar, no escopo Preview desta branch:

- `EAGLE_ACCESS_ENV=staging` e `EAGLE_STAGING_PROJECT_REF`
- `VITE_EAGLE_SUPABASE_URL` e `VITE_EAGLE_SUPABASE_PUBLISHABLE_KEY`, do projeto de homologação
- `EAGLE_DATABASE_URL`, com o login `eagle_api`, e a CA se for usada
- `EAGLE_HISTORY_REMOTE_URL` e `EAGLE_HISTORY_TOKEN`
- `EAGLE_METRICS_REMOTE_URL` e `EAGLE_METRICS_REMOTE_TOKEN`, com origem e token diferentes dos de histórico

Para validar só contas e colaboração, `EAGLE_ACCESS_PREVIEW_ONLY=1` sem as variáveis de mercado; os dados de mercado respondem 503. Não use credenciais de produção.

## Antes de produção

1. Preview com as variáveis acima e uma conferência com dados reais.
2. Publicar página e proxy juntos.
3. Conferir numa tela de alta taxa de atualização e num tablet de verdade.
4. Revisão e merge na `main`, que não foram feitos.

## Como repetir

```sh
npm ci
node scripts/bench/build.mjs                          # esta versão em artifacts/bench
node scripts/bench/build.mjs 07bef8a 3c55073          # outras, em artifacts/bench-<commit>, com a mesma régua
node scripts/bench/rounds.mjs abertura 3 bench-07bef8a,bench-3c55073,bench -- --groups opening --layouts p8,p25,mix25 --runs 1 --delay 120
node scripts/bench/rounds.mjs troca 3 bench-07bef8a,bench -- --visible --groups revisit --layouts p25,mix50 --delay 120
npm run bench:check && npm run bench:verify
node scripts/chart-bench/compare.mjs --base=5cd7753 --rounds=3
```

Grupos: `opening`, `revisit`, `linked`, `busyPan`, `quotes`, `tabs`, `soak`, `grid`, `watch`, `panels`, `failures`, `idle`, `renders`, `memory`. Opções: `--cpu 4`, `--delay 500` ou `varies`, `--viewport 1024x768 --dpr 2`, `--warm`, `--visible`. Uma medição por vez, com o computador livre. Os resultados desta página estão em `docs/bench/integration/`.

### Proteção contra medições travadas

O cenário de três janelas ficou quatro vezes seguidas parado até o limite de 600 s, em qualquer versão. O Chrome não desenha quadros numa janela em segundo plano, e a régua esperava por um quadro; o limite de 15 s só era conferido a cada quadro. Agora:

- **Espera na página:** o limite é um timer, e a falha diz que a janela estava oculta.
- **Comando ao navegador:** falha pelo nome em 60 s (180 s na régua do gráfico).
- **Cenário:** uma falha não leva os outros da mesma execução, e o que já foi medido fica em `<versão>-<rodada>.failed.json`, fora das medianas.
- **Bateria:** `rounds.mjs` deixa de fora a versão que falha duas vezes igual, para tudo se duas versões falham igual em seguida ou se uma execução atinge o limite, e na repetição para na primeira falha igual.

A régua também encerrava a carga com respostas ainda a caminho quando a latência passava de cerca de 400 ms. As medições afetadas foram descartadas e refeitas.

## Como testar localmente

```sh
cd C:\Users\mathe\Documents\ChatGPT\Eagle-performance-integration
npm ci
npm run dev
```

Abra o endereço mostrado no terminal. Sem configuração, a página abre com os painéis sem dados de mercado. Para dados reais, siga [server/README.md](../server/README.md). O pedido em lote só existe quando o servidor usa um serviço de histórico remoto (`EAGLE_HISTORY_REMOTE_URL`); com o serviço embutido do modo local, a página volta às consultas individuais e as outras melhorias continuam valendo.

Vale conferir: abrir um dashboard grande, alternar entre dois, segurar a seta na Watchlist com vários gráficos ligados, arrastar o histórico durante a carga e duas janelas abertas ao mesmo tempo.
