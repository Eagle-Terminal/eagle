import type { UniverseDirectory } from './universes.ts';

export type Selection={symbol:string;period:string};
export type AlertRule={symbol:string;condition:'above'|'below';price:number};
export type Scalar=number|string|boolean;
export type LinkData={
  linked:boolean;
  panels:{name:string;kind:string}[];
  watchlists:{name:string;symbols:string[];missing?:number}[];
  companies?:UniverseDirectory;
  indicators:{name:string;code:string}[];
  filters:Record<string,Scalar>;
  storage:Record<string,unknown>;
  alerts:AlertRule[];
  choices:Selection[];
};
export type PanelEffect =
  | {type:'chart';selection:Selection}
  | {type:'save';key:string;value:unknown}
  | {type:'remove';key:string}
  | {type:'filter';key:string;value:Scalar|null}
  | {type:'alert';rule:AlertRule};
export type PanelLink={data:LinkData;select:Selection;apply:(effects:PanelEffect[])=>void};

export function emptyLink(choices:Selection[]=[]):LinkData {
  return {linked:false,panels:[],indicators:[],watchlists:[],filters:{},storage:{},alerts:[],choices};
}
export function checkKey(key:string) {
  if (typeof key!=='string' || !/^[\p{L}\d_.-]{1,64}$/u.test(key) || ['constructor','prototype','__proto__'].includes(key))
    throw Error('A chave deve ter até 64 letras, números, pontos, traços ou sublinhados.');
  return key;
}
export function allowedSelection(choices:readonly Selection[],s:Selection) {
  return choices.some(a=>a.symbol===s.symbol && a.period===s.period);
}
export function validAlert(rule:AlertRule,choices:readonly Selection[]) {
  return rule && (rule.condition==='above' || rule.condition==='below') && Number.isFinite(rule.price) &&
    rule.price>0 && choices.some(s=>s.symbol===rule.symbol) && Object.keys(rule).length===3;
}
export function sameAlert(a:AlertRule,b:AlertRule) {
  return a.symbol===b.symbol && a.condition===b.condition && a.price===b.price;
}
export function validFilter(value:unknown):value is Scalar {
  return typeof value==='string' && value.length<=256 || typeof value==='boolean' || Number.isFinite(value);
}

// Validação comum aos dois lados do worker. Uma operação nunca leva o ID de
// outro painel ou dashboard. O host resolve o escopo da instância que a enviou.
export function applyEffect(link:LinkData,e:PanelEffect):LinkData {
  switch(e.type) {
    case 'chart':
      if (!allowedSelection(link.choices,e.selection)) throw Error('Ativo ou intervalo sem série no gráfico.');
      return link;
    case 'alert': {
      if (!validAlert(e.rule,link.choices)) throw Error('Use symbol, condition acima (above) ou abaixo (below) e price positivo.');
      if (link.alerts.some(a=>sameAlert(a,e.rule))) return link;
      if (link.alerts.length>=50) throw Error('Limite de 50 alertas por dashboard.');
      return {...link,alerts:[...link.alerts,e.rule]};
    }
    case 'save': case 'remove': {
      const storage={...link.storage};
      checkKey(e.key);
      if (e.type==='remove') delete storage[e.key];
      else storage[e.key]=e.value;
      if (Object.keys(storage).length>64 || JSON.stringify(storage).length>16384)
        throw Error('A instância aceita até 64 preferências e 16.384 caracteres.');
      return {...link,storage};
    }
    case 'filter': {
      const filters={...link.filters};
      checkKey(e.key);
      if (e.value===null) delete filters[e.key];
      else if (validFilter(e.value)) filters[e.key]=e.value;
      else throw Error('Use um número, booleano, texto de até 256 caracteres ou null.');
      if (Object.keys(filters).length>32) throw Error('Limite de 32 filtros por grupo.');
      return {...link,filters};
    }
    default:throw Error('Ação de painel inválida.');
  }
}
