export type PositionSizePair = { amount: string; unit: 'dollars' | 'percent' };
export type PositionSizeSettings = {
  account: string;
  risk: PositionSizePair;
  limit: PositionSizePair;
  target: PositionSizePair;
  stop: PositionSizePair;
  entry: string;
  symbol?: string;
  linked?: boolean;
  calculated?: true;
};

const emptyPair: PositionSizePair = { amount: '', unit: 'dollars' };
export const defaultPositionSize: PositionSizeSettings = {
  account: '', risk: emptyPair, limit: emptyPair, target: emptyPair, stop: emptyPair, entry: '',
};

const input = (value: unknown) => typeof value === 'string' && value.length <= 32;
const validPair = (pair: PositionSizePair) => !!pair && input(pair.amount) && (pair.unit === 'dollars' || pair.unit === 'percent');

export function validPositionSize(settings: PositionSizeSettings) {
  return !!settings && input(settings.account) && input(settings.entry) &&
    validPair(settings.risk) && validPair(settings.limit) && validPair(settings.stop) && validPair(settings.target) &&
    (settings.symbol === undefined || input(settings.symbol)) &&
    (settings.linked === undefined || typeof settings.linked === 'boolean') &&
    (settings.calculated === undefined || settings.calculated === true);
}

export function positionSizeInputs(settings: PositionSizeSettings, selected: string | null, quotes?: Record<string, Record<string, number>>) {
  const symbol = settings.linked ? selected ?? '' : settings.symbol ?? selected ?? '';
  const ticker = symbol.trim().toUpperCase();
  const price = quotes?.[ticker]?.PRICE;
  const quote = price !== undefined && Number.isFinite(price) && price > 0 ? String(price) : '';
  return { symbol, ticker, quote, entry: settings.linked ? quote : settings.entry };
}

function number(value: string) {
  return value.trim() ? Number(value) : NaN;
}

type PairKind = 'budget' | 'stop' | 'target';
const precision = 1_000_000;
const rounded = (value: number) => Math.round(value * precision) / precision;

export function resolvePositionSizePair(pair: PositionSizePair, reference: string, kind: PairKind) {
  const given = number(pair.amount);
  const base = number(reference);
  const factor = kind === 'stop' ? -1 : 1;
  if (!Number.isFinite(given) || !Number.isFinite(base) || base <= 0) {
    return { dollars: pair.unit === 'dollars' ? given : NaN, percent: pair.unit === 'percent' ? given : NaN };
  }
  if (pair.unit === 'percent') {
    const dollars = kind === 'budget' ? base * given / 100 : base * (1 + factor * given / 100);
    return { dollars: rounded(dollars), percent: given };
  }
  const percent = kind === 'budget' ? given / base * 100 : (given - base) / base * 100 * factor;
  return { dollars: given, percent: rounded(percent) };
}

export function positionSizeResult(settings: PositionSizeSettings) {
  const values = {
    account: number(settings.account), entry: number(settings.entry),
    budget: resolvePositionSizePair(settings.risk, settings.account, 'budget').dollars,
    limit: resolvePositionSizePair(settings.limit, settings.account, 'budget').dollars,
    target: resolvePositionSizePair(settings.target, settings.entry, 'target').dollars,
    stop: resolvePositionSizePair(settings.stop, settings.entry, 'stop').dollars,
  };
  if (!Object.values(values).every(Number.isFinite)) {
    return { error: 'Enter the account size, risk, position limit, target, stop and entry price.' };
  }
  if (values.account <= 0 || values.entry <= 0 || values.stop <= 0 || values.budget < 0 || values.limit < 0) {
    return { error: 'Enter positive account and price values, and a nonnegative risk and position limit.' };
  }
  if (values.stop >= values.entry || values.target <= values.entry) {
    return { error: 'Set the stop below the entry price and the profit target above it.' };
  }

  // Integer price units keep decimal subtraction and whole-share rounding consistent.
  const entry = Math.round(values.entry * precision);
  const stop = Math.round(values.stop * precision);
  const target = Math.round(values.target * precision);
  const downUnits = (value: number) => {
    const closest = Math.round(value * precision);
    return closest / precision <= value ? closest : closest - 1;
  };
  const budget = downUnits(values.budget);
  const limit = downUnits(values.limit);
  if (![entry, stop, target, budget, limit].every(Number.isSafeInteger) || stop <= 0 || stop >= entry || target <= entry) {
    return { error: 'Use price and amount values within six decimal places of precision.' };
  }
  const riskPerShare = entry - stop;
  const riskShares = BigInt(budget) / BigInt(riskPerShare);
  const limitShares = BigInt(limit) / BigInt(entry);
  const shares = Number(riskShares < limitShares ? riskShares : limitShares);
  return {
    result: { shares, positionValue: shares * entry / precision, moneyAtRisk: shares * riskPerShare / precision, r: (target - entry) / riskPerShare },
  };
}
