import {record} from '../../eagle/widgetValues.ts';

export type ChartSync={group:string; cursor:boolean; zoom:boolean; time:boolean};

// A VM envia apenas dados. O grupo é local à cópia do painel em execução.
export function parseChartSync(group:unknown, sync?:unknown):ChartSync|undefined {
  if (group===undefined && (sync===undefined || sync===false)) return;
  if (typeof group!=='string' || group.length>64 || !group.trim() || /[\u0000-\u001f]/.test(group)) {
    throw Error('Use um syncGroup de 1 a 64 caracteres em Eagle.Chart.');
  }
  if (sync===false) return;
  const result={group:group.trim(),cursor:true,zoom:true,time:true};
  if (sync!==undefined && sync!==true) {
    for (const [key,value] of Object.entries(record(sync))) {
      if (key!=='cursor' && key!=='zoom' && key!=='time') {
        throw Error('Opção desconhecida em Eagle.Chart sync · '+key.slice(0,48));
      }
      if (typeof value!=='boolean') throw Error('Use true ou false em Eagle.Chart sync.'+key+'.');
      result[key]=value;
    }
  }
  return result.cursor || result.zoom ? result : undefined;
}
