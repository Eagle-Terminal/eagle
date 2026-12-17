import { validTicker } from './validTicker.ts';
import type { MarketData } from './marketData.ts';

export const alertDurations = { forever: 'Forever', once: 'One time', '1m': '1 month', '3m': '3 months', '6m': '6 months', '9m': '9 months' } as const;
export type AlertDuration = keyof typeof alertDurations;
export type AlertDirection = 'above' | 'below';
type AlertCondition = { field: string; direction: AlertDirection; value: number };
export const maxAlertConditions = 5;
export type AssetAlertDraft = {
  symbol: string; direction: AlertDirection; price: number;
  duration?: AlertDuration; conditions?: AlertCondition[]; note?: string; popUp?: boolean;
  createdAt?: number; expiresAt?: number;
};
export type AssetAlert = AssetAlertDraft & { id: string; enabled?: boolean; completed?: true };
export type AssetAlertTrigger = {
  id: string; symbol: string; direction: AlertDirection; target: number; price: number; at: number;
  note?: string; popUp: boolean;
};

type AlertQuotes = MarketData['watchMetrics'];
const price = (value: number | undefined): value is number => value !== undefined && Number.isFinite(value) && value > 0;
const time = (value: number | undefined) => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 8.64e15;
const direction = (value: unknown) => value === 'above' || value === 'below';
const note = (value: unknown) => value === undefined || typeof value === 'string' && value.length <= 500;

export function alertExpiry(duration: AlertDuration, start: number) {
  if (duration === 'forever' || duration === 'once') return undefined;
  const months = Number.parseInt(duration, 10);
  const end = new Date(start);
  const day = end.getUTCDate();
  end.setUTCDate(1);
  end.setUTCMonth(end.getUTCMonth() + months + 1, 0);
  end.setUTCDate(Math.min(day, end.getUTCDate()));
  return end.getTime();
}

export function validAssetAlert(alert: AssetAlert) {
  return !!alert && typeof alert.id === 'string' && !!alert.id && typeof alert.symbol === 'string' && validTicker(alert.symbol) &&
    direction(alert.direction) && price(alert.price) && note(alert.note) &&
    (alert.enabled === undefined || typeof alert.enabled === 'boolean') && (alert.completed === undefined || alert.completed === true) &&
    (alert.duration === undefined || Object.hasOwn(alertDurations, alert.duration)) &&
    (alert.popUp === undefined || typeof alert.popUp === 'boolean') &&
    (alert.createdAt === undefined || time(alert.createdAt)) && (alert.expiresAt === undefined || time(alert.expiresAt)) &&
    (alert.conditions === undefined || Array.isArray(alert.conditions) && alert.conditions.length <= maxAlertConditions &&
      alert.conditions.every(rule => !!rule && typeof rule.field === 'string' && !!rule.field && direction(rule.direction) && Number.isFinite(rule.value)));
}

export function validAssetAlertTrigger(trigger: AssetAlertTrigger) {
  return !!trigger && typeof trigger.id === 'string' && !!trigger.id && typeof trigger.symbol === 'string' && validTicker(trigger.symbol) &&
    direction(trigger.direction) && price(trigger.target) && price(trigger.price) && time(trigger.at) && note(trigger.note) && typeof trigger.popUp === 'boolean';
}

export function assetAlertIsExpired(alert: AssetAlert, at: number) {
  return alert.expiresAt !== undefined && at >= alert.expiresAt;
}

export function checkAssetAlerts(alerts: AssetAlert[], history: AssetAlertTrigger[], previous: AlertQuotes, next: AlertQuotes, at: number) {
  if (!alerts.length || previous === next || !next || !previous) return undefined;
  const triggered: AssetAlertTrigger[] = [];
  const updated = alerts.map(alert => {
    if (alert.completed || alert.enabled === false || assetAlertIsExpired(alert, at)) return alert;
    const before = previous[alert.symbol]?.PRICE;
    const values = next[alert.symbol];
    const current = values?.PRICE;
    if (!price(before) || !price(current)) return alert;
    const crossed = alert.direction === 'above' ? before <= alert.price && current > alert.price : before >= alert.price && current < alert.price;
    const conditionsMet = (alert.conditions ?? []).every(rule => {
      const actual = values && Object.hasOwn(values, rule.field) ? values[rule.field] : undefined;
      return actual !== undefined && Number.isFinite(actual) && (rule.direction === 'above' ? actual > rule.value : actual < rule.value);
    });
    if (!crossed || !conditionsMet) return alert;
    triggered.push({
      id: alert.id + ':' + at + ':' + (history.length + triggered.length), symbol: alert.symbol, direction: alert.direction,
      target: alert.price, price: current, at, note: alert.note, popUp: alert.popUp !== false,
    });
    return alert.duration === 'once' ? { ...alert, enabled: false, completed: true as const } : alert;
  });
  return triggered.length ? { alerts: updated, history: [...history, ...triggered] } : undefined;
}
