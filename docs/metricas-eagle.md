# Catálogo de métricas do Eagle

O catálogo reúne 1.004 IDs canônicos, com os IDs e nomes do Lab e do MarketSurge. Em **Metrics → +**, abra uma categoria e escolha uma família ou pesquise diretamente pelo nome ou pela chave. O catálogo também está disponível na Watchlist, na Data Bar e no Screener. Por exemplo, `LAB_3` é o último fechamento disponível e `MS_037` é o EPS acumulado em quatro trimestres.

## Camadas

- **Preços.** A interface lê as rotas do histórico e do intradiário já usadas pelo gráfico. O cálculo consome OHLCV, datas, sessões e benchmark. Os retornos de ranking do Lab são aproximações e usam um universo comum.
- **Fundamentos.** O importador normaliza DRE, balanço, fluxo de caixa, cadastro, float, dividendos, resultados e consenso do FMP. A Massive fornece short interest e, quando contratado, guidance Benzinga.
- **Insumos adicionais.** O snapshot pode receber `ownership`, `optionMoves`, `benchmark` e `supplied` de fontes autorizadas. `supplied` usa IDs canônicos e recebe valores oficiais ou pré-calculados. O motor também aceita um `universe` com as séries de todos os membros no mesmo corte para calcular rankings. A rota por símbolo consome resultados por universo quando eles já estão no snapshot.

## Carregar dados externos

Configure `EAGLE_METRICS_SNAPSHOT_DIR` para um diretório de snapshots por símbolo acessível ao processo web. Use `FMP_API_KEY` e/ou `MASSIVE_API_KEY` **no processo de importação**, com a cobertura contratada. Ative `EAGLE_BENZINGA_GUIDANCE=1` e `EAGLE_FMP_OWNERSHIP=1` quando habilitar os respectivos datasets. `SEC_EDGAR_USER_AGENT` identifica o importador com nome e contato para usar Company Facts como fonte alternativa de demonstrativos em USD, sem chave.

```powershell
node scripts/sync-metrics.mjs AAPL MSFT NVDA
```

O importador atualiza um arquivo JSON por símbolo de forma atômica. As chaves ficam no processo de importação. O serviço web lê somente os datasets previstos e nunca encaminha consultas do navegador às APIs pagas. Ative a publicação dos snapshots onde a licença do dataset permitir a exibição.

Em produção, `EAGLE_METRICS_REMOTE_URL` e `EAGLE_METRICS_REMOTE_TOKEN` configuram o serviço de métricas que atende `/api/metric-inputs` e atualiza os nomes de ativos. O token corresponde a `EAGLE_METRICS_ACCESS_TOKEN` no serviço Railway. Os candles continuam no serviço de histórico configurado por `EAGLE_HISTORY_REMOTE_URL` e `EAGLE_HISTORY_TOKEN`.

## Classificação setorial

A taxonomia do Eagle tem os quatro níveis do GICS: setor, grupo, indústria e subindústria (`sector`, `industryGroup`, `industry`, `subIndustry`). `/api/metric-inputs?universe=1` publica os quatro para todo o universo, e é de lá que a Watchlist, o Heat Map, o Industry Ranks, o Stage Analysis e o New Highs & Lows leem a classificação; o que a conta tiver em `companies` cobre o diretório campo por campo.

Duas ressalvas valem antes de chamar isso de GICS:

- O perfil do FMP entrega apenas setor e indústria, **na taxonomia do próprio FMP**. Os rótulos não são os do GICS, e a lista de indústrias também não corresponde à dele.
- **Grupo e subindústria não têm campo de provedor.** Chegam pelo bloco `supplied` do snapshot, com os identificadores `LAB-29` e `LAB-30`. O importador preserva o que já estava no arquivo, então um valor escrito ali sobrevive às atualizações.

O GICS é licenciado pela MSCI e pela S&P Dow Jones Indices. Enquanto não houver uma fonte licenciada alimentando `supplied`, grupo e subindústria ficam vazios e os dois níveis que aparecem são os do provedor, não os do padrão.

## Cobertura e valores ausentes

Em **Metrics**, a tabela converte a receita de cada demonstrativo para bilhões da moeda reportada em **Sales (B)**. Os cálculos usam a receita original. A variação compara o mesmo período fiscal do ano anterior, na mesma moeda. Uma sequência de cinco trimestres só permite essa comparação para o mais recente.

No painel, **EPS Growth Rate** e **Sales Growth Rate** comparam os dois últimos exercícios fiscais consecutivos. **Earnings Surprise** usa a surpresa de EPS do último trimestre divulgado, quando há consenso correspondente. **Cash Flow**, **Debt** e **R&D** mostram em bilhões o fluxo de caixa operacional, a dívida total e as despesas de pesquisa e desenvolvimento do último exercício publicado. Dados do perfil e a contagem de fundos dependem da cobertura do snapshot. O percentual de participação institucional não substitui **Mutual Fund %**.

Cada campo fica pesquisável, mesmo sem valor carregado. Use **Available values only** para ver os campos calculáveis no ativo selecionado. Uma condição do screener só aceita o ativo se a expressão puder ser avaliada e retornar verdadeiro.

- Alguns campos precisam de histórico desde o IPO, consenso anterior à divulgação, composição histórica de índices, posições de insiders por trimestre, cadeia de opções ou benchmarks específicos. Os snapshots podem fornecer esses insumos. A importação automática de posições de insiders e da cadeia de opções ainda não está ligada.
- Os valores oficiais de SMR, Composite, ratings IBD e listas editoriais dependem de fonte oficial. O catálogo guarda as definições e exibe esses valores quando um snapshot autorizado os fornece. A chave FMP não entrega a letra oficial do SMR.
- Os campos com regra proprietária ainda desconhecida permanecem sem cálculo local. As aproximações do Lab e propostas Eagle têm a regra identificada no catálogo. Fontes dos documentos de pesquisa continuam separadas.
- O snapshot do FMP identifica a data de publicação conhecida. Uma atualização atual de consenso não serve como um valor histórico conhecido na época.
