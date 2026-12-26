# EAGLE · Histórico na abertura do gráfico
## Resultado por consulta

Em AAPL, 1h regular, SMA 50 e EMA 21, a primeira resposta foi dimensionada pela visão salva com o aquecimento de 49 barras. Para a base de 30m, o cálculo existente usa cinco vezes a soma de visíveis, aquecimento e uma barra de margem técnica. O caminho sem dimensão conhecida continua com 640. Uma visão que exige mais de 5.000 preserva o algoritmo por blocos. O limite do relay continua em 512 KiB por resposta, 12 MiB no total e no máximo 90 segundos dentro do TTL. O tamanho integra a chave. O relay continua atrás da verificação de acesso.

À esquerda de cada par está a V2 e130d7e, à direita a alteração ceaaa22. Cada linha é uma abertura de ChartPanel em Chrome local, AAPL, painel de 720 px, margem direita zero. Em 22/12/2026 às 12h e 21h30 de Nova York no simulador, 80 ms adicionais por resposta no cliente. As séries, rotas, proxy e SQLite são reais, com dados sintéticos. Quadro completo significa preço desenhado com OHLCV estabilizado em toda a janela visível e no aquecimento. A coluna de igualdade confere a série final inteira barra a barra. Os tempos excluem autenticação e montagem do dashboard. A coluna 30m soma corpos obrigatórios decodificados. Total inclui sessão, diário auxiliar e leitura opcional do SQLite quando presentes. Rede usa encodedBodySize do Chrome sem cabeçalhos. Páginas contabilizam pedidos efetivamente observados pelo simulador de Alpaca para todos os intervalos, inclusive sessão.

| Visíveis | Sessão | Cache | Quadro ms | Blocos obrigatórios | 30m B | Total B | Rede B | Páginas | Parciais | OHLCV igual |
|---:|---|---|---:|---|---:|---:|---:|---:|---:|---|
| 78 | aberta | frio | 1080 / 486 | 640 / 640 | 62775 / 62775 | 180496 / 180496 | 72907 / 72907 | 3 / 3 | 0 / 0 | sim |
| 78 | aberta | relay | 161 / 120 | 640 / 640 | 62775 / 62775 | 180496 / 180496 | 72907 / 72907 | 0 / 0 | 0 / 0 | sim |
| 78 | aberta | navegador | 149 / 117 | — / — | 0 / 0 | 44904 / 44904 | 44904 / 44904 | 0 / 0 | 1 / 0 | sim |
| 79 | aberta | frio | 759 / 300 | 640+5 / 645 | 63409 / 63263 | 181130 / 180984 | 73541 / 73022 | 4 / 3 | 0 / 0 | sim |
| 79 | aberta | relay | 247 / 120 | 640+5 / 645 | 63409 / 63263 | 181130 / 180984 | 73541 / 73022 | 0 / 0 | 0 / 0 | sim |
| 79 | aberta | navegador | 128 / 118 | — / — | 0 / 0 | 44904 / 44904 | 44904 / 44904 | 0 / 0 | 1 / 0 | sim |
| 150 | aberta | frio | 902 / 321 | 640+360 / 1000 | 97218 / 97072 | 214939 / 214793 | 79605 / 79657 | 4 / 3 | 0 / 0 | sim |
| 150 | aberta | relay | 242 / 134 | 640+360 / 1000 | 97218 / 97072 | 214939 / 214793 | 79605 / 79657 | 0 / 0 | 0 / 0 | sim |
| 150 | aberta | navegador | 155 / 117 | — / — | 0 / 0 | 44904 / 44904 | 44904 / 44904 | 0 / 0 | 1 / 0 | sim |
| 300 | aberta | frio | 782 / 267 | 640+1110 / 1750 | 167651 / 167505 | 285211 / 285065 | 93170 / 93464 | 4 / 3 | 0 / 0 | sim |
| 300 | aberta | relay | 248 / 120 | 640+1110 / 1750 | 167651 / 167505 | 285211 / 285065 | 93170 / 93464 | 0 / 0 | 0 / 0 | sim |
| 300 | aberta | navegador | 129 / 119 | — / — | 0 / 0 | 44904 / 44904 | 44904 / 44904 | 0 / 0 | 1 / 0 | sim |
| 78 | fechada | frio | 476 / 233 | 640 / 640 | 62786 / 62786 | 135633 / 135659 | 28055 / 28081 | 2 / 2 | 0 / 0 | sim |
| 78 | fechada | relay | 135 / 117 | 640 / 640 | 62786 / 62786 | 135633 / 135659 | 28055 / 28081 | 0 / 0 | 0 / 0 | sim |
| 78 | fechada | navegador | 38 / 17 | — / — | 0 / 0 | 29 / 0 | 29 / 0 | 0 / 0 | 0 / 0 | sim |
| 79 | fechada | frio | 533 / 383 | 640+5 / 645 | 63421 / 63275 | 136268 / 136148 | 28690 / 28170 | 3 / 2 | 0 / 0 | sim |
| 79 | fechada | relay | 228 / 170 | 640+5 / 645 | 63421 / 63275 | 136268 / 136148 | 28690 / 28170 | 0 / 0 | 0 / 0 | sim |
| 79 | fechada | navegador | 34 / 34 | — / — | 0 / 0 | 29 / 0 | 29 / 0 | 0 / 0 | 0 / 0 | sim |
| 150 | fechada | frio | 587 / 383 | 640+360 / 1000 | 97336 / 97190 | 170183 / 170063 | 34752 / 34789 | 3 / 2 | 0 / 0 | sim |
| 150 | fechada | relay | 237 / 116 | 640+360 / 1000 | 97336 / 97190 | 170183 / 170063 | 34752 / 34789 | 0 / 0 | 0 / 0 | sim |
| 150 | fechada | navegador | 24 / 17 | — / — | 0 / 0 | 29 / 0 | 29 / 0 | 0 / 0 | 0 / 0 | sim |
| 300 | fechada | frio | 556 / 307 | 640+1110 / 1750 | 167763 / 167617 | 240449 / 240329 | 48348 / 48628 | 3 / 2 | 0 / 0 | sim |
| 300 | fechada | relay | 241 / 116 | 640+1110 / 1750 | 167763 / 167617 | 240449 / 240329 | 48348 / 48628 | 0 / 0 | 0 / 0 | sim |
| 300 | fechada | navegador | 32 / 35 | — / — | 0 / 0 | 29 / 0 | 29 / 0 | 0 / 0 | 0 / 0 | sim |

Frio zera banco e caches. Relay mantém servidor quente com novo cliente. Navegador remonta com cache de séries preservado. Nas seis combinações acima de 78 visíveis com relay quente a mediana passou de 241,85 para 120,05 ms. As seis consultas sequenciais foram eliminadas. Com tudo frio, a mediana foi de 673,1 para 313,7 ms e as páginas foram de 21 para 15. O custo de geração dos dados sintéticos varia bastante e inclui computação no próprio servidor local. As durações frias não permitem estimar a redução na infraestrutura real. O ganho de bytes é pequeno e algumas respostas maiores comprimem um pouco pior. Nas seis combinações frias acima do limiar o total de corpos transmitidos foi de 358.106 para 357.730 bytes.

No Chrome com 1.750 barras de 30m já no SQLite, serviço reiniciado e cliente vazio, a leitura do complemento de 5, 360 ou 1.110 ainda bloqueava a pintura na referência. Após o ajuste, zero complementos obrigatórios e zero páginas históricas externas nos oito casos. A sessão aberta usou uma página simulada de minutos. A leitura opcional para navegação pode gerar outro desenho sem mudar a última vela. A rodada de 1.280 px com margem de 10 detectou mais 50 barras pedidas por causa do espaço em branco à direita. Após a correção houve só um pedido obrigatório e um desenho por abertura nas quatro larguras. Fonte local em artifacts/coordination, arquivos baseWire, sizedWire, baseSQLite, sizedSQLite, wideInspect e marginVerify2.

## Coordenação com a V2

O componente que carrega o módulo do gráfico em DashboardGrid.tsx já fazia uma pré-carga. Sem a dimensão, a montagem herdava o pedido de 640 e acabava pedindo o complemento. A prova em Chrome com o componente real está em baseLazy.json e lazyUnhinted.json. O commit 09ddc81 acrescenta apenas o cálculo da dimensão na chamada existente e o respectivo import no dashboard. Preservar a assinatura no merge. A V2 mantém a inicialização, o perfil do React, autenticação e primeira interação. Não houve alteração dessas áreas nem do desenho do motor neste projeto. A branch da V2 estava em bfe56fe na verificação, sem divergência nos arquivos do gráfico.

## Caso CVX do Preview

O registro da frente A em ../Eagle-frente-A-V2-20261226.md contém dez pares reais, sem o detalhamento por consulta. Percentis pelo posto mais próximo, em ms. O intervalo foi calculado por navegação antes de ordenar.

| Medida no Preview bfe56fe | n | P50 | P75 | P95 | Máximo |
|---|---:|---:|---:|---:|---:|
| Sequência direta até o layout | 10 | 718 | 826 | 900 | 900 |
| Direta até a marca de barras | 10 | 2.002 | 2.161 | 7.719 | 7.719 |
| Direta do layout até a marca | 10 | 1.261 | 1.325 | 6.894 | 6.894 |
| Controle até a marca de barras | 10 | 2.257 | 2.313 | 2.581 | 2.581 |
| Controle do layout até a marca | 10 | 1.301 | 1.371 | 1.409 | 1.409 |

A quinta abertura direta registrou 825 ms até o layout e 7.719 ms até a marca. A maior das demais esperas após o layout foi 1.779 ms. Em dez observações, P95 e máximo são a mesma amostra. A marca de barras mede o commit do React. Em src/eagleTimings.ts a origem vem dos recursos concluídos de chart-history do ticker sem before. Pode incluir diário ou 1m. Não cobre chart-live, complementos, filas em andamento nem o desenho do preço. A tabela não permite atribuir os 6.894 ms a uma consulta, à Railway, à Vercel, à Alpaca ou ao navegador.

O teste local usa a entrada da V2 bfe56fe em memória, autenticação fictícia local, rede pública bloqueada, fixture opening5 da V2 com Watchlist, gráfico, métricas, notas e mapa de calor, CVX em 1h regular com SMA 50, EMA 21 e volume. Adotamos 150 velas visíveis e margem 10 para testar o caso de 640 + 360. A dimensão do painel real e os outros quatro painéis não constam do registro. Serviço de histórico em loopback, SQLite em memória, proxy real, sessão simulada aberta em 22/12 às 12h de Nova York. Os demais dados do dashboard vêm do simulador da V2. A medição do quadro usa a primeira amostra de animação após o desenho com as 199 barras de preço corretas, incluindo aquecimento. Outras séries e painéis podem terminar depois.
### Perturbações controladas em CVX

Uma navegação por perturbação e versão. Atrasos impostos separadamente no servidor local, sem correspondência inferida com o Preview. O mesmo bloco de 30m foi servido pelo relay. As medições abaixo são do layout até o quadro completo, em ms, exceto quando explicitado. Nos dois testes com sessão indisponível, o preço consolidado pode ser visto e não há quadro atualizado.

| Resposta alterada | V2 | Com alteração | Leitura |
|---|---:|---:|---|
| Complemento de 30m com 6.600 ms | 6.794 | 290 | O novo fluxo não emitiu o complemento. |
| Sessão com 3.600 ms | 3.758 | 3.785 | Na V2 a marca inicial em 382 ms era parcial. A nova versão liberou o consolidado em 3.209 ms com o prazo de segurança e atualizou após a resposta. |
| Diário auxiliar com 1.800 ms | 366 | 313 | Não bloqueou SMA, EMA e volume. |
| source=stored com 1.400 ms | 351 | 259 | O primeiro preço não aguardou o histórico opcional. |
| Bloco inicial com 1.450 ms | 1.634 | 1.499 | Um acerto no relay ainda depende da entrega ao cliente. |
| Sessão HTTP 502 | sem sessão | sem sessão | Nova versão marcou a série em 266 ms, mostrou aviso e ofereceu Retry. |
| Diário de métricas com 1.450 ms | 515 | 217 | Sem dependência obrigatória. |
| Série de 1m das métricas com 1.500 ms | 369 | 222 | Sem dependência obrigatória. |

O cliente aguarda até 90 s por consulta histórica e até 20 s pela sessão. O prazo inicial da sessão conta 3 s a partir do histórico pronto. O serviço limita cada página da fonte a 15 s, além da fila, e mantém até quatro carregamentos. Nenhum desses valores explica por si só 6.894 ms. As duas chamadas simultâneas à sessão de CVX vêm de src/metrics/useMetrics.ts e src/chart/liveSession.ts. Não constituem uma retentativa sequencial. Os prazos e consumidores são diferentes. Não se alterou a autenticação nem a política das métricas. A simulação gerou dados apenas no computador local, sem chamadas à infraestrutura real.

Para correlacionar uma próxima ocorrência autorizada, preservar o recurso individual com horário do pedido, início do envio, primeiro byte e fim da resposta, tamanho codificado, status, finalidade, revisão e Server-Timing. Separar CVX 30m obrigatório, intervalos before, priority=background, source=stored, 1D, 1m e chart-live. Cruzar o momento de cada resposta com o primeiro desenho e a última vela. No proxy distinguir a verificação de acesso, relay, remote e read. No serviço comparar fila, SQLite, tempo de fonte e número efetivo de páginas. Espera de rede e processamento remoto podem se sobrepor. Evitar somar medianas independentes. Não guardar cookies, cabeçalhos de autorização, sessão de conta ou dados pessoais. O registro de 26/12 não contém essas correlações.

### Campanha de 200 aberturas locais

Foram oito blocos de 25 na ordem V2, ajuste, ajuste, V2, ajuste, V2, V2, ajuste. Uma navegação de aquecimento antes de cada bloco ficou fora da amostra. Sem descarte de extremos. Recarregamento da página com cache HTTP quente, novas séries no cliente, SQLite preenchido e relay aquecido para a chave de cada versão. Latências locais simuladas variaram por rodada com o mesmo roteiro para cada versão. O bloco principal teve de 40 a 77 ms adicionais, o complemento de 85 a 140 ms, a sessão de 55 a 108 ms. O serviço de acesso fictício teve 30 ms adicionais. Contenção de CPU, compressão, filas do navegador e escalonamento do React variam no computador. Parte da bateria de regressão estava em andamento ao mesmo tempo. O máximo observado não é um limite garantido.

| Referência em ms | P50 | P75 | P95 | Máximo |
|---|---:|---:|---:|---:|
| V2 do layout ao quadro completo | 415 | 473 | 584 | 678 |
| Ajuste do layout ao quadro completo | 269 | 295 | 337 | 401 |
| V2 do layout à marca de barras | 377 | 421 | 548 | 656 |
| Ajuste do layout à marca de barras | 233 | 255 | 308 | 356 |
| V2 da navegação ao quadro completo | 607 | 694 | 851 | 983 |
| Ajuste da navegação ao quadro completo | 442 | 481 | 585 | 656 |
| V2 da navegação à marca de barras | 572 | 646 | 830 | 948 |
| Ajuste da navegação à marca de barras | 410 | 445 | 545 | 626 |

- Do layout até o preço completo, P95 caiu 247 ms e máximo 277 ms. Os quatro P95 por bloco foram 605, 530, 517 e 609 ms na base, e 369, 375, 338 e 313 ms com o ajuste. Ambos os grupos tiveram 100 acertos do relay para a primeira resposta de 30m e zero páginas externas após o aquecimento. Cada uma das 200 aberturas mostrou as mesmas 199 barras de preço necessárias, com horário, abertura, máxima, mínima, fechamento e volume iguais. A comparação exclui a área fora da visão e do aquecimento. As 50 barras adicionais para o espaço vazio alteravam o comprimento da série não visível.
- A V2 concluiu 100 complementos de 360 antes da marca e iniciou ainda 100 pedidos de 50 pela margem. Após a alteração nenhum desses 200 pedidos foi necessário. Foram 240 desenhos observados na referência e 100 no ajuste dentro da janela de amostragem. A mediana de bytes de corpos de 30m codificados, excluindo source=stored, foi de 26.359 para 21.361. Foram observadas duas consultas à sessão por abertura nos dois grupos. O P95 do maior intervalo entre início e envio de recurso de CVX em cada navegação subiu de 49 para 68 ms. Isso inclui agendamento e conexão no navegador, sem identificar tempo de fila da fonte.
- Na pior amostra local da base o relay terminou 174 ms após o layout, o último pedido de sessão terminou em 552 ms e o complemento de 360 em 625 ms. O quadro correto veio em 678 ms. No máximo local do ajuste, o bloco de 1.000 terminou em 112 ms, a última resposta da sessão em 246 ms e o quadro em 401 ms. O intervalo restante pode incluir processamento e agendamento de pintura. As durações locais não são previsão do Preview. A causa do episódio real continua indeterminada.
- Registros locais dos oito blocos em artifacts/coordination, arquivos baseCVX0 a baseCVX3 e sizedCVX0 a sizedCVX3. Casos de estresse em baseCVXStress e sizedCVXStress. A simulação usa scripts/bench/opening.mjs da V2 com modificações de ensaio somente na entrada enviada ao Node. O código de inicialização e o perfil do React permanecem na V2.

## Verificação adicional no Chrome e trocas de período

Mesmo computador e Chrome local, sem autenticação, um AAPL por vez, 24/12 às 13h25 NY, 15 ms adicionais para o histórico e 200 ms para a sessão. Na comparação da main foi usado o cliente b5b387e e o serviço de teste da branch local. Arquivos baseMainRepeat, base20 e final20 em artifacts/coordination. Na primeira passagem da main o semanal ainda mostrava a semana incompleta ao fim de 650 ms. Na segunda passagem a coleta durou 1.150 ms e a última vela estabilizada coincidiu com as outras versões em horário, fechamento, volume e espaçamento nos 20 períodos. A amostra de cada período é única e a carga da máquina variou. Os percentis abaixo resumem períodos diferentes, não substituem a campanha CVX de 100 aberturas por versão.

| Cliente | P50 em ms por posto | P75 | P95 | Máximo | Desenhos | Amostras parciais |
|---|---:|---:|---:|---:|---:|---:|
| main | 262,6 | 312,8 | 402,1 | 429,5 | 48 | 260 de 1.388 |
| V2 e130d7e | 244,3 | 259,6 | 352,9 | 388,0 | 48 | 231 de 785 |
| Correção | 236,6 | 253,5 | 302,3 | 358,6 | 20 | 0 de 787 |

Tempo até o primeiro quadro com última vela estabilizada. A mediana por média dos dois elementos centrais pode diferir do P50 pelo posto mais próximo. A cadência mediana das amostras foi de 16,7 ms nas três versões e o P95 variou de 17,8 a 17,9 ms. Em quatro, oito e dezesseis painéis foram observados respectivamente quatro, oito e dezesseis desenhos na correção.

### Trocas sem remontar o painel

Dez sequências SPY 1D → AAPL 1D → AAPL 1W → AAPL 1D. Histórico e sessão com 40 e 80 ms de atraso adicional. Arquivos baseswitch e finalswitch. Após as trocas e coleta de lixo, heap JS de 4,56 para 4,59 MiB. Durante três segundos o tempo em tarefas da página passou de 1,54% para 1,13% do tempo de parede, com 60,7 e 60,0 quadros/s pelo contador do teste. São amostras breves do navegador. Não medem CPU de todo o serviço.

| 20 trocas por tipo | Mediana em ms | P75 | P95 | Máximo | Amostras parciais |
|---|---:|---:|---:|---:|---:|
| Ativo V2 | 97,4 | 97,8 | 116,2 | 171,5 | 84 |
| Ativo corrigido | 114,0 | 116,1 | 129,5 | 131,0 | 0 |
| Período V2 | 30,15 | 31,3 | 32,0 | 32,6 | 0 |
| Período corrigido | 30,05 | 30,9 | 32,1 | 198,6 | 0 |

**Diagnóstico antes de 4cf0227.** Na primeira troca para 1W, o resultado da V2 já tinha a última vela correta, mas a série estava mais curta. O ensaio com a profundidade registrada em baseSwitchDepth e newSwitchDepth mostrou 152 semanas em 27,4 ms na V2 e expansão para 303 após a resposta de 755 barras diárias. A primeira implementação esperou a resposta aos 467,7 ms e desenhou 303 semanas aos 492,2 ms. A mesma consulta foi feita nas duas versões. O painel tinha 1.205 px úteis e espaçamento de 10,4 px, cerca de 116 posições. A duração da resposta variou nas duas execuções. A diferença inclui a espera pela rede simulada.

### Correção da troca para 1W em 4cf0227

A visão que acompanha o preço, já medida e coberta pelos agrupamentos em cache, pode aparecer sem aguardar a reserva de 300 períodos. O caminho exige uma barra de margem além da maior dimensão entre a tela e a visão, histórico atual completo, sessão pronta ou tratamento de falha e nenhum indicador ativo. O carregamento continua se faltarem barras visíveis, se a vista for estática ou datada ou se um estudo puder mudar com dados anteriores. A lógica da regra das 300 barras ao sair de uma data antiga continua a mesma.

No Chrome, fixedSwitchDepth registrou o preço semanal em 31,3 ms. O acréscimo fora da visão fez um segundo desenho. O teste com o histórico adicional retido confirmou que o semanal tinha o mesmo trecho final, enquanto o mensal com dados insuficientes aguardou a resposta. Na repetição de 40 trocas em afterWeeklySwitch, não houve amostras com última vela parcial.

| Tipo | Mediana em ms | P75 | P95 | Máximo | Desenhos |
|---|---:|---:|---:|---:|---:|
| 20 trocas de ativo | 113,5 | 114,2 | 127,9 | 130,4 | 20 |
| 20 trocas de período | 29,35 | 30,3 | 32,0 | 32,7 | 21 |

Em comparação com a V2, o máximo das trocas de período voltou para perto dos 32,6 ms iniciais. A troca de ativo ainda custou 16,1 ms a mais na mediana com a sessão em paralelo e a última vela completa. O máximo de troca de ativo caiu de 171,5 para 130,4 ms. A medição de três segundos após descarte indicou 4,59 MiB de heap JS, 1,24% de tempo em tarefas da página e 61 quadros por segundo no contador de callbacks. Não houve mudança no motor de pintura.

### Conferência de encerramento

Na execução local já iniciada em 6cf5bbc, antes das quatro correções de revisão, o cenário CVX de cinco painéis teve mais 100 aberturas com um desenho por abertura, sem erros, sem complemento de histórico e sem páginas da fonte após o aquecimento. O trecho de 199 barras coincidiu com a referência. Do layout ao quadro completo, os tempos P50, P75, P95 e máximo foram 333,7, 352,1, 414,1 e 573 ms. Da navegação ao quadro completo foram 562,1, 611,6, 734,6 e 955,5 ms. Essa execução foi separada do comparativo alternado de 200 aberturas, com outra carga da máquina. Arquivos locais cvxFinal0 e cvxFinal0-ref. A origem dos 6.894 ms do Preview continua indeterminada.

Após 4c84ebc, a verificação funcional no Chrome percorreu os mesmos 20 períodos uma vez cada com AAPL sintético, atraso adicional de 200 ms na sessão e 15 ms no histórico. Houve 20 desenhos em 1.273 amostras de animação, sem amostras parciais e sem erros. A primeira amostra com preço já tinha o horário e todo o OHLCV final em cada período. Horário, fechamento, volume e espaçamento também coincidiram com final20. A sequência curta de trocas na mesma montagem registrou 1W aos 20,5 ms, com 152 semanas. A resposta de 755 diárias terminou aos 54,1 ms. A série passou a 303 semanas com a mesma vela final e mesmo espaçamento. Arquivos review20-input.txt e review20.json. Trata-se de uma conferência da ordem de desenho, sem nova estimativa dos percentis de abertura.
