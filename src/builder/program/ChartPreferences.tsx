import {createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode} from 'react';
import {createPortal} from 'react-dom';
import {accountLocal, matchesStorageChange} from '../../accountStorage.ts';
import {chartColor, chartDefaults, chartPalette, chartPositions, parseChartOptions, resolveChartOptions,
  type ChartOptions, type ChartPreferences, type OptionKey, type PanelCharts} from './chartOptions.ts';
import type {ChartSpec} from './chartSpec.ts';
import {PreviewSettings} from '../PreviewSettings.tsx';
import {Switch} from '../../chart/StudyFields.tsx';
import {usePanelSettings} from '../../dashboard/PanelSettings.ts';

const defaultsKey='eagle.chart.defaults.v1';
const ChartDefaults=createContext<ChartPreferences>({});
export const ChartInstance=createContext<{values:PanelCharts;save:(id:string,v:ChartPreferences)=>void}|null>(null);

function readDefaults() {
  try {return parseChartOptions(JSON.parse(accountLocal.getItem(defaultsKey) || '{}'));}
  catch {return {};}
}
export function ChartDefaultsProvider({children}:{children:ReactNode}) {
  const [values,setValues]=useState<ChartPreferences>(readDefaults);
  useEffect(()=>{
    function refresh(e:StorageEvent) {
      if (matchesStorageChange(e, defaultsKey)) setValues(readDefaults());
    }
    window.addEventListener('storage',refresh);
    return ()=>window.removeEventListener('storage',refresh);
  },[]);
  return <ChartDefaults.Provider value={values}>{children}</ChartDefaults.Provider>;
}

const labels:Record<OptionKey,string>={
  priceAxis:'Price scale', timeAxis:'Time axis', gammaAxis:'Exposure axis', scale:'Vertical scale',
  grid:'Grid', crosshair:'Crosshair', tooltip:'Tooltip', legend:'Legend', zoom:'Zoom',
  watermark:'Watermark', fontSize:'Font size', lineWidth:'Line width', lineColor:'Line color',
  positiveColor:'Positive bars',negativeColor:'Negative bars',
};
const groups:{name:string;keys:OptionKey[]}[]=[
  {name:'Axes',keys:['priceAxis','scale','timeAxis','gammaAxis']},
  {name:'Appearance',keys:['lineColor','lineWidth','positiveColor','negativeColor','fontSize']},
  {name:'Display and interaction',keys:['grid','legend','crosshair','tooltip','zoom','watermark']},
];

function colorHex(value:string,swatch:HTMLElement|null) {
  if (value.startsWith('var(') && swatch) {
    const view=swatch.ownerDocument.defaultView ?? window;
    value=view.getComputedStyle(swatch).getPropertyValue(value.slice(4,-1)).trim();
  }
  if (/^#[0-9a-f]{3}$/i.test(value)) return '#'+[...value.slice(1)].map(c=>c+c).join('');
  return /^#[0-9a-f]{6}$/i.test(value)?value:'#e0b669';
}

function ColorControl({name,value,onChange}:{name:string;value:string;onChange:(v:string)=>void}) {
  const swatch=useRef<HTMLSpanElement>(null);
  const own=value.startsWith('#');
  return <span className="chart-shade" ref={swatch}>
    <select aria-label={name} value={own?'custom':value} onChange={event=>{
      onChange(event.target.value==='custom'?colorHex(value,swatch.current):event.target.value);
    }}>
      {Object.entries(chartPalette).map(([v,label])=><option key={v} value={chartColor(v)}>{label}</option>)}
      <option value="custom">Custom</option>
    </select>
    <span style={{background:value}}>
      <input type="color" aria-label={name+' custom'} value={colorHex(value,swatch.current)}
        onChange={event=>onChange(event.target.value)}/>
    </span>
  </span>;
}

function OptionControl({name,value,change,native}:{native?:boolean;name:OptionKey;value:ChartOptions[OptionKey];change:(v:ChartOptions[OptionKey])=>void}) {
  const label=labels[name];
  if (native && typeof value==='boolean') return <Switch label={label} on={value} change={change}/>;
  if (typeof value==='boolean') return <input type="checkbox" aria-label={label} checked={value} onChange={e=>change(e.target.checked)}/>;
  if (typeof value==='number') return <div className="chart-slider">
    <input type="range" aria-label={label} min={name==='fontSize'?9:0.5} max={name==='fontSize'?18:6}
      step={name==='fontSize'?1:0.25} value={value} onChange={e=>change(e.target.valueAsNumber)}/>
    <output>{String(value).replace('.',',')} px</output>
  </div>;
  if (Object.hasOwn(chartPositions,name)) return <select aria-label={label} value={value} onChange={e=>change(e.target.value)}>
    {Object.entries(chartPositions[name as keyof typeof chartPositions]).map(([key,title])=>
      <option key={key} value={key}>{title}</option>)}
  </select>;
  return <ColorControl name={label} value={value} onChange={change}/>;
}

type SettingsProps={
  anchor?:HTMLButtonElement;
  title:string;
  description:string;
  base:ChartOptions;
  allowed:readonly OptionKey[];
  value:ChartPreferences;
  save:(v:ChartPreferences)=>void;
  close:()=>void;
  preview?:(v:ChartPreferences)=>void;
};
function ChartDialog({title,description,base,allowed,value,save,close,preview,anchor}:SettingsProps) {
  const owner=anchor?.ownerDocument ?? document;
  const dialog=useRef<HTMLDialogElement>(null);
  const [draft,setDraft]=useState(value);
  const [error,setError]=useState('');
  useLayoutEffect(()=>{
    const node=dialog.current!;
    if (node.showModal) node.showModal();
    else node.open=true;
    return ()=>{
      node.close?.();
      if (anchor?.isConnected && !owner.defaultView?.closed) anchor.focus({preventScroll:true});
    };
  },[anchor,owner]);
  function update(next:ChartPreferences) {
    setDraft(next);
    preview?.(next);
  }
  return createPortal(<dialog className="chart-preferences" ref={dialog} aria-label={title} onCancel={close}
    onClick={e=>e.stopPropagation()} onPointerDown={e=>e.stopPropagation()} onKeyDown={e=>e.stopPropagation()}>
    <form onSubmit={event=>{
      event.preventDefault();
      try {save(parseChartOptions(draft));close();}
      catch {setError('Could not save chart preferences in this browser.');}
    }}>
      <header>
        <div><h2>{title}</h2><p>{description}</p></div>
        <button type="button" className="chart-dismiss" onClick={close} aria-label="Close settings">×</button>
      </header>
      <div className="chart-pref-body">
        {groups.map(group=>{
          const keys=group.keys.filter(k=>allowed.includes(k));
          return keys.length>0 && <fieldset key={group.name}>
            <legend>{group.name}</legend>
            {keys.map(key=><div className="chart-preference" key={key}>
              <span>{labels[key]}</span>
              <OptionControl name={key} value={draft[key]??base[key]} change={v=>update({...draft,[key]:v})}/>
              <button type="button" title="Use inherited value" disabled={!Object.hasOwn(draft,key)}
                aria-label={'Reset '+labels[key]} onClick={()=>{
                  const next={...draft};delete next[key];update(next);
                }}>↶</button>
            </div>)}
          </fieldset>;
        })}
      </div>
      {error && <p role="alert">{error}</p>}
      <footer>
        <button type="button" disabled={!Object.keys(draft).length} onClick={()=>update({})}>Reset to defaults</button>
        <button type="button" onClick={close}>Cancel</button>
        <button type="submit">Apply</button>
      </footer>
    </form>
  </dialog>,owner.body);
}

function chartFields(model:ChartSpec) {
  const lines=model.series.filter(s=>s.kind==='line');
  const hist=model.series.filter(s=>s.kind==='histogram');
  return model.editable.filter(key=>{
    if (key==='timeAxis') return !!lines.length || model.series.some(s=>s.axis==='time') || model.drawings?.some(d=>d.axis==='time');
    if (key==='gammaAxis') return model.series.some(s=>s.kind!=='line' && s.axis!=='time') || model.drawings?.some(d=>d.axis==='gamma');
    if (key==='lineWidth') return lines.some(s=>s.width==null);
    if (key==='lineColor') return lines.some(s=>!s.color);
    if (key==='positiveColor' || key==='negativeColor') return hist.some(s=>!s[key]);
    return true;
  });
}

export function useChartPreferences(model:ChartSpec) {
  const defaults=useContext(ChartDefaults);
  const instance=useContext(ChartInstance);
  const [temporary,setTemporary]=useState<ChartPreferences>({});
  const [draft,preview]=useState<{anchor:HTMLButtonElement;values:ChartPreferences}|null>(null);
  const allowed=chartFields(model);
  const stored=instance ? instance.values[model.id] ?? {} : temporary;
  const base={...chartDefaults,...defaults,...model.options};
  const options=resolveChartOptions(defaults,model.options,allowed,draft?.values ?? stored);
  const title=model.title?'Settings · '+model.title:'Chart settings';
  const editable=allowed.length>0;
  usePanelSettings('chart:'+model.id,model.title || model.id,
    editable ? anchor=>preview({anchor,values:{...stored}}) : null);
  useLayoutEffect(()=>{ if (!editable) preview(null); },[editable]);
  if (!editable || !draft) return {options,settings:null};
  const close=()=>preview(null);
  const update=(values:ChartPreferences)=>preview({...draft,values});
  if (instance) return {options,settings:<ChartDialog title={title} base={base} allowed={allowed}
    value={draft.values} anchor={draft.anchor} preview={update}
    close={close} save={v=>instance.save(model.id,v)}
    description="Settings for this panel on the dashboard. Reset to defaults restores the author and Eagle settings."/>};

  const {anchor,values}=draft;
  const sections=groups.map(group=>({
    name:group.name,
    fields:group.keys.filter(key=>allowed.includes(key)).map(key=>({
      id:key,label:labels[key],
      control:<>
        <OptionControl native name={key} value={values[key]??base[key]} change={v=>update({...values,[key]:v})}/>
        <button type="button" className="eb-inherit" title="Use inherited value" disabled={!Object.hasOwn(values,key)}
          aria-label={'Reset '+labels[key]} onClick={()=>{
            const next={...values};delete next[key];update(next);
          }}>↶</button>
      </>,
    })),
  })).filter(group=>group.fields.length);
  function finish(apply:boolean) {
    if (apply) setTemporary(parseChartOptions(values));
    close();
    anchor.focus({preventScroll:true});
  }
  const settings=<PreviewSettings anchor={anchor} sections={sections} close={close}>
    <footer>
      <button type="button" disabled={!Object.keys(values).length} onClick={()=>update({})}>Reset to defaults</button>
      <button type="button" onClick={()=>finish(false)}>Cancel</button>
      <button type="button" className="create-submit" onClick={()=>finish(true)}>Apply</button>
    </footer>
  </PreviewSettings>;
  return {options,settings};
}
