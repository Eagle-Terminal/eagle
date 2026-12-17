# Fase 10 · Auditoria integrada do Eagle

17 de dezembro de 2026 · `feature/market-data-engine`

**Decisão recomendada — manter a branch separada.** As 50 entradas do catálogo abriram e foram restauradas juntas em React com jsdom. A homologação das fontes na própria prévia continua parcial. Nenhum dado de negociação, credencial ou arquivo de respostas foi incluído no repositório.

## Correções verificadas

- A função da Vercel encerrava a inicialização com HTTP 500. O log apontou a ausência de `liquidityDepth.ts`. O teste do grafo de importação encontrou também `whaleFlow.ts`, `dexFlow.ts` e `naaimExposure.ts`. O padrão de inclusão agora cobre as quatro dependências e respeita os 256 caracteres permitidos. A prévia voltou a servir a API.
- Metrics recebe receita em unidades monetárias. A coluna Sales (B) converte o valor do provedor em bilhões ao montar os resultados. No teste de reprodução, 114.477.000.000 apareceu como 114,48. O cálculo percentual continua na escala de origem. Resultados já armazenados no workspace são preservados.
- Grotection agora usa a lista Universe como padrão. A configuração de índices fica indisponível até existir uma fonte de componentes. Uma seleção anterior de índice continua salva e exibe uma orientação. A lista precisa de ao menos cinco ativos com 220 fechamentos cada.
- World Map sinaliza a falta de cotações também para leitores de tela. Antes, a ausência de dados aparecia como zero altas e zero baixas. A ligação de uma fonte de índices internacionais permanece pendente.

## Evidência por grupo

A tabela cobre as 50 entradas, incluindo o separador. A coluna de evidência descreve o que foi exercitado além da abertura e restauração. Os testes de interface usam canvas simulado e não aferem pixels, FPS ou latência de um navegador em produção.

| Entradas | Qtde. | Evidência e limite |
| --- | ---: | --- |
| Chart, Seasonality | 2 | Histórico e piloto local com respostas controladas. Histórico diário real consultado em prévia de referência. Intraday ao vivo pendente. |
| Bubble Chart, Heat Map, Performance Chart | 3 | Reprodução de cinco ativos. Cinco blocos no mapa e cinco resultados na tabela de desempenho. Classificação setorial e capitalização incompletas. |
| World Map | 1 | Estado sem cotações verificado. |
| Watchlist, Reports | 2 | Mesma seleção e contagem no cenário controlado e na reprodução real. |
| Grotection, Theme Tracker | 2 | Leitura da lista Universe, médias e tema em escopo de cinco ativos. |
| My Indexes | 1 | Estado inicial sem índice personalizado. |
| New Highs / Lows, Stage Analysis, Market Breadth, Top Movers, Market Brief, Industry Ranks | 6 | Cobertura parcial de seis entre 2.002 símbolos dos EUA. A interface indica a disponibilidade. Faltam cobertura real integral e classificação por indústria. |
| Metrics, News | 2 | Resultados trimestrais e notícias reproduzidos de uma prévia de referência. A prévia desta branch retornou perfil vazio e HTTP 503 para notícias. |
| AI Terminal | 1 | Abertura e sugestões iniciais. Nenhum serviço de IA externo foi validado. |
| Economic Quadrants, Credit Quadrants, COT Positioning | 3 | FRED e COT responderam na prévia. Reprodução dos dois ciclos e de 520 relatórios do contrato de ouro. |
| AAII Sentiment, Fear & Greed | 2 | Últimas cópias verificadas de 09/12 e 11/12, respectivamente. Ambas sinalizadas como antigas pela API. |
| NAAIM Exposure | 1 | Fonte de relatórios ausente. A rota retornou HTTP 502. |
| DEX Buy/Sell Volume, On-Chain CVD, DEX Relative Volume, Whale Buy/Sell Volume | 4 | Reprodução de WETH com uma amostra de 300 swaps e 999 intervalos de volume. A janela dos swaps cobre apenas parte do dia. |
| DEX Liquidity Depth, Large Transaction Volume | 2 | Dados de teste e estado indisponível na prévia, HTTP 503. Requerem fontes próprias. |
| Earnings Calendar, Economic Calendar, Upgrades / Downgrades | 3 | As três consultas FMP retornaram HTTP 503. O calendário econômico exibiu a agenda BEA de contingência. |
| Notes, Open Positions, Trades, Notebook, Model Books, Open Journal Positions, Open Risk, Recent Trades, Performance Overview, Realized P/L Curve, P/L Calendar | 11 | Abertura e restauração vazias, sem dados pessoais. A regressão cobre a persistência local e conflitos com cópias privadas controladas. |
| Market Status, Position Size Calculator, Alerts, Separator | 4 | Relógio, cobertura da cotação, estado local e separador. O acesso privado sem chave retornou HTTP 401. Monitoramento privado em servidor real pendente. |
| **Total** | **50** | **50 aberturas e 50 restaurações** |

## Fontes e limites da validação

Na prévia da branch foram consultados os caminhos de histórico, preços, notícias, métricas, pesquisa, COT, DEX, eventos de rede e workspace privado. Dez consultas públicas retornaram conteúdo, incluindo o catálogo de contratos e o relatório de ouro. Dessas, duas eram cópias antigas. A resposta HTTP 200 vazia de métricas ficou fora da contagem.

A configuração da Vercel para histórico e métricas está limitada a outros destinos. Na prévia desta branch, histórico, sessão, consulta diária, fechamento, nomes, notícias e os três feeds FMP retornaram HTTP 503. O serviço de métricas denominado preview na Railway segue a main no ambiente de produção. Nenhuma variável foi copiada e nenhum serviço de produção foi modificado.

A prévia existente de `codex/eagle-metricas` forneceu histórico diário, nomes, perfil e notícias em consultas de leitura. As seis séries de 260 barras (AAPL, MSFT, NVDA, AMZN, META e SPY) foram carregadas em SQLite temporário. Com o corte de 16/12, o filtro `LAB_3 > 500` selecionou apenas META nos cinco ativos, com SPY como referência. O Heat Map exibiu AAPL em −0,34%. Esta reprodução local não comprova conectividade da nova branch com o serviço de histórico.

## Como repetir

Usar Node 24 com as dependências do projeto instaladas.

```sh
npm run build
npm test
node --import ./test/register-tsx.mjs test/phase10.mjs
node test/dailyUniverse.mjs
```

- A regressão inicial passou em 697 testes. Após os ajustes, passaram 485 verificações de servidor, interface e workspace e sete verificações focadas. Os grupos se sobrepõem. O build passou com aviso de tamanho do JavaScript principal, 1.502 kB minificado e 385 kB gzip.
- O teste integrado reproduzível usa seis séries controladas. Verifica tipos de painel, persistência, conteúdo de filtros, blocos do Heat Map, cobertura parcial e reuso da consulta diária ao restaurar. A captura real é uma verificação separada, sem dependência de rede na suíte.
- No ensaio de carga com provedor simulado e SQLite, o motor processou 2.017 instrumentos, 562.046 barras únicas e 524.420 barras por leitura de 260 períodos. As três leituras levaram de 4,7 a 5,3 segundos nesta máquina. A carga inicial usou 64 páginas, a atualização 18 e a repetição zero. As leituras não fizeram novas chamadas ao provedor.

## Antes de integrar

1. Disponibilizar histórico e métricas em homologação isolada com a versão da branch e acesso exclusivo para a prévia. Verificar a carga diária e a resposta de `/api/market-daily` com cobertura por ativo, inclusive lacunas. Confirmar sessão aberta e recuperação após reinício.
2. Conferir FMP, NAAIM, atualidade dos indicadores, componentes de índices, classificação, cotações internacionais e fontes próprias de profundidade e transferências. Registrar quais recursos ficarão indisponíveis se essas fontes forem opcionais.
3. Exercitar cópia privada e monitoramento com contas de teste, chave própria e banco isolado. Medir tempo de abertura, memória e interação no navegador com o universo completo. Reavaliar a divisão do pacote principal.
