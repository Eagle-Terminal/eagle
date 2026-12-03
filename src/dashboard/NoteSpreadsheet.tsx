import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { NOTE_SHEET_MAX_COLUMNS, NOTE_SHEET_MAX_ROWS, noteSheetColumn, noteSheetCoordinates } from './marketNotes.ts';

const rowHeight = 22;
const rowHeaderWidth = 28;
const columnWidth = 64;
const minimum = { rows: 12, columns: 6 };

export function NoteSpreadsheet({ cells, onChange }: { cells: Record<string, string>; onChange: (cell: string, value: string) => Promise<boolean> }) {
  const viewport = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(minimum);
  const extent = useMemo(() => {
    let { rows, columns } = minimum;
    for (const cell of Object.keys(cells)) {
      const coordinates = noteSheetCoordinates(cell);
      if (!coordinates) continue;
      rows = Math.max(rows, coordinates.row);
      columns = Math.max(columns, coordinates.column);
    }
    return { rows, columns };
  }, [cells]);

  useLayoutEffect(() => {
    const element = viewport.current;
    const owner = element?.ownerDocument.defaultView;
    if (!element || !owner) return;

    function measure() {
      const rows = Math.min(NOTE_SHEET_MAX_ROWS, Math.max(minimum.rows, Math.ceil(element!.clientHeight / rowHeight) - 1));
      const columns = Math.min(NOTE_SHEET_MAX_COLUMNS, Math.max(minimum.columns, Math.floor((element!.clientWidth - rowHeaderWidth) / columnWidth)));
      setVisible(previous => previous.rows === rows && previous.columns === columns ? previous : { rows, columns });
    }

    measure();
    const observer = owner.ResizeObserver ? new owner.ResizeObserver(measure) : undefined;
    if (observer) observer.observe(element);
    else owner.addEventListener('resize', measure);
    return () => {
      observer?.disconnect();
      owner.removeEventListener('resize', measure);
    };
  }, []);

  const columns = Array.from({ length: Math.max(visible.columns, extent.columns) }, (_, index) => noteSheetColumn(index));
  const rows = Math.max(visible.rows, extent.rows);
  return <div ref={viewport} className="note-sheet-scroll">
    <table className="note-sheet" aria-label="Note spreadsheet" style={{ minWidth: rowHeaderWidth + columns.length * columnWidth }}>
      <colgroup><col style={{ width: rowHeaderWidth }} />{columns.map(column => <col key={column} />)}</colgroup>
      <thead><tr><th scope="col" aria-label="Row" />{columns.map(column => <th scope="col" key={column}>{column}</th>)}</tr></thead>
      <tbody>{Array.from({ length: rows }, (_, index) => {
        const row = index + 1;
        return <tr key={row}><th scope="row">{row}</th>{columns.map(column => {
          const cell = column + row;
          return <td key={cell}><input aria-label={cell} maxLength={500} defaultValue={cells[cell] ?? ''}
            onChange={event => void onChange(cell, event.currentTarget.value)} /></td>;
        })}</tr>;
      })}</tbody>
    </table>
  </div>;
}
