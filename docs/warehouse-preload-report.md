# EAGLE · Correções do armazém antes da carga inicial — relatório

28/12/2026 · Branch `fix/eagle-warehouse-preload` · Base `0324853` · Para revisão independente do Codex.

> Retrato do commit `46bc81e`. As correções após a revisão do Codex, os testes e as estimativas atuais estão em [warehouse-preload-final.md](warehouse-preload-final.md).

Nada foi feito em produção: nenhuma carga real, página real da Alpaca, variável, backup, reinício, push, PR ou deploy.

**Como ler os números.** [M] medido em testes locais ou nos dados já gravados. [S] simulado: código real, banco e relógio virtuais, fonte simulada. [E] estimado a partir dos anteriores. [I] indisponível sem acesso à produção.

## 1. Resumo executivo

O armazém está tecnicamente pronto para a revisão. Os defeitos apontados na auditoria foram corrigidos, e os 1.596 testes passam.

- **Noite da bolsa:** antes, uma carga às 20h31 perdia para sempre 180 minutos de velas de 1m. Agora perde zero, em qualquer horário.
- **Identidade:** os 11 tickers foram diagnosticados, e outros 8 apareceram na mesma revisão. Nenhuma barra foi apagada.
- **Carga inicial:** termina sozinha, registra o fim e não se repete.
- **Falhas do armazém** não derrubam mais os gráficos.
- **Custo da carga** no cenário provável: de 6.219 para 3.710 páginas, de 118 para 83 minutos.

**Carga inicial e manutenção recorrente: GO técnico, NO-GO para executar agora.** Faltam a revisão do Codex, um backup conferido e as autorizações.

## 2. Causas e correções

| Problema | Causa | Correção | Commit |
|---|---|---|---|
| Noite da bolsa perdida no intradiário | A SIP negocia das 21h às 4h (Nova York) desde 06/12/2026. Uma carga à noite marcava o dia como coberto até a meia-noite, horas que a fonte ainda não tinha. A carga seguinte partia da meia-noite. | A cobertura para no fim do pós-mercado (20h, ou 17h no fechamento antecipado) e nunca passa do que foi pedido. A sessão seguinte continua dali. | `aa0dedb` |
| Coberturas antigas falsas | Mesmo defeito, já gravado | Uma marcação única põe em dúvida o trecho intradiário desde 07/12/2026 às 20h. Só o armazém pergunta de novo. Nenhuma barra é apagada e o gráfico não muda. | `aa0dedb` |
| Barras de empresas diferentes no mesmo ticker | A Alpaca identifica a série pelo ticker, e um ticker reaproveitado pode trazer a empresa anterior | Registro com evidências define a primeira sessão da listagem atual. As barras antigas ficam no arquivo e não são servidas. Casos novos param a ampliação e viram pendência. | `f657f2f` |
| `initial` não terminava | Depois da carga, a sessão seguinte virava manutenção recorrente | A carga tem nome, registra o fim no banco e para. `recurring` só executa as próprias fases. | `a665002` |
| Configuração errada derrubava os gráficos | O serviço encerrava com valor inválido em `EAGLE_WAREHOUSE_*` | O problema suspende só o armazém e aparece no Monitor como código fixo. | `462fdb5` |
| Monitor confundia modo e execução | Um só rótulo para tudo | Modo, execução, carga inicial, motivo da suspensão e pendências separados | `7b09c07` |
| Páginas pagas e descartadas | Bloco interrompido pela cota jogava fora o que já tinha chegado. A profundidade de 1.600 velas e o histórico completo usavam páginas separadas. | O recebido é gravado antes de ceder a vez. A profundidade pede o bloco inteiro, pelo mesmo custo. Limites de 60 e 180 páginas por minuto inalterados. | `46bc81e` |

### Prova da perda noturna [M]

Velas das 21h às 24h de 28/12 que ainda faltam **depois** da carga da sessão seguinte, com o planejador real e fonte simulada:

| Hora da carga (Nova York) | Antes: 1m / 5m / 30m | Depois |
|---|---|---|
| 20h31 | 180 / 36 / 6 | 0 / 0 / 0 |
| 22h | 135 / 27 / 4 | 0 / 0 / 0 |
| 23h50 | 25 / 5 / 0 | 0 / 0 / 0 |
| 11h do dia seguinte | 0 / 0 / 0 | 0 / 0 / 0 |

No código antigo, 7 dos 10 testes noturnos novos falham. Três deles exercitam a marcação das coberturas antigas, que não existia.

Se a manutenção pular um dia inteiro, a noite também é buscada. Essa limitação do 1m foi resolvida em `7b1b8c7`.

Fontes: [alerta UTP 2026-24](https://www.nasdaqtrader.com/TraderNews.aspx?id=UTP2026-24), [Alpaca, NMS 23/5](https://docs.alpaca.markets/us/docs/nms-exchanges-235-overnight-dec-6-2026). Nas barras já gravadas não há nenhuma entre 20h e 21h desde então. Os feeds `boats` e `overnight` não são usados.

## 3. Diagnóstico individual dos tickers

"Última antiga → primeira atual" vem das barras diárias já gravadas [M]. O valor é o fechamento.

| Ticker | Última antiga → primeira atual | Diagnóstico e evidência | Solução |
|---|---|---|---|
| DRAM | 23/06/2017 a 3,03 → 02/04/2026 a 27,76 | Reaproveitado. Dataram virou U.S. Gold Corp (USAU) em 26/06/2017 (SEC 8-K 0001493152-17-007133). Hoje é o [Roundhill Memory ETF](https://www.roundhillinvestments.com/etf/dram). | Início em 02/04/2026 |
| PS | 05/04/2021 a 22,45 → 29/04/2026 a 24,20 | Reaproveitado. Pluralsight comprada pela Vista em 06/04/2021. Pershing Square Inc. estreou na NYSE em 29/04/2026 (SEC CIK 2026053). | Início em 29/04/2026 |
| FLY | 02/08/2021 a 17,03 → 07/08/2025 a 60,35 | Reaproveitado. Fly Leasing comprada pela Carlyle Aviation a US$ 17,05 (SEC). Firefly Aerospace estreou em 07/08/2025. | Início em 07/08/2025 |
| MSGR | 21/04/2023 a 13,91 → 27/10/2026 a 177,61 | Reaproveitado. Direxion mRNA ETF encerrado em 21/04/2023 (SEC 0001193125-23-105026). MSG Rangers, separada da MSG Sports, desde 27/10/2026. | Início em 27/10/2026 |
| NP | 05/07/2022 a 32 → 01/10/2025 a 24,80 | Reaproveitado. Neenah uniu-se à SWM, hoje Mativ, em 06/07/2022 (Business Wire 20220706005225). Neptune Insurance estreou em 01/10/2025. | Início em 01/10/2025 |
| JAN | 12/07/2024 a 2,23 → 20/03/2026 a 23,60 | Reaproveitado após troca legítima. JanOne virou ALT5 Sigma (ALTS) em 15/07/2024 (SEC 8-K 0001493152-24-028152). Janus Living estreou em 20/03/2026. | Início em 20/03/2026 |
| LIFE | 04/06/2024 a 1,90 → 29/01/2026 a 16,85 | Reaproveitado após troca legítima. aTyr Pharma passou a ATYR em 05/06/2024. Ethos Technologies estreou em 29/01/2026. | Início em 29/01/2026 |
| VIA | 13/06/2024 a 10,995 → 12/09/2025 a 49,51 | Reaproveitado. Via Renewables fechou capital em 13/06/2024 a US$ 11 (Nasdaq ECA2024-272). Via Transportation estreou em 12/09/2025. | Início em 12/09/2025 |
| NBIS | 207 velas paradas em 18,94 → 21/10/2024 a 20 | **Mesma empresa.** Yandex N.V. virou Nebius em 08/2024, suspensa entre 28/02/2022 e 21/10/2024. | Continuidade preservada, nada cortado |
| LINE | 146 velas paradas em 0,18 → 25/07/2024 a 80,78 | Reaproveitado, com preenchimento da fonte. Linn Energy saiu da Nasdaq em 24/05/2016 (SEC 8-K 0001326428-16-000084). Lineage estreou em 25/07/2024. | Início em 25/07/2024 |
| IRDM | última vela em 16/12/2026 | **Encerrado, não é falha.** Rocket Lab concluiu a compra em 17/12/2026. | Histórico completo e final. A carga não espera velas novas. |

A mesma revisão nas 2.017 séries diárias achou mais oito casos, tratados do mesmo modo:

| Ticker | Solução | Confiança |
|---|---|---|
| IBTA (Ibotta), SAIL (SailPoint, reabertura de capital), DOW (Dow Inc.), LTM (LATAM, 2.000 ações por ADS) | Início em 18/04/2024, 13/02/2025, 02/04/2019 e 25/07/2024 | Confirmada em fonte |
| NESR | Mesma empresa, voltou à Nasdaq em 22/10/2024. Continuidade preservada. | Confirmada em fonte |
| LB (LandBridge), VOLT (Tema Electrification ETF) | Início em 28/06/2024 e 04/12/2024 | Listagem atual confirmada. A empresa anterior é inferida pelo ticker. |
| ZBIO (Zenas) | Início em 13/09/2024 | Listagem atual confirmada. Antecessor não identificado. |

As 16 datas de início coincidem com a primeira vela real da listagem atual nos dados gravados [M]. O detector de casos novos não gerou falso positivo nas demais séries auditadas [M]. Ele usa lacuna acima de 45 dias ou 20 velas seguidas sem negócio. Um salto de preço sozinho nunca o aciona.

Efeito visível: com a nova versão no ar, os gráficos desses 16 tickers começam na listagem atual, mesmo com o armazém desligado. Remover uma entrada do registro volta a mostrar as barras antigas.

## 4. Comparação antes e depois

Mesma réplica, mesmas premissas e mesma fonte simulada da auditoria. Réplica com as 2.215 pendências de produção e 2.178.708 barras. Início em 29/12 às 02h UTC, 60 páginas por minuto. [S]

| | Otimista | Provável | Pessimista |
|---|---|---|---|
| Premissa | 120 ms por página | 300 ms, 0,2% de erros 503 | 1.300 ms, 1% de 503, 0,4% de 429, 30% do tempo cedido aos usuários |
| Tarefas | 8.464 → 8.464 | 8.464 → 8.464 | 8.464 → 8.464 |
| Páginas | 5.806 → **3.698** | 6.219 → **3.710** | 5.799 → **3.949** |
| Páginas desperdiçadas | 368 → **0** | 535 → **0** | 0 → 0 |
| Duração | 107 → **79 min** | 118 → **83 min** | 287 → **208 min** |
| Barras novas | 4.063.849 → 4.044.518 | 4.655.888 → 4.633.460 | 4.655.888 → 4.633.460 |
| Espaço adicional | 234 → 229 MB | 266 → 261 MB | 264 → 260 MB |
| Sem solução ao final | 0 → 0 | 0 → 0 | 0 → 0 |

As barras a menos são de empresas anteriores dos tickers reaproveitados. Das 8.464 tarefas, 214 já nascem atendidas.

| Item | Antes | Depois | Tipo |
|---|---|---|---|
| Ocupação final, partindo de 431,4 MB | 697 a 818 MB (13,9% a 16,4%) | 660 a 816 MB (13,2% a 16,3%). O teto usa 83 bytes por barra. | [E] |
| Custo único | menos de US$ 0,05 | menos de US$ 0,05 | [E] |
| Custo mensal adicional | US$ 0,04 a 0,06 | US$ 0,03 a 0,06 | [E] |
| Páginas da recorrente | 88 por dia útil | 88 por dia útil | [S] |
| Barras novas da recorrente | cerca de 54 mil por dia útil | cerca de 62 mil por dia útil, com a noite que antes se perdia | [E] |
| Crescimento mensal | 80 a 110 MB | 86 a 125 MB | [E] |

### A carga pode rodar a qualquer hora? [S]

| Início (Nova York) | Páginas | Duração | Resultado |
|---|---|---|---|
| 21h | 3.757 | 83 min | completo |
| 2h da madrugada | 3.757 | 83 min | completo |
| 10h, com o pregão aberto | 3.757 | 83 min | completo |
| 19h30, cruzando a virada da sessão | 3.827 | 93 min | completo, replanejado para a sessão nova |

Estes quatro usam a fonte com negociação noturna, por isso as páginas passam um pouco de 3.710. **Tecnicamente, sim.** As restrições de horário da auditoria (início após 05h20 UTC e desligamento antes de 00h05 UTC) deixam de existir. Recomendo começar depois das 20h30 de Nova York por outro motivo: a mesma chave da Alpaca atende mais seis serviços, e o limitador só enxerga o próprio processo. O consumo desses serviços é [I].

### Latência das consultas dos usuários [M]

Serviço real em HTTP local, consultas diárias e de 30m já gravadas, fonte simulada em outra thread.

| | n | P50 | P95 | P99 | Máx. |
|---|---|---|---|---|---|
| Armazém desligado | 1.234 | 3,1 ms | 4,0 ms | 4,8 ms | 617 ms |
| Carga ativa, código antigo | 6.607 | 3,2 ms | 5,3 ms | 8,4 ms | 625 ms |
| Carga ativa, código novo | 6.585 | 3,3 ms | 5,8 ms | 20,5 ms | 615 ms |

- O máximo ocorre também com o armazém desligado: é a primeira abertura de uma série que precisa consultar a fonte.
- O P99 maior no código novo é compatível com os blocos maiores do diário, que são gravados de uma vez. A causa não foi isolada.
- **Correção da auditoria:** o P99 de 332 ms publicado antes estava inflado, porque a fonte simulada rodava dentro do processo do serviço.
- A medição cobriu fechamentos e parte do aprofundamento diário, não a fase intradiária. A latência real em produção é [I].

## 5. Resultados completos dos testes

| Verificação | Resultado |
|---|---|
| Linha de base em `0324853` | 1.559 testes, 0 falhas |
| Suíte completa no commit `46bc81e` | **1.596 testes, 0 falhas, 0 ignorados** |
| Build com configurações fictícias | aprovado, com a verificação do pacote de produção e o TypeScript |
| `npm run registry:check` | aprovado, 1.004 campos |
| Integridade do SQLite | `ok` em todos os bancos simulados |
| Queda brusca | 28 encerramentos forçados, antes da resposta da fonte e logo após a gravação. Barras e trechos idênticos aos da carga direta. |
| Cópia com `backup()` do SQLite | íntegra |
| Cancelar e retomar | barras preservadas, fila recuperada |

**Falhas isoladas, no serviço real:** capacidade ausente, inválida ou esgotada e modo inválido. Nos quatro casos os gráficos responderam sem falha e o armazém pediu zero páginas. Por testes automatizados: fila corrompida, leitura de capacidade que lança erro e erros internos repetidos.

**Modos, no serviço real:** após queda no meio da carga, `off` não gravou nada, `recurring` deixou intactas as 6.233 tarefas da carga e `initial` continuou de onde parou.

Os períodos de gráfico, a última vela e a proteção contra revisão de preços estão na suíte existente, aprovada.

**Um desvio investigado.** Uma das primeiras quedas simuladas terminou com 14 velas a menos em GE 30m. Reproduzi: a réplica tinha velas sintéticas do GE sem a noite de 06/12, e só a fonte simulada noturna as oferecia. Nos dados reais o GE tem velas nessa noite. Com a fonte coerente com a réplica, as 28 quedas deram resultado idêntico.

**Testes existentes alterados**, para o Codex conferir:

| Arquivo | Mudança | Motivo |
|---|---|---|
| `historyPilot.test.mjs` | Fim do pedido de 20h14 para 19h59min59s. Cobertura de 1h até 20h, não meia-noite. | Fixavam o defeito noturno |
| `dailyWindows.test.mjs` | DRAM de 553 para 53 velas, MSGR de 381 para 21. Um caso trocou PS por KO. | Contavam velas da empresa anterior |
| `warehousePolicy.test.mjs` | Blocos de 1.600 e 1.590 para 5.000, com a estimativa original ainda conferida | Mesma página, mais velas |
| `warehouseRunner.test.mjs` | Dois casos adaptados | Fixavam a passagem automática para a recorrente |

## 6. Nova estimativa

Provável: **1h25, cerca de 3.700 páginas, +261 MB**. Faixa: 1h20 a 3h30, 3.700 a 4.000 páginas. Custo único abaixo de US$ 0,05 e até US$ 0,06 por mês. Os tempos de resposta da Alpaca são premissas, não medições.

## 7. Procedimento da carga inicial (não executado)

Exige autorização expressa do proprietário em cada etapa. `$ALVO` é o projeto, ambiente e serviço `history-sqlite`.

1. Revisão do Codex, integração e publicação, cada uma com sua autorização.
2. **Backup antes de publicar.** A primeira abertura do banco pela versão nova cria três tabelas auxiliares, mesmo em `off`. Restaurar uma cópia de prova e conferir 2.017 instrumentos.
3. Publicar com o modo ausente. Conferir os gráficos e, no Monitor, "Modo configurado · Desligado".
4. `railway variable set $ALVO EAGLE_WAREHOUSE_VOLUME_MB=5000`. Conferir capacidade normal, perto de 9%. **Se não estiver normal, parar.**
5. Depois das 20h30 de Nova York: `railway variable set $ALVO EAGLE_WAREHOUSE_MODE=initial`.
6. Em 5 minutos: carga `initial-1` em andamento, 8.464 tarefas, páginas subindo.
7. Fim: "Concluída", com hora e número de tarefas sem solução. **Ela para sozinha.** Trocar o modo para `off` é recomendado, não obrigatório.

- **Interromper:** modo `off`. **Continuar:** `initial` de novo, com o mesmo identificador.
- **Tentar outra vez o que ficou sem solução:** novo `EAGLE_WAREHOUSE_LOAD_ID`, por exemplo `initial-2`.
- **Parar se:** ocupação acima de 60%, fila pausada por 401 ou 403, erros 5xx nos gráficos, ou 30 minutos sem página nova com tarefas pendentes.
- Cada mudança de variável reinicia o serviço por instantes.

## 8. Procedimento da manutenção recorrente (não executado)

1. Só depois da carga concluída, com backup agendado e autorização própria.
2. `railway variable set $ALVO EAGLE_WAREHOUSE_MODE=recurring`.
3. Na primeira noite, conferir cerca de 88 páginas, "Aguardando a próxima sessão" e "cobertura noturna a confirmar" diminuindo.
4. No dia útil seguinte, conferir velas das 21h às 4h em AAPL, SPY e NVDA no 5m.
5. Acompanhar 7 dias: 3 a 6 MB por dia útil. Atualizar o calendário antes do fim de 2027.

## 9. Riscos e pendências

| Risco ou pendência | Situação |
|---|---|
| Não existe backup do volume | **Bloqueia a carga.** Situação vista na auditoria, não reconferida. |
| 16 tickers passam a mostrar só a empresa atual | Efeito já na publicação, mesmo em `off` |
| Voltar à versão antiga | Ela ignora as marcações e os inícios de listagem e pode recriar coberturas falsas. Depois disso, apagar a linha de `history_marks` com o serviço parado refaz a marcação. |
| Produção roda `fc743fa` | Publicar traz também o que a `main` acumulou desde então |
| Chave da Alpaca compartilhada com mais seis serviços | Consumo somado [I]. Um 429 pausa o armazém por pelo menos 60 s. |
| Troca de empresa sem lacuna longa nem velas paradas | O detector não vê. Exige entrada manual no registro. |
| Vela isolada errada em IX (27/02/2025) e LLY 1h sem metadado | Já existiam, fora deste escopo |
| Estado "Parada por erro" fica em memória | Um reinício tenta de novo |
| Trecho duvidoso fora da janela do intradiário | Continua marcado, sem efeito nos gráficos |

## 10. Veredito da carga inicial

**GO técnico, condicionado. NO-GO para executar hoje.** O código está pronto para revisão. Faltam quatro condições: revisão do Codex, backup com restauração conferida, publicação autorizada e autorização expressa da carga.

## 11. Veredito da manutenção recorrente

**GO técnico, condicionado. NO-GO para ativar agora.** O defeito que a bloqueava está corrigido e testado em simulação. Falta concluir a carga inicial, agendar backups, autorizar e conferir a primeira noite com dados reais.

## 12. Entrega

- Branch `fix/eagle-warehouse-preload`, só local, sobre `0324853`
- Worktree `C:\Users\mathe\Documents\ChatGPT\Eagle-warehouse-preload`
- Commits: `aa0dedb`, `f657f2f`, `a665002`, `462fdb5`, `7b09c07`, `46bc81e` e o destes relatórios
