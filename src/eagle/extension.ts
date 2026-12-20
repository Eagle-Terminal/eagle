import type { Feed } from '../builder/pineMarket.ts';
import type { Member } from '../builder/program/universe.ts';
import type { MarketMetrics } from './marketMetrics.ts';

export type InputType = 'number' | 'string' | 'series' | 'date' | 'flag';
export type Inputs = Record<string, InputType>;
export type Fact = string | number | readonly (number | null)[] | null;
export type Snapshot = {asOf: string; values: Readonly<Record<string, Fact>>};
export type Snapshots = Readonly<Record<string, Snapshot>>;
export type Mode = 'calculated' | 'input' | 'provider';
export type Value = string | number | null;
export type Context = {
  symbol: string;
  symbols: readonly string[];
  asOf: string | null;
  source: Feed | Member;
  metrics: MarketMetrics;
  num(key:string, index?:number, symbol?:string):number|null;
  peer?(symbol:string):Context|undefined;
  text(key:string):string|null;
  series(key:string):readonly (number|null)[];
  get(id:string, symbol?:string):Value;
};
export type Reader = (ctx:Context) => Value;
export type Options = {type?:'number'|'string';unit?:string;mode?:Mode;aliases?:string[]};
export type Register = (add: (canonical:number|string, id:string, description:string, read:Reader, options?:Options)=>void) => void;

export function cutoff(source:Feed | Member):string|null {
  if ('weeks' in source) return source.weeks.at(-1)?.date ?? null;
  const bar=source.bars.at(-1);
  const time=/[WM]$/.test(source.period)
    ? bar?.closeTime : bar?.openTime;
  return time!=null && Number.isSafeInteger(time) && Math.abs(time)<=8640000000000000
    ? new Date(time).toISOString().slice(0,10) : null;
}
