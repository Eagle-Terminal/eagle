/**
 * Rótulos do eixo do tempo, como medidos no original (doc 04, Marco 8M):
 * - cada barra tem um peso pela fronteira que ela cruza em relação à anterior (ano > mês > dia >
 *   hora par > hora ímpar > minuto; medido na revisão do motor: abaixo da hora todos pesam igual,
 *   então vence o primeiro da esquerda que cabe — "4:10", "2:10" —, e a hora par ganha da ímpar);
 * - escolha gulosa: dos pesos maiores para os menores e, no mesmo peso, da esquerda para a direita,
 *   aceitando o rótulo só se ficar a `TICK_MIN_DISTANCE` px de todos os já aceitos;
 * - negrito nos rótulos de peso acima do peso mais comum na tela (mês quando o eixo está em dias,
 *   ano quando está em meses).
 * Textos em inglês: "2026", "Sep", "14"; horas em 12 h, "3pm" na hora cheia e "2:10" com minutos
 * (medido no 5m do original).
 * Os tempos são epoch segundos lidos como horário de parede em UTC (o clone já desloca o fuso).
 */
export const TICK_MIN_DISTANCE = 78

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const DAY = 86400

export const Weight = { Minute: 10, Hour: 40, Hour2: 45, Day: 50, Month: 60, Year: 70 } as const

export interface TimeTick {
  index: number
  x: number
  label: string
  weight: number
  bold: boolean
}

export interface TimeTickInput {
  from: number
  to: number
  /** tempo da barra `i` (também `from − 1`, para o peso da primeira); `undefined` se não houver */
  timeAt: (i: number) => number | undefined
  xAt: (i: number) => number
  minDistance?: number
  clock24?: boolean
}

/**
 * Mês do calendário gregoriano (ano × 12 + mês) de um dia contado desde 1970, só com inteiros: roda em
 * toda barra visível a cada quadro, onde um `Date` por barra pesava. Anos contados a partir de março.
 */
function monthOf(day: number): number {
  const z = day + 719468
  const era = Math.floor(z / 146097)
  const doe = z - era * 146097
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365)
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100))
  return (yoe + era * 400) * 12 + Math.floor((5 * doy + 2) / 153) + 2
}

export function tickWeight(prev: number | undefined, t: number): number {
  if (prev === undefined) return Weight.Day
  const dayA = Math.floor(prev / DAY)
  const dayB = Math.floor(t / DAY)
  if (dayA !== dayB) {
    const a = monthOf(dayA)
    const b = monthOf(dayB)
    if (a === b) return Weight.Day
    return Math.floor(a / 12) === Math.floor(b / 12) ? Weight.Month : Weight.Year
  }
  const ma = Math.floor((prev - dayA * DAY) / 60)
  const mb = Math.floor((t - dayB * DAY) / 60)
  const crosses = (n: number) => Math.floor(ma / n) !== Math.floor(mb / n)
  if (crosses(120)) return Weight.Hour2
  if (crosses(60)) return Weight.Hour
  return Weight.Minute
}

const pad = (n: number) => String(n).padStart(2, '0')

export function tickLabel(t: number, weight: number, clock24 = false): string {
  const d = new Date(t * 1000)
  if (weight === Weight.Year) return String(d.getUTCFullYear())
  if (weight === Weight.Month) return MONTHS[d.getUTCMonth()]
  if (weight === Weight.Day) return String(d.getUTCDate())
  return clock24 ? `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}` : clock(d, false)
}

/** 12 h: "3pm" na hora cheia e "2:10" com minutos (eixo); "5:50 PM" no crosshair. */
function clock(d: Date, crosshair: boolean): string {
  const h = d.getUTCHours()
  const m = d.getUTCMinutes()
  const h12 = ((h + 11) % 12) + 1
  if (crosshair) return `${h12}:${pad(m)} ${h < 12 ? 'AM' : 'PM'}`
  return m === 0 ? `${h12}${h < 12 ? 'am' : 'pm'}` : `${h12}:${pad(m)}`
}

export function timeTicks({ from, to, timeAt, xAt, minDistance = TICK_MIN_DISTANCE, clock24 = false }: TimeTickInput): TimeTick[] {
  // por peso, cada grupo já em ordem de x: a mesma ordem de ordenar todas as barras visíveis, sem ordená-las a cada quadro
  const groups = new Map<number, { index: number; x: number; t: number; weight: number }[]>()
  let prev = timeAt(from - 1)
  for (let i = from; i <= to; i++) {
    const t = timeAt(i)
    if (t === undefined) continue
    const weight = tickWeight(prev, t)
    const cand = { index: i, x: xAt(i), t, weight }
    const group = groups.get(weight)
    if (group) group.push(cand)
    else groups.set(weight, [cand])
    prev = t
  }
  const xs: number[] = [] // aceitos, em ordem de x
  const picked: { index: number; x: number; t: number; weight: number }[] = []
  for (const [, group] of [...groups].sort((a, b) => b[0] - a[0])) for (const c of group) {
    let lo = 0
    let hi = xs.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (xs[mid] < c.x) lo = mid + 1
      else hi = mid
    }
    if (lo < xs.length && xs[lo] - c.x < minDistance) continue
    if (lo > 0 && c.x - xs[lo - 1] < minDistance) continue
    xs.splice(lo, 0, c.x)
    picked.push(c)
  }
  const count = new Map<number, number>()
  // hora par e ímpar são o mesmo nível para o negrito
  const level = (w: number) => (w === Weight.Hour2 ? Weight.Hour : w)
  for (const p of picked) count.set(level(p.weight), (count.get(level(p.weight)) ?? 0) + 1)
  let dominant = 0
  let best = -1
  for (const [w, n] of count) if (n > best || (n === best && w < dominant)) [dominant, best] = [w, n]
  return picked
    .sort((a, b) => a.x - b.x)
    .map((p) => ({ index: p.index, x: p.x, label: tickLabel(p.t, p.weight, clock24), weight: p.weight, bold: level(p.weight) > dominant }))
}

/**
 * "Mon, Jul 6, 2026" no diário; no intraday "Tue, Oct 27 5:50 PM", sem o ano (medido no original; só
 * visto com datas do ano corrente).
 */
export function formatCrosshairTime(t: number, intraday: boolean, clock24 = false): string {
  const d = new Date(t * 1000)
  const day = `${WEEKDAYS[d.getUTCDay()]}, ${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`
  return intraday ? `${day} ${(clock24 ? `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}` : clock(d, true))}` : `${day}, ${d.getUTCFullYear()}`
}

/**
 * Tempo da `k`-ésima barra depois da última (o offset à direita também tem rótulos no original).
 * Passo diário: só dias úteis (feriados não são conhecidos aqui); outros passos: o menor intervalo
 * entre as últimas barras.
 */
export function futureTime(times: number[], k: number): number {
  const n = times.length
  if (!n) return 0
  const last = times[n - 1]
  let step = Infinity
  for (let i = Math.max(1, n - 10); i < n; i++) {
    const d = times[i] - times[i - 1]
    if (d > 0 && d < step) step = d
  }
  if (!Number.isFinite(step)) step = DAY
  if (step < DAY || step >= 4 * DAY) return last + k * step
  // conta fechada: chamada para cada barra futura visível, e percorrer os dias um a um era quadrático
  const weekday = ((Math.floor(last / DAY) + 4) % 7 + 7) % 7
  const back = weekday === 6 ? 1 : weekday === 0 ? 2 : 0 // sábado e domingo contam a partir da sexta
  const from = back ? 5 : weekday
  const rest = k % 5
  return last + (Math.floor(k / 5) * 7 + rest + (from + rest > 5 ? 2 : 0) - (k > 0 ? back : 0)) * DAY
}

export type PeriodTick = TimeTick & { period: 'year' | 'month' | 'week' };

/** Start a period at its first trading bar, including weeks after exchange holidays. */
export function periodTicks({ from, to, timeAt, xAt }: TimeTickInput): PeriodTick[] {
  const ticks: PeriodTick[] = [];
  let previous: Date | undefined;
  let previousDay = -Infinity;
  let previousWeek = -Infinity;
  for (let index = Math.max(0, from - 1); index <= to; index++) {
    const time = timeAt(index);
    if (time === undefined) continue;
    const day = Math.floor(time / DAY);
    if (day === previousDay) continue;
    const date = new Date(day * DAY * 1000);
    const week = day - (date.getUTCDay() + 6) % 7;
    const yearChanged = !previous || previous.getUTCFullYear() !== date.getUTCFullYear();
    const monthChanged = !previous || previous.getUTCMonth() !== date.getUTCMonth();
    const period = yearChanged ? 'year' : monthChanged ? 'month' : previousWeek !== week ? 'week' : undefined;
    if (period && index >= from) ticks.push({
      period, index, x: xAt(index),
      label: period === 'year' ? String(date.getUTCFullYear()) : period === 'month' ? MONTHS[date.getUTCMonth()] : String(date.getUTCDate()),
      weight: period === 'year' ? Weight.Year : period === 'month' ? Weight.Month : Weight.Day,
      bold: period !== 'week',
    });
    previous = date;
    previousDay = day;
    previousWeek = week;
  }
  return ticks;
}

export function visiblePeriodLabels(ticks: readonly PeriodTick[], width: number): TimeTick[] {
  const labels: TimeTick[] = [];
  for (const tick of [...ticks].sort((a, b) => b.weight - a.weight)) {
    if (tick.x < 14 || tick.x > width - 14 || labels.some(item => Math.abs(item.x - tick.x) < 44)) continue;
    labels.push(tick);
  }
  return labels.sort((a, b) => a.x - b.x);
}
