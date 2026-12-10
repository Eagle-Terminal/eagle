/**
 * Feriado de bolsa, por regra e não por lista chumbada: quase todo feriado de praça é
 * uma data fixa, uma contagem a partir da Páscoa ou "a terceira segunda do mês". Assim
 * o calendário vale para qualquer ano, inclusive os que ainda não chegaram.
 *
 * Meio expediente entra junto, porque véspera de Natal fechando à uma da tarde engana
 * mais do que feriado inteiro: a caixa diria "fecha em quatro horas" numa praça que já
 * foi embora.
 *
 * Praça de calendário lunar — Hong Kong, Xangai e Mumbai — só tem aqui o feriado de data
 * fixa. Ano-Novo Lunar, Diwali e companhia mudam de data por calendário próprio e não
 * saem de regra; essas praças estão marcadas como parciais, e a caixa diz isso em vez de
 * fingir que sabe.
 */

/** Um dia que a praça não negocia, ou negocia menos. */
export type Holiday = {
  /** Data no calendário da praça, YYYY-MM-DD. */
  date: string;
  name: string;
  /** Em meio expediente, o minuto do dia em que fecha. Sem isso, é dia fechado. */
  close?: number;
};

const iso = (year: number, month: number, day: number) =>
  new Date(Date.UTC(year, month - 1, day)).toISOString().slice(0, 10);
const dayOf = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();
const shift = (date: string, days: number) =>
  new Date(new Date(`${date}T00:00:00Z`).getTime() + days * 86400000).toISOString().slice(0, 10);
const weekend = (date: string) => dayOf(date) === 0 || dayOf(date) === 6;
const at = (hour: number, minute = 0) => hour * 60 + minute;

/** A enésima segunda, quinta, o que for, do mês. */
export function nthWeekday(year: number, month: number, weekday: number, nth: number): string {
  const first = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  const day = 1 + (weekday - first + 7) % 7 + (nth - 1) * 7;
  return iso(year, month, day);
}

/** A última de um dia da semana no mês. */
export function lastWeekday(year: number, month: number, weekday: number): string {
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const day = last - (new Date(Date.UTC(year, month - 1, last)).getUTCDay() - weekday + 7) % 7;
  return iso(year, month, day);
}

/** Domingo de Páscoa pelo cálculo de Meeus, que é de onde sai meio calendário do ano. */
export function easter(year: number): string {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = (h + l - 7 * m + 114) % 31 + 1;
  return iso(year, month, day);
}

/** Jeito americano: sábado cai na sexta anterior, domingo na segunda seguinte. */
const usObserved = (date: string) =>
  dayOf(date) === 6 ? shift(date, -1) : dayOf(date) === 0 ? shift(date, 1) : date;

/** A segunda-feira anterior à data, ou ela mesma se já for segunda. */
const mondayBefore = (date: string) => shift(date, -((dayOf(date) + 6) % 7));

/** Jeito britânico: fim de semana empurra para o próximo dia útil que ainda está livre. */
const ukObserved = (date: string, taken: Set<string>) => {
  let moved = date;
  while (weekend(moved) || taken.has(moved)) moved = shift(moved, 1);
  return moved;
};

const mark = (date: string, name: string, close?: number): Holiday => ({ date, name, close });

function unitedStates(year: number, futures = false): Holiday[] {
  const easterDay = easter(year);
  const july = iso(year, 7, 4);
  const christmas = iso(year, 12, 25);
  const thanksgiving = nthWeekday(year, 11, 4, 4);
  const list: Holiday[] = [
    /* Ano-Novo no sábado é o único que a NYSE não antecipa. */
    ...(dayOf(iso(year, 1, 1)) === 6 ? [] : [mark(usObserved(iso(year, 1, 1)), "New Year's Day")]),
    mark(nthWeekday(year, 1, 1, 3), 'Martin Luther King Jr. Day'),
    mark(nthWeekday(year, 2, 1, 3), "Washington's Birthday"),
    mark(shift(easterDay, -2), 'Good Friday'),
    mark(lastWeekday(year, 5, 1), 'Memorial Day'),
    mark(usObserved(iso(year, 6, 19)), 'Juneteenth'),
    mark(usObserved(july), 'Independence Day'),
    mark(nthWeekday(year, 9, 1, 1), 'Labor Day'),
    mark(thanksgiving, 'Thanksgiving'),
    mark(usObserved(christmas), 'Christmas Day'),
  ];
  /* Meio expediente: véspera do Quatro de Julho quando ela é dia útil, a sexta depois do
     Thanksgiving e a véspera de Natal quando cai de segunda a quinta. */
  const half = futures ? at(13, 15) : at(13);
  if (dayOf(july) >= 2 && dayOf(july) <= 5) list.push(mark(shift(july, -1), 'Independence Day eve', half));
  list.push(mark(shift(thanksgiving, 1), 'Day after Thanksgiving', half));
  if (dayOf(christmas) >= 2 && dayOf(christmas) <= 5) {
    list.push(mark(shift(christmas, -1), 'Christmas Eve', half));
  }
  return list;
}

function canada(year: number): Holiday[] {
  const easterDay = easter(year);
  return [
    mark(usObserved(iso(year, 1, 1)), "New Year's Day"),
    mark(nthWeekday(year, 2, 1, 3), 'Family Day'),
    mark(shift(easterDay, -2), 'Good Friday'),
    /* A última segunda ANTES de 25 de maio: se o 25 cai numa segunda, é a de antes. */
    mark(mondayBefore(iso(year, 5, 24)), 'Victoria Day'),
    mark(usObserved(iso(year, 7, 1)), 'Canada Day'),
    mark(nthWeekday(year, 8, 1, 1), 'Civic Holiday'),
    mark(nthWeekday(year, 9, 1, 1), 'Labour Day'),
    mark(nthWeekday(year, 10, 1, 2), 'Thanksgiving'),
    mark(usObserved(iso(year, 12, 25)), 'Christmas Day'),
    mark(usObserved(iso(year, 12, 26)), 'Boxing Day'),
  ];
}

function brazil(year: number): Holiday[] {
  const easterDay = easter(year);
  /* A B3 não antecipa feriado de fim de semana: caiu no sábado, não fecha nada. */
  const fixed = (month: number, day: number, name: string) => {
    const date = iso(year, month, day);
    return weekend(date) ? undefined : mark(date, name);
  };
  return [
    fixed(1, 1, 'Confraternização Universal'),
    mark(shift(easterDay, -48), 'Carnaval'),
    mark(shift(easterDay, -47), 'Carnaval'),
    mark(shift(easterDay, -2), 'Sexta-feira Santa'),
    fixed(4, 21, 'Tiradentes'),
    fixed(5, 1, 'Dia do Trabalho'),
    mark(shift(easterDay, 60), 'Corpus Christi'),
    fixed(9, 7, 'Independência'),
    fixed(10, 12, 'Nossa Senhora Aparecida'),
    fixed(11, 2, 'Finados'),
    fixed(11, 15, 'Proclamação da República'),
    fixed(11, 20, 'Consciência Negra'),
    fixed(12, 24, 'Véspera de Natal'),
    fixed(12, 25, 'Natal'),
    fixed(12, 31, 'Véspera de Ano-Novo'),
  ].filter((item): item is Holiday => !!item);
}

function london(year: number): Holiday[] {
  const easterDay = easter(year);
  const taken = new Set<string>();
  const bank = (date: string, name: string) => {
    const moved = ukObserved(date, taken);
    taken.add(moved);
    return mark(moved, name);
  };
  const list = [
    bank(iso(year, 1, 1), "New Year's Day"),
    mark(shift(easterDay, -2), 'Good Friday'),
    mark(shift(easterDay, 1), 'Easter Monday'),
    mark(nthWeekday(year, 5, 1, 1), 'Early May bank holiday'),
    mark(lastWeekday(year, 5, 1), 'Spring bank holiday'),
    mark(lastWeekday(year, 8, 1), 'Summer bank holiday'),
    bank(iso(year, 12, 25), 'Christmas Day'),
    bank(iso(year, 12, 26), 'Boxing Day'),
  ];
  /* Véspera de Natal e de Ano-Novo a praça fecha ao meio-dia e meia. */
  for (const [month, day, name] of [[12, 24, 'Christmas Eve'], [12, 31, "New Year's Eve"]] as const) {
    const date = iso(year, month, day);
    if (!weekend(date) && !taken.has(date)) list.push(mark(date, name, at(12, 30)));
  }
  return list;
}

function frankfurt(year: number): Holiday[] {
  const easterDay = easter(year);
  const fixed = (month: number, day: number, name: string) => {
    const date = iso(year, month, day);
    return weekend(date) ? undefined : mark(date, name);
  };
  return [
    fixed(1, 1, "New Year's Day"),
    mark(shift(easterDay, -2), 'Good Friday'),
    mark(shift(easterDay, 1), 'Easter Monday'),
    fixed(5, 1, 'Labour Day'),
    mark(shift(easterDay, 50), 'Whit Monday'),
    fixed(12, 24, 'Christmas Eve'),
    fixed(12, 25, 'Christmas Day'),
    fixed(12, 26, 'Boxing Day'),
    fixed(12, 31, "New Year's Eve"),
  ].filter((item): item is Holiday => !!item);
}

function paris(year: number): Holiday[] {
  const easterDay = easter(year);
  const fixed = (month: number, day: number, name: string, close?: number) => {
    const date = iso(year, month, day);
    return weekend(date) ? undefined : mark(date, name, close);
  };
  return [
    fixed(1, 1, "New Year's Day"),
    mark(shift(easterDay, -2), 'Good Friday'),
    mark(shift(easterDay, 1), 'Easter Monday'),
    fixed(5, 1, 'Labour Day'),
    fixed(12, 24, 'Christmas Eve', at(14, 5)),
    fixed(12, 25, 'Christmas Day'),
    fixed(12, 26, 'Boxing Day'),
    fixed(12, 31, "New Year's Eve", at(14, 5)),
  ].filter((item): item is Holiday => !!item);
}

function sydney(year: number): Holiday[] {
  const easterDay = easter(year);
  const anzac = iso(year, 4, 25);
  const taken = new Set<string>();
  /* Lá o fim de semana também empurra para o próximo dia livre: Natal no sábado vira
     segunda, e aí o Boxing Day, que ficaria em cima, vai para a terça. */
  const moved = (date: string, name: string) => {
    const day = ukObserved(date, taken);
    taken.add(day);
    return mark(day, name);
  };
  const list = [
    moved(iso(year, 1, 1), "New Year's Day"),
    moved(iso(year, 1, 26), 'Australia Day'),
    mark(shift(easterDay, -2), 'Good Friday'),
    mark(shift(easterDay, 1), 'Easter Monday'),
    mark(nthWeekday(year, 6, 1, 2), "King's Birthday"),
    moved(iso(year, 12, 25), 'Christmas Day'),
    moved(iso(year, 12, 26), 'Boxing Day'),
  ];
  if (!weekend(anzac)) list.push(mark(anzac, 'Anzac Day'));
  for (const [month, day, name] of [[12, 24, 'Christmas Eve'], [12, 31, "New Year's Eve"]] as const) {
    const date = iso(year, month, day);
    if (!weekend(date) && !taken.has(date)) list.push(mark(date, name, at(14, 10)));
  }
  return list;
}

/** Equinócio pela aproximação usada no Japão, boa de 1980 a 2099. */
const equinox = (year: number, spring: boolean) =>
  Math.floor((spring ? 20.8431 : 23.2488) + 0.242194 * (year - 1980) - Math.floor((year - 1980) / 4));

function tokyo(year: number): Holiday[] {
  const named: [string, string][] = [
    [iso(year, 1, 1), "New Year's Day"], [iso(year, 1, 2), 'Exchange holiday'], [iso(year, 1, 3), 'Exchange holiday'],
    [nthWeekday(year, 1, 1, 2), 'Coming of Age Day'],
    [iso(year, 2, 11), 'National Foundation Day'],
    [iso(year, 2, 23), "Emperor's Birthday"],
    [iso(year, 3, equinox(year, true)), 'Vernal Equinox'],
    [iso(year, 4, 29), 'Showa Day'],
    [iso(year, 5, 3), 'Constitution Day'], [iso(year, 5, 4), 'Greenery Day'], [iso(year, 5, 5), "Children's Day"],
    [nthWeekday(year, 7, 1, 3), 'Marine Day'],
    [iso(year, 8, 11), 'Mountain Day'],
    [nthWeekday(year, 9, 1, 3), 'Respect for the Aged Day'],
    [iso(year, 9, equinox(year, false)), 'Autumnal Equinox'],
    [nthWeekday(year, 10, 1, 2), 'Sports Day'],
    [iso(year, 11, 3), 'Culture Day'],
    [iso(year, 11, 23), 'Labour Thanksgiving Day'],
    [iso(year, 12, 31), 'Exchange holiday'],
  ];
  const taken = new Set(named.map(([date]) => date));
  const list = named.map(([date, name]) => mark(date, name));
  /* Feriado no domingo empurra a folga para o próximo dia que ainda não é feriado. */
  for (const [date, name] of named) {
    if (dayOf(date) !== 0) continue;
    let moved = shift(date, 1);
    while (taken.has(moved)) moved = shift(moved, 1);
    taken.add(moved);
    list.push(mark(moved, `${name} observed`));
  }
  return list;
}

function hongKong(year: number): Holiday[] {
  const easterDay = easter(year);
  const fixed = (month: number, day: number, name: string) => {
    const date = iso(year, month, day);
    return weekend(date) ? undefined : mark(date, name);
  };
  return [
    fixed(1, 1, "New Year's Day"),
    mark(shift(easterDay, -2), 'Good Friday'),
    mark(shift(easterDay, 1), 'Easter Monday'),
    fixed(5, 1, 'Labour Day'),
    fixed(7, 1, 'HKSAR Establishment Day'),
    fixed(10, 1, 'National Day'),
    fixed(12, 25, 'Christmas Day'),
    fixed(12, 26, 'The first weekday after Christmas'),
  ].filter((item): item is Holiday => !!item);
}

function shanghai(year: number): Holiday[] {
  const days: Holiday[] = [];
  const add = (month: number, day: number, name: string) => {
    const date = iso(year, month, day);
    if (!weekend(date)) days.push(mark(date, name));
  };
  add(1, 1, "New Year's Day");
  for (let day = 1; day <= 5; day += 1) add(5, day, 'Labour Day');
  for (let day = 1; day <= 7; day += 1) add(10, day, 'National Day');
  return days;
}

function mumbai(year: number): Holiday[] {
  const fixed = (month: number, day: number, name: string) => {
    const date = iso(year, month, day);
    return weekend(date) ? undefined : mark(date, name);
  };
  return [
    fixed(1, 26, 'Republic Day'),
    fixed(5, 1, 'Maharashtra Day'),
    fixed(8, 15, 'Independence Day'),
    fixed(10, 2, 'Gandhi Jayanti'),
    fixed(12, 25, 'Christmas'),
  ].filter((item): item is Holiday => !!item);
}

type Calendar = { build: (year: number) => Holiday[]; partial?: boolean };

const CALENDARS: Record<string, Calendar> = {
  nyse: { build: year => unitedStates(year) },
  cme: { build: year => unitedStates(year, true) },
  tsx: { build: canada },
  b3: { build: brazil },
  lse: { build: london },
  xetra: { build: frankfurt },
  euronext: { build: paris },
  asx: { build: sydney },
  tse: { build: tokyo },
  hkex: { build: hongKong, partial: true },
  sse: { build: shanghai, partial: true },
  nse: { build: mumbai, partial: true },
};

/** Praça cujo calendário tem buraco conhecido — lunar, festival, essas coisas. */
export const partialCalendar = (place: string) => CALENDARS[place]?.partial === true;
export const hasCalendar = (place: string) => place in CALENDARS;

const cache = new Map<string, Map<string, Holiday>>();

/** Os feriados da praça naquele ano, prontos para consulta por data. */
export function holidayYear(place: string, year: number): Map<string, Holiday> {
  const key = `${place}:${year}`;
  const found = cache.get(key);
  if (found) return found;
  const made = new Map<string, Holiday>();
  for (const holiday of CALENDARS[place]?.build(year) ?? []) {
    /* Dia fechado ganha do meio expediente quando os dois caem juntos. */
    const already = made.get(holiday.date);
    if (already && already.close === undefined) continue;
    made.set(holiday.date, holiday);
  }
  cache.set(key, made);
  return made;
}

/** O feriado daquele dia na praça, se houver. A data é a do calendário de lá. */
export function holidayOn(place: string, date: string): Holiday | undefined {
  const year = Number(date.slice(0, 4));
  if (!Number.isFinite(year)) return undefined;
  return holidayYear(place, year).get(date);
}
