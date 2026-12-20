import { panelsPerWorker, type HostRequest, type HostReply, type PanelOptions, type Prices, type Update } from './panelMessages.ts';
import type { Response } from './runtime.ts';
import { applyHistoryUpdate, historyUpdate, type HistoryUpdate } from './panelHistory.ts';
import type { Feed } from '../pineMarket.ts';
import { panelChoices } from './panelChoices.ts';

type Receive=(result:Response)=>void;
type Client={receive:Receive; recover?:()=>void; history?:Feed[]};
type Group={worker:Worker; prices:Prices; clients:Map<number,Client>};
const groups=new Set<Group>();
let next=0;
const barCount=(update:HistoryUpdate)=>update.reduce((sum,item)=>sum+(item.bars?.length??0),0);

// Objetos de preços são substituídos, nunca editados. Um novo CSV tem outra
// identidade mesmo quando coincide em símbolos, tamanho e última data.
function sameSeries(a:Prices,b:Prices) {
  if (a.bars!==b.bars || a.symbol!==b.symbol || a.period!==b.period || a.source!==b.source ||
      a.incomplete!==b.incomplete || a.universe!==b.universe || a.snapshots!==b.snapshots) return false;
  const feeds=b.feeds;
  return a.feeds===feeds || !!(feeds && a.feeds && a.feeds.length===feeds.length &&
    a.feeds.every((f,i)=>f.symbol===feeds[i].symbol && f.period===feeds[i].period && f.bars===feeds[i].bars && f.incomplete===feeds[i].incomplete));
}
function release(group:Group) {
  groups.delete(group);
  group.clients.clear();
  group.worker.terminate();
}
function crash(group:Group,message:string,timeoutId?:number) {
  if (!group.clients.size || timeoutId!==undefined && !group.clients.has(timeoutId)) return;
  const clients=[...group.clients];
  release(group);
  for (const [id,client] of clients) {
    // On a process failure we cannot attribute the crash. Retry each client
    // once in isolation. For a known timeout, never replay the failing job.
    if (clients.length>1 && id!==timeoutId && client.recover) client.recover();
    else client.receive({error:message});
  }
}
function allocate(prices:Prices,isolated:boolean) {
  const worker=new Worker(new URL('./program.worker.ts',import.meta.url),{type:'module'});
  const group:Group={prices,worker,clients:new Map()};
  worker.onmessage=({data:{id,result}}:MessageEvent<HostReply>)=>group.clients.get(id)?.receive(result);
  worker.onerror=worker.onmessageerror=()=>crash(group,'Erro ao executar o motor JSX.');
  if (!isolated) groups.add(group);
  return group;
}
function recent(prices:Prices):Prices {
  const clipped=new Map<Prices['bars'],Prices['bars']>();
  const clip=(bars:Prices['bars'])=>{
    if (bars.length<=5000) return bars;
    let slice=clipped.get(bars);
    if (!slice) clipped.set(bars,slice=bars.slice(-5000));
    return slice;
  };
  return {...prices,bars:clip(prices.bars),feeds:prices.feeds?.map(f=>({...f,bars:clip(f.bars)}))};
}
export function attachPanel(prices:Prices, receive:Receive, {isolated=false,recover}:{isolated?:boolean;recover?:()=>void}={}) {
  const shared=isolated ? undefined : [...groups].find(g=>g.clients.size<panelsPerWorker &&
    g.prices.liveThrough===prices.liveThrough && sameSeries(g.prices,prices));
  const group=shared??allocate(prices,isolated);
  const id=++next;
  const client:Client={receive,recover};
  group.clients.set(id,client);
  const post=(message:HostRequest)=>{
    const options='code' in message ? message.config : 'update' in message && 'link' in message.update ? message.update : undefined;
    if (options?.link?.choices===panelChoices) {
      message.catalog=true;
      const link={...options.link,choices:[]};
      if ('code' in message) message.config={...message.config,link};
      else if ('update' in message) message.update={link};
    }
    group.worker.postMessage(message);
  };
  return {
    open(code:string,config:PanelOptions) {
      post({id,code,config,prices:shared ? undefined : recent(prices)});
    },
    update(update:Update) {
      if ('history' in update && update.history) {
        const history=applyHistoryUpdate(client.history??[],update.history);
        client.history=history;
        // The worker has the same ordered snapshots as this group. Use a
        // peer's immutable series only when that sends fewer actual bars.
        const count=barCount(update.history);
        if (count) for (const [peerId,peer] of group.clients) {
          if (peerId===id || !peer.history?.length) continue;
          const delta=historyUpdate(peer.history,history);
          if (!delta || barCount(delta)<count) {
            return post({id,historyFrom:peerId,update:{...update,history:delta}});
          }
        }
      }
      if (!('prices' in update)) return post({id,update});
      // Messages are FIFO. The first client sends a new immutable snapshot,
      // peers using the same snapshot only have to adopt it on their turn.
      const next=update.prices;
      const same=sameSeries(group.prices,next);
      if (!same) post({id,refresh:true,prices:recent(next)});
      else if (group.prices.liveThrough!==next.liveThrough) post({id,refresh:true,clock:next.liveThrough});
      else post({id,refresh:true});
      group.prices=next;
    },
    abort() { crash(group,'Tempo de execução excedido no worker. Reinicie o painel.',id); },
    close() {
      if (!group.clients.delete(id)) return;
      if (!group.clients.size) release(group);
      else post({id,close:true});
    },
  };
}
