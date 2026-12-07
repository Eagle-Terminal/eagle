export type PositionSide = 'long' | 'short';
export type OpenPositionDraft = {
  ticker: string;
  side: PositionSide;
  shares: number;
  averagePrice: number;
  currentPrice?: number;
  stop?: number;
};
export type OpenPosition = OpenPositionDraft & { id: string };

export const POSITION_COLUMNS = {
  side: 'Direction',
  shares: 'Shares',
  averagePrice: 'Avg Price',
  currentPrice: 'Current Price',
  profit: 'P/L $',
  percent: 'P/L %',
  stop: 'Active Stop',
  distance: '% From Stop',
} as const;
export type PositionColumn = keyof typeof POSITION_COLUMNS;
export const positionColumns = Object.keys(POSITION_COLUMNS) as PositionColumn[];
export type PositionSort = { column: PositionColumn | 'ticker'; direction: 'ascending' | 'descending' };
export type OpenPositionsSettings = { columns: PositionColumn[]; sort?: PositionSort };
export const defaultOpenPositions: OpenPositionsSettings = { columns: positionColumns };

export function validOpenPositionDraft(position: OpenPositionDraft) {
  return !!position && typeof position.ticker === 'string' && /^[A-Z0-9.-]{1,12}$/.test(position.ticker) &&
    (position.side === 'long' || position.side === 'short') &&
    Number.isFinite(position.shares) && position.shares > 0 &&
    Number.isFinite(position.averagePrice) && position.averagePrice > 0 &&
    Number.isFinite(position.shares * position.averagePrice) && position.shares * position.averagePrice > 0 &&
    (position.currentPrice === undefined || Number.isFinite(position.currentPrice) && position.currentPrice >= 0) &&
    (position.stop === undefined || Number.isFinite(position.stop) && position.stop > 0);
}

export function validOpenPosition(position: OpenPosition) {
  return validOpenPositionDraft(position) && typeof position.id === 'string' && !!position.id;
}

export function validOpenPositionsSettings(settings: OpenPositionsSettings) {
  return !!settings && Array.isArray(settings.columns) && settings.columns.length <= positionColumns.length &&
    settings.columns.every(column => positionColumns.includes(column)) && new Set(settings.columns).size === settings.columns.length &&
    (settings.sort === undefined || !!settings.sort && (settings.sort.column === 'ticker' || settings.columns.includes(settings.sort.column)) &&
      (settings.sort.direction === 'ascending' || settings.sort.direction === 'descending'));
}

const finite = (value: number) => Number.isFinite(value) ? value : undefined;

export function openPositionReading(position: OpenPosition) {
  const basis = position.averagePrice * position.shares;
  const multiplier = position.side === 'long' ? 1 : -1;
  const price = position.currentPrice;
  const gain = price === undefined ? undefined : (price - position.averagePrice) * multiplier;
  const profit = gain === undefined ? undefined : finite(gain * position.shares);
  const percent = gain === undefined ? undefined : finite(gain / position.averagePrice * 100);
  const distance = price === undefined || price === 0 || position.stop === undefined
    ? undefined : finite((price - position.stop) / price * multiplier * 100);
  return { ...position, basis, profit, percent, distance };
}

export type OpenPositionReading = ReturnType<typeof openPositionReading>;

export function totalOpenPositions(rows: readonly OpenPositionReading[]) {
  if (!rows.length || rows.some(row => row.profit === undefined)) return {};
  const basis = rows.reduce((total, row) => total + row.basis, 0);
  const profit = finite(rows.reduce((total, row) => total + (row.profit ?? 0), 0));
  const percent = profit === undefined || !Number.isFinite(basis) ? undefined : finite(profit / basis * 100);
  return { profit, percent };
}

export function sortOpenPositions(rows: OpenPositionReading[], sort?: PositionSort) {
  if (!sort) return rows;
  return rows.slice().sort((a, b) => {
    const left = a[sort.column];
    const right = b[sort.column];
    if (left === undefined) return right === undefined ? 0 : 1;
    if (right === undefined) return -1;
    const comparison = typeof left === 'number' && typeof right === 'number'
      ? left - right : String(left).localeCompare(String(right));
    return sort.direction === 'ascending' ? comparison : -comparison;
  });
}
