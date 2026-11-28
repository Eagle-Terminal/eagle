import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { applyGesture, DEFAULT_GRID, newPanelPlacement, placePanel, type GridRect } from './core.ts'

const DASHBOARD_COLUMNS = DEFAULT_GRID.columns
const DASHBOARD_ROWS = DEFAULT_GRID.rows

const left: GridRect = { id: 'left', x: 0, y: 0, w: 10, h: 7 }
const right: GridRect = { id: 'right', x: 10, y: 0, w: 10, h: 6 }
const below: GridRect = { id: 'below', x: 10, y: 6, w: 10, h: 6 }
const independent: GridRect = { id: 'independent', x: 24, y: 1, w: 10, h: 6 }

describe('encaixe dos painéis do Dashboard', () => {
  it('usa o espaço que o painel liberou e restaura os vizinhos ao afastar a prévia', () => {
    const top = { ...left, h: 6 }
    const rowLayout = [top, right, below, independent]
    assert.deepEqual(applyGesture(rowLayout, 'left', 'move', 10, 0), [
      { ...top, x: 10 }, { ...right, x: 0 }, below, independent,
    ])
    assert.deepEqual(applyGesture(rowLayout, 'left', 'move', 0, 0), rowLayout)
    assert.equal(rowLayout[1], right)
  })

  it('ao alargar uma lista, aproveita uma coluna livre antes de empurrar o gráfico para baixo', () => {
    const chart = { id: 'chart', x: 10, y: 0, w: 24, h: 18 }
    assert.deepEqual(applyGesture([left, chart], 'left', 'e', 1, 0), [
      { ...left, w: 11 }, { ...chart, x: 11 },
    ])
  })

  it('limita o movimento e o tamanho e só altera o eixo da borda puxada', () => {
    assert.deepEqual(applyGesture([left], 'left', 'move', 100, -3)?.[0], { ...left, x: DASHBOARD_COLUMNS - left.w })
    assert.deepEqual(applyGesture([left], 'left', 'e', -100, 9)?.[0], { ...left, w: 3 })
    assert.deepEqual(applyGesture([right], 'right', 'w', 100, 10)?.[0], { ...right, x: 17, w: 3 })
    assert.deepEqual(applyGesture([below], 'below', 'nw', -100, -100)?.[0], { ...below, x: 0, y: 0, w: 20, h: 12 })
    assert.deepEqual(applyGesture([left], 'left', 's', 7, 3)?.[0], { ...left, h: 10 })
  })

  // Disposição de referência: dois painéis à esquerda, gráfico e alertas empilhados no centro, uma lista alta à direita.
  const info: GridRect = { id: 'info', x: 0, y: 0, w: 6, h: 10 }
  const screener: GridRect = { id: 'screener', x: 0, y: 10, w: 4, h: 26 }
  const chart: GridRect = { id: 'chart', x: 6, y: 0, w: 20, h: 18 }
  const alerts: GridRect = { id: 'alerts', x: 6, y: 18, w: 20, h: 18 }
  const list: GridRect = { id: 'list', x: 26, y: 0, w: 10, h: 36 }
  const reference = [info, screener, chart, alerts, list]

  it('só desloca vizinhos quando eles cabem na grade de 36 linhas', () => {
    assert.deepEqual(applyGesture(reference, 'alerts', 'move', 0, -18), [info, screener, { ...chart, y: 18 }, { ...alerts, y: 0 }, list])
    assert.equal(applyGesture(reference, 'alerts', 'move', 0, -17), null)
    assert.equal(applyGesture(reference, 'alerts', 'move', 1, -18), null)
    assert.equal(applyGesture(reference, 'alerts', 'move', 0, -7), null)
    // Encostado à direita, o gráfico e a lista alta trocam de coluna.
    assert.deepEqual(applyGesture(reference, 'alerts', 'move', 10, -18), [
      info, screener, { ...chart, x: 16, y: 18 }, { ...alerts, x: 16, y: 0 }, { ...list, x: 6 },
    ])
    // Para baixo, o painel fica preso ao fim da grade.
    assert.equal(applyGesture(reference, 'alerts', 'move', 0, 9), reference)
  })

  it('aceita espaço vazio sem fechar os vãos acima', () => {
    const short = { ...alerts, w: 18, h: 15 }
    assert.deepEqual(applyGesture([info, screener, chart, short, list], 'alerts', 'move', 0, 3), [
      info, screener, chart, { ...short, y: 21 }, list,
    ])
  })

  it('ao redimensionar, o vizinho se afasta e encolhe contra o limite; abaixo do mínimo, trava', () => {
    assert.deepEqual(applyGesture(reference, 'screener', 'e', 3, 0), [
      info, { ...screener, w: 7 }, { ...chart, x: 7, w: 19 }, { ...alerts, x: 7, w: 19 }, list,
    ])
    const short = { ...alerts, w: 18, h: 15 }
    const layout = [info, screener, chart, short, list]
    assert.deepEqual(applyGesture(layout, 'chart', 's', 0, 6), [info, screener, { ...chart, h: 24 }, { ...short, y: 24, h: 12 }, list])
    // O vizinho chega ao mínimo de 3 linhas; uma a mais e o gesto trava.
    assert.deepEqual(applyGesture(layout, 'chart', 's', 0, 15), [info, screener, { ...chart, h: 33 }, { ...short, y: 33, h: 3 }, list])
    assert.equal(applyGesture(layout, 'chart', 's', 0, 16), null)
    assert.deepEqual(applyGesture([chart], 'chart', 's', 0, 40), [{ ...chart, h: DASHBOARD_ROWS }])
  })

  it('um layout antigo mais alto que 36 linhas mantém a extensão, sem crescer', () => {
    const tall = { ...left, y: 40 }
    assert.deepEqual(applyGesture([tall], 'left', 'move', 0, 10), [{ ...tall, y: 40 }])
    assert.equal(placePanel([left], { ...left, id: 'new', y: 30 }), null)
  })

  it('painel novo entra no primeiro vão com o tamanho padrão; sem vão, divide o maior painel', () => {
    const wide = { ...screener, w: 6 }
    // Gráfico com 18 linhas: o vão de baixo comporta painéis de 6×6 e de 8×8.
    assert.deepEqual(newPanelPlacement([info, wide, chart, list], 6, 6), { rect: { x: 6, y: 18, w: 6, h: 6 } })
    assert.deepEqual(newPanelPlacement([info, wide, chart, list], 8, 8), { rect: { x: 6, y: 18, w: 8, h: 8 } })
    // Vão de 5 linhas não comporta 6×6: o gráfico (maior área) cede a metade de baixo.
    const tall = { ...chart, h: 31 }
    assert.deepEqual(newPanelPlacement([info, wide, tall, list], 6, 6), { rect: { x: 6, y: 15, w: 20, h: 16 }, split: { ...tall, h: 15 } })
    // Grade cheia; no empate de área, cede o mais alto (a lista da direita).
    const full = { ...chart, h: 36 }
    assert.deepEqual(newPanelPlacement([info, wide, full, list], 6, 6), { rect: { x: 6, y: 18, w: 20, h: 18 }, split: { ...full, h: 18 } })
    assert.deepEqual(newPanelPlacement([info, wide, chart, alerts, list], 6, 8), { rect: { x: 26, y: 18, w: 10, h: 18 }, split: { ...list, h: 18 } })
  })
})
