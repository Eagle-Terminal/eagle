import type { Chart, Region } from './chart.ts'
import type { Pane } from './model.ts'
import type { PriceScale } from './core/priceScale.ts'

/**
 * Mouse, roda e teclado do gráfico.
 * Medido no original (doc 04, Marco 8M): `+`/`=` e `-` dão zoom de ×1,15 ancorado na borda direita
 * (o offset em barras fica); ← e → rolam 1 barra.
 * Observado pelo usuário no original (comparação do 8M): a roda dá zoom ancorado na borda direita e
 * Ctrl+roda (também a pinça do touchpad) na barra sob o cursor;
 * arrastar o gráfico rola no tempo; arrastar a escala de preço estica e o duplo clique volta ao
 * automático; arrastar o eixo do tempo dá zoom como a roda; duplo clique nas datas mostra o
 * histórico inteiro, sem offset.
 * Medido no original (revisão do motor, 27/10/2026): a roda dá ×(1 − deltaY/1000) por evento, com o
 * deltaY limitado a ±100 (−10 → ×1,01; −100 e −300 → ×1,1; +100 → ×0,9).
 * Desenhado por nós: o mesmo passo no Ctrl+roda e na pinça; Shift+roda e roda
 * horizontal rolam; arrastar o gráfico também move o preço quando a escala não está no automático;
 * arrastar o separador muda a altura dos painéis.
 * Medido no original (revisão): Home = início dos dados carregados na borda esquerda; End = tempo real
 * com o offset padrão, sem mexer no zoom.
 * Desenhos: o gesto passa primeiro pelo controle dos desenhos (`drawings/controller.ts`: criar,
 * selecionar, arrastar, régua, seleção por área, desfazer); o que ele não pega rola o gráfico.
 * O zoom (roda, teclado e eixo do tempo) entra na pilha de desfazer, como no original.
 * Escalas à esquerda (Compare › New price scale, observado em 07/11/2026): arrastar a coluna estica
 * só a escala dela e o duplo clique a devolve ao automático; a roda sobre a coluna dá zoom no tempo,
 * como sobre o gráfico (observado em 10/11/2026). Desenhado por nós: o arraste vertical do gráfico
 * move todas as escalas manuais do painel.
 * Roda sobre a escala de preço da direita (observado em 10/11/2026): estica o preço em torno do centro
 * do painel e desliga o Auto, sem mexer no tempo (`priceWheelFactor`).
 * Os pontos chegam em px do contêiner; desenhos, crosshair e zoom recebem o x da área do gráfico
 * (menos `chart.plotLeft`).
 */
export const ZOOM_STEP = 1.15

export type TimeNavigation = 'left' | 'right' | 'zoomIn' | 'zoomOut'

const navigationKeys = new Map<string, TimeNavigation>([
  ['ArrowLeft', 'left'], ['ArrowRight', 'right'], ['+', 'zoomIn'], ['=', 'zoomIn'], ['-', 'zoomOut'],
])

export function navigateTime(chart: Chart, action: TimeNavigation): void {
  if (!chart.interactive || chart.viewportLocked) return
  if (action === 'left' || action === 'right') {
    chart.timeScale.scrollBars(action === 'left' ? -1 : 1)
  } else {
    chart.drawings.noteView()
    chart.timeScale.zoom(action === 'zoomIn' ? ZOOM_STEP : 1 / ZOOM_STEP, chart.plotWidth)
  }
  chart.emitView()
  chart.invalidate('all')
}
/** pixels de arrasto por fator e (desenhado por nós) */
const DRAG_SCALE = 200

/** delta máximo de um evento de roda (px): acima disso o passo não cresce (−100 e −300 dão o mesmo) */
const WHEEL_MAX = 100

/** Fator de zoom de um evento de roda: 1 − deltaY/1000, delta limitado a ±100 (um clique = ×1,1 / ×0,9); para cima aproxima. */
export function wheelFactor(deltaY: number, deltaMode: number): number {
  const px = deltaMode === 1 ? deltaY * 33.3 : deltaMode === 2 ? deltaY * 800 : deltaY
  return 1 - Math.max(-WHEEL_MAX, Math.min(WHEEL_MAX, px)) / 1000
}

/**
 * Roda sobre a escala de preço (observado em 10/11/2026, A 1D): px por unidade × (1 − deltaY/400),
 * em torno do centro do painel, também na log (−100 → ×1,25; +100 → ×0,75; −50 → ×1,125). Devolve o
 * fator da faixa para `PriceScale.stretch`. O limite de ±100 é o da roda do tempo (nosso acima disso).
 */
export function priceWheelFactor(deltaY: number, deltaMode: number): number {
  const px = deltaMode === 1 ? deltaY * 33.3 : deltaMode === 2 ? deltaY * 800 : deltaY
  return 1 / (1 - Math.max(-WHEEL_MAX, Math.min(WHEEL_MAX, px)) / 400)
}

/** Fator de um arrasto de `d` px: para a direita/baixo dá > 1. */
export function dragFactor(d: number): number {
  return Math.exp(d / DRAG_SCALE)
}

type Drag =
  | { kind: 'pan'; x: number; y: number; region: Region }
  | { kind: 'price'; y: number; scale: PriceScale }
  | { kind: 'time'; x: number }
  | { kind: 'separator'; index: number; y: number; heights: number[] }
  | { kind: 'drawing' }
  | { kind: 'line'; pane: Pane; id: string; price: number }

const CURSORS: Record<Region['kind'], string> = {
  plot: 'crosshair',
  priceAxis: 'ns-resize',
  leftAxis: 'ns-resize',
  timeAxis: 'ew-resize',
  separator: 'row-resize',
  none: 'default',
}

export function attachInteraction(chart: Chart, el: HTMLElement): () => void {
  if (el.tabIndex < 0) el.tabIndex = 0
  el.style.outline = 'none'
  el.style.touchAction = 'none'
  el.style.userSelect = 'none'
  let drag: Drag | null = null

  const local = (e: MouseEvent) => {
    const r = el.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }
  const redraw = () => chart.invalidate('all')
  const mods = (e: MouseEvent | KeyboardEvent) => ({ ctrl: e.ctrlKey || e.metaKey, shift: e.shiftKey })
  const hover = (x: number, y: number, previewBar = true) => {
    const region = chart.region(x, y)
    const px = x - chart.plotLeft
    const own = region.kind === 'plot' || drag?.kind === 'drawing' ? chart.drawings.hover(px, y) : null
    const line = !drag && !own && region.kind === 'plot' && chart.hitPriceLine(region.pane, y)
    el.style.cursor = drag?.kind === 'pan' ? 'grabbing' : drag?.kind === 'line' || line ? 'ns-resize' : own ?? (chart.viewportLocked && region.kind !== 'plot' && region.kind !== 'separator' ? 'default' : CURSORS[region.kind])
    chart.setCrosshair(region.kind === 'plot' || drag?.kind === 'pan' || drag?.kind === 'drawing' || drag?.kind === 'line' ? { x: px, y } : null, previewBar)
  }

  const onDown = (e: PointerEvent) => {
    if (!chart.interactive || e.target !== el) return
    if (e.button !== 0) return
    const { x, y } = local(e)
    const region = chart.region(x, y)
    if (region.kind === 'none') return
    try {
      el.setPointerCapture(e.pointerId)
    } catch {
      // jsdom e ponteiros sintéticos não têm captura
    }
    el.focus({ preventScroll: true })
    const line = region.kind === 'plot' ? chart.hitPriceLine(region.pane, y) : null
    if (region.kind === 'plot' && chart.drawings.pointerDown(x - chart.plotLeft, y, mods(e))) drag = { kind: 'drawing' }
    else if (region.kind === 'plot' && line) drag = { kind: 'line', pane: region.pane, id: line.dragId!, price: line.price }
    else if (chart.viewportLocked && region.kind !== 'separator') { hover(x, y); return }
    else if (region.kind === 'plot') drag = { kind: 'pan', x, y, region }
    else if (region.kind === 'priceAxis') drag = { kind: 'price', y, scale: region.pane.scale }
    else if (region.kind === 'leftAxis') drag = { kind: 'price', y, scale: region.axis.scale }
    else if (region.kind === 'timeAxis') drag = { kind: 'time', x }
    else if (region.kind === 'separator') drag = { kind: 'separator', index: region.index, y, heights: chart.panes.map((p) => p.height) }
    hover(x, y)
  }

  const onMove = (e: PointerEvent) => {
    if (!chart.interactive) return
    const { x, y } = local(e)
    // a prévia da criação e a régua seguem o mouse mesmo sem botão
    chart.drawings.pointerMove(x - chart.plotLeft, y, mods(e))
    if (chart.viewportLocked && (drag?.kind === 'pan' || drag?.kind === 'price' || drag?.kind === 'time')) drag = null
    if (drag?.kind === 'pan') {
      const moved = x !== drag.x
      chart.timeScale.pan(x - drag.x)
      const region = drag.region
      // medido no original: o preço anda dy × (1 − margens) (0,83–0,84 com as margens de 8% / 8% da fábrica)
      if (region.kind === 'plot') {
        for (const scale of [region.pane.scale, ...region.pane.leftAxes.map((a) => a.scale)]) {
          if (!scale.autoScale) scale.pan((y - drag.y) * (1 - scale.options.marginTop - scale.options.marginBottom))
        }
      }
      drag.x = x
      drag.y = y
      if (moved) chart.emitMove()
      redraw()
    } else if (drag?.kind === 'price') {
      drag.scale.stretch(dragFactor(y - drag.y))
      drag.y = y
      redraw()
    } else if (drag?.kind === 'time') {
      chart.drawings.noteView()
      chart.timeScale.zoom(dragFactor(x - drag.x), chart.plotWidth)
      drag.x = x
      chart.emitMove()
      redraw()
    } else if (drag?.kind === 'separator') {
      chart.moveSeparator(drag.index, drag.heights, y - drag.y)
    } else if (drag?.kind === 'line') {
      // o preço segue o ponteiro, em centavos (original: 125.23, 117.65); quem ouve desenha a prévia
      drag.price = Number(drag.pane.scale.yToPrice(y - drag.pane.top).toFixed(2))
      chart.emitLineDrag({ id: drag.id, price: drag.price, phase: 'move' })
    }
    hover(x, y)
  }

  const onUp = (e: PointerEvent) => {
    if (drag?.kind === 'separator') chart.emitPanes()
    if (drag?.kind === 'pan' || drag?.kind === 'time') chart.emitView()
    if (drag?.kind === 'price') chart.emitScale()
    // soltar grava (um `end` por gesto); o cancelamento do ponteiro desfaz. O Esc não cancela, como no original.
    // Soltar fora do painel da linha também desfaz: o preço ali seria extrapolado (6.10.1, desenho nosso).
    if (drag?.kind === 'line') {
      const { x, y } = local(e)
      const region = chart.region(x, y)
      const inside = 'pane' in region && region.pane === drag.pane
      chart.emitLineDrag({ id: drag.id, price: drag.price, phase: e.type === 'pointercancel' || !inside ? 'cancel' : 'end' })
    }
    if (drag?.kind === 'drawing') chart.drawings.pointerUp()
    drag = null
    try {
      el.releasePointerCapture(e.pointerId)
    } catch {
      // idem
    }
    const { x, y } = local(e)
    hover(x, y)
  }

  const onLeave = () => {
    if (!drag) chart.setCrosshair(null)
  }

  const onWheel = (e: WheelEvent) => {
    if (!chart.interactive) return
    const { x, y } = local(e)
    const region = chart.region(x, y)
    if (region.kind === 'none') return
    // listener não passivo: Ctrl+roda (e a pinça do touchpad, que chega assim) não dá zoom na página
    e.preventDefault()
    if (chart.viewportLocked) return
    const horizontal = e.shiftKey ? e.deltaY || e.deltaX : Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : 0
    if (horizontal && !e.ctrlKey) chart.timeScale.pan(-horizontal)
    // sobre a escala de preço (sem Ctrl): estica o preço, como o arrasto; as colunas da esquerda seguem no tempo (observado)
    else if (region.kind === 'priceAxis' && !e.ctrlKey) {
      // evento sem movimento (delta 0) não mexe na faixa nem desliga o Auto (6.10.1)
      const factor = priceWheelFactor(e.deltaY, e.deltaMode)
      if (factor !== 1) {
        region.pane.scale.stretch(factor)
        chart.emitScale()
      }
    }
    // sem Ctrl, âncora na borda direita; com Ctrl, na barra sob o cursor
    else {
      chart.drawings.noteView()
      chart.timeScale.zoom(wheelFactor(e.deltaY, e.deltaMode), e.ctrlKey ? Math.max(0, Math.min(x - chart.plotLeft, chart.plotWidth)) : chart.plotWidth)
    }
    if (horizontal && !e.ctrlKey || region.kind !== 'priceAxis' || e.ctrlKey) chart.emitView()
    redraw()
    // Scrolling moves the candles under a stationary cursor. Only pointer movement previews the original color.
    hover(x, y, false)
  }

  const onDblClick = (e: MouseEvent) => {
    if (!chart.interactive || e.target !== el) return
    const { x, y } = local(e)
    const region = chart.region(x, y)
    if (region.kind === 'plot') chart.drawings.doubleClick(x - chart.plotLeft, y, region.pane === chart.drawings.pane, e.ctrlKey || e.metaKey)
    else if (chart.viewportLocked) return
    else if (region.kind === 'priceAxis') {
      region.pane.autoFit()
      chart.emitScale()
    }
    else if (region.kind === 'leftAxis') {
      region.axis.scale.setAutoScale(true)
      chart.emitScale()
      redraw()
    }
    else if (region.kind === 'timeAxis') {
      chart.timeScale.fitAll()
      chart.emitView()
      redraw()
    }
  }

  const onKey = (e: KeyboardEvent) => {
    if (!chart.interactive) return
    if (!e.altKey && chart.drawings.keyDown(e)) {
      e.preventDefault()
      return
    }
    if (chart.viewportLocked || e.altKey || e.ctrlKey || e.metaKey) return
    const action = e.shiftKey && e.key.startsWith('Arrow') ? undefined : navigationKeys.get(e.key)
    if (action) {
      e.preventDefault()
      navigateTime(chart, action)
      return
    }
    if (e.key === 'End') chart.timeScale.scrollToRealtime()
    else if (e.key === 'Home') chart.timeScale.scrollToFirst()
    else return
    e.preventDefault()
    chart.emitView()
    redraw()
  }

  el.addEventListener('pointerdown', onDown)
  el.addEventListener('pointermove', onMove)
  el.addEventListener('pointerup', onUp)
  el.addEventListener('pointercancel', onUp)
  el.addEventListener('pointerleave', onLeave)
  el.addEventListener('wheel', onWheel, { passive: false })
  el.addEventListener('dblclick', onDblClick)
  el.addEventListener('keydown', onKey)
  return () => {
    el.removeEventListener('pointerdown', onDown)
    el.removeEventListener('pointermove', onMove)
    el.removeEventListener('pointerup', onUp)
    el.removeEventListener('pointercancel', onUp)
    el.removeEventListener('pointerleave', onLeave)
    el.removeEventListener('wheel', onWheel)
    el.removeEventListener('dblclick', onDblClick)
    el.removeEventListener('keydown', onKey)
  }
}
