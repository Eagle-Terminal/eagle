import { HISTORY_SEARCH, type HistoryTimeframe } from '../../chart/historyUniverse.ts';

// The UI and worker derive the same immutable choices from the bundled catalog.
// A custom host or CSV still sends its own selection list.
export const periods: Record<string, HistoryTimeframe> = { D: '1D', W: '1W', '5': '5m', '15': '15m', '60': '1h' };
export const symbols = HISTORY_SEARCH.map(entry => entry.ticker);
export const panelChoices = symbols.flatMap(symbol => Object.keys(periods).map(period => ({ symbol, period })));
