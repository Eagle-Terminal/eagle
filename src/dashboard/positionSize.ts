import { validTicker } from './marketData.ts';
import type { MarketData } from './marketData.ts';

type Amount = { unit: 'dollars' | 'percent'; value: number };
export const kellyFractions = { Quarter: 0.25, Half: 0.5, Full: 1 } as const;
export type PositionSizeSettings = {
  linked: boolean;
  calculated: boolean;
  symbol?: string;
  account?: number;
  risk?: Amount;
  cap?: Amount;
  target?: number;
  stop?: number;
  entry?: number;
  winRate?: number;
  averageWin?: number;
  averageLoss?: number;
  fraction: keyof typeof kellyFractions;
};

const isInputNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= 1e15;
const isAmount = (value?: Amount) => value === undefined || !!value &&
  (value.unit === 'dollars' || value.unit === 'percent') && isInputNumber(value.value);
export function validPositionSize(value: PositionSizeSettings) {
  return !!value && typeof value === 'object' && !Array.isArray(value) &&
    typeof value.linked === 'boolean' && typeof value.calculated === 'boolean' &&
    Object.hasOwn(kellyFractions, value.fraction) &&
    (value.symbol === undefined || typeof value.symbol === 'string' && validTicker(value.symbol)) &&
    isAmount(value.risk) && isAmount(value.cap) &&
    [value.account, value.target, value.stop, value.entry, value.winRate, value.averageWin, value.averageLoss]
      .every(item => item === undefined || isInputNumber(item));
}

export function positionQuote(market: MarketData, ticker?: string) {
  const price = ticker && market.watchMetrics?.[ticker]?.PRICE;
  return isInputNumber(price) && price > 0 ? price : undefined;
}

export function defaultPositionSize(market: MarketData): PositionSizeSettings {
  return { linked: true, calculated: false, symbol: market.symbol, entry: positionQuote(market, market.symbol), fraction: 'Quarter' };
}

export function amountIn(amount: Amount | undefined, unit: Amount['unit'], account?: number) {
  if (!amount || amount.unit === unit) return amount?.value;
  if (account === undefined || account <= 0) return undefined;
  return unit === 'dollars' ? amount.value / 100 * account : amount.value / account * 100;
}

export function calculatePosition(settings: PositionSizeSettings) {
  const { account, entry, stop, target } = settings;
  if (account === undefined || account <= 0) return { error: 'Enter an account size greater than zero.' } as const;
  const risk = amountIn(settings.risk, 'dollars', account);
  const cap = amountIn(settings.cap, 'dollars', account);
  if (risk === undefined || risk < 0 || risk > account) return { error: 'Enter risk between zero and the account size.' } as const;
  if (cap === undefined || cap < 0 || cap > account) return { error: 'Enter a maximum position between zero and the account size.' } as const;
  if (entry === undefined || entry <= 0) return { error: 'Enter an entry price greater than zero.' } as const;
  if (stop === undefined || stop < 0 || stop >= entry) return { error: 'For a long position, the stop must be at least zero and below the entry price.' } as const;
  if (target !== undefined && target <= entry) return { error: 'For a long position, the target must be above the entry price.' } as const;
  const riskPerShare = entry - stop;
  const shares = Math.floor(Math.min(risk / riskPerShare, cap / entry));
  if (!Number.isSafeInteger(shares)) return { error: 'The result exceeds the supported number of shares.' } as const;
  const multiple = target === undefined ? undefined : (target - entry) / riskPerShare;
  return { shares, value: shares * entry, risk: shares * riskPerShare,
    multiple: multiple !== undefined && Number.isFinite(multiple) ? multiple : undefined };
}

export function calculateKelly(settings: PositionSizeSettings) {
  const { winRate, averageWin, averageLoss, fraction, account } = settings;
  if (winRate === undefined || winRate < 0 || winRate > 100 ||
      averageWin === undefined || averageWin <= 0 || averageLoss === undefined || averageLoss <= 0) return undefined;
  const win = winRate / 100;
  const full = 100 * (win - (win === 1 ? 0 : (1 - win) * averageLoss / averageWin));
  if (!Number.isFinite(full)) return undefined;
  const percent = Math.round(Math.max(0, full) * kellyFractions[fraction] * 100) / 100;
  return { full, percent, dollars: account !== undefined && account > 0 ? percent / 100 * account : undefined };
}
