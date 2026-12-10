/**
 * Market Status: que praça está aberta agora e quanto falta para a próxima virada.
 *
 * Cada praça guarda o pregão no horário dela, em minutos do dia, e o fuso em nome de
 * IANA — assim o horário de verão de cada lado do mundo é problema do navegador, não
 * nosso. A conta da virada é feita em cima do relógio da praça e depois corrigida pelo
 * fuso, senão um dia de mudança de hora atrasaria a contagem em sessenta minutos.
 *
 * Feriado entra por marketHolidays, que monta o calendário de cada praça por regra. Dia
 * fechado some do pregão; meio expediente corta a sessão na hora em que a praça vai
 * embora, que é o caso que mais engana.
 */
import { holidayOn, partialCalendar } from './marketHolidays.ts';
import type { Holiday } from './marketHolidays.ts';

/** Um pedaço de pregão, em minutos desde a meia-noite local. */
export type MarketSession = { from: number; to: number };

export type MarketPlace = {
  id: string;
  name: string;
  /** O que negocia ali, para a linha de baixo. */
  venue: string;
  region: 'Americas' | 'Europe' | 'Asia' | 'Always on';
  zone: string;
  /** O pregão de cada dia da semana, 0 domingo. Dia que não está aqui é dia fechado. */
  sessions: Record<number, MarketSession[]>;
  /** Antes e depois do pregão, quando a praça tem. */
  early?: MarketSession;
  late?: MarketSession;
  /** Nunca fecha. */
  always?: boolean;
};

const at = (hour: number, minute = 0) => hour * 60 + minute;
const DAY = at(24);

/** De segunda a sexta, o mesmo pregão. */
const weekdays = (sessions: MarketSession[]): Record<number, MarketSession[]> =>
  Object.fromEntries([1, 2, 3, 4, 5].map(day => [day, sessions]));

export const MARKET_PLACES: MarketPlace[] = [
  {
    id: 'nyse', name: 'New York', venue: 'NYSE · Nasdaq', region: 'Americas', zone: 'America/New_York',
    sessions: weekdays([{ from: at(9, 30), to: at(16) }]),
    early: { from: at(4), to: at(9, 30) }, late: { from: at(16), to: at(20) },
  },
  {
    id: 'b3', name: 'São Paulo', venue: 'B3', region: 'Americas', zone: 'America/Sao_Paulo',
    sessions: weekdays([{ from: at(10), to: at(17, 55) }]),
    late: { from: at(17, 55), to: at(18, 30) },
  },
  {
    id: 'tsx', name: 'Toronto', venue: 'TSX', region: 'Americas', zone: 'America/Toronto',
    sessions: weekdays([{ from: at(9, 30), to: at(16) }]),
  },
  {
    id: 'cme', name: 'US futures', venue: 'CME Globex', region: 'Americas', zone: 'America/New_York',
    sessions: {
      0: [{ from: at(18), to: DAY }],
      1: [{ from: 0, to: at(17) }, { from: at(18), to: DAY }],
      2: [{ from: 0, to: at(17) }, { from: at(18), to: DAY }],
      3: [{ from: 0, to: at(17) }, { from: at(18), to: DAY }],
      4: [{ from: 0, to: at(17) }, { from: at(18), to: DAY }],
      5: [{ from: 0, to: at(17) }],
    },
  },
  {
    id: 'lse', name: 'London', venue: 'LSE', region: 'Europe', zone: 'Europe/London',
    sessions: weekdays([{ from: at(8), to: at(16, 30) }]),
  },
  {
    id: 'xetra', name: 'Frankfurt', venue: 'Xetra', region: 'Europe', zone: 'Europe/Berlin',
    sessions: weekdays([{ from: at(9), to: at(17, 30) }]),
  },
  {
    id: 'euronext', name: 'Paris', venue: 'Euronext', region: 'Europe', zone: 'Europe/Paris',
    sessions: weekdays([{ from: at(9), to: at(17, 30) }]),
  },
  {
    id: 'tse', name: 'Tokyo', venue: 'TSE', region: 'Asia', zone: 'Asia/Tokyo',
    sessions: weekdays([{ from: at(9), to: at(11, 30) }, { from: at(12, 30), to: at(15, 30) }]),
  },
  {
    id: 'hkex', name: 'Hong Kong', venue: 'HKEX', region: 'Asia', zone: 'Asia/Hong_Kong',
    sessions: weekdays([{ from: at(9, 30), to: at(12) }, { from: at(13), to: at(16) }]),
  },
  {
    id: 'sse', name: 'Shanghai', venue: 'SSE', region: 'Asia', zone: 'Asia/Shanghai',
    sessions: weekdays([{ from: at(9, 30), to: at(11, 30) }, { from: at(13), to: at(15) }]),
  },
  {
    id: 'nse', name: 'Mumbai', venue: 'NSE', region: 'Asia', zone: 'Asia/Kolkata',
    sessions: weekdays([{ from: at(9, 15), to: at(15, 30) }]),
  },
  {
    id: 'asx', name: 'Sydney', venue: 'ASX', region: 'Asia', zone: 'Australia/Sydney',
    sessions: weekdays([{ from: at(10), to: at(16) }]),
  },
  {
    id: 'fx', name: 'Forex', venue: 'Interbank', region: 'Always on', zone: 'America/New_York',
    sessions: {
      0: [{ from: at(17), to: DAY }],
      1: [{ from: 0, to: DAY }], 2: [{ from: 0, to: DAY }], 3: [{ from: 0, to: DAY }], 4: [{ from: 0, to: DAY }],
      5: [{ from: 0, to: at(17) }],
    },
  },
  {
    id: 'crypto', name: 'Crypto', venue: 'UTC', region: 'Always on', zone: 'UTC',
    sessions: {}, always: true,
  },
];

export const marketPlaceOf = (id: string) => MARKET_PLACES.find(place => place.id === id);

export const MARKET_REGIONS = ['Americas', 'Europe', 'Asia', 'Always on'] as const;

export type MarketStatusSettings = { places: string[] };
export const defaultMarketStatus: MarketStatusSettings = { places: ['nyse', 'b3', 'lse', 'tse'] };

export function validMarketStatus(value: unknown): value is MarketStatusSettings {
  if (!value || typeof value !== 'object') return false;
  const { places } = value as MarketStatusSettings;
  return Array.isArray(places) && places.length <= MARKET_PLACES.length
    && places.every(id => typeof id === 'string' && MARKET_PLACES.some(place => place.id === id))
    && new Set(places).size === places.length;
}

const clocks = new Map<string, Intl.DateTimeFormat>();
const clockFor = (zone: string) => {
  const found = clocks.get(zone);
  if (found) return found;
  const made = new Intl.DateTimeFormat('en-US', {
    timeZone: zone, hour12: false, weekday: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit',
  });
  clocks.set(zone, made);
  return made;
};

const WEEK = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const dates = new Map<string, Intl.DateTimeFormat>();
const dateFor = (zone: string) => {
  const found = dates.get(zone);
  if (found) return found;
  const made = new Intl.DateTimeFormat('en-CA', {
    timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
  });
  dates.set(zone, made);
  return made;
};

/** Que dia é na praça, tantos dias à frente. Olha o meio-dia de lá, longe de qualquer virada. */
export function localDateAt(now: Date, zone: string, ahead: number): string {
  return dateFor(zone).format(ahead ? flipAt(now, zone, ahead, 12 * 60) : now);
}

export type LocalClock = { day: number; minutes: number; clock: string };

/** Que horas são na praça, e que dia da semana é lá. */
export function localClock(now: Date, zone: string): LocalClock {
  const parts = clockFor(zone).formatToParts(now);
  const take = (type: string) => parts.find(part => part.type === type)?.value ?? '0';
  const day = Math.max(0, WEEK.indexOf(take('weekday')));
  /* Meia-noite sai como 24 em alguns ambientes. */
  const hour = Number(take('hour')) % 24;
  const minute = Number(take('minute'));
  const second = Number(take('second'));
  return {
    day,
    minutes: hour * 60 + minute + second / 60,
    clock: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
  };
}

/**
 * O instante em que a praça chega naquele minuto do dia, tantos dias à frente. A
 * primeira conta é no relógio de parede; a segunda corrige se o fuso virou no caminho.
 */
export function flipAt(now: Date, zone: string, days: number, minute: number): Date {
  const here = localClock(now, zone);
  const ahead = days * 1440 + minute - here.minutes;
  const guess = new Date(now.getTime() + ahead * 60000);
  const landed = localClock(guess, zone).minutes;
  /* A diferença vem para a faixa de meio dia para cada lado, senão vira o dia errado. */
  const drift = ((minute - landed + 720) % 1440 + 1440) % 1440 - 720;
  return new Date(guess.getTime() + Math.round(drift * 60000));
}

export type MarketState = 'open' | 'break' | 'pre' | 'after' | 'closed';

export type MarketStatus = {
  state: MarketState;
  /** Quando vira, e quantos minutos faltam. Em praça que nunca fecha, não vira. */
  at?: Date;
  minutes?: number;
  clock: string;
  day: number;
  /** De 0 a 1, o quanto do pregão do dia já andou. */
  progress?: number;
  /** O feriado de hoje na praça, inteiro ou de meio expediente. */
  holiday?: { name: string; half: boolean };
  /** O pregão de hoje, já sem o que o feriado tirou: é o que a barra do dia desenha. */
  sessions: MarketSession[];
  /** Minutos já corridos do dia na praça, para saber onde a barra está. */
  local: number;
};

const sessionsOn = (place: MarketPlace, day: number) => place.sessions[day] ?? [];

/** O pregão de um dia já com o feriado aplicado. */
type DayPlan = { day: number; sessions: MarketSession[]; holiday?: Holiday };

function dayPlan(place: MarketPlace, now: Date, here: LocalClock, ahead: number): DayPlan {
  const day = (here.day + ahead) % 7;
  const base = sessionsOn(place, day);
  const holiday = holidayOn(place.id, localDateAt(now, place.zone, ahead));
  if (!holiday) return { day, sessions: base };
  if (holiday.close === undefined) return { day, sessions: [], holiday };
  const close = holiday.close;
  return {
    day, holiday,
    sessions: base.map(session => ({ from: session.from, to: Math.min(session.to, close) }))
      .filter(session => session.to > session.from),
  };
}

const named = (holiday?: Holiday) =>
  holiday && { name: holiday.name, half: holiday.close !== undefined };

export function marketStatus(place: MarketPlace, now: Date = new Date()): MarketStatus {
  const here = localClock(now, place.zone);
  if (place.always) {
    return { state: 'open', clock: here.clock, day: here.day, sessions: [], local: here.minutes };
  }
  const today = dayPlan(place, now, here, 0);
  const holiday = named(today.holiday);
  /* O que toda resposta carrega, aberta ou fechada. */
  const base = { clock: here.clock, day: here.day, holiday, sessions: today.sessions, local: here.minutes };
  const inside = today.sessions.find(session => here.minutes >= session.from && here.minutes < session.to);
  const sum = today.sessions.reduce((total, session) => total + (session.to - session.from), 0);
  const done = today.sessions.reduce((total, session) =>
    total + Math.max(0, Math.min(here.minutes, session.to) - session.from), 0);

  /* Aberto: a virada é o fim deste pedaço, seja o fim do dia ou a hora do almoço. O
     pregão que vara a meia-noite continua no dia seguinte, então a conta anda junto —
     é assim que o futuro e o câmbio fecham no dia certo, não à meia-noite. */
  if (inside) {
    let ahead = 0;
    let end = inside.to;
    while (end === DAY && ahead < 7) {
      const next = dayPlan(place, now, here, ahead + 1).sessions;
      if (!next.length || next[0].from !== 0) break;
      ahead += 1;
      end = next[0].to;
    }
    const target = end === DAY ? flipAt(now, place.zone, ahead + 1, 0) : flipAt(now, place.zone, ahead, end);
    return {
      ...base, state: 'open', at: target, minutes: (target.getTime() - now.getTime()) / 60000,
      /* Pregão que atravessa o dia não tem "quanto já andou" que faça sentido. */
      progress: sum && inside.to !== DAY && inside.from !== 0 ? done / sum : undefined,
    };
  }

  const nextToday = today.sessions.find(session => session.from > here.minutes);
  const played = today.sessions.some(session => session.to <= here.minutes);
  /* Em dia fechado não há estendido; em meio expediente ele anda junto com a saída. */
  const late = today.holiday?.close !== undefined
    ? { from: today.holiday.close, to: Math.min(DAY, today.holiday.close + 240) }
    : today.holiday ? undefined : place.late;
  const early = today.holiday?.close === undefined && today.holiday ? undefined : place.early;
  const inEarly = early && here.minutes >= early.from && here.minutes < early.to;
  const inLate = late && here.minutes >= late.from && here.minutes < late.to;

  /* Fechado para o almoço: volta ainda hoje. */
  if (nextToday && played) {
    const target = flipAt(now, place.zone, 0, nextToday.from);
    return {
      ...base, state: 'break', at: target, minutes: (target.getTime() - now.getTime()) / 60000,
      progress: sum ? done / sum : undefined,
    };
  }
  if (inEarly && nextToday) {
    const target = flipAt(now, place.zone, 0, nextToday.from);
    return { ...base, state: 'pre', at: target, minutes: (target.getTime() - now.getTime()) / 60000 };
  }
  if (inLate && late) {
    const target = flipAt(now, place.zone, 0, late.to);
    return { ...base, state: 'after', at: target, minutes: (target.getTime() - now.getTime()) / 60000 };
  }

  /* Fechado: procura o próximo pregão, pulando fim de semana e feriado. */
  for (let ahead = 0; ahead <= 10; ahead += 1) {
    const plan = ahead ? dayPlan(place, now, here, ahead) : today;
    const session = plan.sessions.find(item => ahead > 0 || item.from > here.minutes);
    if (!session) continue;
    const target = flipAt(now, place.zone, ahead, session.from);
    if (target.getTime() <= now.getTime()) continue;
    return { ...base, state: 'closed', at: target, minutes: (target.getTime() - now.getTime()) / 60000 };
  }
  return { ...base, state: 'closed' };
}

/** A praça tem calendário de feriado completo, ou só o que sai de regra. */
export const marketCalendarGap = (place: MarketPlace) => partialCalendar(place.id);

/** "6h 19m", "42m", "2d 14h" — o jeito que se fala, não o relógio inteiro. */
export function countdown(minutes: number): string {
  if (!Number.isFinite(minutes) || minutes <= 0) return 'any moment';
  if (minutes < 1) return 'under a minute';
  const total = Math.round(minutes);
  const days = Math.floor(total / 1440);
  const hours = Math.floor(total % 1440 / 60);
  const rest = total % 60;
  if (days) return `${days}d ${hours}h`;
  if (hours) return `${hours}h ${String(rest).padStart(2, '0')}m`;
  return `${rest}m`;
}
