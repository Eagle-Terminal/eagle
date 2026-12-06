import { hitHorizontal } from './core/hitTest.ts'
import type { BarInfo } from './drawings/types.ts'
import type { Anchor, LineStyle } from './types.ts'

/**
 * Primitives: objetos desenhados por cima das séries e ancorados em (tempo, preço), com
 * hit-testing, alças para arrastar as âncoras, seleção e camadas (`zIndex`). É a base das
 * ferramentas de desenho do Marco 8b; aqui só a API e um exemplo, a linha horizontal.
 * As coordenadas da vista são pixels CSS do contêiner.
 */
export interface PrimitiveView {
  timeToX(time: number): number
  xToTime(x: number): number
  priceToY(price: number): number
  yToPrice(y: number): number
  /** área do painel, sem a escala de preço */
  left: number
  right: number
  top: number
  bottom: number
  /** índice da barra (inteiro; depois da última, o offset à direita) ↔ tempo e x */
  timeToIndex(time: number): number
  indexToTime(index: number): number
  indexToX(index: number): number
  xToIndex(x: number): number
  /** pixels por barra */
  spacing: number
  /** barra da série principal (OHLC e volume), para o ímã e as estatísticas */
  bar(index: number): BarInfo | null
  formatPrice(price: number): string
  /** casas decimais do preço (o "tick" do Price Range é 10^-digits) */
  digits: number
  /** Cores do rótulo do Measure/régua, fornecidas pelo Settings do gráfico. */
  measurementStyle?: { background: string; text: string }
}

export abstract class Primitive {
  zIndex = 0
  selected = false
  /** sob o ponteiro (alguns desenhos mostram o rótulo só assim) */
  hovered = false
  /** cor dos badges de preço e data nas escalas (as alças são sempre azuis) */
  handleColor = '#2962ff'

  readonly id: string
  anchors: Anchor[]

  constructor(id: string, anchors: Anchor[]) {
    this.id = id
    this.anchors = anchors
  }

  abstract draw(ctx: CanvasRenderingContext2D, view: PrimitiveView): void

  /** O ponto (x, y) acerta o corpo do objeto? */
  abstract hitTest(x: number, y: number, view: PrimitiveView): boolean

  /** Alças desenhadas quando selecionado (padrão: uma por âncora). */
  handles(view: PrimitiveView): { x: number; y: number }[] {
    return this.anchors.map((a) => ({ x: view.timeToX(a.time), y: view.priceToY(a.price) }))
  }

  /** Arrastar a alça `k` até (x, y). */
  moveHandle(k: number, x: number, y: number, view: PrimitiveView): void {
    this.anchors[k] = { time: view.xToTime(x), price: view.yToPrice(y) }
  }

  /** Arrastar o objeto inteiro `dx`, `dy` pixels. */
  moveBy(dx: number, dy: number, view: PrimitiveView): void {
    this.anchors = this.anchors.map((a) => ({
      time: view.xToTime(view.timeToX(a.time) + dx),
      price: view.yToPrice(view.priceToY(a.price) + dy),
    }))
  }
}

export interface HorizontalLineStyle {
  color: string
  width?: number
  lineStyle?: LineStyle
}

/** Linha horizontal num preço, de ponta a ponta do painel; a alça fica no tempo da âncora. */
export class HorizontalLine extends Primitive {
  style: HorizontalLineStyle

  constructor(id: string, anchor: Anchor, style: HorizontalLineStyle) {
    super(id, [anchor])
    this.style = style
  }

  private y(view: PrimitiveView): number {
    return view.priceToY(this.anchors[0].price)
  }

  draw(ctx: CanvasRenderingContext2D, view: PrimitiveView): void {
    const y = Math.round(this.y(view)) + 0.5
    ctx.strokeStyle = this.style.color
    ctx.lineWidth = this.style.width ?? 1
    ctx.setLineDash(this.style.lineStyle === 'dashed' ? [4, 3] : this.style.lineStyle === 'dotted' ? [1, 2] : [])
    ctx.beginPath()
    ctx.moveTo(view.left, y)
    ctx.lineTo(view.right, y)
    ctx.stroke()
    ctx.setLineDash([])
  }

  hitTest(x: number, y: number, view: PrimitiveView): boolean {
    return hitHorizontal(this.y(view), y, x, view.left, view.right)
  }

  handles(view: PrimitiveView): { x: number; y: number }[] {
    const x = Math.min(view.right - 8, Math.max(view.left + 8, view.timeToX(this.anchors[0].time)))
    return [{ x, y: this.y(view) }]
  }
}
