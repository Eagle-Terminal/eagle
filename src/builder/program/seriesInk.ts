import {useContext, useLayoutEffect} from 'react';
import {PanelTopbar,ProgramSurface} from './ProgramTopbar.tsx';

// Os nomes aceitos em colorFrom só contêm IDs validados. O comprimento evita
// colisões entre pares de IDs com hífens. Cada cópia tem seus próprios hosts.
export function inkProperty(path:string) {
  return '--eagle-ink-'+path.split('.').map(id=>id.length+'-'+id).join('-');
}

type Ink={id?:string;kind:string;ink:string;positive:string;negative:string};

export function useSeriesInk(chart:string, series:Ink[]) {
  const root=useContext(ProgramSurface);
  const slot=useContext(PanelTopbar)?.target;
  useLayoutEffect(()=>{
    if (!root) return;
    const host=root.host as HTMLElement;
    const keys:string[]=[];
    function register(path:string,color:string) {
      const key=inkProperty(chart+'.'+path);
      keys.push(key);
      host.style.setProperty(key,color);
      slot?.style.setProperty(key,color);
    }
    for (const s of series) {
      if (!s.id) continue;
      if (s.kind==='histogram') {
        register(s.id+'.positive',s.positive);
        register(s.id+'.negative',s.negative);
      } else register(s.id,s.ink);
    }
    return ()=>{
      for (const key of keys) {
        host.style.removeProperty(key);
        slot?.style.removeProperty(key);
      }
    };
  },[chart,series,root,slot]);
}
