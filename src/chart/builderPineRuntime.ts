import { runPine, type PineResult } from '../builder/pineRuntime.ts';
import type { DrawTable } from '../builder/pineDraw.ts';
import { builderPineMarket, type BuilderPineMarket } from './builderPineMarket.ts';
import { builderPinePlan, type BuilderPinePlan } from './builderPinePlan.ts';
import { builderLines } from './builderPlot.ts';
import type { StudyOutput } from './technicalStudies.ts';
import type { Table } from './engine/index.ts';

export type BuilderPineStudy = { id: string; source: string; inputs?: Record<string, string> };
export type BuilderPineRequest = BuilderPineMarket & BuilderPineStudy;
export type BuilderPineReply = { error: string } |
  { overlay: boolean; inputs: string[]; output: Omit<StudyOutput, 'readout'>; graphics?: PineResult };

const ink = (value: unknown) =>
  typeof value === 'string' && /^#[a-f0-9]{6}(?:[a-f0-9]{2})?$/i.test(value) ? value : undefined;

function table({ attrs, columns, rows, cells }: DrawTable): Table {
  const position = String(attrs.position).replace('position.', '').replace('_', '-');
  const corner = position === 'bottom-left' || position === 'bottom-right' || position === 'top-center' ||
    position === 'top-left' ? position : 'top-right';
  return {
    corner, background: ink(attrs.bgcolor), borderColor: ink(attrs.frame_color),
    rows: Array.from({ length: rows }, (_, r) => Array.from({ length: columns }, (_, c) => {
      const cell = cells.get(r * columns + c);
      return {
        text: String(cell?.text ?? ''), background: ink(cell?.bgcolor), color: ink(cell?.text_color),
        align: cell?.text_halign === 'text.align_left' ? 'left' : cell?.text_halign === 'text.align_right' ? 'right' : 'center',
      };
    })),
  };
}

function toChart(plan: BuilderPinePlan, result: PineResult): BuilderPineReply {
  const lines = builderLines(plan, result);
  const { draw, fills } = result;
  const tables = Array.from(draw.tables.values()).filter(item => item.cells.size).map(table);
  // Use the Builder's own overlay for drawings and fills, including dynamic color
  // changes and fills referencing hidden plots. Only fills need a copy of the values.
  const graphics = fills.length || draw.background.length || draw.markers.length ||
    draw.labels.size || draw.lines.size || draw.boxes.size
    ? { draw, fills, series: fills.length ? result.series : [], colors: [], plotColors: [] } : undefined;
  return { overlay: plan.overlay, inputs: plan.inputs.map(input => input.value), graphics, output: {
    lines, tables, barColors: result.barColors, references: [], fills: [], markers: [], texts: [], segments: [], boxes: [], bands: [],
  } };
}

// A batch sends its chart history once. Subsequent indicators can reuse the
// converted candles and timeframes, but each evaluation gets independent state.
export function builderPineSession() {
  let chart: ReturnType<typeof builderPineMarket> | undefined;
  return (request: BuilderPineRequest | BuilderPineStudy): BuilderPineReply => {
    try {
      if ('bars' in request) {
        chart = undefined;
        chart = builderPineMarket(request);
      }
      if (!chart) throw Error('No chart data available.');
      const plan = builderPinePlan(request.source, request.inputs);
      return toChart(plan, runPine(plan, chart.bars, chart.market));
    } catch (reason) {
      return { error: reason instanceof Error ? reason.message : 'Failed to calculate the indicator.' };
    }
  };
}

export function runBuilderPine(request: BuilderPineRequest) {
  return builderPineSession()(request);
}
