// Classificação semanal de Stage Analysis (S1–S4) usada pelo Eagle SDK.

export type Stage = 'S1' | 'S2' | 'S3' | 'S4';
export type SignalKind = 'rompimento' | 'perda-suporte';

export interface DailyClose { date: string; close: number }
/** `week` é a sexta-feira da semana; `date` é o último pregão dela. */
export interface WeeklyClose { week: string; date: string; close: number }

export interface StageParams {
  /** [30] para a referência Weinstein ou [10, 40] para a versão curta/longa. */
  averages: readonly number[];
  slopeWeeks: number;
  /** Faixa plana da inclinação, em fração (0,0025 = ±0,25%). */
  flatBand: number;
  confirmCloses: number;
  /** Fechamentos anteriores que formam a faixa usada para rompimento e perda do suporte. */
  baseWeeks: number;
}

/** Padrão do protótipo, decidido em 30/11/2026: 10/40 semanas com um fechamento. Dois fechamentos ficam só como comparação no replay. */
export const DEFAULT_STAGE_PARAMS: StageParams = { averages: [10, 40], slopeWeeks: 4, flatBand: 0.0025, confirmCloses: 1, baseWeeks: 26 };

export interface Signal { kind: SignalKind; week: string; level: number }

export interface Averages { [length: number]: { value: number; slope: number } }

export interface WeekResult {
  week: string;
  close: number;
  /** Último estágio confirmado. `null` enquanto o histórico é insuficiente ou nenhum estágio foi confirmado. */
  stage: Stage | null;
  /** Transição em avaliação, ainda não confirmada. */
  evaluating: Stage | null;
  averages: Averages | null;
  signal: Signal | null;
  failedSignal: Signal | null;
  confirmation: { from: Stage | null; to: Stage; signal: Signal | null } | null;
}

interface State { stage: Stage | null; candidate: Stage | null; streak: number; open: Signal | null }

export function fridayOf(date: string): string {
  const day = new Date(`${date}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() + ((5 - day.getUTCDay() + 7) % 7));
  return day.toISOString().slice(0, 10);
}

/** Último fechamento de cada semana encerrada na sexta-feira. Espera pregões em ordem crescente. */
export function weeklyCloses(daily: readonly DailyClose[]): WeeklyClose[] {
  const weeks: WeeklyClose[] = [];
  for (const { date, close } of daily) {
    const week = fridayOf(date);
    if (weeks.at(-1)?.week === week) weeks[weeks.length - 1] = { week, date, close };
    else weeks.push({ week, date, close });
  }
  return weeks;
}

function sma(closes: readonly number[], end: number, length: number): number | null {
  if (end + 1 < length) return null;
  let sum = 0;
  for (let index = end - length + 1; index <= end; index++) sum += closes[index];
  return sum / length;
}

function averagesAt(closes: readonly number[], end: number, params: StageParams, result: Averages = {}): Averages | null {
  for (const length of params.averages) {
    const value = sma(closes, end, length);
    const earlier = end - params.slopeWeeks >= 0 ? sma(closes, end - params.slopeWeeks, length) : null;
    if (value === null || earlier === null) return null;
    const average = result[length] ??= { value, slope: 0 };
    average.value = value;
    average.slope = value / earlier - 1;
  }
  return result;
}

const direction = (slope: number, band: number) => (slope > band ? 1 : slope < -band ? -1 : 0);

/** Estágio que a leitura das médias nesta semana indica, dado o último confirmado. */
function target(close: number, averages: Averages, stage: Stage | null, params: StageParams): Stage | null {
  let up = true, down = true;
  for (const length of params.averages) {
    const line = averages[length], dir = direction(line.slope, params.flatBand);
    up &&= close > line.value && dir === 1;
    down &&= close < line.value && dir === -1;
  }
  if (up) return 'S2';
  if (down) return 'S4';
  const short = averages[params.averages[0]], dir = direction(short.slope, params.flatBand);
  // Com uma média só, o topo e a base são a média plana. Com 10/40, a média curta vira contra a tendência e o preço fica do lado oposto.
  const topping = params.averages.length === 1 ? dir === 0 : close < short.value && dir === -1;
  const basing = params.averages.length === 1 ? dir === 0 : close > short.value && dir === 1;
  if (stage === 'S2' && topping) return 'S3';
  if (stage === 'S4' && basing) return 'S1';
  return stage;
}

function confirm(state: State, close: number, averages: Averages, params: StageParams) {
  const next = target(close, averages, state.stage, params);
  if (next === state.stage || next === null) {
    state.candidate = null;
    state.streak = 0;
    return null;
  }
  state.streak = state.candidate === next ? state.streak + 1 : 1;
  state.candidate = next;
  if (state.streak < params.confirmCloses) return null;
  state.stage = next;
  state.candidate = null;
  state.streak = 0;
  return next;
}

/** Só o estágio atual. As confirmações não dependem dos sinais de rompimento ou perda de suporte. */
export function latestStage(closes: readonly number[], params: StageParams = DEFAULT_STAGE_PARAMS): Stage | null {
  const state: State = { stage: null, candidate: null, streak: 0, open: null };
  const averages: Averages = {};
  const first = Math.max(params.baseWeeks, Math.max(...params.averages) + params.slopeWeeks - 1);
  for (let end = first; end < closes.length; end++) {
    if (averagesAt(closes, end, params, averages)) confirm(state, closes[end], averages, params);
  }
  return state.stage;
}

/** Avança uma semana. A lista de fechamentos termina no item avaliado. */
function step(state: State, {week,close}: WeeklyClose, closes:readonly number[], params: StageParams): WeekResult {
  const end = closes.length - 1;
  const averages = averagesAt(closes, end, params);
  const result: WeekResult = { week, close, stage: state.stage, evaluating: null, averages, signal: null, failedSignal: null, confirmation: null };
  if (!averages || end < params.baseWeeks) return result;

  const open = state.open;
  if (open && (open.kind === 'rompimento' ? close < open.level : close > open.level)) {
    result.failedSignal = open;
    state.open = null;
  }
  const prior = closes.slice(end - params.baseWeeks, end);
  const kind: SignalKind | null =
    (state.stage === 'S1' || state.stage === 'S4') && close > Math.max(...prior) ? 'rompimento'
      : (state.stage === 'S2' || state.stage === 'S3') && close < Math.min(...prior) ? 'perda-suporte'
        : null;
  if (kind && state.open?.kind !== kind) {
    state.open = { kind, week, level: kind === 'rompimento' ? Math.max(...prior) : Math.min(...prior) };
    result.signal = state.open;
  }

  const next = confirm(state, close, averages, params);
  if (next) {
    const matches = state.open && ((next === 'S2' && state.open.kind === 'rompimento') || (next === 'S4' && state.open.kind === 'perda-suporte'));
    result.confirmation = { from: result.stage, to: next, signal: matches ? state.open : null };
    // Uma tendência confirmada encerra qualquer sinal em aberto. S1 e S3 o mantêm à espera do rompimento ou da quebra.
    if (next === 'S2' || next === 'S4') state.open = null;
  } else result.evaluating = state.candidate;
  result.stage = state.stage;
  return result;
}

/** Reproduz uma semana de cada vez, entregando a cada passo só o histórico até aquele fechamento. */
export function replay(weeks: readonly WeeklyClose[], params: StageParams = DEFAULT_STAGE_PARAMS): WeekResult[] {
  const state: State = { stage: null, candidate: null, streak: 0, open: null };
  const closes:number[]=[];
  return weeks.map(item=>{
    closes.push(item.close);
    return step(state,item,closes,params);
  });
}
