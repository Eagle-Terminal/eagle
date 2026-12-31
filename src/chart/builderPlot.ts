import type { PineResult } from '../builder/pineRuntime.ts';
import type { BuilderPinePlan } from './builderPinePlan.ts';
import type { StudyLine } from './technicalStudies.ts';

// Keep hidden plots, per-bar colors and scales identical in the editor and chart.
export function builderLines(plan: BuilderPinePlan, result: PineResult) {
  const lines: StudyLine[] = [];
  plan.outputs.forEach((plot, i) => {
    if (plot.hidden) return;
    const type = plot.style === 'bars' ? 'columns' : plot.style === 'area' ? 'area' :
      plot.style === 'circles' ? 'lineMarkers' : 'line';
    const color = result.colors[i] ?? plot.color ?? '#e0b669';
    lines.push({
      key: i + ':' + type, type,
      data: result.series[i].map((value, j) => {
        const paint = result.plotColors[i]?.[j];
        return { value: paint === null ? NaN : value ?? NaN, color: paint ?? undefined };
      }),
      options: { color, lineWidth: plot.width ?? 1, lineStyle: plot.lineStyle ?? 'solid',
        lastValueBadge: !plot.horizontal, badgeName: plot.label,
        maxColumnWidth: plot.histogram ? plot.width ?? 1 : 5,
        ...(type === 'area' && { topColor: color.slice(0, 7) + '55', bottomColor: color.slice(0, 7) + '00' }) },
    });
  });
  return lines;
}
