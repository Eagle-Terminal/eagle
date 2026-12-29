import type { Chart } from '../chart.ts'
import type { Pane } from '../model.ts'
import type { Primitive, PrimitiveView } from '../primitives.ts'
import type { Anchor } from '../types.ts'
import { Drawing, newDrawingId } from './drawing.ts'
import { magnetPrice, rectOf, straighten, type MagnetMode, type Pt, type Rect } from './geometry.ts'
import { drawShape } from './render.ts'
import { TOOLS } from './tools.ts'
import type { DrawingOptions, DrawingSpec, DrawingStyle, ToolId } from './types.ts'

/**
 * Interação dos desenhos, observada no original (doc 04: demonstrações do usuário e "Parte 1"):
 * - criar é clique, mover, clique, com prévia tracejada; o desenho novo sai selecionado e a
 *   ferramenta volta ao Cursor (o Quick Draw a mantém; o Text continua ativo);
 * - clique seleciona; Ctrl+clique soma à seleção; Ctrl+arrastar no vazio seleciona por área
 *   (retângulo azul tracejado); Ctrl+arrastar sobre um desenho duplica (a cópia sai com o mouse);
 * - travado: seleciona, mas não se move (arrastar move o gráfico);
 * - Shift+clique abre a régua; o segundo clique a fixa; o próximo clique ou Esc a tira;
 * - ímã: Weak perto de O/H/L/C, Strong sempre; Ctrl liga o Strong na hora;
 * - Delete apaga sem confirmação; Ctrl+Z/Ctrl+Y desfazem e refazem, numa pilha só com o zoom e o
 *   timeframe (o clone empurra a troca de timeframe com `push`).
 * Desenhado por nós: o limite de 100 passos da pilha, a junção dos passos de zoom em menos de
 * 800 ms, os cursores exatos, Esc tirando a seleção, e o Shift prendendo o segmento a 0°, 45° ou
 * 90° — ao fechar o desenho e ao arrastar uma das duas pontas depois (`STRAIGHT_TOOLS`).
 */
export type DrawingEvent =
  | { type: 'create'; drawing: Drawing }
  | { type: 'change'; drawings: Drawing[] }
  | { type: 'delete'; drawings: Drawing[] }
  | { type: 'restore'; drawings: Drawing[] }
  | { type: 'reorder'; drawing: Drawing; to: 'front' | 'back' }
  | { type: 'select'; ids: string[] }
  | { type: 'tool'; tool: ToolId | null }
  | { type: 'edit'; drawing: Drawing }
  | { type: 'editText'; drawing: Drawing; isNew: boolean }
  | { type: 'ruler'; active: boolean }

export interface UndoEntry {
  drawingIds?: readonly string[]
  undo(): void
  redo(): void
}

export interface Mods {
  ctrl: boolean
  shift: boolean
}

type Overrides = { style?: Partial<DrawingStyle>; options?: Partial<DrawingOptions> }

type Drag =
  | { kind: 'move'; items: { d: Primitive; start: Anchor[] }[]; x: number; y: number; moved: boolean; duplicate: boolean; toggle: Primitive | null }
  | { kind: 'handle'; d: Primitive; k: number; before: DrawingSpec | null; moved: boolean }
  | { kind: 'area'; x0: number; y0: number; x1: number; y1: number }

/** Onde o Shift prende o segmento a 0°, 45° ou 90°: as de duas pontas e a base dos canais. */
const STRAIGHT_TOOLS = new Set<ToolId>([
  'trendline', 'extendedLine', 'ray', 'infoLine', 'arrow', 'measure', 'parallelChannel', 'fibChannel', 'flatTopBottom',
])

const MAX_UNDO = 100
const VIEW_MERGE_MS = 800
const AREA_FILL = 'rgba(41, 98, 255, 0.08)'
const AREA_STROKE = '#2962FF'

type DrawingHost = Pick<Chart, 'view' | 'invalidate' | 'selected' | 'emitPrimitive' | 'hitPrimitive'> & Partial<Pick<Chart, 'timeScale' | 'viewportLocked'>>

export class DrawingController {
  /** painel dos desenhos (o de preço) */
  pane: Pane | null = null
  tool: ToolId | null = null
  quickDraw = false
  magnet: MagnetMode = 'off'
  /** gráfico HLC: o ímã ignora a abertura */
  hlcMagnet = false
  lockAll = false
  hideAll = false
  hideAnnotations = false
  /** timeframe do gráfico, para a aba Visibility dos desenhos */
  timeframe: string | null = null
  /** estilo guardado por ferramenta (o clone fornece; o original guarda o último usado na conta) */
  overridesFor: (tool: ToolId) => Overrides = () => ({})
  readonly selection = new Set<Primitive>()
  private creating: Drawing | null = null
  private placed = 0
  private ruler: { d: Drawing; fixed: boolean } | null = null
  private drag: Drag | null = null
  private undoStack: UndoEntry[] = []
  private redoStack: UndoEntry[] = []
  private lastView: { entry: UndoEntry; at: number } | null = null
  private readonly listeners = new Set<(e: DrawingEvent) => void>()
  /** Ctrl+C / Ctrl+V (ajuda de atalhos do original); colar põe a cópia no mesmo lugar (desenhado por nós) */
  private clipboard: DrawingSpec[] = []

  private readonly chart: DrawingHost

  constructor(chart: DrawingHost) {
    this.chart = chart
  }

  on(cb: (e: DrawingEvent) => void): () => void {
    this.listeners.add(cb)
    return () => this.listeners.delete(cb)
  }

  private emit(e: DrawingEvent): void {
    for (const cb of this.listeners) cb(e)
  }

  private view(): PrimitiveView | null {
    return this.pane ? this.chart.view(this.pane) : null
  }

  /** Desenhos do painel (o que não é `Drawing`, como a `HorizontalLine` de exemplo, fica de fora). */
  drawings(): Drawing[] {
    return (this.pane?.primitives ?? []).filter((p): p is Drawing => p instanceof Drawing)
  }

  find(id: string): Drawing | undefined {
    return this.drawings().find((d) => d.id === id)
  }

  // --- estado ------------------------------------------------------------------------------------

  setTool(tool: ToolId | null): void {
    if (this.creating) this.cancelCreate()
    if (tool === this.tool) return
    this.tool = tool
    if (tool) this.select([])
    this.emit({ type: 'tool', tool })
    this.chart.invalidate('drawings')
  }

  /** Troca os desenhos (abrir um símbolo): sem desfazer, sem eventos de gravação. */
  load(specs: DrawingSpec[], changedIds?: ReadonlySet<string>): void {
    const pane = this.pane
    if (!pane) return
    this.cancelCreate()
    this.select([])
    const reusable = new Map<string, Drawing>()
    for (const d of this.drawings()) {
      if (changedIds && !changedIds.has(d.id)) reusable.set(d.id, d)
      pane.removePrimitive(d)
    }
    specs.forEach((s, i) => {
      const d = reusable.get(s.id) ?? new Drawing(s)
      d.zIndex = i
      this.decorate(d)
      pane.addPrimitive(d)
    })
    const keep = (e: UndoEntry) => !e.drawingIds || (changedIds && !e.drawingIds.some((id) => changedIds.has(id)))
    this.undoStack = this.undoStack.filter(keep)
    this.redoStack = this.redoStack.filter(keep)
    this.chart.invalidate('drawings')
  }

  /** Aplica Hide All / Hide All Annotations ao desenho. */
  private decorate(d: Drawing): void {
    d.suppressed = this.hideAll || (this.hideAnnotations && d.type === 'text')
    d.annotationsHidden = this.hideAnnotations
    const on = d.options.visibleOn
    d.offTimeframe = !!on && this.timeframe !== null && !on.includes(this.timeframe)
  }

  setTimeframe(tf: string): void {
    this.timeframe = tf
    for (const d of this.drawings()) this.decorate(d)
    this.select(this.selected().filter((d) => !d.invisible))
    this.chart.invalidate('drawings')
  }

  setFlags(flags: Partial<Pick<DrawingController, 'hideAll' | 'hideAnnotations' | 'lockAll' | 'quickDraw' | 'magnet'>>): void {
    Object.assign(this, flags)
    for (const d of this.drawings()) this.decorate(d)
    if (this.hideAll) this.select([])
    this.chart.invalidate('drawings')
  }

  // --- seleção -----------------------------------------------------------------------------------

  select(items: Primitive[]): void {
    const same = items.length === this.selection.size && items.every((p) => this.selection.has(p))
    if (same) return
    for (const p of this.selection) p.selected = false
    this.selection.clear()
    for (const p of items) {
      p.selected = true
      this.selection.add(p)
    }
    // compatível com o `selected` único do gráfico e o evento `primitive`
    const first = items.length === 1 ? items[0] : null
    this.chart.selected = first
    this.chart.emitPrimitive('select', first?.id ?? null)
    this.emit({ type: 'select', ids: items.map((p) => p.id) })
    this.chart.invalidate('drawings')
  }

  selectIds(ids: string[]): void {
    this.select(this.drawings().filter((d) => ids.includes(d.id)))
  }

  selected(): Drawing[] {
    return [...this.selection].filter((p): p is Drawing => p instanceof Drawing)
  }

  // --- desfazer ----------------------------------------------------------------------------------

  /** Passo novo na pilha única de desfazer (o clone usa para a troca de timeframe). */
  push(entry: UndoEntry): void {
    this.undoStack.push(entry)
    if (this.undoStack.length > MAX_UNDO) this.undoStack.shift()
    this.redoStack = []
    this.lastView = null
  }

  undo(): boolean {
    if (!this.canUndo) return false
    const index = this.chart.viewportLocked ? this.undoStack.findLastIndex(e => !!e.drawingIds) : this.undoStack.length - 1
    const [e] = this.undoStack.splice(index, 1)
    e.undo()
    this.redoStack.push(e)
    this.lastView = null
    return true
  }

  redo(): boolean {
    if (!this.canRedo) return false
    const index = this.chart.viewportLocked ? this.redoStack.findLastIndex(e => !!e.drawingIds) : this.redoStack.length - 1
    const [e] = this.redoStack.splice(index, 1)
    e.redo()
    this.undoStack.push(e)
    return true
  }

  get canUndo(): boolean {
    return this.chart.viewportLocked ? this.undoStack.some(e => !!e.drawingIds) : this.undoStack.length > 0
  }

  get canRedo(): boolean {
    return this.chart.viewportLocked ? this.redoStack.some(e => !!e.drawingIds) : this.redoStack.length > 0
  }

  /** Antes de um zoom: guarda a vista (passos seguidos em menos de 800 ms viram um só). */
  noteView(): void {
    const ts = this.chart.timeScale
    if (!ts) return
    const now = performance.now()
    if (this.lastView && now - this.lastView.at < VIEW_MERGE_MS) {
      this.lastView.at = now
      return
    }
    const before = { spacing: ts.spacing, rightOffset: ts.rightOffset }
    let after = before
    const apply = (v: typeof before) => {
      ts.spacing = v.spacing
      ts.rightOffset = v.rightOffset
      this.chart.invalidate('all')
    }
    const entry: UndoEntry = {
      undo: () => {
        after = { spacing: ts.spacing, rightOffset: ts.rightOffset }
        apply(before)
      },
      redo: () => apply(after),
    }
    this.push(entry)
    this.lastView = { entry, at: now }
  }

  private pushDrawing(drawings: Drawing[], entry: UndoEntry): void {
    this.push({ ...entry, drawingIds: drawings.map((d) => d.id) })
  }

  // --- operações (barra flutuante, diálogo, Tree, atalhos) -----------------------------------------

  /** Muda desenhos (estilo, texto, Lock, Hide…) com um passo de desfazer e o evento `change`. */
  update(ids: string[], fn: (d: Drawing) => void): void {
    const ds = this.drawings().filter((d) => ids.includes(d.id))
    if (!ds.length) return
    const before = ds.map((d) => d.toSpec())
    ds.forEach(fn)
    ds.forEach((d) => this.decorate(d))
    const after = ds.map((d) => d.toSpec())
    const apply = (specs: DrawingSpec[]) => {
      specs.forEach((s, i) => ds[i].assign(s))
      ds.forEach((d) => this.decorate(d))
      this.emit({ type: 'change', drawings: ds })
      this.chart.invalidate('drawings')
    }
    this.pushDrawing(ds, { undo: () => apply(before), redo: () => apply(after) })
    this.emit({ type: 'change', drawings: ds })
    this.chart.invalidate('drawings')
  }

  /** Apaga (Delete, lixeira, Tree, Clear All). Travados ficam. */
  remove(ids: string[]): void {
    const pane = this.pane
    if (!pane) return
    const all = this.drawings()
    const ds = all.filter((d) => ids.includes(d.id) && !d.locked)
    if (!ds.length) return
    const z = ds.map((d) => all.indexOf(d))
    const take = () => {
      for (const d of ds) {
        pane.removePrimitive(d)
        this.selection.delete(d)
        d.selected = false
      }
      if (this.chart.selected && ds.includes(this.chart.selected as Drawing)) this.chart.selected = null
      this.emit({ type: 'delete', drawings: ds })
      this.emit({ type: 'select', ids: [...this.selection].map((p) => p.id) })
      this.chart.invalidate('drawings')
    }
    const put = () => {
      ds.forEach((d, i) => this.insertAt(d, z[i]))
      this.emit({ type: 'restore', drawings: ds })
      this.chart.invalidate('drawings')
    }
    this.pushDrawing(ds, { undo: put, redo: take })
    take()
  }

  /** Põe o desenho na camada `z` (de baixo para cima). */
  private insertAt(d: Drawing, z: number): void {
    const pane = this.pane!
    const list = this.drawings().filter((x) => x !== d)
    list.splice(Math.min(z, list.length), 0, d)
    list.forEach((x, i) => (x.zIndex = i))
    this.decorate(d)
    if (!pane.primitives.includes(d)) pane.addPrimitive(d)
    else pane.primitives.sort((a, b) => a.zIndex - b.zIndex)
  }

  /** Camada do desenho na lista (para gravar com o `zIndex` no desfazer). */
  layerOf(d: Drawing): number {
    return this.drawings().indexOf(d)
  }

  /** Bring to front / Send to back. */
  reorder(id: string, to: 'front' | 'back'): void {
    const d = this.find(id)
    if (!d) return
    const from = this.layerOf(d)
    const move = (z: number, dir: 'front' | 'back') => {
      this.insertAt(d, z)
      this.emit({ type: 'reorder', drawing: d, to: dir })
      this.chart.invalidate('drawings')
    }
    this.pushDrawing([d], { undo: () => move(from, from === 0 ? 'back' : 'front'), redo: () => move(to === 'front' ? Infinity : 0, to) })
    move(to === 'front' ? Infinity : 0, to)
  }

  /** Duplicate (⋮): a cópia sai ao lado e fica selecionada (o deslocamento é nosso). */
  duplicate(ids: string[], dx = 20, dy = 20): Drawing[] {
    const view = this.view()
    if (!view) return []
    const copies = this.drawings()
      .filter((d) => ids.includes(d.id))
      .map((d) => {
        const c = new Drawing({ ...d.toSpec(), id: newDrawingId(), locked: false })
        c.translate(c.anchors.map((p) => ({ ...p })), dx, dy, view)
        return c
      })
    for (const c of copies) this.add(c)
    this.select(copies)
    return copies
  }

  /** Acrescenta um desenho pronto (com desfazer e o evento `create`). */
  add(d: Drawing): void {
    const pane = this.pane
    if (!pane) return
    d.preview = false
    this.insertAt(d, Infinity)
    this.emit({ type: 'create', drawing: d })
    this.pushDrawing([d], {
      undo: () => {
        pane.removePrimitive(d)
        this.selection.delete(d)
        d.selected = false
        this.emit({ type: 'delete', drawings: [d] })
        this.chart.invalidate('drawings')
      },
      redo: () => {
        this.insertAt(d, Infinity)
        this.emit({ type: 'restore', drawings: [d] })
        this.chart.invalidate('drawings')
      },
    })
  }

  // --- criação -----------------------------------------------------------------------------------

  /** Ponto do cursor com o ímã (do Magnet ou do Ctrl). */
  anchorAt(x: number, y: number, ctrl: boolean): Anchor {
    const view = this.view()!
    const i = view.xToIndex(x)
    const mode: MagnetMode = ctrl ? 'strong' : this.magnet
    const snap = magnetPrice(y, view.bar(i), view.priceToY, mode, this.hlcMagnet)
    return { time: view.indexToTime(i), price: snap ?? view.yToPrice(y) }
  }

  /**
   * Ponto preso a 0°, 45° ou 90° em relação a `from`, com o x na barra como em `anchorAt`. O ímã
   * fica de fora: arredondar o preço na máxima ou na mínima da barra entortaria a reta.
   */
  private straightAnchor(x: number, y: number, from: Anchor): Anchor {
    const view = this.view()!
    const onBar = (px: number) => view.timeToX(view.indexToTime(view.xToIndex(px)))
    const a = { x: view.timeToX(from.time), y: view.priceToY(from.price) }
    const p = straighten(a, { x: onBar(x), y })
    return {
      time: p.x === a.x ? from.time : view.indexToTime(view.xToIndex(p.x)),
      price: p.y === a.y ? from.price : view.yToPrice(p.y),
    }
  }

  /** Ponto da criação: com o Shift, a segunda ponta sai reta a partir da primeira. */
  private createPoint(x: number, y: number, mods: Mods): Anchor {
    const d = this.creating!
    const from = d.anchors[this.placed - 1]
    return mods.shift && this.placed === 1 && from && STRAIGHT_TOOLS.has(d.type)
      ? this.straightAnchor(x, y, from)
      : this.anchorAt(x, y, mods.ctrl)
  }

  private startCreate(x: number, y: number, mods: Mods): void {
    const tool = this.tool!
    const p = this.anchorAt(x, y, mods.ctrl)
    const clicks = TOOLS[tool].clicks
    const d = Drawing.create(tool, clicks === 1 ? [p] : [p, { ...p }], this.overridesFor(tool))
    if (clicks === 1) return this.finishCreate(d)
    d.preview = true
    this.creating = d
    this.placed = 1
    this.chart.invalidate('drawings')
  }

  private placePoint(x: number, y: number, mods: Mods): void {
    const d = this.creating!
    d.anchors[this.placed] = this.createPoint(x, y, mods)
    this.placed++
    if (this.placed >= TOOLS[d.type].clicks) return this.finishCreate(d)
    d.anchors.push({ ...d.anchors[this.placed - 1] })
  }

  private finishCreate(d: Drawing): void {
    this.creating = null
    this.placed = 0
    this.add(d)
    this.select([d])
    if (d.type === 'text') {
      this.emit({ type: 'editText', drawing: d, isNew: true })
      return
    }
    if (!this.quickDraw) this.setTool(null)
  }

  cancelCreate(): void {
    if (!this.creating) return
    this.creating = null
    this.placed = 0
    this.chart.invalidate('drawings')
  }

  get isCreating(): boolean {
    return this.creating !== null
  }

  // --- régua (Shift) -----------------------------------------------------------------------------

  private startRuler(x: number, y: number, mods: Mods): void {
    const p = this.anchorAt(x, y, mods.ctrl)
    this.ruler = { d: Drawing.create('measure', [p, { ...p }], {}, 'ruler'), fixed: false }
    this.emit({ type: 'ruler', active: true })
    this.chart.invalidate('drawings')
  }

  clearRuler(): void {
    if (!this.ruler) return
    this.ruler = null
    this.emit({ type: 'ruler', active: false })
    this.chart.invalidate('drawings')
  }

  // --- ponteiro ----------------------------------------------------------------------------------

  /**
   * Ponteiro pressionado na área do gráfico. Devolve `true` se o controle fica com o gesto
   * (o gráfico não rola); `false` deixa o gráfico rolar (vazio, ou desenho travado).
   */
  pointerDown(x: number, y: number, mods: Mods): boolean {
    if (!this.pane) return false
    // régua fixa: o próximo clique só a tira
    if (this.ruler?.fixed) {
      this.clearRuler()
      return true
    }
    if (this.ruler) {
      this.ruler.d.anchors[1] = this.anchorAt(x, y, mods.ctrl)
      this.ruler.fixed = true
      this.chart.invalidate('drawings')
      return true
    }
    if (this.creating) {
      this.placePoint(x, y, mods)
      return true
    }
    const hit = this.chart.hitPrimitive(x, y)
    if (this.tool) {
      // com o Text ativo, clicar num texto existente o seleciona e volta ao Cursor
      if (this.tool === 'text' && hit?.primitive instanceof Drawing && hit.primitive.type === 'text') {
        this.setTool(null)
        this.select([hit.primitive])
        return true
      }
      this.startCreate(x, y, mods)
      return true
    }
    if (mods.shift && !hit) {
      this.startRuler(x, y, mods)
      return true
    }
    if (!hit) {
      if (mods.ctrl) {
        this.drag = { kind: 'area', x0: x, y0: y, x1: x, y1: y }
        return true
      }
      this.select([])
      return false
    }
    const prim = hit.primitive
    const locked = this.lockAll || (prim instanceof Drawing && prim.locked)
    if (mods.ctrl) {
      // Ctrl+clique soma à seleção; Ctrl+arrastar duplica (decidido no movimento)
      this.drag = { kind: 'move', items: [{ d: prim, start: prim.anchors.map((p) => ({ ...p })) }], x, y, moved: false, duplicate: true, toggle: prim }
      return true
    }
    if (!this.selection.has(prim)) this.select([prim])
    if (locked) return false
    if (hit.handle >= 0 && this.selection.size === 1) {
      this.drag = { kind: 'handle', d: prim, k: hit.handle, before: prim instanceof Drawing ? prim.toSpec() : null, moved: false }
      return true
    }
    const items = [...this.selection]
      .filter((p) => !(p instanceof Drawing && p.locked))
      .map((d) => ({ d, start: d.anchors.map((p) => ({ ...p })) }))
    this.drag = { kind: 'move', items, x, y, moved: false, duplicate: false, toggle: null }
    return true
  }

  pointerMove(x: number, y: number, mods: Mods): boolean {
    const view = this.view()
    if (!view) return false
    if (this.ruler && !this.ruler.fixed) {
      this.ruler.d.anchors[1] = this.anchorAt(x, y, mods.ctrl)
      this.chart.invalidate('drawings')
    }
    if (this.creating) {
      this.creating.anchors[this.placed] = this.createPoint(x, y, mods)
      this.chart.invalidate('drawings')
    }
    const drag = this.drag
    if (!drag) return false
    if (drag.kind === 'area') {
      drag.x1 = x
      drag.y1 = y
      this.chart.invalidate('drawings')
      return true
    }
    if (drag.kind === 'handle') {
      if (!drag.moved && drag.d instanceof Drawing) drag.before = drag.d.toSpec()
      // a ponta oposta do segmento é a referência do Shift; as outras alças não têm uma
      const from = mods.shift && drag.k <= 1 && drag.d instanceof Drawing && STRAIGHT_TOOLS.has(drag.d.type)
        ? drag.d.anchors[1 - drag.k] : undefined
      const p = from ? this.straightAnchor(x, y, from) : this.anchorAt(x, y, mods.ctrl)
      drag.d.moveHandle(drag.k, view.timeToX(p.time), view.priceToY(p.price), view)
      drag.moved = true
      this.chart.invalidate('drawings')
      return true
    }
    if (!drag.moved && Math.hypot(x - drag.x, y - drag.y) < 2) return true
    if (!drag.moved && drag.duplicate) {
      // Ctrl+arrastar sobre um desenho: a cópia sai com o mouse e o original fica
      const copies = drag.items.flatMap(({ d }) => (d instanceof Drawing ? [new Drawing({ ...d.toSpec(), id: newDrawingId(), locked: false })] : []))
      for (const c of copies) this.add(c)
      this.select(copies)
      drag.items = copies.map((d) => ({ d, start: d.anchors.map((p) => ({ ...p })) }))
      drag.toggle = null
    }
    if (!drag.moved) for (const it of drag.items) if (it.d instanceof Drawing) (it as { before?: DrawingSpec }).before = it.d.toSpec()
    drag.moved = true
    for (const it of drag.items) {
      if (it.d instanceof Drawing) it.d.translate(it.start, x - drag.x, y - drag.y, view)
      else {
        it.d.anchors = it.start.map((p) => ({ ...p }))
        it.d.moveBy(x - drag.x, y - drag.y, view)
      }
    }
    this.chart.invalidate('drawings')
    return true
  }

  pointerUp(): void {
    const drag = this.drag
    this.drag = null
    if (!drag) return
    if (drag.kind === 'area') {
      const view = this.view()
      const area = rectOf({ x: drag.x0, y: drag.y0 }, { x: drag.x1, y: drag.y1 })
      const found = view && area.right - area.left > 2 ? this.drawings().filter((d) => d.intersects(area, view)) : []
      if (found.length) this.select(found)
      this.chart.invalidate('drawings')
      return
    }
    if (drag.kind === 'handle') {
      if (!drag.moved) return
      this.chart.emitPrimitive('change', drag.d.id)
      if (drag.d instanceof Drawing && drag.before) this.recordMove([drag.d], [drag.before])
      return
    }
    if (!drag.moved) {
      if (drag.toggle) {
        const next = new Set(this.selection)
        if (next.has(drag.toggle)) next.delete(drag.toggle)
        else next.add(drag.toggle)
        this.select([...next])
      }
      return
    }
    for (const it of drag.items) this.chart.emitPrimitive('change', it.d.id)
    const ds = drag.items.map((it) => it.d).filter((d): d is Drawing => d instanceof Drawing)
    const befores = drag.items.map((it) => (it as { before?: DrawingSpec }).before).filter((b): b is DrawingSpec => !!b)
    if (ds.length && befores.length === ds.length) this.recordMove(ds, befores)
  }

  /** Cancela o gesto sem gravar. O Static usa isso ao sair do painel ou trocar sua geometria. */
  cancelPointer(): void {
    const drag = this.drag
    this.drag = null
    if (drag?.kind === 'handle' && drag.before && drag.d instanceof Drawing) drag.d.assign(drag.before)
    if (drag?.kind === 'move') {
      for (const { d, start } of drag.items) d.anchors = start
    }
    this.cancelCreate()
    this.clearRuler()
    this.chart.invalidate('drawings')
  }

  /** Fim de arrasto: o passo de desfazer e o evento `change` (o original grava no fim do arrasto). */
  private recordMove(ds: Drawing[], before: DrawingSpec[]): void {
    const after = ds.map((d) => d.toSpec())
    const apply = (specs: DrawingSpec[]) => {
      specs.forEach((s, i) => ds[i].assign(s))
      this.emit({ type: 'change', drawings: ds })
      this.chart.invalidate('drawings')
    }
    this.pushDrawing(ds, { undo: () => apply(before), redo: () => apply(after) })
    this.emit({ type: 'change', drawings: ds })
  }

  /** Passa o mouse: marca o desenho sob o cursor e devolve o cursor (ou `null` para o padrão). */
  hover(x: number, y: number): string | null {
    if (this.tool || this.creating || this.ruler) return 'crosshair'
    if (this.drag?.kind === 'move' && this.drag.moved) return 'grabbing'
    if (this.drag?.kind === 'handle') return 'nwse-resize'
    const hit = this.drag ? null : this.chart.hitPrimitive(x, y)
    const prim = hit?.primitive ?? null
    for (const d of this.drawings()) {
      const h = d === prim
      if (d.hovered !== h) {
        d.hovered = h
        this.chart.invalidate('drawings')
      }
    }
    if (!hit) return null
    const locked = this.lockAll || (prim instanceof Drawing && prim.locked)
    if (locked) return 'default'
    if (hit.handle >= 0) return 'nwse-resize'
    return prim instanceof Drawing && prim.type === 'text' ? 'move' : 'grab'
  }

  /** Edit an existing drawing, or measure from an empty point on the price pane. */
  doubleClick(x: number, y: number, measure = false, snap = false): boolean {
    const hit = this.chart.hitPrimitive(x, y)
    if (!(hit?.primitive instanceof Drawing)) {
      if (!hit && measure && !this.tool && !this.creating && !this.ruler && this.pane) {
        this.startRuler(x, y, { ctrl: snap, shift: false })
        return true
      }
      return false
    }
    if (hit.primitive.locked || this.lockAll) return false
    this.select([hit.primitive])
    this.emit({ type: 'edit', drawing: hit.primitive })
    return true
  }

  /** Teclas com o foco no gráfico. Devolve `true` se tratou. */
  keyDown(e: { key: string; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }): boolean {
    const mod = e.ctrlKey || e.metaKey
    const k = e.key.toLowerCase()
    if (mod && k === 'z' && !e.shiftKey) return this.undo() || true
    if (mod && (k === 'y' || (k === 'z' && e.shiftKey))) return this.redo() || true
    if (mod && k === 'c' && this.selection.size) {
      this.clipboard = this.selected().map((d) => d.toSpec())
      return true
    }
    if (mod && k === 'v' && this.clipboard.length) {
      const copies = this.clipboard.map((s) => new Drawing({ ...structuredClone(s), id: newDrawingId(), locked: false }))
      for (const c of copies) this.add(c)
      this.select(copies)
      return true
    }
    if (mod) return false
    if (e.key === 'Escape') {
      if (this.creating) this.setTool(null)
      else if (this.ruler) this.clearRuler()
      else if (this.tool) this.setTool(null)
      else if (this.selection.size) this.select([])
      else return false
      return true
    }
    if ((e.key === 'Delete' || e.key === 'Backspace') && this.selection.size) {
      this.remove(this.selected().map((d) => d.id))
      return true
    }
    return false
  }

  // --- camada de cima: prévia, régua e retângulo da seleção por área ------------------------------------

  drawOverlay(ctx: CanvasRenderingContext2D, family: string): void {
    const view = this.view()
    if (!view) return
    ctx.save()
    ctx.beginPath()
    ctx.rect(view.left, view.top, view.right - view.left, view.bottom - view.top)
    ctx.clip()
    for (const d of [this.creating, this.ruler?.d]) if (d) drawShape(ctx, d.shape(view), family)
    const a = this.drag?.kind === 'area' ? this.drag : null
    if (a) {
      const r: Rect = rectOf({ x: a.x0, y: a.y0 } as Pt, { x: a.x1, y: a.y1 })
      ctx.fillStyle = AREA_FILL
      ctx.fillRect(r.left, r.top, r.right - r.left, r.bottom - r.top)
      ctx.strokeStyle = AREA_STROKE
      ctx.lineWidth = 1
      ctx.setLineDash([4, 3])
      ctx.strokeRect(Math.round(r.left) + 0.5, Math.round(r.top) + 0.5, Math.round(r.right - r.left), Math.round(r.bottom - r.top))
      ctx.setLineDash([])
    }
    ctx.restore()
  }

  /** Há gesto em andamento que pede o crosshair na tela (criação, régua). */
  get busy(): boolean {
    return this.creating !== null || this.ruler !== null || this.drag !== null
  }
}
