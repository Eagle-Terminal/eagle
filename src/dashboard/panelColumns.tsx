import { useRef, useState } from 'react';
import type { PointerEvent, ReactNode } from 'react';
import { ActionMenu } from '../ActionMenu.tsx';
import { MetricGroup } from './MetricGroups.tsx';
import { normalizeSearch, SearchField } from './SearchField.tsx';
import { useWatchDrag } from './watchDrag.ts';

/* A faixa de colunas que as caixas do journal usam: a mesma da watchlist, com a alça
   para esticar, o arrasto para trocar de lugar e o + que põe e tira métrica. Fica aqui
   porque é a terceira caixa a precisar dela, e duas cópias já divergiriam. */

export type ColumnState<Id extends string> = { id: Id; width?: number };
export type ColumnGroup<Id extends string> = { name: string; columns: readonly Id[] };

export type ColumnSizing<Id extends string> = {
  /** As colunas como a tela as mostra agora: o salvo, ou o arrasto que ainda não chegou lá. */
  list: readonly ColumnState<Id>[];
  width: (column: ColumnState<Id>) => number;
  /** A largura de uma coluna, já presa nos limites da caixa. */
  setWidth: (id: Id, width: number) => void;
  /** A faixa inteira, que é o que o + põe e tira. */
  setList: (columns: ColumnState<Id>[]) => unknown;
  reorder: (from: Id, to: Id, side: 'before' | 'after' | 'inside') => void;
  start: (event: PointerEvent<HTMLButtonElement>, column: ColumnState<Id>) => void;
  drag: (event: PointerEvent<HTMLButtonElement>, phase: 'move' | 'save' | 'cancel') => void;
};

export function useColumnSizing<Id extends string>({ columns, onColumns, widthOf, clamp }: {
  columns: readonly ColumnState<Id>[];
  onColumns: (columns: ColumnState<Id>[]) => unknown;
  widthOf: (column: ColumnState<Id>) => number;
  clamp: (width: number) => number;
}): ColumnSizing<Id> {
  /* Enquanto arrasta, a largura vive aqui: gravar a cada pixel escreveria no espaço de
     trabalho dezenas de vezes por segundo. Só ao soltar é que vira estado salvo. */
  const [preview, setPreview] = useState<{ id: Id; width: number }>();
  /* A ordem que a pessoa acabou de pedir, enquanto o estado salvo não chega. Gravar no
     espaço de trabalho leva meio segundo; sem isto a coluna ficava parada onde estava e
     só pulava depois, que é a piscada de quem soltou o arrasto. */
  const [ordem, setOrdem] = useState<readonly ColumnState<Id>[]>();
  const resizing = useRef<{ id: Id; pointerId: number; x: number; width: number; scale: number }>(null);
  const list = ordem ?? columns;

  const width = (column: ColumnState<Id>) =>
    preview?.id === column.id ? preview.width : widthOf(column);

  const setWidth = (id: Id, value: number) =>
    onColumns(list.map(column => column.id === id ? { ...column, width: clamp(value) } : column));

  /* Reordenar é tirar da posição antiga e pôr do lado pedido da coluna alvo. */
  const reorder = (from: Id, to: Id, side: 'before' | 'after' | 'inside') => {
    const resto = list.filter(column => column.id !== from);
    const movida = list.find(column => column.id === from);
    const alvo = resto.findIndex(column => column.id === to);
    if (!movida || alvo < 0) return;
    const at = side === 'before' ? alvo : alvo + 1;
    const next = [...resto.slice(0, at), movida, ...resto.slice(at)];
    setOrdem(next);
    void Promise.resolve(onColumns(next))
      .finally(() => setOrdem(current => current === next ? undefined : current));
  };

  const start = (event: PointerEvent<HTMLButtonElement>, column: ColumnState<Id>) => {
    if (event.button !== 0 || resizing.current) return;
    event.preventDefault();
    event.stopPropagation();
    const alca = event.currentTarget;
    // A grade do dash tem zoom; sem a escala o ponteiro anda mais que a coluna.
    const scale = alca.getBoundingClientRect().width / alca.offsetWidth;
    resizing.current = { id: column.id, pointerId: event.pointerId, x: event.clientX,
      width: widthOf(column), scale: Number.isFinite(scale) && scale > 0 ? scale : 1 };
    alca.setPointerCapture(event.pointerId);
  };

  const drag = (event: PointerEvent<HTMLButtonElement>, phase: 'move' | 'save' | 'cancel') => {
    const inicio = resizing.current;
    if (!inicio || inicio.pointerId !== event.pointerId) return;
    const value = clamp(inicio.width + (event.clientX - inicio.x) / inicio.scale);
    const next = { id: inicio.id, width: value };
    if (phase === 'move') { setPreview(next); return; }
    resizing.current = null;
    if (phase !== 'save' || value === inicio.width) { setPreview(undefined); return; }
    /* O preview fica até o valor salvo chegar. Limpá-lo antes dava um quadro com a
       largura velha, que é a piscada de volta ao ponto de onde se puxou. */
    setPreview(next);
    void Promise.resolve(setWidth(inicio.id, value))
      .finally(() => setPreview(current => current === next ? undefined : current));
  };

  return { list, width, setWidth, setList: onColumns, reorder, start, drag };
}

export function ColumnStrip<Id extends string>({ sizing, names, short, groups,
  className, cellClass, lead }: {
  sizing: ColumnSizing<Id>;
  names: Record<Id, string>;
  /** O que cabe na coluna estreita; o nome inteiro fica no rótulo do hover. */
  short: Record<Id, string>;
  /** O que o + oferece. O que não está em grupo nenhum não sai da faixa. */
  groups: readonly ColumnGroup<Id>[];
  className: string;
  cellClass: string;
  /** A casa do pin, ou o que mais a linha tenha antes da primeira coluna. */
  lead?: ReactNode;
}) {
  const [menu, setMenu] = useState<HTMLElement>();
  const [query, setQuery] = useState('');
  const [fechados, setFechados] = useState<string[]>([]);
  const busca = normalizeSearch(query);
  const arrasto = useWatchDrag();
  const columns = sizing.list;

  return <div className={`market-tree-row ${className}`}>
    {lead}
    {columns.map(column => {
      const nome = names[column.id];
      return <span key={column.id} className={`${cellClass} panel-column`} style={{ width: sizing.width(column) }}
        {...arrasto.drop(`column:${column.id}`, source => source.kind === 'column' && source.id !== column.id,
          (source, side) => sizing.reorder(source.id as Id, column.id, side), 'horizontal')}>
        <span className="panel-column-label" title={nome} {...arrasto.drag('column', column.id)}>{short[column.id]}</span>
        <button type="button" className="market-column-resize" aria-label={`Resize column ${nome}`} title={`Resize column ${nome}`}
          onPointerDown={event => sizing.start(event, column)}
          onPointerMove={event => sizing.drag(event, 'move')}
          onPointerUp={event => sizing.drag(event, 'save')}
          onPointerCancel={event => sizing.drag(event, 'cancel')}
          onLostPointerCapture={event => sizing.drag(event, 'cancel')}
          onKeyDown={event => {
            if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
            event.preventDefault();
            sizing.setWidth(column.id, sizing.width(column) + (event.key === 'ArrowRight' ? 8 : -8));
          }} />
      </span>;
    })}
    <button type="button" className="market-compact-button market-plus" aria-label="Add metric" title="Add metric"
      aria-haspopup="menu" aria-expanded={!!menu}
      onClick={event => setMenu(menu ? undefined : event.currentTarget)}>+</button>

    {menu && <ActionMenu anchor={menu} alignEnd label="Add metric" maxHeight={280}
      onClose={() => { setMenu(undefined); setQuery(''); }}
      pinnedHeader={<div className="picker-header">
        <SearchField label="Search metrics" placeholder="Search" value={query} onChange={setQuery} />
      </div>}>
      {groups.map(({ name, columns: doGrupo }) => {
        const achados = doGrupo.filter(id => !busca || normalizeSearch(names[id]).includes(busca));
        if (!achados.length) return null;
        return <MetricGroup key={name} name={name} count={achados.length}
          expanded={!!busca || !fechados.includes(name)}
          toggle={() => busca ? setQuery('') : setFechados(current =>
            current.includes(name) ? current.filter(group => group !== name) : [...current, name])}>
          {achados.map(id => {
            const posta = columns.some(item => item.id === id);
            return <button key={id} type="button" role="menuitemcheckbox" aria-checked={posta} tabIndex={-1}
              onClick={() => sizing.setList(posta ? columns.filter(item => item.id !== id) : [...columns, { id }])}>
              {posta ? '✓ ' : ''}{names[id]}
            </button>;
          })}
        </MetricGroup>;
      })}
    </ActionMenu>}
  </div>;
}
