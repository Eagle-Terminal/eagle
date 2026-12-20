import { panelsPerWorker, type HostRequest, type HostReply, type PanelOptions, type Prices, type Update } from './panelMessages.ts';
import type { Response } from './runtime.ts';

type Receive=(result:Response)=>void;
type Client={receive:Receive; recover?:()=>void};
type Group={worker:Worker; prices:Prices; clients:Map<number,Client>};
const groups=new Set<Group>();
let next=0;

// Objetos de preços são substituídos, nunca editados. Um novo CSV tem outra
// identidade mesmo quando coincide em símbolos, tamanho e última data.
function samePrices(a:Prices,b:Prices) {
  if (a.bars!==b.bars || a.symbol!==b.symbol || a.period!==b.period || a.source!==b.source ||
      a.universe!==b.universe || a.snapshots!==b.snapshots || a.liveThrough!==b.liveThrough) return false;
  const feeds=b.feeds;
  return a.feeds===feeds || !!(feeds && a.feeds && a.feeds.length===feeds.length &&
    a.feeds.every((f,i)=>f.symbol===feeds[i].symbol && f.period===feeds[i].period && f.bars===feeds[i].bars));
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
  const clip=(bars:Prices['bars'])=>bars.length>5000 ? bars.slice(-5000) : bars;
  return {...prices,bars:clip(prices.bars),feeds:prices.feeds?.map(f=>({...f,bars:clip(f.bars)}))};
}
export function attachPanel(prices:Prices, receive:Receive, {isolated=false,recover}:{isolated?:boolean;recover?:()=>void}={}) {
  const shared=isolated ? undefined : [...groups].find(g=>g.clients.size<panelsPerWorker && samePrices(g.prices,prices));
  const group=shared??allocate(prices,isolated);
  const id=++next;
  group.clients.set(id,{receive,recover});
  const post=(message:HostRequest)=>group.worker.postMessage(message);
  return {
    open(code:string,config:PanelOptions) {
      post({id,code,config,prices:shared ? undefined : recent(prices)});
    },
    update(update:Update) { post({id,update}); },
    abort() { crash(group,'Tempo de execução excedido no worker. Reinicie o painel.',id); },
    close() {
      if (!group.clients.delete(id)) return;
      if (!group.clients.size) release(group);
      else post({id,close:true});
    },
  };
}
