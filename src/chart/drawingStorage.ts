import { TOOLS, BASE_OPTIONS, BASE_STYLE } from './engine/drawings/tools.ts';
import type { DrawingOptions, DrawingSpec, DrawingStyle, ToolId } from './engine/drawings/types.ts';

export type DrawingBook = Record<string, DrawingSpec[]>;
export type DrawingDefaults = { style: DrawingStyle; options: DrawingOptions };
export type DrawingLibrary = Partial<Record<ToolId, DrawingDefaults>>;
export type DrawingTemplate = DrawingDefaults & { name: string };
export type DrawingTemplates = Partial<Record<ToolId, DrawingTemplate[]>>;

export function mergeDrawingBooks(books: readonly (DrawingBook | undefined)[]): DrawingBook {
  const bySymbol = new Map<string, Map<string, DrawingSpec>>();
  for (const book of books) {
    for (const [symbol, drawings] of Object.entries(book ?? {})) {
      let merged = bySymbol.get(symbol);
      if (!merged) bySymbol.set(symbol, merged = new Map());
      for (const drawing of drawings) merged.set(drawing.id, drawing);
    }
  }
  return Object.fromEntries([...bySymbol].map(([symbol, drawings]) => [symbol, [...drawings.values()]]));
}

const record = (value: unknown) => !!value && typeof value === 'object' && !Array.isArray(value);
const finite = (value: unknown) => typeof value === 'number' && Number.isFinite(value);
const color = (value: string) => /^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(value);
const lineStyle = (value: string) => ['solid', 'dashed', 'dotted'].includes(value);
const position = (value: string) => /^(top|bottom)(Left|Center|Right)$/.test(value);
const matchesFields = (value: object, sample: object) => Object.entries(sample).every(([key, fallback]) => {
  const actual = Object.getOwnPropertyDescriptor(value, key)?.value;
  return fallback === null || typeof actual === typeof fallback && (typeof actual !== 'number' || finite(actual));
});

export function validDrawingDefaults(value: DrawingDefaults) {
  if (!record(value) || !record(value.style) || !record(value.options)) return false;
  const { style, options } = value;
  return matchesFields(style, BASE_STYLE) && matchesFields(options, BASE_OPTIONS) &&
    [style.lineColor, style.fillColor, style.textColor, style.backgroundColor, style.borderColor].every(color) &&
    [style.levelLineStyle, style.lineStyle].every(lineStyle) &&
    [style.leftEnd, style.rightEnd].every(end => ['none', 'arrow'].includes(end)) &&
    [style.textAlignH, options.labelH].every(align => ['left', 'center', 'right'].includes(align)) &&
    [style.textAlignV, options.labelV].every(align => ['top', 'middle', 'bottom'].includes(align)) &&
    [options.statsPosition, options.labelPosition].every(position) &&
    [style.middleLine, style.trendLine].every(stroke => record(stroke) && color(stroke.color) && finite(stroke.width) &&
      typeof stroke.enabled === 'boolean' && lineStyle(stroke.style)) &&
    Array.isArray(style.levels) && style.levels.every(level => record(level) && finite(level.value) && color(level.color) &&
      typeof level.enabled === 'boolean' && (level.text === undefined || typeof level.text === 'string')) &&
    (options.visibleOn === null || Array.isArray(options.visibleOn) && options.visibleOn.every(tf => typeof tf === 'string'));
}

export function validDrawingBook(value?: DrawingBook) {
  return value === undefined || record(value) && Object.values(value).every(specs =>
    Array.isArray(specs) && specs.every(item => record(item) && typeof item.id === 'string' && !!item.id &&
      Object.hasOwn(TOOLS, item.type) && typeof item.text === 'string' && typeof item.locked === 'boolean' &&
      typeof item.hidden === 'boolean' && Array.isArray(item.points) && item.points.length === TOOLS[item.type].clicks &&
      item.points.every(point => record(point) && finite(point.time) && finite(point.price)) &&
      validDrawingDefaults(item)) && new Set(specs.map(item => item.id)).size === specs.length);
}

export function validDrawingLibrary(value?: DrawingLibrary) {
  return value === undefined || record(value) && Object.entries(value).every(([tool, defaults]) =>
    Object.hasOwn(TOOLS, tool) && validDrawingDefaults(defaults));
}

export function validDrawingTemplates(value?: DrawingTemplates) {
  return value === undefined || record(value) && Object.entries(value).every(([tool, templates]) =>
    Object.hasOwn(TOOLS, tool) && Array.isArray(templates) && templates.every((template: DrawingTemplate) =>
      validDrawingDefaults(template) && typeof template.name === 'string' && !!template.name.trim() && template.name.length <= 70) &&
    new Set(templates.map((template: DrawingTemplate) => template.name)).size === templates.length);
}
