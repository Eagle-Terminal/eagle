import { extraMetrics } from './metricFields.ts';
import { extensions } from './extensions.ts';
import type { Mode } from './extension.ts';

export type MarketField = {
  id: string; name: string; category: string; description: string;
  type: 'string' | 'number'; unit?: string; aliases?: readonly string[]; canonicalId?: string; mode?:Mode;
};

// O editor e a documentação podem consultar os campos sem carregar o motor de séries.
const definitions = [
  { id: 'symbol', name: 'Símbolo', category: 'Cadastro', type: 'string',
    description: 'Código completo do ativo, incluindo o prefixo da fonte quando disponível.' },
  { id: 'sector', name: 'Setor', category: 'Cadastro', type: 'string',
    description: 'Setor do cadastro na data de corte ou do universo semanal. Sem classificação retorna null.' },
  { id: 'price', name: 'Último preço', category: 'Preço', type: 'number', aliases: ['close'],
    description: 'Fechamento da última barra ou da última semana disponível no universo semanal.' },
  { id: 'previousClose', name: 'Fechamento anterior', category: 'Preço', type: 'number',
    description: 'Fechamento da penúltima barra do intervalo consultado.' },
  { id: 'open', name: 'Abertura', category: 'Preço', type: 'number',
    description: 'Preço de abertura da última barra. No universo semanal usa o candle da semana encerrada.' },
  { id: 'high', name: 'Máxima', category: 'Preço', type: 'number',
    description: 'Maior preço da última barra. No universo semanal usa o candle da semana encerrada.' },
  { id: 'low', name: 'Mínima', category: 'Preço', type: 'number',
    description: 'Menor preço da última barra. No universo semanal usa o candle da semana encerrada.' },
  { id: 'change', name: 'Variação de preço', category: 'Preço', type: 'number',
    description: 'Diferença entre os dois últimos fechamentos do intervalo consultado.' },
  { id: 'changePct', name: 'Variação percentual', category: 'Preço', type: 'number', unit: '%',
    description: 'Variação entre os dois últimos fechamentos em relação ao valor absoluto do anterior. Base zero retorna null.' },
  { id: 'high52w', name: 'Máxima de 52 semanas', category: 'Preço', type: 'number',
    description: 'Maior máxima dos últimos 365 dias corridos. Exige barras diárias datadas que cubram a janela.' },
  { id: 'low52w', name: 'Mínima de 52 semanas', category: 'Preço', type: 'number',
    description: 'Menor mínima dos últimos 365 dias corridos. Exige barras diárias datadas que cubram a janela.' },
  { id: 'volume', name: 'Volume', category: 'Volume', type: 'number',
    description: 'Volume da última barra. No universo semanal usa o candle da semana encerrada.' },
  { id: 'avgVolume20', name: 'Volume médio de 20 barras', category: 'Volume', type: 'number',
    description: 'Média dos volumes das 20 barras anteriores à atual. Exige 21 barras com volume.' },
  { id: 'relativeVolume20', name: 'Volume relativo de 20 barras', category: 'Volume', type: 'number', unit: '×',
    description: 'Volume atual dividido pela média das 20 barras anteriores. Exige volume e média positiva.' },
  { id: 'rsi14', name: 'Índice de força relativa (RSI 14)', category: 'Indicadores', type: 'number',
    aliases:['RSI 14'],
    description: 'RSI de Wilder de 14 períodos, de 0 a 100. Exige 15 fechamentos. Uma série constante retorna 50, como no gráfico.' },
  { id: 'sma20', name: 'Média móvel simples de 20 barras', category: 'Indicadores', type: 'number',
    aliases:['SMA 20'],
    description: 'Média aritmética dos últimos 20 fechamentos do intervalo consultado.' },
  { id: 'sma50', name: 'Média móvel simples de 50 barras', category: 'Indicadores', type: 'number',
    aliases:['SMA 50'],
    description: 'Média aritmética dos últimos 50 fechamentos do intervalo consultado.' },
  { id: 'sma200', name: 'Média móvel simples de 200 barras', category: 'Indicadores', type: 'number',
    aliases:['SMA 200'],
    description: 'Média aritmética dos últimos 200 fechamentos do intervalo consultado.' },
  { id: 'ema20', name: 'Média móvel exponencial de 20 barras', category: 'Indicadores', type: 'number',
    aliases:['EMA 20'],
    description: 'Média exponencial dos fechamentos, iniciada pela média simples das primeiras 20 barras.' },
  { id: 'atr14', name: 'Amplitude verdadeira média (ATR 14)', category: 'Indicadores', type: 'number',
    aliases:['ATR 14'],
    description: 'Amplitude verdadeira com suavização de Wilder. Exige 14 barras com máximas, mínimas e fechamentos.' },
  { id: 'stageAnalysis', name: 'Estágio de tendência', category: 'Indicadores', type: 'string',
    description: 'Último estágio confirmado (S1 a S4) pelas médias de 10 e 40 semanas. Exige ao menos 44 semanas encerradas em uma série diária ou semanal.' },
] as const satisfies readonly MarketField[];

export type BasicFieldId = typeof definitions[number]['id'];
export const marketFields: readonly MarketField[] = [
  ...definitions, ...extraMetrics.map(({ read, ...field }) => field), ...extensions,
];
