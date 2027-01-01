import assert from 'node:assert/strict'
import test from 'node:test'
import { drawTimeBadge } from '../drawings/render.ts'
import type { Pane } from '../model.ts'
import { LAB_DARK_COLORS, LIGHT_THEME_COLORS } from '../theme.ts'
import { drawBadges, drawCrosshair } from './axes.ts'

test('price and time boxes use the axis surface and the same ink for text and outline', () => {
  for (const colors of [LAB_DARK_COLORS, LIGHT_THEME_COLORS]) {
    const ink: string[] = []
    const ctx = {
      setTransform() {}, fillRect() {}, beginPath() {}, moveTo() {}, arcTo() {}, closePath() {},
      fill() { ink.push(ctx.fillStyle) }, stroke() { ink.push(ctx.strokeStyle) },
      fillText() { ink.push(ctx.fillStyle) }, measureText(text: string) { return { width: text.length * 6 } },
      fillStyle: '', strokeStyle: '',
    }
    const canvas = ctx as unknown as CanvasRenderingContext2D
    const pane = { height: 200, top: 0, scale: { priceToY: (price: number) => price, formatPrice: String } } as Pane
    const green = '#22c55e'
    const cursor = '#d97706'
    drawBadges(canvas, pane, [{ price: 90, color: green }], 600, 59, 'Arial', 11, false, pane.scale, colors.background)
    drawCrosshair(canvas, 2, { x: 120, y: 120, pane, priceLabel: '565.50', timeLabel: 'Tue, Jan 5 3:30 PM' },
      600, 59, 200, 'Arial', { color: cursor }, colors)
    drawTimeBadge(canvas, 100, 200, 'Jan 5, 2027', green, 'Arial', colors.timeAxisBackground)
    assert.deepEqual(ink, [
      colors.background, green, green,
      colors.timeAxisBackground, cursor, cursor,
      colors.background, cursor, cursor,
      colors.timeAxisBackground, green, green,
    ])
  }
})
