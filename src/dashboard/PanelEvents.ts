import { createContext } from 'react';
import { maxEvents, validateEventNames, validateSDKEvent, type SDKEvent } from '../builder/program/panelEvents.ts';
import type { WatchFlag as PanelColor } from './marketData.ts';

type Listener=(batch:SDKEvent[])=>void;
type Peer={
  color:PanelColor; names:Set<string>; receive:Listener;
  sent:number[]; received:number[];
};

// Uma janela deslizante por direção limita tanto um emissor rápido quanto
// muitos emissores simultâneos apontando para um único painel.
function reserve(window:number[],limit:number,amount:number,now:number) {
  while (window.length && now-window[0]>=1000) window.shift();
  if (window.length+amount>limit) return false;
  for (let i=0;i<amount;i++) window.push(now);
  return true;
}

// Cada dashboard tem seu próprio roteador. Sem singleton, localStorage, fila histórica ou replay.
export function createPanelEventHub(clock=()=>performance.now()) {
  const peers=new Map<string,Peer>();
  return {
    connect(panelId:string,color:PanelColor,receive:Listener) {
      const peer:Peer={color,receive,names:new Set(),sent:[],received:[]};
      peers.set(panelId,peer);
      const active=()=>peers.get(panelId)===peer;
      return {
        subscribe(names?:string[]) {
          if (!active()) return;
          if (!names?.length) peer.names.clear();
          else peer.names=new Set(validateEventNames(names));
        },
        publish(events:SDKEvent[]) {
          if (!active() || !events.length || events.length>maxEvents) return;
          const now=clock();
          if (!reserve(peer.sent,32,events.length,now)) return;
          const batch=events.map(validateSDKEvent);
          for (const other of peers.values()) {
            if (other===peer || other.color!==color || !other.names.size) continue;
            const matches=batch.filter(event=>other.names.has(event.name));
            if (matches.length && reserve(other.received,64,matches.length,now)) other.receive(matches);
          }
        },
        close() { if (active()) peers.delete(panelId); },
      };
    },
  };
}

type Hub=ReturnType<typeof createPanelEventHub>;
export type PanelEventPort=ReturnType<Hub['connect']>;
export const PanelEventContext=createContext<{hub:Hub;id:string;color:PanelColor|null}|undefined>(undefined);
