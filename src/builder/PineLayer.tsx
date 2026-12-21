import type { Drawing, DrawTable, PineDraw, PineMarker } from './pineDraw.ts';

type View = { first: number; count: number; x: (index: number) => number; y: (price: number) => number };
const color = (value: unknown, fallback: string) =>
  typeof value === 'string' && /^#[a-f0-9]{6}(?:[a-f0-9]{2})?$/i.test(value) ? value : fallback;
const size = (value: unknown) => value === 'size.tiny' ? 10 : value === 'size.small' ? 12 : value === 'size.large' ? 16 : 13;
const width = (value: unknown) => typeof value === 'number' ? Math.min(8, Math.max(0, value)) : 1;
const dash = (value: unknown) => value === 'line.style_dotted' ? '1 3' : value === 'line.style_dashed' ? '5 3' : undefined;
const extendsLeft = (item: Drawing) => item.extend === 'extend.left' || item.extend === 'extend.both';
const extendsRight = (item: Drawing) => item.extend === 'extend.right' || item.extend === 'extend.both';
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

function Box({ item, view }: { item: Drawing; view: View }) {
  const { left, right, top, bottom } = item;
  if (typeof left !== 'number' || typeof right !== 'number' || typeof top !== 'number' || typeof bottom !== 'number') return null;
  const x1 = extendsLeft(item) ? 0 : Math.max(0, view.x(Math.min(left, right)));
  const x2 = extendsRight(item) ? 600 : Math.min(600, view.x(Math.max(left, right)));
  const y1 = Math.max(-10, view.y(Math.max(top, bottom)));
  const y2 = Math.min(310, view.y(Math.min(top, bottom)));
  if (x2 <= x1 || y2 <= y1) return null;
  const font = size(item.text_size);
  const align = item.text_halign;
  const x = align === 'text.align_right' ? x2 - 4 : align === 'text.align_left' ? x1 + 4 : (x1 + x2) / 2;
  const text = String(item.text ?? '');
  const lines = text.split('\n').slice(0, Math.min(3, Math.floor((y2 - y1 + 2) / font)));
  const y = item.text_valign === 'text.align_bottom' ? y2 - font * lines.length - 2
    : item.text_valign === 'text.align_top' ? y1 : (y1 + y2 - font * lines.length) / 2;
  return <g>
    {text && <title>{text}</title>}
    <rect x={x1} y={y1} width={x2 - x1} height={y2 - y1} fill={color(item.bgcolor, '#4285f426')}
      stroke={color(item.border_color, '#4285f4')} strokeDasharray={dash(item.border_style)}
      vectorEffect="non-scaling-stroke" strokeWidth={width(item.border_width)} />
    {lines.map((part, i) => part.length * font * .55 < x2 - x1 - 6 && <text key={i} x={x} y={y + font * (i + 1)}
      fill={color(item.text_color, '#ffffff')} fontSize={font}
      textAnchor={align === 'text.align_right' ? 'end' : align === 'text.align_left' ? 'start' : 'middle'}>{part}</text>)}
  </g>;
}

function segment(item: Drawing, view: View) {
  if (typeof item.x1 !== 'number' || typeof item.x2 !== 'number' || typeof item.y1 !== 'number' || typeof item.y2 !== 'number') return null;
  let x1 = view.x(item.x1), x2 = view.x(item.x2), y1 = view.y(item.y1), y2 = view.y(item.y2);
  if (x2 < x1) [x1, x2, y1, y2] = [x2, x1, y2, y1];
  if (x1 !== x2) {
    const slope = (y2 - y1) / (x2 - x1);
    if (extendsLeft(item)) { y1 -= x1 * slope; x1 = 0; }
    if (extendsRight(item)) { y2 += (600 - x2) * slope; x2 = 600; }
  }
  if (x2 < 0 || x1 > 600 || ![x1, x2, y1, y2].every(Number.isFinite)) return null;
  return { x1, x2, y1, y2 };
}

function Line({ item, view }: { item: Drawing; view: View }) {
  const points = segment(item, view);
  return points && <line {...points} stroke={color(item.color, '#4285f4')}
    strokeDasharray={dash(item.style)} strokeWidth={width(item.width)} vectorEffect="non-scaling-stroke" />;
}

function Label({ item, view }: { item: Drawing; view: View }) {
  if (typeof item.x !== 'number' || typeof item.y !== 'number' || item.x < view.first) return null;
  // A short projection may extend past the last candle. Anchor its label to the visible edge.
  if (item.x >= view.first + view.count + 15) return null;
  const y = view.y(item.y);
  if (y < 0 || y > 300) return null;
  const x = Math.min(599, view.x(item.x));
  const below = item.yloc === 'yloc.belowbar' || item.style === 'label.style_label_up';
  const above = item.yloc === 'yloc.abovebar' || item.style === 'label.style_label_down';
  const font = size(item.size);
  const text = String(item.text ?? '');
  const lines = text.split('\n').slice(0, 3).map(part => part.length > 38 ? part.slice(0, 37) + '…' : part);
  const w = Math.max(...lines.map(part => part.length)) * font * .59 + 12;
  const h = font * lines.length + 7;
  const left = clamp(above || below ? x - w / 2 : x + 3, 0, 600 - w);
  const top = clamp(below ? y + 6 : above ? y - h - 6 : y - h / 2, 0, 300 - h);
  const fill = color(item.color, '#4285f4');
  return <g>
    <title>{String(item.tooltip || text)}</title>
    {(above || below) && <line x1={x} y1={y} x2={x} y2={below ? top : top + h} stroke={fill} strokeWidth={1.5} />}
    <rect x={left} y={top} width={w} height={h} rx={3} fill={fill} />
    {lines.map((part, i) => <text key={i} x={left + w / 2} y={top + font * (i + 1) + 1} textAnchor="middle"
      fontSize={font} fontWeight={600} fill={color(item.textcolor, '#ffffff')}>{part}</text>)}
  </g>;
}

function Marker({ marker, view }: { marker: PineMarker; view: View }) {
  const { index, price, text, shape } = marker;
  if (index < view.first || index >= view.first + view.count) return null;
  const up = shape === 'shape.labelup';
  if (up || shape === 'shape.labeldown') return <Label item={{
    x: index, y: price, text, color: marker.color, textcolor: marker.textColor,
    size: marker.size, style: up ? 'label.style_label_up' : 'label.style_label_down',
  }} view={view} />;
  const font = size(marker.size);
  const r = font * .36;
  const fill = color(marker.color, '#4285f4');
  const x = view.x(index), y = view.y(price);
  const triangle = shape === 'shape.triangleup' || shape === 'shape.triangledown';
  // Os demais estilos usam um losango, preservando a posição, a cor e a legenda.
  return <g>
    <g transform={'translate(' + x + ' ' + y + ')'} fill={fill}>
      {shape === 'shape.circle' ? <circle r={r} />
        : triangle ? <polygon points={`0,${-r} ${r},${r} ${-r},${r}`} transform={shape === 'shape.triangledown' ? 'rotate(180)' : undefined} />
        : <polygon points={`0,${-r} ${r},0 0,${r} ${-r},0`} />}
    </g>
    {text && <text x={x} y={y > 270 ? y - r - 4 : y + r + font} textAnchor="middle" fontSize={font}
      fill={color(marker.textColor, '#ffffff')}>{text}</text>}
  </g>;
}

export function PineLayer({ draw, ...view }: View & { draw: PineDraw }) {
  return <g fontFamily="Arial, sans-serif">
    {Array.from(draw.linefills, ([id, pair]) => {
      const from = draw.lines.get(pair.from), to = draw.lines.get(pair.to);
      const a = from && segment(from, view), b = to && segment(to, view);
      if (!a || !b || !pair.color) return null;
      return <polygon key={id} fill={color(pair.color, 'none')}
        points={`${a.x1},${a.y1} ${a.x2},${a.y2} ${b.x2},${b.y2} ${b.x1},${b.y1}`} />;
    })}
    {Array.from(draw.boxes, ([id, item]) => <Box key={id} item={item} view={view} />)}
    {Array.from(draw.lines, ([id, item]) => <Line key={id} item={item} view={view} />)}
    {Array.from(draw.labels, ([id, item]) => <Label key={id} item={item} view={view} />)}
    {draw.markers?.map((marker, i) => <Marker key={i} marker={marker} view={view} />)}
  </g>;
}

function Dashboard({ table }: { table: DrawTable }) {
  const { attrs, cells, columns, rows } = table;
  if (!cells.size) return null;
  return <div style={{ overflow: 'auto', marginTop: 16, maxHeight: 420 }}>
    <table aria-label="Tabela do indicador" style={{ width: '100%', borderCollapse: 'collapse',
      border: width(attrs.frame_width) + 'px solid ' + color(attrs.frame_color, '#363636'),
      backgroundColor: color(attrs.bgcolor, '#151515') }}>
      <tbody>{Array.from({ length: rows }, (_, row) => {
        const entries = Array.from({ length: columns }, (_, col) => cells.get(row * columns + col));
        if (!entries.some(Boolean) && !entries.some((_, col) => table.spans.has(row * columns + col))) return null;
        return <tr key={row}>{entries.map((cell, col) => {
          const span = table.spans.get(row * columns + col);
          return span === null ? null : <td key={col} colSpan={span?.cols} rowSpan={span?.rows} title={String(cell?.tooltip ?? '')} style={{
          padding: '7px 9px', border: width(attrs.border_width) + 'px solid ' + color(attrs.border_color, '#303030'),
          fontSize: Math.max(11, size(cell?.text_size)), backgroundColor: color(cell?.bgcolor, 'transparent'),
          color: color(cell?.text_color, '#ddd'), whiteSpace: 'pre-wrap', overflowWrap: 'anywhere',
          textAlign: cell?.text_halign === 'text.align_center' ? 'center' : cell?.text_halign === 'text.align_left' ? 'left'
            : cell?.text_halign === 'text.align_right' || col ? 'right' : 'left',
        }}>{cell?.text}</td>;
        })}</tr>;
      })}</tbody>
    </table>
  </div>;
}

export function PineDetails({ draw }: { draw: PineDraw }) {
  return <>
    {Array.from(draw.tables, ([id, table]) => <Dashboard key={id} table={table} />)}
    {draw.alertCount > 0 && <details style={{ marginTop: 14, color: '#bbb', overflowWrap: 'anywhere' }}>
      <summary style={{ cursor: 'pointer' }}>Alertas do script · {draw.alertCount}</summary>
      <ol style={{ paddingLeft: 20 }}>
        {draw.alerts.slice(-10).reverse().map((event, i) =>
          <li key={i} style={{ marginBlock: 5 }}>
            Barra {event.index + 1} · {event.title}
            {event.message && <div style={{ color: '#aaa', marginTop: 2 }}>{event.message}</div>}
          </li>)}
      </ol>
    </details>}
  </>;
}
