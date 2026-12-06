# Indicadores padrão do Eagle

O catálogo do Add segue as cinco categorias do Lab. Os estudos proprietários da categoria Lab têm um fluxo separado de validação.

| Categoria | Catálogo padrão | Novos padrões desta migração |
|---|---|---|
| Trend | SMA, EMA, WMA, VWMA, DEMA, TEMA, HMA, ALMA, Guppy, SuperTrend, Parabolic SAR, 52 Week High/Low, Ichimoku, Pivot Points Standard, Opening Range Breakout | VWMA, DEMA e TEMA em 20 barras. HMA e ALMA em 9. ALMA com offset 0,85 e sigma 6. Pivôs tradicionais diários, 15 períodos. Opening Range de 15 minutos e 5 sessões. |
| Momentum | RSI, MACD, Stochastic, Stochastic RSI, CCI, DMI, TSI, ROC, Connors RSI, Williams %R | Stochastic RSI 14/14/3/3 em escala 0–100. CCI 20 em HLC3. TSI 25/13 com sinal de 13. Connors RSI 3/2/100 e níveis 90/10. Williams %R de 14 com níveis −20/−80. |
| Volatility | Bollinger Bands, Bollinger BandWidth, Bollinger Bands %B, Keltner Channels, ATR, Donchian Channel | BandWidth em porcentagem e %B em escala de 0 a 1 entre as bandas. Ambos usam 20 barras e 2 desvios por padrão. Donchian de 20 com máximas e mínimas incluindo a barra atual. |
| Volume | VWAP, Anchored VWAP, Volume, Volume Profile Visible Range, Session Volume Profile, OBV, Chaikin Money Flow, Chaikin Oscillator, Volume Profile Fixed Range | OBV parte de zero. CMF agrega 20 barras. Oscilador de Chaikin usa EMAs 3 e 10. Perfis fixo e visível usam 24 linhas de preço, área de valor de 70% e largura inicial de 32% da faixa. |
| Reference | Levels e Base Count | Regras do Eagle, descritas abaixo. |

As EMAs usam uma média simples como semente. Os períodos iniciais e as divisões sem denominador válido ficam sem valor. O HMA arredonda para baixo os comprimentos fracionários. O Connors RSI compara o retorno corrente com os retornos anteriores, com contagem estrita de valores menores. [TradingView, médias móveis](https://www.tradingview.com/support/solutions/43000502589-moving-averages/) · [TradingView, ALMA](https://www.tradingview.com/support/solutions/43000594683-arnaud-legoux-moving-average/) · [StockCharts, ConnorsRSI](https://chartschool.stockcharts.com/table-of-contents/technical-indicators-and-overlays/technical-indicators/connorsrsi)

Pivot Points Standard suporta Traditional, Fibonacci, Woodie, Classic, DM e Camarilla. A configuração escolhe um período de referência igual ou maior que o do gráfico. Opening Range usa barras de um minuto da sessão regular e mostra o primeiro fechamento acima e abaixo da faixa completa. [TradingView, Pivot Points Standard](https://www.tradingview.com/support/solutions/43000521824-pivot-points-standard/)

Os perfis visível e fixo distribuem o volume de cada barra em proporção à extensão da barra dentro de cada faixa de preço. A direção do candle classifica o volume. O perfil visível acompanha a janela do gráfico. O fixo usa dois pontos inclusivos selecionados no gráfico ou digitados no editor em horário de bolsa. O POC é a faixa com mais volume. A área de valor parte do POC e incorpora linhas contíguas até o limite configurado, seguindo a convenção do Session Volume Profile do Lab. Os resultados estimam volume por preço a partir de OHLCV. [TradingView, conceitos de volume profile](https://www.tradingview.com/support/solutions/43000502040-volume-profile-indicators-basic-concepts/)

**Levels** mostra a abertura do período e os níveis de abertura ± ATR de Wilder do período anterior completo. O padrão é 14 barras e multiplicador 1. Em gráficos intradiários, os valores aparecem a partir da primeira abertura regular daquele período.

**Base Count** usa as máximas e mínimas das últimas 20 barras completas. Conta um fechamento acima da máxima se a profundidade da faixa estiver entre 5% e 30%. Para contar novamente, a nova consolidação deve começar depois do rompimento anterior. A contagem reinicia após queda de 20% a partir do maior fechamento desde o primeiro rompimento. Janela, profundidade e queda são parametrizáveis.
