import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Cell, Model } from '../../eagle/advancedComponents.ts';
import type { AdvancedProps, WidgetProps } from './AdvancedWidget.tsx';
import { NativePopover } from './NativePopover.tsx';
import { CellView, ResizeHandle, cellColor, cellText, scalar } from './SDKTableCells.tsx';

const collator=new Intl.Collator('pt-BR',{numeric:true,sensitivity:'base'});
const normalize=(s:string)=>s.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().trim();
function compare(a:Cell,b:Cell,desc=false) {
  if (a===b) return 0;
  if (a===null) return 1;
  if (b===null) return -1;
  const order=typeof a==='number' && typeof b==='number'?a-b:collator.compare(String(a),String(b));
  return desc ? -order:order;
}
function toggle<T>(set:Set<T>,id:T) {
  const next=new Set(set);
  if (!next.delete(id)) next.add(id);
  return next;
}

// Limpa as chaves que saíram do universo. Digitar na busca ou ordenar mantém a seleção.
function useRowSet(ids:string[]) {
  const [values,set]=useState(new Set<string>());
  useEffect(()=>{
    if (values.size) {
      const current=new Set(ids.filter(id=>values.has(id)));
      if (current.size!==values.size) set(current);
    }
  },[ids,values]);
  return [values,set] as const;
}

function RowMenu({data,index,value,send}:{data:Model<'table'>;index:number;value:string;send:AdvancedProps['send']}) {
  return <NativePopover kind="overflow" attrs={{'aria-label':'Ações de '+value}} nodes={data.menu.map(item=>
    <button type="button" key={item.id} onClick={()=>send?.({
      id:data.menuAction!,index,value,key:data.columns[data.primary].key,action:item.id
    })}>{item.label}</button>
  )}/>;
}

export function Table({data,emit,send}:WidgetProps<'table'> & Pick<AdvancedProps,'send'>) {
  const {columns,cells,pageSize,primary,multiSelect,resizable,menu,details}=data;
  const [sort,setSort]=useState(data.sort);
  const [descending,setDescending]=useState(data.descending);
  const [page,setPage]=useState(0);
  const [group,setGroup]=useState(data.group);
  const [query,setQuery]=useState('');
  const [showConfig,setShowConfig]=useState(false);
  const [visible,setVisible]=useState(()=>columns.map(c=>!c.hidden));
  const [collapsed,setCollapsed]=useState(new Set<Cell>());
  const [widths,setWidths]=useState<Record<number,number | undefined>>({});
  const scroll=useRef<HTMLDivElement>(null);
  const [available,setAvailable]=useState(Infinity);
  const hasFrozen=columns.some(c=>c.frozen);
  useLayoutEffect(()=>{
    const node=scroll.current;
    if (!node || !hasFrozen || typeof ResizeObserver!=='function') return;
    const measure=()=>setAvailable(node.clientWidth);
    measure();
    const observer=new ResizeObserver(measure);
    observer.observe(node);
    return ()=>observer.disconnect();
  },[hasFrozen]);
  const ids=useMemo(()=>cells.map(row=>String(scalar(row[primary])??'')),[cells,primary]);
  const [selected,setSelected]=useRowSet(ids);
  const [expanded,setExpanded]=useRowSet(ids);

  const {indices,counts,total}=useMemo(()=>{
    const search=normalize(query);
    const found:number[]=[];
    for (let i=0;i<cells.length;i++) {
      if (!search || cells[i].some((v,j)=>visible[j] && scalar(v)!==null &&
        (normalize(cellText(v,columns[j])).includes(search) || String(scalar(v)).toLowerCase().includes(search)))) found.push(i);
    }
    if (sort>=0) found.sort((a,b)=>compare(scalar(cells[a][sort]),scalar(cells[b][sort]),descending));
    const counts=new Map<Cell,number>();
    if (group<0) return {indices:found,counts,total:found.length};
    // Uma seção recolhida ocupa uma única posição, mesmo se atravessava várias páginas.
    const groups=new Map<Cell,number[]>();
    for (const i of found) {
      const key=scalar(cells[i][group]);
      const rows=groups.get(key);
      if (rows) rows.push(i);
      else groups.set(key,[i]);
    }
    const indices:number[]=[];
    const keys=[...groups.keys()].sort((a,b)=>compare(a,b,sort===group && descending));
    for (const key of keys) {
      const rows=groups.get(key)!;
      counts.set(key,rows.length);
      if (collapsed.has(key)) indices.push(rows[0]);
      else indices.push(...rows);
    }
    return {indices,counts,total:found.length};
  },[query,sort,group,descending,cells,columns,visible,collapsed]);

  const pages=Math.max(1,Math.ceil(indices.length/pageSize));
  const current=Math.min(page,pages-1);
  const start=current*pageSize,end=Math.min(start+pageSize,indices.length);
  const shown=indices.slice(start,end);
  const selectable=group<0?shown:shown.filter(i=>!collapsed.has(scalar(cells[i][group])));
  const checked=selectable.filter(i=>selected.has(ids[i])).length;
  useEffect(()=>{if (scroll.current) scroll.current.scrollTop=0;},[current,query,sort,descending,group]);
  function select(rows:number[],flag:boolean) {
    const next=new Set(selected);
    for (const i of rows) {
      if (flag) next.add(ids[i]);
      else next.delete(ids[i]);
    }
    setSelected(next);
    if (data.selectionAction!==undefined) send?.({
      id:data.selectionAction,indices:ids.flatMap((id,i)=>next.has(id)?[i]:[])
    });
  }

  const order=columns.map((_,j)=>j).filter(j=>visible[j]).sort((a,b)=>Number(columns[b].frozen)-Number(columns[a].frozen));
  const tools=(multiSelect?30:0)+(details.length?30:0);
  const count=order.length+Number(!!tools)+Number(!!menu.length);
  const fixed=resizable || order.some(j=>columns[j].frozen || columns[j].width);
  let minWidth=tools;
  const layout=order.map(j=>{
    const c=columns[j];
    const width=widths[j]??c.width??(c.type==='sparkline'?130:Math.max(108,Math.min(220,38+c.label.length*8)));
    // Reserve espaço de leitura e rolagem até em painéis estreitos.
    const left=c.frozen && minWidth+width+96+(menu.length?36:0)<=available?minWidth:undefined;
    minWidth+=width;
    return {j,c,width,left};
  });
  const stable=multiSelect || !!details.length || !!menu.length;
  return <>
    <header>
      <strong>{data.title}</strong>
      <input type="search" aria-label={'Filtrar '+data.title} placeholder="Buscar nas colunas" maxLength={256} value={query}
        onChange={e=>{setQuery(e.currentTarget.value);setPage(0);}} />
      <button type="button" aria-expanded={showConfig} onClick={()=>setShowConfig(!showConfig)}>Colunas</button>
    </header>
    {showConfig && <div className="sdk-fields">
      <label>Agrupar
        <select aria-label={'Agrupar '+data.title} value={group} onChange={e=>{
          setGroup(Number(e.currentTarget.value));setPage(0);setCollapsed(new Set());
        }}>
          <option value={-1}>Sem grupos</option>
          {columns.map((c,i)=><option key={i} value={i}>{c.label}</option>)}
        </select>
      </label>
      {columns.map((c,i)=><label key={i}><input type="checkbox" checked={visible[i]} disabled={order.length===1 && visible[i]}
        aria-label={'Mostrar '+c.label} onChange={()=>{
          setVisible(visible.map((flag,j)=>i===j?!flag:flag)); setPage(0);
          if (sort===i) setSort(-1);
        }} />{c.label}</label>)}
      {resizable && <button type="button" onClick={()=>setWidths({})}>Restaurar larguras</button>}
    </div>}
    <div className="panel-scroll" ref={scroll}>
      <table className="sdk-grid" aria-label={data.title} style={fixed?{tableLayout:'fixed',minWidth:minWidth+(menu.length?36:0)}:undefined}>
        <colgroup>
          {!!tools && <col style={{width:tools}}/>}
          {layout.map(({j,width})=><col key={j} style={fixed?{width}:undefined}/>)}
          {!!menu.length && <col style={{width:36}}/>}
        </colgroup>
        <thead><tr>
          {!!tools && <th className="sdk-tools" scope="col" aria-label="Controles da linha">
            {multiSelect && <input type="checkbox" aria-label="Marcar página" disabled={!selectable.length}
              ref={node=>{if (node) node.indeterminate=checked>0 && checked<selectable.length;}}
              checked={checked>0 && checked===selectable.length} onChange={e=>select(selectable,e.currentTarget.checked)}/>}
          </th>}
          {layout.map(({j,c,left,width})=>
            <th key={c.key} scope="col" aria-sort={sort!==j?'none':descending?'descending':'ascending'}
              style={{left}} className={left!==undefined?'sdk-frozen':undefined}>
              <button type="button" title={c.label} onClick={()=>{setSort(j);setDescending(sort===j?!descending:false);setPage(0);}}>
                {c.label} {sort===j ? descending?'↓':'↑':'↕'}
              </button>
              {resizable && <ResizeHandle column={c} width={width}
                resize={n=>setWidths(old=>({...old,[j]:n===undefined?undefined:Math.round(Math.max(56,Math.min(n,600)))}))}/>}
            </th>)}
          {!!menu.length && <th scope="col" aria-label="Ações" className="sdk-actions"/>}
        </tr></thead>
        <tbody>
          {shown.map((index,k)=>{
            const row=cells[index],id=ids[index];
            const key=group<0?null:scalar(row[group]);
            const folded=group>=0 && collapsed.has(key);
            const choose=emit && (()=>emit({index,key:columns[primary].key,value:id}));
            return <Fragment key={stable?id:index}>
              {group>=0 && (!k || key!==scalar(cells[shown[k-1]][group])) &&
                <tr className="sdk-band"><th colSpan={count}>
                  <button type="button" aria-expanded={!folded} onClick={()=>setCollapsed(toggle(collapsed,key))}>
                    {folded?'▸ ':'▾ '}{columns[group].label} · {cellText(key,columns[group])} ({counts.get(key)})
                  </button>
                </th></tr>}
              {!folded && <tr className="sdk-row" data-selected={selected.has(id)} data-clickable={!!choose} onClick={choose}
                onContextMenu={menu.length?e=>{
                  e.preventDefault();
                  const button=e.currentTarget.querySelector<HTMLButtonElement>('.sdk-actions button');
                  if (button?.getAttribute('aria-expanded')==='false') button.click();
                }:undefined}>
                {!!tools && <td className="sdk-tools" onClick={e=>e.stopPropagation()}>
                  {multiSelect && <input type="checkbox" aria-label={'Marcar '+id} checked={selected.has(id)}
                    onChange={e=>select([index],e.currentTarget.checked)}/>}
                  {!!details.length && <button type="button" aria-expanded={expanded.has(id)} aria-label={'Detalhes de '+id}
                    onClick={()=>setExpanded(toggle(expanded,id))}>
                    <svg aria-hidden="true" width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.5">
                      <path d={expanded.has(id)?'M2 4l4 4 4-4':'M4 2l4 4-4 4'}/>
                    </svg>
                  </button>}
                </td>}
                {layout.map(({j,c,left},i)=>{
                  const value=row[j],label=cellText(value,c);
                  const content=<CellView cell={value} column={c} label={label}/>;
                  const props={style:{left,color:cellColor(value,c)},className:left!==undefined?'sdk-frozen':undefined,title:label};
                  if (i===0) return <th key={j} scope="row" {...props}>{choose ?
                    <button type="button" aria-label={'Selecionar '+label}>{content}</button>:content}</th>;
                  return <td key={j} {...props}>{content}</td>;
                })}
                {!!menu.length && <td className="sdk-actions" onClick={e=>e.stopPropagation()}>
                  <RowMenu data={data} index={index} value={id} send={send}/>
                </td>}
              </tr>}
              {!folded && !!details.length && expanded.has(id) && <tr className="sdk-row-detail"><td colSpan={count}>
                <dl>{details.map(j=><div key={j}><dt>{columns[j].label}</dt>
                  <dd style={{color:cellColor(row[j],columns[j])}}>{cellText(row[j],columns[j])}</dd></div>)}</dl>
              </td></tr>}
            </Fragment>;
          })}
        </tbody>
      </table>
      {!shown.length && <div className="panel-empty">{cells.length?'Nenhuma linha corresponde ao filtro.':'Sem dados.'}</div>}
    </div>
    <footer>
      <span role="status">{collapsed.size?selectable.length+' visíveis · '+total+' no filtro':(shown.length?start+1:0)+'–'+end+' de '+indices.length}</span>
      {multiSelect && !!selected.size && <button type="button" onClick={()=>select(ids.map((_,i)=>i),false)}>Limpar ({selected.size})</button>}
      <button type="button" disabled={!current} onClick={()=>setPage(current-1)} aria-label={'Anterior em '+data.title}>‹</button>
      {current+1} / {pages}
      <button type="button" disabled={current>=pages-1} onClick={()=>setPage(current+1)} aria-label={'Próxima em '+data.title}>›</button>
    </footer>
  </>;
}
