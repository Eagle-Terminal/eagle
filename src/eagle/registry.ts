import { fields, functions, widgets, type Entry } from './contract.ts';
import { inventory } from './inventory.generated.ts';
import { nativeComponents } from './uiContract.ts';

export { version, type Entry } from './contract.ts';

const normalize = (s:string) => s.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().trim();
const words = (s:string) => normalize(s.replace(/([a-z])([A-Z])/g,'$1 $2')).replace(/[^\p{L}\p{N}%$]+/gu,' ').trim();
const catalog = new Map(inventory.map(item => [item.id,item]));
const implemented = new Set(fields.map(f => f.canonicalId).filter(Boolean));

function entry(item:Entry):Entry {
  return Object.freeze({...item, aliases:Object.freeze([...new Set(item.aliases)].filter(a=>a!==item.id && a!==item.name))});
}

export const registry:readonly Entry[] = Object.freeze([
  ...fields.map(field => {
    const source = field.canonicalId && catalog.get(field.canonicalId);
    // O atalho histórico "Stage Analysis" designa a configuração 10/40 do SDK.
    const extra=source ? [source.name,...source.aliases].filter(a=>a!=='Stage Analysis') : [];
    return entry({...field,aliases:[...field.aliases,...extra]});
  }),
  ...functions.map(entry),
  ...widgets.map(entry),
  ...nativeComponents.map(entry),
  ...inventory.filter(item => !implemented.has(item.id)).map(item => entry({
    ...item, canonicalId:item.id, kind:'field', status:'planned', type:'A definir',
    description:'Campo previsto no catálogo. Ainda não há consulta disponível para este campo no SDK.',
  })),
]);

// Nomes de exibição podem ser iguais para metodologias diferentes. Nesses casos
// só o ID é uma identificação segura. IDs têm precedência sobre os apelidos.
const ids = new Map<string,Entry>();
const aliases = new Map<string,Entry|null>();
const index = registry.map(item => {
  for (const id of [item.id, item.canonicalId]) if (id) ids.set(normalize(id),item);
  for (const label of [item.name,...item.aliases]) {
    const key=normalize(label);
    aliases.set(key, aliases.has(key) && aliases.get(key)!==item ? null : item);
  }
  const names=[item.id,item.canonicalId ?? '',item.name,...item.aliases].join(' ');
  return {
    item,
    names:words(names),
    text:' '+words([names,normalize(item.id),item.category,item.signature,item.status==='available' ? item.description : ''].join(' ')),
  };
});

export function describe(id:string):Entry|null {
  const key=normalize(id);
  return ids.get(key) ?? aliases.get(key) ?? null;
}

export function resolveField(key:string):string {
  const field=describe(key);
  if (!field) throw Error('Campo desconhecido ou ambíguo “'+key+'”. Consulte eagle.search ou use o ID do Registry.');
  if (field.kind!=='field') throw Error('“'+key+'” é '+(field.kind==='component' ? 'um componente' : 'uma função')+'. Consulte eagle.describe("'+field.id+'").');
  if (field.status!=='available') throw Error('Campo planejado, ainda indisponível no SDK — '+field.name+' ('+field.id+').');
  return field.id;
}

export function searchRegistry(query:string):Entry[] {
  const term=words(query);
  if (!term) return [...registry];
  const exact=describe(query);
  const tokens=term.split(' ');
  const primary:Entry[]=[], other:Entry[]=[];
  for (const row of index) {
    if (row.item===exact || !tokens.every(token=>row.text.includes(' '+token))) continue;
    (row.names.includes(term) ? primary : other).push(row.item);
  }
  return exact ? [exact,...primary,...other] : [...primary,...other];
}

export type DiscoveryOptions = {
  status?:Entry['status']; kind?:Entry['kind']; mode?:Entry['mode']; limit?:number; offset?:number;
};
export function discover(mode:'search'|'list', term:string, options:DiscoveryOptions={}):Entry[] {
  if (typeof term!=='string' || term.length>160) throw Error('Informe um texto de até 160 caracteres.');
  if (!options || typeof options!=='object' || Array.isArray(options) ||
      Object.keys(options).some(k=>!['status','kind','mode','limit','offset'].includes(k))) {
    throw Error('As opções do Registry são status, kind, mode, limit e offset.');
  }
  const {status, kind, mode:origin, limit=50, offset=0}=options;
  if (origin!==undefined && origin!=='calculated' && origin!=='input' && origin!=='provider') throw Error('Use mode calculated, input ou provider.');
  if (status!==undefined && status!=='available' && status!=='planned') throw Error('Use status available ou planned.');
  if (kind!==undefined && kind!=='field' && kind!=='function' && kind!=='component') throw Error('Tipo de recurso inválido.');
  if (!Number.isSafeInteger(limit) || limit<1 || limit>100 || !Number.isSafeInteger(offset) || offset<0) {
    throw Error('Use limit entre 1 e 100 e offset inteiro não negativo.');
  }
  const category=mode==='list' ? normalize(term) : '';
  const items=mode==='search' ? searchRegistry(term) : registry;
  return items.filter(item=>(!status || item.status===status) && (!kind || item.kind===kind) && (!origin || item.mode===origin) &&
    (!category || normalize(item.category)===category)).slice(offset,offset+limit);
}
