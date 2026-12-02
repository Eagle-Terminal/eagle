/**
 * Regras de layout puras, medidas no original (docs/04-grafico.md, Marco 8M): grade do diário,
 * empilhamento dos badges da escala, geometria das barras e repartição dos painéis.
 */
const DAY = 86400

/**
 * Semana do ano na contagem americana: de domingo a sábado, a semana 1 é a que tem o 1º de janeiro.
 * Medido na revisão do motor: a grade do original segue esta paridade (coincide com a ISO em 2020 e
 * 2026; em 2021 e 2022 a ISO fica uma semana atrás).
 */
export function usWeek(t: number): number {
  const d = new Date(Math.floor(t / DAY) * DAY * 1000)
  const jan1 = Date.UTC(d.getUTCFullYear(), 0, 1)
  const dayOfYear = (d.getTime() - jan1) / 864e5
  return Math.floor((dayOfYear + new Date(jan1).getUTCDay()) / 7) + 1
}

const MIN_GRID_GAP = 6

const weekKey = (t: number) => Math.floor((Math.floor(t / DAY) + 3) / 7) // semanas de segunda a domingo

function isDaily(times: number[]): boolean {
  let step = Infinity
  for (let i = Math.max(1, times.length - 10); i < times.length; i++) step = Math.min(step, times[i] - times[i - 1])
  return step >= DAY && step < 4 * DAY
}

/**
 * Índices com linha de grade no diário: o último pregão de cada semana par na contagem americana
 * (`usWeek`; a cada 2 semanas, com 3 na virada de alguns anos), independente do zoom. Fora do
 * diário devolve `null` (no semanal e no mensal a grade segue os rótulos do eixo, desenhado por nós;
 * no intraday o "Calendar" não desenha vertical). A barra depois da última é tratada como o próximo dia útil.
 */
export function gridIndices(times: number[], from: number, to: number, spacing = Infinity): number[] | null {
  // linhas a cada ~10 barras: abaixo de 6 px entre elas a grade viraria uma mancha (desenhado por nós)
  if (times.length < 2 || !isDaily(times) || spacing * 10 < MIN_GRID_GAP) return null
  const out: number[] = []
  const last = times.length - 1
  for (let i = Math.max(0, from); i <= Math.min(to, last); i++) {
    const next = i < last ? times[i + 1] : times[i] + (new Date(times[i] * 1000).getUTCDay() === 5 ? 3 : 1) * DAY
    if (weekKey(next) !== weekKey(times[i]) && usWeek(times[i]) % 2 === 0) out.push(i)
  }
  return out
}

/** Primeiro pregão disponível de cada trimestre no diário (fonte histórica8d).
 * Usa as barras fornecidas; não fabrica feriados nem extrapola datas futuras. */
export function quarterIndices(times: number[], from: number, to: number): number[] {
  if (!isDaily(times)) return []
  const key = (t: number) => { const d = new Date(t * 1000); return d.getUTCFullYear() * 4 + Math.floor(d.getUTCMonth() / 3) }
  const out: number[] = []
  for (let i = Math.max(1, from); i <= Math.min(to, times.length - 1); i++) if (key(times[i]) !== key(times[i - 1])) out.push(i)
  return out
}

/**
 * Centros dos badges sem sobrepor, o mais perto possível de cada preço e dentro de [top, bottom].
 * Grupos que se encostam viram um bloco centrado na média dos seus preços. `h` é a altura de todos
 * ou uma por item (um badge com a contagem regressiva presa embaixo conta como um item de 2 alturas).
 */
export function stackBadges(ys: number[], h: number | number[], top: number, bottom: number): number[] {
  const hs = typeof h === 'number' ? ys.map(() => h) : h
  const order = ys.map((y, i) => ({ y, i })).sort((a, b) => a.y - b.y)
  type Block = { items: number[]; sum: number; size: number; center: number }
  const blocks: Block[] = []
  const fix = (b: Block) => {
    const half = b.size / 2
    b.center = Math.min(Math.max(b.sum / b.items.length, top + half), Math.max(top + half, bottom - half))
  }
  for (const { y, i } of order) {
    const b: Block = { items: [i], sum: y, size: hs[i], center: y }
    fix(b)
    blocks.push(b)
    while (blocks.length > 1) {
      const cur = blocks[blocks.length - 1]
      const prev = blocks[blocks.length - 2]
      if (cur.center - cur.size / 2 >= prev.center + prev.size / 2 - 1e-9) break
      prev.items.push(...cur.items)
      prev.sum += cur.sum
      prev.size += cur.size
      fix(prev)
      blocks.pop()
    }
  }
  const out = new Array<number>(ys.length)
  for (const b of blocks) {
    let at = b.center - b.size / 2
    for (const idx of b.items) {
      out[idx] = at + hs[idx] / 2
      at += hs[idx]
    }
  }
  return out
}

/**
 * Barras agrupadas por coluna do dispositivo (centro arredondado, como no desenho): abaixo de 1 px
 * por barra, cada coluna vira um traço só, da menor mínima à maior máxima.
 */
export function pixelColumns(from: number, to: number, xAt: (i: number) => number, dpr: number): { px: number; from: number; to: number }[] {
  const out: { px: number; from: number; to: number }[] = []
  for (let i = from; i <= to; i++) {
    const px = Math.round(xAt(i) * dpr)
    const last = out[out.length - 1]
    if (last && last.px === px) last.to = i
    else out.push({ px, from: i, to: i })
  }
  return out
}

/**
 * Badge na coluna da escala de preço (1 px de folga à esquerda, 2 à direita): o de valor fica inteiro
 * na coluna, nunca na área do gráfico. O segmento "Pre"/"Post" sai à esquerda, por cima do gráfico,
 * encostado na escala (~24 px para "Pre", como nas capturas m8m-00 e m8-depois do original).
 * Larguras em px CSS; `prefixW` é a largura do texto do segmento.
 */
export interface BadgeGeometry {
  x: number
  w: number
  prefix: { x: number; w: number } | null
  textX: number
}

const BADGE_PAD = 4

export function badgeGeometry(axisX: number, axisWidth: number, prefixW: number | null): BadgeGeometry {
  const x = axisX + 1
  const w = axisWidth - 3
  const pw = prefixW === null ? 0 : prefixW + 2 * BADGE_PAD
  const prefix = prefixW === null ? null : { x: axisX - pw, w: pw }
  return { x, w, prefix, textX: x + BADGE_PAD }
}

/** Largura da escala para caber o valor do badge (o segmento fica fora da escala). */
export function badgeWidth(textW: number): number {
  return 3 + 2 * BADGE_PAD + textW
}

/** Classic HLC: haste e traço de fechamento com a mesma espessura (até 8 px); traço ≈ 0,78 do espaçamento. */
export function classicHlcGeometry(spacing: number): { thickness: number; tick: number } {
  const thickness = Math.max(1, Math.min(8, Math.round(spacing * 0.35)))
  return { thickness, tick: Math.max(thickness, Math.round(spacing * 0.78)) }
}

/** Largura das colunas: ¾ do espaçamento, até `max` (o volume do original para em 5 px). */
export function columnWidth(spacing: number, max = Infinity): number {
  return Math.max(1, Math.min(max, Math.round(spacing * 0.75)))
}

export interface PaneRect {
  top: number
  height: number
}

/** Altura de cada painel pelas proporções, com 1 px de separador entre eles. */
export function paneRects(ratios: number[], height: number): PaneRect[] {
  const n = ratios.length
  if (!n) return []
  const avail = Math.max(0, height - (n - 1))
  const total = ratios.reduce((a, b) => a + Math.max(0, b), 0) || n
  const raw = ratios.map((r) => (avail * Math.max(0, r || 0)) / total)
  const hs = raw.map(Math.floor)
  let rest = avail - hs.reduce((a, b) => a + b, 0)
  raw
    .map((r, i) => ({ f: r - Math.floor(r), i }))
    .sort((a, b) => b.f - a.f)
    .forEach(({ i }) => rest-- > 0 && hs[i]++)
  let top = 0
  return hs.map((h) => {
    const r = { top, height: h }
    top += h + 1
    return r
  })
}

/**
 * Session breaks (Settings › Chart, ligado na fábrica): índices da primeira barra de cada dia novo,
 * no intraday (os tempos são horário de parede em UTC, então a data UTC é a data do pregão).
 */
export function sessionBreakIndices(times: number[], from: number, to: number): number[] {
  const out: number[] = []
  for (let i = Math.max(1, from); i <= Math.min(to, times.length - 1); i++) {
    if (Math.floor(times[i] / DAY) !== Math.floor(times[i - 1] / DAY)) out.push(i)
  }
  return out
}

/** Uma linha da marca d'água: texto, tamanho da fonte em px e peso. */
export interface WatermarkLine {
  text: string
  size: number
  weight: number
  /** altura da linha em múltiplos do tamanho (padrão 1,25) */
  leading?: number
}

export interface WatermarkBox {
  /** canto de cima à esquerda do bloco e a âncora x de cada linha (pelo alinhamento) */
  left: number
  top: number
  width: number
  lines: { text: string; size: number; weight: number; x: number; y: number }[]
}

/** margem do bloco até a borda da área do gráfico (medida no "lab": "XOM" a ~24 px da borda) */
export const WATERMARK_PAD = 24
const WATERMARK_LEADING = 1.25

/**
 * Posição da marca d'água (Settings › Display › Watermark). X e Y em % levam o bloco da borda
 * esquerda/de cima (0%) à direita/de baixo (100%), dentro da margem; o alinhamento é o do texto
 * dentro do bloco. Medido: X 0 / Y 0 no canto de cima à esquerda ("lab"); X 100 / Y 79 embaixo à
 * direita (workspace novo). O "Placement" é só um atalho que grava alinhamento/X/Y (fica fora do motor).
 * Bloco mais largo que a área: centralizado e cortado dos dois lados, seja qual for X/alinhamento
 * (808 px e grades estreitas, s2-180/s2-74; nível 3).
 */
export function watermarkLayout(
  lines: WatermarkLine[],
  measure: (l: WatermarkLine) => number,
  plotWidth: number,
  plotHeight: number,
  xPct: number,
  yPct: number,
  alignment: 'left' | 'center' | 'right',
): WatermarkBox {
  const widths = lines.map(measure)
  const width = Math.max(0, ...widths)
  const heights = lines.map((l) => l.size * (l.leading ?? WATERMARK_LEADING))
  const height = heights.reduce((a, b) => a + b, 0)
  const clamp = (v: number) => Math.min(100, Math.max(0, v)) / 100
  const room = plotWidth - 2 * WATERMARK_PAD - width
  const left = room < 0 ? (plotWidth - width) / 2 : WATERMARK_PAD + clamp(xPct) * room
  const top = WATERMARK_PAD + clamp(yPct) * Math.max(0, plotHeight - 2 * WATERMARK_PAD - height)
  let y = top
  const out = lines.map((l, i) => {
    const x = alignment === 'left' ? left : alignment === 'right' ? left + width : left + width / 2
    const line = { ...l, x, y: y + heights[i] / 2 }
    y += heights[i]
    return line
  })
  return { left, top, width, lines: out }
}
