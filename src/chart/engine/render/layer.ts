/**
 * Uma camada de canvas do gráfico, no tamanho do contêiner e na densidade da tela
 * (devicePixelRatio). As camadas ficam empilhadas: fundo e grade, séries, crosshair e desenhos.
 * Sem contexto 2D (jsdom nos testes do clone), a camada existe mas não desenha nada.
 */
export class Layer {
  readonly canvas: HTMLCanvasElement
  readonly ctx: CanvasRenderingContext2D | null
  width = 0
  height = 0
  dpr = 1
  /**
   * Início da área do gráfico em pixels do dispositivo: as colunas das escalas à esquerda ficam
   * antes dele, em x negativo. `css()` e `device()` desenham já transladados.
   */
  originX = 0

  constructor(parent: HTMLElement, z: number, name: string) {
    const c = parent.ownerDocument.createElement('canvas')
    c.dataset.layer = name
    c.style.cssText = `position:absolute;left:0;top:0;z-index:${z};pointer-events:none;display:block`
    parent.appendChild(c)
    this.canvas = c
    let ctx: CanvasRenderingContext2D | null = null
    try {
      ctx = c.getContext('2d')
    } catch {
      ctx = null
    }
    this.ctx = ctx
  }

  resize(width: number, height: number, dpr: number): void {
    this.width = width
    this.height = height
    this.dpr = dpr
    this.canvas.width = Math.max(1, Math.round(width * dpr))
    this.canvas.height = Math.max(1, Math.round(height * dpr))
    this.canvas.style.width = `${width}px`
    this.canvas.style.height = `${height}px`
    this.canvas.style.display = 'block'
  }

  /** Sem nada para mostrar: devolve a memória e sai da composição da página até o próximo `resize`. */
  release(): void {
    if (!this.width && this.canvas.style.display === 'none') return
    this.width = 0
    this.height = 0
    this.canvas.width = 0
    this.canvas.height = 0
    this.canvas.style.display = 'none'
  }

  /** Coordenadas em pixels CSS (texto e formas que não precisam de alinhamento ao pixel). */
  css(): CanvasRenderingContext2D | null {
    this.ctx?.setTransform(this.dpr, 0, 0, this.dpr, this.originX, 0)
    return this.ctx
  }

  /** Coordenadas em pixels do dispositivo (barras e linhas nítidas). */
  device(): CanvasRenderingContext2D | null {
    this.ctx?.setTransform(1, 0, 0, 1, this.originX, 0)
    return this.ctx
  }

  /** Limpa tudo ou só a faixa vertical [x0, x1) em pixels CSS da área do gráfico (x0 < 0 entra nas colunas da esquerda). */
  clear(x0 = -Infinity, x1 = Infinity): void {
    const ctx = this.ctx
    if (!ctx) return
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    const a = Math.max(0, Math.floor(x0 * this.dpr) + this.originX)
    const b = Math.min(this.canvas.width, Math.ceil(x1 * this.dpr) + this.originX)
    if (b > a) ctx.clearRect(a, 0, b - a, this.canvas.height)
    // quem chamou pode seguir desenhando em pixels do dispositivo, já na origem da área
    ctx.setTransform(1, 0, 0, 1, this.originX, 0)
  }

  remove(): void {
    this.canvas.width = 0
    this.canvas.height = 0
    this.canvas.remove()
  }
}

const widths = new Map<string, number>()
const MAX_TEXT_WIDTHS = 4096

/** Largura do texto com cache por fonte (limpo quando a fonte termina de carregar). */
export function textWidth(ctx: CanvasRenderingContext2D, font: string, text: string): number {
  const key = `${font}|${text}`
  let w = widths.get(key)
  if (w === undefined) {
    ctx.font = font
    w = ctx.measureText(text).width
    if (widths.size >= MAX_TEXT_WIDTHS) {
      const oldest = widths.keys().next()
      if (!oldest.done) widths.delete(oldest.value)
    }
    widths.set(key, w)
  }
  return w
}

export function clearTextCache(): void {
  widths.clear()
}

export const font = (weight: number, size: number, family: string) => `${weight} ${size}px ${family}`

/** Mask the underlying axis ticks with the chart surface, then outline the label. */
export function axisBox(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: string, background: string): void {
  roundRect(ctx, x + 0.5, y + 0.5, w - 1, h - 1, 1)
  ctx.fillStyle = background
  ctx.fill()
  ctx.lineWidth = 1
  ctx.strokeStyle = color
  ctx.stroke()
  ctx.fillStyle = color
}

export function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2))
  ctx.beginPath()
  ctx.moveTo(x + rr, y)
  ctx.arcTo(x + w, y, x + w, y + h, rr)
  ctx.arcTo(x + w, y + h, x, y + h, rr)
  ctx.arcTo(x, y + h, x, y, rr)
  ctx.arcTo(x, y, x + w, y, rr)
  ctx.closePath()
}
