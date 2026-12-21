import {icons} from './uiExtras.ts';
import type {View} from './view.ts';

// A saída do QuickJS é apenas JSON. Também valide a estrutura de um controle
// marcado manualmente antes de enviá-lo à barra compartilhada com o Eagle.
const controls=['metric','button','primary','icon','select','toggle','divider','spacer','legend','tooltip','settings','settingsAction','overflow'];
const children:Record<string,string[]>={
  topbar:controls, settings:controls, settingsAction:[], overflow:controls, tooltip:[...controls,'<span>','#'],
  metric:['<span>','<strong>'], select:['<span>','<select>'], toggle:['<input>','#'],
  button:['#'], primary:['#'], icon:['<svg>'], '<svg>':['<path>'],
  legend:['series','seriesToggle'], series:['<span>','#','<b>'], seriesToggle:['<span>','#','<b>'],
  '<select>':['<option>'], '<option>':['#'], '<span>':['#'], '<strong>':['#'], '<b>':['#'],
};
const paths=new Set<string>(Object.values(icons).map(icon=>icon[1]));
const svgAttrs=new Set(['width','height','viewBox','fill','stroke','strokeWidth','strokeLinecap','strokeLinejoin','aria-hidden']);

// Somente as cores dos valores e as amostras internas da legenda levam estilo.
function internalStyle(parent:string,kind:string,style:Record<string,unknown>) {
  const keys=Object.keys(style);
  if (parent==='metric' && kind==='<strong>') return keys.every(k=>k==='color');
  if (parent==='legend') return keys.every(k=>k==='opacity' && (style[k]===1 || style[k]===0.55));
  if ((parent==='series' || parent==='seriesToggle') && kind==='<span>') {
    return keys.every(k=>k==='backgroundColor' || k==='flexShrink' && style[k]===0 ||
      ['width','height','borderRadius'].includes(k) && typeof style[k]==='number' && style[k]>=0 && style[k]<=13);
  }
  return false;
}

export function validateTopbar(bar:Exclude<View,string>) {
  if (Object.keys(bar.attrs).some(k=>k!=='data-eagle-ui' && k!=='key')) {
    throw Error('Eagle.Topbar recebe apenas componentes. O título e a aparência da barra pertencem ao Eagle.');
  }
  function check(node:View,parent:string) {
    const kind=typeof node==='string' ? '#' : String(node.attrs['data-eagle-ui'] ?? '<'+node.tag+'>');
    if (!children[parent]?.includes(kind)) {
      throw Error('Use apenas métricas, controles e ações do Eagle UI SDK em Eagle.Topbar. Elemento inválido · '+kind);
    }
    if (typeof node==='string') return;
    const a=node.attrs;
    if (a.hoverStyle || a.focusStyle || a.style && !internalStyle(parent,kind,a.style as Record<string,unknown>)) {
      throw Error('A aparência de Eagle.Topbar é definida pelo Eagle. Use tone em Eagle.Metric ou color nos itens de Eagle.Legend.');
    }
    if (kind==='<input>' && a.type!=='checkbox' || kind==='<select>' && a.multiple ||
        a.role!==undefined && !(kind==='legend' && a.role==='group' || kind==='divider' && a.role==='separator') ||
        a.tabIndex!==undefined || a['aria-roledescription']!==undefined) {
      throw Error('Controle incompatível com Eagle.Topbar. Use Eagle.Toggle, Eagle.Select ou Eagle.Button.');
    }
    if (kind==='<svg>' && (a.width!==15 || a.height!==15 || a.viewBox!=='0 0 24 24' || node.children.length!==1 ||
          Object.keys(a).some(key=>!svgAttrs.has(key))) ||
        kind==='<path>' && (!paths.has(String(a.d)) || Object.keys(a).length!==1)) {
      throw Error('Use os ícones de Eagle.IconButton em Eagle.Topbar.');
    }
    node.children.forEach(child=>check(child,kind));
  }
  bar.children.forEach(node=>check(node,'topbar'));
}
