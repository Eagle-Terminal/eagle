// Handles are local to one evaluation. Only primitive drawing attributes cross the renderer boundary.
const fields = {
  box: ['left', 'top', 'right', 'bottom', 'border_color', 'border_width', 'border_style', 'extend', 'xloc',
    'bgcolor', 'text', 'text_size', 'text_color', 'text_halign', 'text_valign'],
  line: ['x1', 'y1', 'x2', 'y2', 'xloc', 'extend', 'color', 'style', 'width'],
  label: ['x', 'y', 'text', 'xloc', 'yloc', 'color', 'style', 'textcolor', 'size', 'textalign', 'tooltip'],
  table: ['position', 'columns', 'rows', 'bgcolor', 'frame_color', 'frame_width', 'border_color', 'border_width'],
  cell: ['table_id', 'column', 'row', 'text', 'width', 'height', 'text_color', 'text_halign', 'text_valign', 'text_size', 'bgcolor', 'tooltip'],
};
type Attr = string | number | null;
export type Drawing = Record<string, Attr>;
export type DrawTable = { attrs: Drawing; columns: number; rows: number; cells: Map<number, Drawing>;
  spans: Map<number, { cols: number; rows: number } | null> };
type AlertEvent = { index: number; title: string; message: string };
export type PineMarker = { index: number; price: number; shape: string; color: string; text: string; textColor: string; size: string };

function attr(value: unknown): Attr {
  if (typeof value === 'string') return value.slice(0, 512);
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function integer(value: unknown, min: number, max: number) {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    throw new Error('Índice ou dimensão de tabela fora dos limites.');
  }
  return value;
}

function insert<T>(map: Map<number, T>, id: number, item: T, limit: number) {
  if (map.size >= limit) map.delete(map.keys().next().value!);
  map.set(id, item);
  return id;
}

export class PineDraw {
  private readonly limits: Record<'box' | 'line' | 'label', number>;
  constructor(limits = { box: 500, line: 500, label: 500 }) { this.limits = limits; }
  readonly background: string[] = [];
  private id = 0;
  readonly boxes = new Map<number, Drawing>();
  readonly labels = new Map<number, Drawing>();
  readonly lines = new Map<number, Drawing>();
  readonly linefills = new Map<number, { from: number; to: number; color: Attr }>();
  readonly tables = new Map<number, DrawTable>();
  readonly alerts: AlertEvent[] = [];
  readonly markers: PineMarker[] = [];
  alertCount = 0;

  addMarker(marker: PineMarker) {
    if (this.markers.length === 500) this.markers.shift();
    this.markers.push(marker);
  }

  call(name: string, args: unknown[], named: Record<string, unknown>, index: number): unknown {
    const read = (key: string, pos: number) => Object.hasOwn(named, key) ? named[key] : args[pos];
    const attributes = (keys: string[]) => {
      const row: Drawing = Object.create(null);
      keys.forEach((key, i) => { row[key] = attr(read(key, i)); });
      return row;
    };
    if (name === 'alertcondition') {
      if (read('condition', 0)) {
        this.alertCount++;
        if (this.alerts.length === 500) this.alerts.shift();
        this.alerts.push({
          index, title: String(attr(read('title', 1)) ?? 'Alerta'),
          message: String(attr(read('message', 2)) ?? ''),
        });
      }
      return null;
    }
    const [kind, op] = name.split('.');
    if (kind === 'linefill') {
      if (op === 'delete') {
        const id = read('id', 0);
        if (typeof id === 'number') this.linefills.delete(id);
        return null;
      }
      const from = read('line1', 0), to = read('line2', 1);
      if (typeof from !== 'number' || typeof to !== 'number' || !this.lines.has(from) || !this.lines.has(to)) return null;
      for (const [id, pair] of this.linefills) {
        if ((from === pair.from && to === pair.to) || (from === pair.to && to === pair.from)) this.linefills.delete(id);
      }
      return insert(this.linefills, ++this.id, { from, to, color: attr(read('color', 2)) }, 500);
    }
    if (kind === 'table') {
      if (op === 'new') {
        const attrs = attributes(fields.table);
        const columns = integer(attrs.columns, 1, 32);
        const rows = integer(attrs.rows, 1, 128);
        if (columns * rows > 512) throw new Error('A tabela excede 512 células.');
        for (const [id, table] of this.tables) {
          if (table.attrs.position === attrs.position) this.tables.delete(id);
        }
        return insert(this.tables, ++this.id, { attrs, columns, rows, cells: new Map(), spans: new Map() }, 9);
      }
      const id = read('table_id', 0);
      if (op === 'merge_cells') {
        const table = typeof id === 'number' && this.tables.get(id);
        if (!table) throw new Error('Tabela inexistente.');
        const left = integer(read('start_column', 1), 0, table.columns - 1);
        const top = integer(read('start_row', 2), 0, table.rows - 1);
        const right = integer(read('end_column', 3), left, table.columns - 1);
        const bottom = integer(read('end_row', 4), top, table.rows - 1);
        for (let y = top; y <= bottom; y++) for (let x = left; x <= right; x++) {
          table.spans.set(y * table.columns + x, null);
        }
        table.spans.set(top * table.columns + left, { cols: right - left + 1, rows: bottom - top + 1 });
        return null;
      }
      if (op === 'delete') {
        if (typeof id === 'number') this.tables.delete(id);
        return null;
      }
      if (op === 'cell') {
        const table = typeof id === 'number' && this.tables.get(id);
        if (!table) throw new Error('Tabela inexistente.');
        const col = integer(read('column', 1), 0, table.columns - 1);
        const row = integer(read('row', 2), 0, table.rows - 1);
        table.cells.set(row * table.columns + col, attributes(fields.cell));
        return null;
      }
    }
    if (kind === 'box' || kind === 'line' || kind === 'label') {
      const map = kind === 'box' ? this.boxes : kind === 'line' ? this.lines : this.labels;
      if (op === 'new') {
        const data = attributes(fields[kind]);
        if (data.xloc && data.xloc !== 'xloc.bar_index') throw new Error('Use coordenadas por índice da barra.');
        return insert(map, ++this.id, data, this.limits[kind]);
      }
      const id = read('id', 0);
      if (typeof id !== 'number') return null;
      if (op === 'delete') {
        map.delete(id);
        if (kind === 'line') {
          for (const [key, pair] of this.linefills) {
            if (pair.from === id || pair.to === id) this.linefills.delete(key);
          }
        }
        return null;
      }
      const item = map.get(id);
      if (!item) return null;
      if (op === 'set_xy' && kind === 'label' || kind === 'line' && (op === 'set_xy1' || op === 'set_xy2')) {
        const suffix = op.slice(6);
        item['x' + suffix] = attr(read('x', 1));
        item['y' + suffix] = attr(read('y', 2));
        return null;
      }
      const field = op?.slice(4);
      if (fields[kind].includes(field)) {
        if (op === 'get_' + field) return item[field];
        if (op === 'set_' + field) {
          item[field] = attr(read(field, 1));
          return null;
        }
      }
    }
    throw new Error('Operação de desenho sem suporte: ' + name);
  }
}
