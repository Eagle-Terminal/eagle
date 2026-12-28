# Eagle | Performance V2

## Resultado e decisão

Em dez recargas por versão no Chrome autenticado, a V2 reduziu a mediana do layout normal de 1.133 para 1.034 ms e a das velas de 1.996 para 1.886 ms frente à integração anterior. A startup isolada foi mais rápida no mesmo teste, com mais acertos de cache. Um dashboard misto de 25 painéis passou de 114 para 19 chamadas na comparação local com a main. Essa economia já existia na integração anterior.

A correção de resize resistiu ao ensaio real com as oito alças. A prévia fracionária tornou o arrasto mais contínuo e preservou o encaixe inteiro ao soltar. O usuário ainda pode perceber o encaixe final, o retorno aos passos inteiros sob carga e a queda de quadros em grades densas.

**Recomendação** — avançar para revisão de merge com ressalvas, mantendo a produção como está. Antes da liberação, conferir em pregão a atualização das últimas barras e o volume, repetir o arrasto com mouse físico e verificar a retenção de listeners. As metas de abertura e de fluidez em hardware limitado continuam pendentes.

| Meta | Resultado da V2 | Situação |
| --- | --- | --- |
| Interface fria / quente abaixo de 500 / 300 ms | 1.035 / 1.034 ms de layout com recarga forçada / normal | Acima, sem medir o primeiro input |
| Primeiras velas abaixo de 1.000 / 500 ms | 1.886 / 1.886 ms | Acima |
| Ativo pré-carregado abaixo de 30 ms | 3 ms de commit, 23–24 ms até dois RAF | Atingida no diário medido |
| Resposta visual e seleção abaixo de 50 ms | 8 ms no Preview, 33 ms no cenário local de 5 mil | Atingida nas medianas |
| Dashboard abaixo de 200 ms | 404 / 455 ms para retornar a 25 / 50 painéis | Acima |
| Ordenar abaixo de 100 ms | 45 ms em 5 mil ativos, 127 ms em 500 com 100 colunas | Parcial |
| Menu abaixo de 50 ms | 31 ms, P95 de 57 ms nos 40 ciclos | Parcial |
| Pan, zoom e resize a 60 FPS | Próximo de 60 em carga comum, com quedas nos casos pesados | Parcial |
| Zero quadros desalinhados | 0 de 3.680 no Preview e 0 de 6.355 em replay, tolerância de 1 px | Atingida no ensaio |
| Zero pausas | Até 366,7 ms com 20 indicadores em CPU 4× no histórico | Pendente |
| CPU ociosa abaixo de 1% | 0,8% na thread principal de p25 | Atingida na janela medida |
| Zero vazamentos e regressões funcionais | Sem divergências no replay, retenção a investigar | Não comprovada |

## Escopo e referências

Integração em `integration/eagle-performance-v2` a partir do remoto, sem merge ou push na main. Consulta inicial a `git ls-remote`, worktrees e arquivos rastreados, sem AGENTS.md nos quatro commits. A main local e o worktree original continham estados diferentes do remoto. A integração usa os objetos remotos, sem reaproveitar alterações locais.

| Referência | Commit auditado |
| --- | --- |
| Integração anterior | 99b1a7336099ca519b4438993074d1e17cecf0db |
| Startup | 2f4a23852ca628c0625e058be5e5f0c68a8a6801 |
| Motor | 60181c06e08ce5c3ba85f9531336a92a58c39e47 |
| Main e produção na consulta | b5b387e8be090e542033df3b1b155c0f66210da6 |

A integração anterior é ancestral direta das duas features. Avanço até startup, merge do motor em c7d4074 e incorporação dos dois commits do X vindos da main em ff4a78b. A base comum com a main era 07bef8a. A resolução em DashboardGrid preserva as ações injetadas no cabeçalho, o iframe isolado, o Suspense, os eventos via referência e o corpo memorizado. Removido do conflito o segundo import de LargeTransfers e mantido o cálculo de posição fora do corpo. O teste do X e o ajuste de camadas do gráfico coexistem.

A revisão partiu de chart-performance.md, dashboard-performance.md, eagle-performance-integration.md e chart-engine-performance.md. A inicialização está nos commits 239c93a e 2f4a238, em src/access/startup.ts, main.tsx, AccountGate, session, server/access e eagleTimings. Não havia relatório de startup separado nesses commits.

## Segurança e fluxo de dados

- O indício de sessão no armazenamento inicia downloads de código. O gate ainda autentica a sessão, confere o IAM, revalida o mesmo usuário e token e bloqueia o armazenamento ao perder acesso. Trocar de usuário força novo documento.
- O perfil no acesso inicial usa o RPC com a identidade do usuário aprovado, confere o ID e tem limite de 1.200 ms. Se indisponível, há uma segunda tentativa pelo fluxo normal no navegador. Aberturas com gráfico postergam imports opcionais, que continuam disponíveis por demanda.
- O proxy autoriza antes da consulta ao histórico. O relay por instância só reutiliza a cabeça completa, confere ativo, intervalo, sessão e quantidade, expira em até 90 s e antes do TTL da origem. Teto de 128 entradas, 12 MiB no total e 512 KiB por resposta. Não guarda conta, permissões, intervalos antigos ou vela provisória. Os lotes compartilham a verificação de acesso, mas ainda podem gerar várias consultas internas, até seis simultâneas por lote de 25.
- historyPilot limita o cache a 300 séries e 150 mil barras. sharedQuotes compartilha pedidos, confere revisões diárias e libera a requisição sem consumidores. A pré-carga pode consumir cota para ativos que o usuário não chega a abrir. Não houve aumento nos limites.
- As duas URLs de homologação foram conferidas com os domínios dos serviços da Railway. history-sqlite e eagle-metrics-preview estavam em sfo com uma réplica cada. A Vercel permanece em gru1. O tempo remote inclui transporte e trabalho até os cabeçalhos do serviço. Não isola a parcela física entre regiões nem comprova nova chamada à Alpaca.
- O teste temporário testGrid é carregado apenas em staging com medidor ativo, depois da autenticação e do perfil. Usa o reducer real, sem montar Persistence nem ler ou gravar o workspace pessoal. O painel único deixa espaço livre para testar todos os lados. O parâmetro list adiciona uma Watchlist, e joined ativa divisórias. Os layouts de 25 e 50 combinam gráficos, listas, calculadoras e gráficos de desempenho. O marcador ready conta legendas com fechamento, sem inferir a prontidão das demais caixas.

## Método

Chrome 159, Core i5-8265U, 15,85 GiB de RAM. Uma bateria de cada vez. Motor com janela e viewport 1920 × 1080, a 60 Hz. Grade local em Chrome headless, 1440 × 900 salvo indicação. A origem geográfica do cliente não foi aferida. A latência simulada não constitui medição no Brasil. Sábado, 26 de dezembro de 2026. Não se validou pregão de ações ao vivo.

1. Preview autenticado com dados de mercado. O marcador layout é o commit da interface, e chart é o primeiro commit com barras disponíveis. 2raf é um limite posterior à oportunidade de pintar. Nenhuma dessas medidas é um teste físico de input. A indicação local sinaliza o relay da Vercel. Remote pode incluir cache da Railway. Sem pedido novo pode haver reuso no navegador. Os valores de transferência são os observáveis pelo Resource Timing até o marco, com restrições de origem.
2. Reprodução local de OHLCV real guardado em SQLite, cópia privada e somente leitura para o ensaio. A fotografia tem 3.220 séries diárias SIP com último dia em 16/12/2026, além de séries intradiárias e cripto. Relógio, rede e respostas auxiliares controlados. As métricas auxiliares do simulador não validam fundamentos.
3. Carga sintética para repetição e comparação controlada de builds. O servidor local não consulta serviços externos. As medidas da grade excluem login e nuvem. allData é a última resposta API observada, não a confirmação individual de pintura de cada caixa. Tempos em ms, CPU da thread principal, memória JS após coleta quando explicitado. Percentis de cauda de séries curtas são descritivos. A telemetria não foi enviada a terceiros.


## Motor gráfico e grade

O ResizeObserver já desenhava antes da pintura, com cancelamento do RAF redundante. A largura é calculada pela diferença entre bordas arredondadas. A aplicação da vista acontece dentro do layout do gráfico. O caminho rápido do cursor e a camada de desenhos foram mantidos. A chave dos estudos é a identidade das entradas relevantes, com descarte dos estudos removidos. Isso depende de substituir as séries quando há revisões, em vez de mutá-las.

Na grade de 36 colunas, 1.920 px resultavam em passos próximos de 53 px. A V2 mantém o candidato inteiro para salvar, mas aplica ao desenho do arrasto as mesmas restrições de tamanho e vizinhança com deslocamentos fracionários. Ao soltar, o encaixe ainda pode deslocar a borda em até meia célula em espaço livre. As divisórias compartilhadas mantêm o algoritmo próprio. Não se alterou a resolução do canvas.

O protótipo contínuo sem adaptação gastava 37,55 ms de CPU por quadro pela esquerda a 4× e caiu para 25,74 FPS. Após dois intervalos consecutivos entre 25 e 250 ms no callback do gesto, a versão final usa a grade inteira até soltar. O próximo gesto volta a tentar a prévia contínua. Eventos esparsos podem ativar o retorno à grade mesmo quando a máquina é rápida. As alterações não atrasam eventos. Novos testes cobrem frações, inversão, persistência inteira, quadros lentos e cancelamento.

| Mesmo histórico gravado, 5,2 s de gesto | Antes da prévia contínua, ff4a78b | V2 adaptativa | Tempo de CPU por quadro antes → depois |
| --- | ---: | ---: | ---: |
| Direita, mudanças de tamanho | 66 | 240 | 2,28 → 4,09 ms |
| Esquerda, mudanças de tamanho | 76 | 219 | 3,17 → 7,35 ms |
| Pesado, mudanças de tamanho | 101 | 213 | 5,00 → 6,38 ms |
| Esquerda, 4× | 42,65 FPS | 57,79 FPS | 21,54 → 14,93 ms |
| Pesado, 4× | 31,00 FPS | 36,88 FPS | 30,21 → 25,15 ms |

Um gesto por configuração nessa rodada, com centenas de observações de quadro. A 1× houve 60 FPS nas três condições finais. A maior granularidade tem custo real de CPU. A 4× a variabilidade de uma rodada não autoriza extrapolar a diferença para outros dispositivos.

| Replay local de barras reais | Pan FPS | Zoom FPS | Crosshair FPS |
| --- | ---: | ---: | ---: |
| AAPL 1D, 2.755 barras | 59,99 | 58,43 | 60,00 |
| SPY 1D, 20 estudos | 60,00 | 60,00 | 60,00 |
| QQQ 1W | 60,01 | 59,22 | 60,02 |
| MSFT 5m | 59,21 | 60,00 | 60,00 |
| SPY 1m | 60,00 | 59,99 | 60,00 |
| BTC/USD 1D | 59,99 | 60,02 | 60,01 |

No cenário de AAPL o zoom teve P95 de 16,8 ms por quadro, máximo de 33,3 ms e 2,63% de quadros perdidos. No pan, P95 de 16,9 ms. Os cenários de replay foram medidos antes do ajuste adaptativo, que só executa durante o redimensionamento.

Em carga controlada, 40 seleções rápidas terminaram com a última em 16,3 ms, duas consultas canceladas e zero divergências detectadas. Com as setas pressionadas a seleção final continuou visível com um e quatro gráficos. Os 30 intervalos em cache tiveram mediana de 6,1 ms, P75 de 7,4 ms e P95 de 8,8 ms, sem novas consultas. Na primeira passagem, 1h custou 278,3 ms e 5m 152,3 ms. O teste de atualização da última vela é simulado.

Em seis idas e voltas pelo histórico, 4 pedidos na primeira e zero nas demais. O heap foi de 8,51 a 12,43 MiB, com 578 listeners após o primeiro ciclo e 5.890 barras em três séries ao final. Nas viagens com carga fria, 20 indicadores e 5m não houve saltos nem vazios captados. Em 5m com 20 indicadores e CPU 4×, o maior intervalo entre quadros foi 366,7 ms, P99 de 300 ms, 75 tarefas longas e 20,06 FPS. O pan com 4.412 barras ficou em 8,78 FPS, P95 de 333,27 ms em apenas 12 intervalos. O crosshair em 16 gráficos caiu de 60,01 para 17,8 FPS. As condições não são idênticas às séries históricas de outros relatórios.


Nos 20 ensaios finais de resize com barras gravadas (14 a 100%, 4 a 125%, 2 com CPU limitada), foram 6.355 quadros observados. Não houve diferença superior a 1 px entre a caixa e o canvas (máximo de 0,88 px), deslocamento posterior superior a 0,5 px com tamanho fixo ou oscilação horizontal medida da última vela no arrasto pela esquerda. A observação ocorre após o layout e antes da pintura, não inclui o compositor ou o monitor. O DPR 1,25 é emulação de densidade. Nesse perfil, a esquerda teve 57,24 FPS, P99 de 33,4 ms e máximo de 84,3 ms. Divisórias de 4 e 8 gráficos, canto inferior direito, bordas, vista salva, vista movida, 500 desenhos e escala de preço foram exercitados.

A janela de processamento de histórico vai do início de Response.json até o primeiro quadro em que a escala já contém mais barras. Inclui leitura, parsing, transformação e espera pelo quadro. Na viagem fria, 3.695 barras, três pedidos e duas chegadas observáveis, com máximo de 33 ms. Em 5m foram 11.639 barras e três pedidos, máximo de 422,9 ms. Com 20 estudos no ensaio comum foram 4.260 barras, seis pedidos, três chegadas observadas e mediana de 173,5 ms. Em 5m com 20 estudos a 4× foram 36.900 barras, 14 pedidos, seis chegadas, mediana de 868,7 ms e máximo de 1.074,2 ms. Essa espera pode abranger vários quadros, daí a diferença em relação à maior pausa individual de 366,7 ms. Os testes de viagem usam séries controladas. O teste de atualização simulada da última vela mediu 5,31 ms de CPU por atualização com cinco indicadores e 9,64 ms com vinte, em 30 atualizações por cenário.

## Estabilidade

- Em 500 trocas por Watchlist, 100 símbolos diários gravados e dois gráficos com dez estudos cada, não houve divergência detectada entre ativo e fechamento. O limite do medidor é a precisão de duas casas exibida no ensaio. A primeira amostragem parou no símbolo AAT, ausente do catálogo. A correção cruza o arquivo com HISTORY_CATALOG e exige 250 barras e 100 ativos. As verificações de preço e os limites de tempo foram mantidos.
- A mediana do clique até os dois gráficos corretos nas cinco séries de 100 foi de 30,6 / 20,3 / 26,9 / 22,5 / 33,4 ms. P95 de 48,8 / 27,8 / 36,5 / 31,1 / 50,3 ms, com máximo de 147 ms. O heap foi de 8,13 para 15,56 MiB no primeiro ciclo e 16,45 MiB no último. 1.899 nós e 632 listeners do primeiro ciclo até o último. Cache final de 101 séries e 45.371 barras.
- No ensaio controlado de 100 alternâncias e 500 seleções, incluindo falha temporária, o heap passou de 7,7 para 21,8 MB após 20 alternâncias e 23,4 MB após 100. Os nós se mantiveram em 2.496 e os listeners em 568 após o aquecimento. CPU em repouso nos cinco intervalos de três segundos de 0 a 0,1%. Medianas de troca por bloco entre 128,9 e 154,9 ms.
- Ausência de crescimento contínuo de nós ou listeners nesses percursos não prova ausência de vazamento. Não houve censo independente de todos os timers, workers e observers. A camada opcional de desenhos custa aproximadamente largura × altura × DPR² × 4 bytes por gráfico, além das demais camadas e cópias do driver.

## Watchlist

Carga local controlada. Para cada tamanho, 20 seleções, 5 ordenações distintas, 6 entradas de busca e uma sequência de scroll por eixo. A busca mede o campo atualizado, sem garantir que todas as respostas externas já voltaram. Heap da página antes das interações. Em listas curtas ou tabelas que cabem na tela, o comando horizontal pode não produzir deslocamento.

| Ativos | Seleção P50 / P95 | Ordem P50 | Busca P50 | Quadro vertical P95 | Linhas montadas no fim | Heap MB |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 50 | 33,3 / 33,4 | 52,3 | 16,7 | 16,9 | 50 | 7,8 |
| 100 | 33,3 / 33,4 | 37,6 | 15,9 | 17,2 | 28 | 8,9 |
| 500 | 33,3 / 33,4 | 47,3 | 21,2 | 33,4 | 45 | 9,2 |
| 1.000 | 33,2 / 33,5 | 55,4 | 37,1 | 17,1 | 45 | 10,4 |
| 2.000 | 33,3 / 33,5 | 43,1 | 31,6 | 33,3 | 45 | 13,9 |
| 5.000 | 33,3 / 33,4 | 44,7 | 31,9 | 33,3 | 45 | 11,4 |

O teste original de colunas personalizadas procurava PRICE, ATR etc. em cabeçalhos chamados C0, C4 etc. e acabava clicando duas vezes no mesmo campo, alternando a direção. O teste agora escolhe cinco fórmulas equivalentes e continua a exigir aria-sort ascendente. O primeiro timeout foi mantido nos registros locais.

Na verificação de limites da grade com 25 painéis houve 55 renderizações ao mover, 169 ao redimensionar, 18 ao abrir menu, uma gravação ao selecionar e 20 pedidos de abertura, incluindo uma repetição. As seis verificações passaram.


## Dashboard e comparação controlada

Cinco rodadas de cada build, com ordem rotativa, atraso de 120 ms e o mesmo servidor, usuário local, 100 ativos, 25 painéis e 4 gráficos vinculados. Cada rodada limpa o cache HTTP do navegador de teste, abre a página, fecha a aba e abre outra sem limpar novamente. Não se preserva o heap do documento anterior. A fase quente pode ser mais lenta por concorrência e execução dos módulos. Os tempos de painéis e de cotações usam a primeira detecção no DOM seguida por RAF e MessageChannel. Podem anteceder o FCP medido pelo Chrome. A coluna de velas exige os quatro fechamentos e não apenas o primeiro. A rodada rotativa antecede o experimento exclusivo de listas largas. A lista padrão do teste tem onze colunas.

| Métrica | Main | Integração anterior | V2 | Diferença V2 × main |
| --- | ---: | ---: | ---: | ---: |
| FCP frio | 1.536 | 1.148 | 1.112 | −28% |
| Painéis frio P50 / P75 / máximo | 1.145 / 1.165 / 1.449 | 903 / 1.178 / 1.288 | 804 / 1.169 / 1.322 | −30% na mediana |
| Cotação fria | 1.726 | 1.624 | 1.550 | −10% |
| Velas frio P50 / P75 / máximo | 1.726 / 1.747 / 2.006 | 1.575 / 1.661 / 1.683 | 1.550 / 1.610 / 1.771 | −10% |
| Última API fria P50 / P75 / máximo | 5.799 / 5.821 / 5.910 | 2.202 / 2.322 / 2.383 | 2.213 / 2.246 / 2.375 | −62% |
| JS frio / CPU total | 2.618 / 5.671 | 828 / 1.998 | 749 / 2.013 | −71% / −65% |
| Pedidos totais / API | 127 / 114 | 43 / 19 | 43 / 19 | −66% / −83% |
| KiB frios / da API | 3.284 / 1.805 | 3.069 / 1.593 | 3.072 / 1.593 | −6% / −12% |
| FCP quente | 1.456 | 1.116 | 1.136 | −22% |
| Painéis quente P50 / P75 / máximo | 1.508 / 1.576 / 1.700 | 1.134 / 1.214 / 1.314 | 1.147 / 1.225 / 1.423 | −24% |
| Velas quentes | 1.925 | 1.580 | 1.484 | −23% |
| Última API quente | 6.621 | 2.205 | 2.186 | −67% |
| KiB quentes | 1.830 | 1.598 | 1.598 | −13% |

Sem erros de página nas medianas. O ganho de requisições já existia na integração anterior. A diferença de 11 ms na última resposta fria a favor da anterior e a de 13 ms nos painéis quentes são pequenas diante da variação. ScriptDuration inclui execução JS. O ensaio não separa compilação, parsing e execução por arquivo.

### Comparação visual com a main

Chrome, mesma massa, fontes carregadas, sem cursor de texto, animações ou transições. Limiar de diferença de 24 na soma absoluta dos canais RGB. A lista com 500 ativos e p8 em 1024 × 768 tiveram zero pixels acima do limiar. Nas outras quatro imagens as diferenças ficaram no primeiro gráfico. Em p8 foram 3.952 pixels, p25 2.104, catálogo p50 1.559 e p16 em 1920 × 1080 6.934. Em p8 a inspeção mostrou alinhamento vertical de cerca de 1 px, coerente com o arredondamento das bordas. Em p25 a V2 exibiu rótulos de preço e data ausentes na captura da main. As capturas não são idênticas e não comprovam paridade de todos os modos de desenho. O teste também confirmou foco, acesso à última linha, reordenação sem perda e persistência por toque.

Em 40 ciclos de painéis, primeira abertura de cada tipo em 68,1 ms, reaberturas em 31,1 ms (P95 66,2), menu em 31,2 ms (P95 56,9, máximo 159,9) e fechamento em 33,9 ms (P95 103,7). Com falha de todos os feeds os 25 painéis apareceram em 1.198 ms, a seleção levou 35,9 ms e houve 21 pedidos, nenhum novo nos oito segundos seguintes e zero exceções.


O ensaio em três janelas confirmou sincronização sem erros, com 0,6% de atividade em repouso e 87,7 ms de CPU por seleção em outra janela. Em p25 parado foram 0,8% de atividade da thread principal e 0,1% de scripts em seis segundos, sem layouts ou pedidos. Não é CPU do processo inteiro.

| Retorno, 5 vezes | Primeira visita | Retorno P50 / P75 / máximo | Fechamentos P50 | Maior tarefa P50 | API por ida e volta |
| --- | ---: | ---: | ---: | ---: | ---: |
| 8 | 186 | 204 / 233 / 299 | 234 | 111 | 4 |
| 25 mistos | 416 | 404 / 434 / 494 | 445 | 206 | 9 |
| 50 mistos | 654 | 455 / 457 / 530 | 547 | 251 | 17 |

| Gestos locais | FPS | 1% low | Quadros P50 / P75 / P95 / P99 | Acima de 25 ms | Tarefas longas |
| --- | ---: | ---: | ---: | ---: | ---: |
| Mover 25 | 55,8 | 9,5 | 16,7 / 16,7 / 17,1 / 83,4 | 1,8% | 1 |
| Resize 25 | 59,3 | 30,2 | 16,7 / 16,8 / 17,2 / 32,6 | 1,3% | 0 |
| Mover 50 | 48,4 | 4,5 | 16,7 / 16,7 / 33,3 / 216,6 | 6,1% | 4 |
| Resize 50 | 56,5 | 12,9 | 16,7 / 16,9 / 17,3 / 66,6 | 2,2% | 1 |
| Pan com carga em 25 | 57,2 | — | 16,7 / 16,7 / 17,1 / 33,4 | 4,3% | 0 |
| Pan com carga em 50 | 52,4 | — | 16,7 / 16,7 / 33,4 / 83,2 | 6,2% | 5 |

Dois movimentos e dois redimensionamentos por tamanho. Nesta tabela, 1% low é o inverso da duração média do 1% de quadros mais lentos. O percentual de intervalos longos é uma aproximação de perda de fluidez. O pan começou após o primeiro gráfico enquanto ainda se observavam pedidos. O cenário local mix50 pode exigir rolagem da grade, sem 50 gráficos visíveis.

Em 12 escolhas próximas com 4 gráficos vinculados e lista de 5 mil, a mediana até os quatro fechamentos foi 34,8 ms (P75 45,9), ante 65,9 ms em seis saltos. Em 50 painéis com oito gráficos e 100 ativos, foram 134,2 ms e 124,9 ms. Após 60 eventos de seta para baixo, a confirmação final levou 145 e 239,6 ms respectivamente. A primeira lista manteve a linha visível. O primeiro ensaio de 50 painéis falhou nesse critério, embora o símbolo final tenha chegado aos oito gráficos.


### Tamanhos e CPU limitada

Uma abertura por combinação, exploratória, sem inferência de percentis. Grade em 1440 × 900 com 120 ms de atraso local, exceto nas três últimas linhas com emulação de 180 ms, 12 Mbit/s de download e 20 ms de atraso local. Cada par é frio / quente. p1 só contém uma Watchlist, p4 a p16 têm um gráfico. O cabeçalho de dados pode aparecer depois que a API terminou. O cenário de tablet altera as dimensões e a densidade, sem reproduzir hardware móvel.

| Cenário | Painéis | Velas | Última API | Pedidos API |
| --- | ---: | ---: | ---: | ---: |
| 1 | 597 / 553 | — | 647 / 606 | 2 |
| 4 | 1.000 / 577 | 1.215 / 884 | 1.330 / 972 | 10 |
| 8 | 814 / 597 | 1.224 / 772 | 2.065 / 1.547 | 13 |
| 16 | 643 / 712 | 933 / 1.194 | 1.710 / 1.975 | 18 |
| 50 mistos | 1.688 / 1.240 | 2.936 / 1.704 | 4.028 / 2.477 | 27 |
| 8 em 1024 × 768, DPR 1,25 | 1.699 / 1.161 | 2.023 / 1.497 | 3.330 / 2.404 | 13 |
| 4 em CPU 4× | 3.702 / 4.612 | 5.470 / 5.934 | 5.318 / 6.104 | 10 |
| 4 em CPU 6× | 6.447 / 4.593 | 7.898 / 6.280 | 8.073 / 6.269 | 10 |

No tablet, mover e redimensionar ficaram em 58 e 56 FPS, com 1% low de 20 e 15 FPS. As medições de velocidade limitada não representam aparelhos físicos diferentes. A atividade de outros processos do sistema, a variação de frequência e a ordem de aquecimento podem influenciar os resultados.


### Watchlists largas

Uma primeira passagem em 500 ativos deu para 10 / 25 / 50 / 100 colunas seleção de 33 / 33 / 46 / 33 ms e ordenação de 36 / 59 / 177 / 222 ms. Com 100 colunas a ordenação tinha levado 132 ms antes da intervenção. Para investigar a dispersão, outras três rodadas alternadas por versão mediram os dois tamanhos maiores, agora começando em 50. São 20 seleções, cinco ordenações, 59 intervalos verticais e 39 horizontais por tamanho e rodada. A tabela traz a mediana das estatísticas das três rodadas.

| Colunas e build | Seleção P50 / P95 | Ordem | Busca | Vertical P50 / P95 | Horizontal P50 / P95 | Heap MB |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 50 em 849d6d6 | 33,2 / 35,2 | 87,6 | 33,7 | 33,4 / 50,1 | 16,7 / 17,2 | 11,3 |
| 50 V2 | 33,2 / 37,2 | 92,3 | 34,4 | 33,3 / 50,0 | 16,7 / 17,2 | 9,9 |
| 100 em 849d6d6 | 33,1 / 34,8 | 132,5 | 39,2 | 66,6 / 133,3 | 16,7 / 17,2 | 17,2 |
| 100 V2 | 33,2 / 41,8 | 126,9 | 38,9 | 50,0 / 83,9 | 16,7 / 33,4 | 15,5 |

A V2 reaproveita o trecho final de pelo menos 12 células sem interação por linha enquanto colunas, ativo, modo histórico e objeto de dados forem iguais. Não pula a atualização de um novo objeto de mercado. O teste com 20 fórmulas verifica novo preço e troca para histórico. O ganho vertical com 100 colunas foi de 25% na mediana e 37% no P95. Mantida a alteração por esse ganho, registrando o P95 horizontal pior, a dispersão da ordenação e um P95 vertical de 233,4 ms em uma das rodadas de 50. Ainda há 7.885 elementos na página com 100 colunas. As colunas não são virtualizadas. A repetição da verificação de limites registrou 46 renderizações ao mover e 442 ao redimensionar, com as mesmas seis verificações aprovadas.


### Diagnóstico das repetições

- Com a mesma grade de 50 painéis, tanto 99b1a73 quanto a V2 reservaram 14,875 px de altura à tabela para uma linha de 22 px, mesmo antes de considerar o cabeçalho fixo. A linha terminou 31,125 px abaixo do limite nos dois builds. É uma limitação preexistente de dimensões mínimas. A seleção chegou a AIZ. Na repetição o tempo até os oito gráficos após a última tecla foi de 121 ms na anterior e 324 ms na V2. A mediana do intervalo entre quadros foi 33,4 contra 66,7 ms e o P95, 299,7 contra 83,7 ms. Não é uma vitória consistente.
- Após 40 ciclos de painéis o heap foi de 7,8 a 17,4 MiB, 2.489 a 2.871 nós e 467 a 639 listeners. Repetindo em nova janela com 80 ciclos, a partir da mesma base, o resultado foi 17,8 MiB, 2.871 nós e 643 listeners, sem queda após três coletas em três segundos. Há retenção após a primeira carga dos módulos e das caixas. O crescimento não foi proporcional ao número de aberturas, mas os quatro listeners adicionais merecem um perfil de retenção.
- Outra sequência sintética de 500 ativos alternados em dois gráficos terminou sem divergências, com 101 séries, 75.750 barras e 20,12 MiB. Em 100 mudanças de intervalo foram zero divergências, 565 listeners antes e depois e heap de 6,86 a 11,85 MiB. Com 500 desenhos em Chrome headless, crosshair e pan a 60 FPS, trabalho mediano de 1,4 e 4,9 ms, zoom a 48,48 FPS com 19,23% de perda estimada. Não se confirmou a referência histórica de 60 FPS no zoom extremo. Em escala de preço, movimento livre e escala temporal no cenário básico com janela, 59,99 / 59,97 / 60,04 FPS.


## Preview em Chrome com sessão autenticada

Código da aplicação em c9342bc. Para isolar a conta, o navegador manteve a mesma origem de Preview entre os builds. O endereço próprio da V2 exibia login do Eagle sem sessão prévia. Foi usado o alias temporário autorizado, sem copiar tokens. Referência e V2 abriram o mesmo layout de cinco painéis com gráfico de 1h, SMA 50, EMA 21 e volume. Os valores OHLCV do gráfico coincidiram. O mapa indicava barras diárias completas para 9/9 e a última sessão indicada pelos movers era 24/12. Nenhum dado pessoal da conta é necessário para repetir o método.

Um bloco de cinco pares por versão. Dentro do bloco alternaram-se Ctrl+Shift+R e Ctrl+R. Cada linha traz P50 / P75 / máximo em ms, por posto mais próximo. A primeira navegação foi separada como aquecimento (anterior 3.102 / 4.442 e V2 1.399 / 2.620 para layout / gráfico). Uma interrupção do controle nativo exigiu retomar em passos individuais. Uma recarga forçada anterior à série formal deu 1.950 / 3.799. A recarga forçada ignora o cache HTTP do cliente, sem zerar a sessão ou o cache do serviço. As versões foram medidas em blocos sucessivos para limitar mudanças do alias, com 7/10 amostras locais na anterior e 8/10 na V2. A diferença de rede e de cache limita a atribuição causal.

| Recarga | Layout anterior | Layout V2 | OHLC anterior | OHLC V2 | Variação das medianas |
| --- | ---: | ---: | ---: | ---: | ---: |
| Forçada | 1.187 / 1.585 / 1.986 | 1.035 / 1.045 / 1.175 | 2.029 / 2.615 / 3.076 | 1.886 / 1.890 / 2.463 | −12,8% / −7,0% |
| Normal | 1.133 / 1.211 / 1.255 | 1.034 / 1.071 / 1.129 | 1.996 / 2.320 / 2.481 | 1.886 / 1.889 / 2.345 | −8,7% / −5,5% |

Como teste de sensibilidade, agrupando apenas as recargas em que o medidor identificou relay nas séries do ticker, o layout caiu de 1.132 para 1.029 ms e o OHLC de 1.925 para 1.884,5 ms. São sete contra oito observações, juntando os dois tipos de recarga e usando a média dos dois termos centrais quando o tamanho é par. O ganho no gráfico se estreita para cerca de 2%. Não há evidência suficiente para prometer o mesmo ganho em toda abertura.

| Rodada | Anterior forçada | Anterior normal | V2 forçada | V2 normal |
| --- | ---: | ---: | ---: | ---: |
| 1 | 1.986 / 3.076 R | 1.211 / 2.481 R | 1.175 / 2.463 R | 1.034 / 1.886 L |
| 2 | 1.115 / 1.869 L | 1.255 / 2.320 L | 1.035 / 1.883 L | 982 / 1.852 L |
| 3 | 1.187 / 2.029 L | 1.124 / 1.996 L | 1.022 / 1.886 L | 974 / 1.753 L |
| 4 | 1.585 / 2.615 R | 1.070 / 1.868 L | 1.024 / 1.820 L | 1.071 / 1.889 L |
| 5 | 1.132 / 1.925 L | 1.133 / 1.910 L | 1.045 / 1.890 L | 1.129 / 2.345 R |

Cada célula informa layout / OHLC em ms. R indica caminho remoto e L indica relay na Vercel. Nenhum deles equivale a uma consulta garantida ao provedor primário.

| Cadeia da V2, mediana | Forçada | Normal |
| --- | ---: | ---: |
| FCP | 412 | 324 |
| Início do módulo / duração | 538 / 66 | 395 / 57 |
| Início da chamada de acesso / duração | 634 / 374 | 590 / 400 |
| Verificação no servidor / perfil | 33 / 47 | 25 / 58 |
| Layout mais dois RAF | 1.095 | 1.091 |
| Início da primeira série / duração | 1.050 / 342 | 1.048 / 311 |
| Gráfico mais dois RAF | 1.900 | 1.893 |
| Recursos concluídos / KiB / KiB JS | 36 / 2.079 / 485 | 36 / 79 / 6 |

As medianas por etapa não devem ser somadas. As chamadas se sobrepõem, e a primeira série a terminar pode ser diferente da última necessária à vista. A inicialização da sessão Supabase no navegador não foi isolada do custo de módulos antes do acesso. Não houve segunda requisição do perfil pelo navegador nessas dez recargas. Somente uma das dez recargas registrou tarefa longa até o gráfico, de 58 ms. As observações estendidas no aquecimento e na última recarga registraram respectivamente 16 e 17 respostas de API, 315 KiB em ambos, última resposta a 3.397 e 2.912 ms. É uma janela de três segundos após o gráfico. Não mede quando cada caixa completou a pintura.

As duas primeiras séries remotas nas recargas da V2 levaram 735 e 728 ms. O tempo no servidor entre envio e cabeçalhos da Railway foi 453 e 430 ms. A leitura levou 14 e 3 ms, validação de claims 5 e 3 ms e IAM 6 e 4 ms. Quando a primeira série veio do relay, foram 263 a 354 ms no navegador. Não foram medidos isoladamente o RTT entre datacenters, a desserialização, o tempo do provedor nem chamadas faturáveis. Duas entradas do mesmo ticker aparecem em parte das recargas. O medidor agrupa intervalos por ticker e não prova duplicação da mesma consulta. O gráfico horário pode requerer mais de uma resolução.


### Dados reais em grade temporária

Um carregamento por tamanho com sessão já estabelecida, alternando séries de serviço ou relay conforme disponibilidade. A grade tem as mesmas configurações iniciais de AAPL diário. As linhas não devem ser ordenadas como curva de escalabilidade. Não têm o mesmo conjunto de caixas do simulador local.

| Painéis | Gráficos | Layout | Primeiro OHLC | Todos os fechamentos | Histórico | Tarefas longas / duração total |
| --- | ---: | ---: | ---: | ---: | --- | ---: |
| 1 + lista | 1 | 1.305 | 2.240 | 2.244 | remoto | 0 |
| 4 unidos | 4 | 1.490 | 2.207 | 2.213 | remoto | 0 |
| 8 | 8 | 1.211 | 2.124 | 2.130 | remoto | 0 |
| 16 | 16 | 1.243 | 1.782 | 1.799 | relay | 1 / 99 |
| 25 mistos | 4 | 1.302 | 1.840 | 1.858 | relay | 2 / 227 |
| 50 mistos | 8 | 1.366 | 2.158 | 2.168 | relay | 3 / 496 |

A mudança de AAPL para NVDA em 16 gráficos consumiu 716 ms de histórico remoto, 760 ms até o primeiro gráfico e 800 ms até dois RAF. As 16 legendas indicaram o mesmo fechamento de NVDA que o gráfico individual.

Na Watchlist com nove símbolos e gráfico diário, seis cliques em NVDA, MSFT, TSLA, AMD, SPY e QQQ custaram respectivamente 4 / 6 / 3 / 3 / 3 / 2 ms até o commit do gráfico. Sem novo histórico concluído no intervalo. O segundo RAF chegou entre 23 e 24 ms. O primeiro quadro com linha selecionada nas cinco leituras disponíveis foi de 7 / 10 / 8 / 8 / 7 ms, mediana 8 ms. A pesquisa nativa por TSLA em 5m levou 4 ms após confirmar o resultado, 24 ms até dois RAF. Isso exclui o tempo para digitar, buscar e pré-carregar.


Em QQQ as primeiras visitas a 1m / 5m / 1h levaram 1.132 / 1.483 / 1.333 ms. As chamadas remotas observadas duraram 1.123 / 1.476 / 788 ms. Para 15m / 1W / 1D / 1m novamente / 5m novamente, foram 4 / 4 / 3 / 3 / 4 ms sem novo histórico concluído e 22 a 24 ms até dois RAF. O fechamento intradiário coincidiu nos quatro intervalos, e o diário coincidiu com o semanal, com diferença de 0,07 entre os dois grupos. Não se atribuiu essa diferença a leilão ou ajuste sem consultar a origem. As revisitas de 1m e 5m mantiveram OHLCV. Ao alternar para BTCUSD de 5m, a legenda mostrou o novo ticker sem preço antigo antes das novas barras. O OHLC chegou em 1.287 ms, com 1.279 ms de histórico e volume zero. O formato BTC/USD na rede pode impedir a atribuição do relay pelo medidor baseado em igualdade de ticker. Não se confirmou fluxo contínuo de negócios ou volume. Os preços são observações do serviço, sem conciliação independente em outra fonte.

A automação nativa fez arrastos pela direita, esquerda, canto e divisória, mantendo velas, médias e volume visíveis. A maioria dos gestos nativos atingiu apenas uma leitura. O canto registrou uma divergência em duas leituras com a sonda original instalada antes de o motor ser carregado. Isso motivou a contraprova no build fc672a8. O teste sweep percorre as oito alças com inversão, emite eventos programados a cada RAF nos handlers reais e usa os dados autenticados do gráfico. Compara o observador inicial com outro criado ao iniciar o gesto, após o motor. A medida compara as bordas direita e inferior do canvas à sua caixa com tolerância de 1 px.


Cinco passagens completas, incluindo reaberturas. Foram 92 observações e 87 mudanças por alça em cada uma. Em 3.680 observações, 3.480 mudanças e 3.385 leituras divergentes antes do ajuste, restaram **zero divergências após o motor**. O fechamento permaneceu o mesmo. O valor inicial explica o alerta isolado sem atribuí-lo a um quadro efetivamente exibido. O ensaio no Preview não mede diretamente as coordenadas internas das velas. A validação do segundo salto e do tremor de 1 px depende do ensaio local com histórico gravado.

### Referência de startup isolada

O build 2f4a238 também foi medido no mesmo endereço autenticado, com o mesmo OHLCV, depois das medições da V2. Cinco pares, aquecimento separado de 1.034 / 2.289 ms. As dez recargas foram atendidas pelo relay. Na terceira forçada faltou Server-Timing de acesso, mas a amostra de layout e preço foi mantida.

| Startup isolada | Layout P50 / P75 / máximo | OHLC P50 / P75 / máximo | Início do módulo P50 | Primeira série P50 |
| --- | ---: | ---: | ---: | ---: |
| Forçada | 980 / 1.045 / 1.136 | 1.747 / 1.835 / 1.960 | 509 | 995 |
| Normal | 935 / 1.031 / 1.077 | 1.710 / 1.838 / 1.847 | 385 | 949 |

A V2 foi mais rápida que a integração anterior, mas ficou 99 ms atrás da startup isolada no layout normal e 176 ms no OHLC normal. Até os tempos de acesso diferiram entre os blocos. O ganho de startup foi preservado parcialmente nas medições. Não é possível atribuir a diferença ao motor sem alternar sob condições de servidor mais controladas.

### Repetição da versão final da interface

Após a alteração da Watchlist, cinco pares adicionais em mix25, 120 ms, fora da rotação, deram 769 / 1.062 ms para painéis, 1.092 / 1.044 ms para FCP, 1.566 / 1.386 ms para a primeira cotação, 1.522 / 1.367 ms para os quatro gráficos e 2.128 / 2.122 ms para a última API. ScriptDuration de 729 / 828 ms e CPU de 1.890 / 1.893 ms. Mantiveram-se 19 pedidos de API. O ajuste posterior em fc672a8 modifica exclusivamente o diagnóstico de arrasto da grade de Preview.

### Estabilidade funcional complementar

Em um perfil descartável do Chrome com a grade local p4, o gráfico passou a flutuar e voltou ao mesmo espaço de 702 × 372. Os comandos Size → Large e Normal funcionaram. O menu desse painel não oferece um comando próprio de maximizar. Não se mediu maximização de uma janela do sistema. Com a rede do navegador de teste desligada, navigator.onLine mudou e um fetch sem cache falhou. A seleção de outra linha continuou disponível. Ao reativar a rede e escolher outro símbolo, gráfico e legenda voltaram a corresponder, sem exceções. Isto confirma a recuperação com nova seleção, não a reconexão automática a todas as fontes sem ação.


## Como reproduzir

Usar Node 24, Chrome instalado, worktree isolado e os commits auditados disponíveis no repositório. Os comandos abaixo são independentes da sessão pessoal. A suíte e o build ficam fora da janela de medições. O build normal exige a configuração de homologação completa, inclusive acesso ao banco. O build de ensaio usa uma entrada local distinta, servida apenas pelo simulador.

```powershell
npm ci
npm test
node ./node_modules/typescript/bin/tsc --noEmit
npm run registry:check
npm run build
```

Para comparar interfaces, utilizar o mesmo driver para todos os builds. A pasta de saída é ignorada pelo Git. Usar nomes de campanha inéditos depois de alterar código.

```powershell
node scripts/bench/build.mjs b5b387e 99b1a73 849d6d6
node scripts/bench/build.mjs
node scripts/bench/rounds.mjs abertura 5 bench-b5b387e,bench-99b1a73,bench -- --runs 1 --groups opening --layouts mix25 --delay 120 --limit 45
node scripts/bench/rounds.mjs colunas 3 bench-849d6d6,bench -- --groups watch --sizes col50,col100 --runs 5 --limit 60
npm run bench:verify -- --base artifacts/bench-b5b387e
```

Preparar uma cópia consistente e privada da tabela bars do serviço de histórico, com OHLCV, símbolo, sessão e ajuste compatíveis com scripts/chart-bench/real.mjs. Para a rotina abaixo, usar o caminho local indicado em $snapshot. Não incluir o arquivo no repositório. Recompilar os dois builds de gráfico antes de usar a opção de reutilização da campanha.

```powershell
$snapshot = 'artifacts/bars.sqlite'
node scripts/chart-bench/build.mjs
node scripts/chart-bench/build.mjs ff4a78b
node scripts/bench/v2.mjs grafico $snapshot recorded actions travel realSoak timeStress
node scripts/bench/v2.mjs resize $snapshot slowBase adaptive normal edges scale
node scripts/bench/v2.mjs painel $snapshot check links controls revisit grid tablet limited sizes
node scripts/bench/v2.mjs listas $snapshot watch columns soak details previousLinks
node scripts/bench/v2.mjs stress $snapshot slow
```

O cenário slowBase usa o código anterior à prévia fracionária. Para comparar a 1×, executar também o comando abaixo.

```powershell
node scripts/chart-bench/run.mjs --no-build --ref=ff4a78b --data=artifacts/bars.sqlite --only=resize-east,resize-west,resize-heavy --out=artifacts/antes.json
```

Cada campanha v2 executa um cenário por vez e grava JSON, log, progresso e resultado em artifacts. O progresso indica concluídos / total. Os limites são de 160 s no motor, 170 s no dashboard e 105 s sem novas mensagens. Na falha, investigar o último log. Repetir a campanha original retoma somente os pendentes e sinaliza os que falharam. Para testar uma correção, escolher outro nome e listar apenas os cenários afetados. O comparador rounds mantém os resultados individuais, separa falhas e interrompe repetições idênticas.

### Preview

Com acesso de staging, usar o [Preview da V2](https://eagle-git-integration-eagle-performance-v2-mthzanattas-projects.vercel.app/). A proteção da Vercel e a sessão do Eagle são independentes. Nada é desbloqueado pelos parâmetros.

- Acrescentar `?eaglePerf=on&detail` ao endereço, manter a janela em primeiro plano e anotar os marcos, aguardando três segundos após o gráfico para a amostra adicional de API. Alternar recargas e separar aquecimento. `&startup=control` permite desativar a antecipação no mesmo build para um controle complementar.
- Usar `?eaglePerf=on&testGrid=1&list` para a lista descartável. Testar a linha, pesquisa do gráfico e intervalos. Para as demais grades, trocar 1 por 4, 8, 16, 25 ou 50. Remover list e acrescentar joined para divisórias.
- Em `?eaglePerf=on&testGrid=1&sweep` esperar o fim de sw, sem mover o mouse sobre a grade. Cada direção mostra quadros / mudanças / diferenças após o motor / diferenças iniciais. Uma interrupção ao ocultar a página invalida essa passagem.
- Para o controle de rede fora da nuvem, abrir p4 com o servidor de scripts/bench/verify.mjs em perfil descartável. Alternar o modo offline somente nessa página, testar a seleção, restaurar a rede e confirmar o símbolo em outra linha. No menu do gráfico testar Pop up → Float on dashboard → Return to dashboard e Size → Large → Normal.

### Riscos e próximos passos

1. **Alto impacto, esforço baixo a médio.** Conferir uma sessão aberta com tráfego do Brasil, inspecionar volume e horários das barras, revalidar a transição da sessão anterior para a vela em andamento. Rastrear separadamente o tempo do provedor, da Railway e da Vercel antes de qualquer proposta de infraestrutura.
2. **Alto impacto, esforço médio.** Reduzir o trabalho síncrono ao remontar a grade e propagar seleções entre muitos painéis. Repetir com 25 e 50 painéis, incluindo pressão de teclado, tamanho mínimo útil da lista e perfis de retenção após fechar caixas.
3. **Alto impacto em máquinas limitadas, esforço maior.** Medir o custo dos estudos por bloco e da pintura com zoom extremo, preservar equivalência dos indicadores ao dividir trabalho em lotes e rever o número de elementos montados em tabelas muito largas. Não reduzir resolução nem omitir velas, estudos ou desenhos.

O teste não cobre todas as métricas financeiras, o fluxo ao vivo de ações, todos os monitores físicos ou a matriz de contas de produção. A main foi comparada via build local equivalente. O perfil e a rede do ambiente real de produção não entram nas tabelas do Preview. A sessão de teste não foi exportada. Apenas a branch V2 recebeu push.


## Verificação técnica e operação

- A primeira execução passou em 1.311 testes. A execução final em fc672a8 passou em **1.314 de 1.314**, 92 suítes, zero falhas, cancelados ou ignorados, em 490,9 s. Inclui os novos testes de gestos e invalidação das fórmulas. As duas rodadas emitiram cinco avisos React de act (três em ChartPanel, um em NoteEditor e um em PineOverlay) e o aviso experimental do SQLite do Node. Não foram suprimidos.
- TypeScript sem emissão e registry:check passaram, com 1.004 campos de inventário. Não há script de lint. O build local parou na validação obrigatória da configuração de acesso sem as credenciais do banco. Não foram introduzidas chaves fictícias nem uma exceção para compilar.
- O primeiro push de criação da branch não tinha os escopos exigidos. Após a configuração, os builds de Preview c98cb5f, c9342bc e fc672a8 ficaram READY em gru1. O projeto executa a verificação de ambiente, TypeScript e Vite pelo comando real da Vercel. O último desses builds, com todas as mudanças executáveis, levou 19,2 s na fase de build. O commit do relatório altera somente este Markdown.
- A configuração pública da V2 ficou restrita à nova branch. O escopo das quatro variáveis sensíveis de Preview retornou a codex/eagle-monitor após cada operação. A comparação por identidade, alvo e escopo das entradas anteriores não mostrou mudanças. Os valores protegidos não foram lidos. O alias temporário voltou à integração anterior após os ensaios. Novos builds desta branch ainda precisam da configuração protegida de homologação no momento da compilação.
- As referências remotas iniciais permaneceram ancestrais da V2. Nenhuma migração de serviços ou operação de produção. A cópia temporária do SQLite foi removida após a comparação do arquivo principal com o original. A origem foi preservada.
