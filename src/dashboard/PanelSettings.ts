import {createContext, useContext, useLayoutEffect, useRef} from 'react';

type OpenSettings = (anchor:HTMLButtonElement)=>void;
export type PanelSetting = {id:string; label:string; open:OpenSettings; action?:boolean};
type Register = (setting:PanelSetting)=>()=>void;

// Cada moldura tem seu registro. O programa do autor não recebe a âncora ou o DOM.
export const PanelSettings = createContext<Register|null>(null);

export function usePanelSettings(id:string, label:string, open:OpenSettings|null, action=false) {
  const register=useContext(PanelSettings);
  const latest=useRef(open);
  const enabled=!!open;
  // Cotações e eventos podem trocar o callback a cada quadro. A entrada do
  // menu fica estável e abre sempre os valores da última renderização.
  useLayoutEffect(()=>{latest.current=open;},[open]);
  useLayoutEffect(()=>{
    if (enabled && register) {
      return register({id,label,action,open:anchor=>latest.current?.(anchor)});
    }
  },[register,enabled,id,label,action]);
}
