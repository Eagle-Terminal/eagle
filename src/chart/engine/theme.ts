/**
 * Cores e medidas do gráfico, medidas nas capturas do original (docs/04-grafico.md, Marco 8M).
 * "Desenhado por nós" quando não houve medida.
 */
export const THEME = {
  background: '#ffffff',
  /** grade: só linhas verticais pontilhadas, 1 ponto a cada 5 px */
  grid: '#64748b',
  gridDash: [1, 4] as [number, number],
  /** medido na revisão do motor: `#c2cbd9` no gráfico e `#dfe3ea` sob a escala, na largura toda */
  separator: '#c2cbd9',
  separatorAxis: '#dfe3ea',
  timeAxisBackground: '#18191c',
  timeAxisBorder: '#28292d',
  timeAxisHeight: 28,
  timeAxisText: '#9a9ba1',
  priceAxisText: '#9d9ea4',
  /** largura mínima da escala de preço (59 px no original com "135.00") */
  priceAxisMinWidth: 59,
  priceAxisPadding: 8,
  fontFamily: "Inter, system-ui, -apple-system, 'Segoe UI', sans-serif",
  fontSize: 11,
  crosshair: '#cccdd0',
  crosshairLabelBackground: '#1e1f23',
  crosshairTimeText: '#d1d2d6',
  crosshairPriceText: '#ffffff',
  crosshairTimeFontSize: 12,
  crosshairTimeHeight: 22,
  crosshairTimePadding: 26,
  crosshairPriceHeight: 20,
  badgeHeight: 21,
  badgeRadius: 3,
  labelRadius: 4,
  /** texto escuro sobre badges claros (desenhado por nós: escolha pelo contraste) */
  darkText: '#131722',
} as const

/**
 * Cores que mudam com o tema do gráfico (Marco 8c). O eixo do tempo e os rótulos do crosshair são escuros
 * no "Custom" da conta e no tema de fábrica (doc 04) e claros no tema Light (8d parte 10).
 */
export interface ChartColors {
  background: string
  grid: string
  separator: string
  /** o trecho do separador sob a escala de preço */
  separatorAxis: string
  priceAxisText: string
  /** linha tracejada na virada do pregão, no intraday (Settings › Chart, "Session breaks") */
  sessionBreak: string
  timeAxisBackground: string
  timeAxisBorder: string
  timeAxisText: string
  crosshairLabelBackground: string
  crosshairTimeText: string
}

/** Tema claro da conta ("Custom", fundo branco). A cor do session break no claro não foi vista. */
export const LIGHT_COLORS: ChartColors = {
  background: THEME.background,
  grid: THEME.grid,
  separator: THEME.separator,
  separatorAxis: THEME.separatorAxis,
  priceAxisText: THEME.priceAxisText,
  sessionBreak: '#c8cad0', // desenhado por nós
  timeAxisBackground: THEME.timeAxisBackground,
  timeAxisBorder: THEME.timeAxisBorder,
  timeAxisText: THEME.timeAxisText,
  crosshairLabelBackground: THEME.crosshairLabelBackground,
  crosshairTimeText: THEME.crosshairTimeText,
}

/** Tema Light: eixo branco, borda, texto e rótulos do crosshair medidos no "lab" do original (p10-32); texto branco do rótulo do tempo a olho. */
export const LIGHT_THEME_COLORS: ChartColors = {
  ...LIGHT_COLORS,
  timeAxisBackground: '#ffffff',
  timeAxisBorder: '#d5dde7',
  timeAxisText: '#64748b',
  crosshairLabelBackground: '#334155',
  crosshairTimeText: '#ffffff',
}

/**
 * Tema de fábrica, "Lab Dark" (no original "Deepvue Dark"): fundo `#111214` no gráfico e na escala,
 * session break `#3e3e42` (medidos). Grade e separador no escuro: desenhados por nós (a fábrica não
 * tem grade; o separador escuro não foi medido).
 */
export const LAB_DARK_COLORS: ChartColors = {
  background: '#111214',
  grid: '#3a3b40',
  separator: '#2e2f34',
  separatorAxis: '#2e2f34',
  priceAxisText: THEME.priceAxisText,
  sessionBreak: '#3e3e42',
  timeAxisBackground: THEME.timeAxisBackground,
  timeAxisBorder: THEME.timeAxisBorder,
  timeAxisText: THEME.timeAxisText,
  crosshairLabelBackground: THEME.crosshairLabelBackground,
  crosshairTimeText: THEME.crosshairTimeText,
}

/** Luminância relativa de "#rrggbb" (0 a 1). */
export function luminance(hex: string): number {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(hex)
  if (!m) return 0
  const [r, g, b] = [m[1], m[2], m[3]].map((h) => {
    const c = parseInt(h, 16) / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** Texto legível sobre `bg`: escuro nos fundos claros (amarelo, ciano, laranja `#f86000`, 0,28), branco nos outros (verde `#089981`, 0,25), como nos badges do original. */
export function textOn(bg: string): string {
  return luminance(bg) > 0.27 ? THEME.darkText : '#ffffff'
}

/** Escurece "#rrggbb" por `f` (0 a 1); usado no segmento "Pre"/"Post" do badge. */
export function darken(hex: string, f: number): string {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(hex)
  if (!m) return hex
  return `#${[m[1], m[2], m[3]].map((h) => Math.round(parseInt(h, 16) * (1 - f)).toString(16).padStart(2, '0')).join('')}`
}
