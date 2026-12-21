import { transform } from 'sucrase';
import type { QuickJSWASMModule } from 'quickjs-emscripten-core';
import { quoteBudget, type QuoteDemand, type QuoteData } from '../../eagle/quoteSpec.ts';
import { MAX_HISTORY_DEMANDS, MAX_HISTORY_EXPANSIONS, reserveHistory, type HistoryDemand } from '../../eagle/historyDemand.ts';
import { applyHistoryUpdate, type HistoryUpdate } from './panelHistory.ts';
import type { Prices } from './panelMessages.ts';
import type { Feed } from '../pineMarket.ts';
import { weeklyUniverse } from './universe.ts';
import { createSDKBridge, originalSymbols, type SDKData, type sdkMarket } from '../../eagle/sdk.ts';
import { integrationMethods, methods } from '../../eagle/contract.ts';
import { widgetBridge } from './widgetBridge.ts';
import { eagleUIBridge } from './eagleUI.ts';
import type { ControlValues } from './panelConfig.ts';
import { installConsole, consoleBridge } from './console.ts';
import type { LinkData, PanelEffect } from '../../eagle/connection.ts';
import { technicals } from '../../eagle/technicalContract.ts';
import { calculateTechnical } from '../../eagle/technicals.ts';
import { validateTree, type View } from './view.ts';
import { cutoff } from '../../eagle/extension.ts';
import type { ChartEventData } from './chartSpec.ts';
import { authorBridge } from './authorBridge.ts';
import { maxEvents, validateSDKEvent, validateEventNames, type SDKEvent } from './panelEvents.ts';

export type PanelSize = { width:number; height?:number; areas?:{width:number;height:number}[] };
export type PanelControls = Readonly<ControlValues>;
export type Data = SDKData & PanelSize & { accent:string; controls?:PanelControls };
export type Interaction = Partial<ChartEventData> & {
  id:number; revision?:number; index?:number; column?:number; value?:string; checked?:boolean; key?:string;
  action?:string; indices?:number[]; ratio?:number;
  startX?:number; startY?:number; dx?:number; dy?:number; cancelled?:boolean;
  x?:number; y?:number; width?:number; height?:number; svgX?:number; svgY?:number;
  shiftKey?:boolean; altKey?:boolean; ctrlKey?:boolean; metaKey?:boolean;
  button?:number; buttons?:number; pointerType?:string; deltaX?:number; deltaY?:number; deltaMode?:number;
};
export type Command = {code:string; data:Data} | {event:Interaction} | PanelSize | {controls:PanelControls} | {link:LinkData} | {events:SDKEvent[]} |
  {prices:Prices} | {history:HistoryUpdate|undefined; quotes?:QuoteData; renewal?:boolean};
export type Response = ({tree:View;revision:number;requests?:HistoryDemand[];quotes?:QuoteDemand;notice?:string;effects?:PanelEffect[];events?:SDKEvent[];subscriptions?:string[]} | {error:string}) & {logs?:string[]};

// O autor e os callbacks vivem no mesmo contexto QuickJS. Só a descrição serializada
// da interface atravessa a fronteira. Não exporte o contexto real do navegador.
// Small weekly markets can be copied into QuickJS eagerly. Larger ones
// always use the paged SDK, including after a supplemental history load.
const eagerWeeklyMembers=24;
const bridge = `
const state = Object.create(null);
// A grande maioria dos scanners só usa eagle.scan e eagle.history. Materialize
// as barras do gráfico uma única vez, somente se o autor as acessar.
const panelBars = ((load,parse)=>{
  let bars;
  return reset=>{
    if (reset) { bars=undefined; return; }
    return bars ??= parse(load());
  };
})(__readBars,JSON.parse);
delete globalThis.__readBars;
${authorBridge}
const eagle = (()=>{
  const api=Object.create(null);
  api.events=__author.events;
  api.component=__author.component;
  for (const name of ${JSON.stringify([...Object.keys(methods),...Object.keys(integrationMethods)])}) {
    const [space,key]=name.split(".");
    const call=(...args)=>{
      const response=JSON.parse(readSDK(JSON.stringify([name,...args])));
      if (response.error) throw Error(response.error);
      return response.result;
    };
    if (key) (api[space] ??= Object.create(null))[key]=call;
    else api[space]=call;
  }
  Object.values(api).forEach(Object.freeze);
  return Object.freeze(api);
})();
const theme = Object.freeze(Object.fromEntries(
  ["accent","background","surface","text","muted","border","positive","negative","info","warning"]
    .map(name=>[name,"var(--eagle-"+name+")"])
));
// Altura zero indica um contêiner que cresce com o conteúdo. O painel e cada
// área medida usam os mesmos limites, em pixels do espaço realmente disponível.
function __eagleLayout(width,height=0) {
  return Object.freeze({width,height,narrow:width<360,compact:width<560,short:height>0 && height<300,bounded:height>0});
}
data.layout=__eagleLayout(data.width,data.height);
data.controls=Object.freeze(data.controls);
const __EagleFragment = Symbol();
let actions = [];
let currentRevision=0, previousActions=[], dispatchRevision=-1, dispatchActions=[];
// Um vínculo é local à VM. O programa pode ler ou substituir o mesmo state.
function __bindField(name) {
  if (typeof name!=="string" || !/^[a-zA-Z_][a-zA-Z0-9_]{0,63}$/.test(name) ||
      Object.hasOwn(Object.prototype,name)) throw Error("Use em bind um nome de campo simples de state.");
  return name;
}
${widgetBridge}
${eagleUIBridge}
function __eagleElement(tag, props, ...children) {
  // Os nós de texto e as formas SVG normalmente não precisam de cópias.
  for (let i=0;i<children.length;i++) {
    const value=children[i];
    if (value==null || typeof value==="boolean" || Array.isArray(value)) {
      children=children.flat(Infinity).filter(x=>x!=null && typeof x!=="boolean");
      break;
    }
  }
  if (tag === __EagleFragment) return children;
  if (typeof tag === "function") return tag({...props,children});
  const attrs = {...props};
  const keys=Object.keys(attrs);
  for (let i=0;i<keys.length;i++) {
    const k=keys[i],v=attrs[k];
    if (typeof v === "function") {
      if (!k.startsWith("on")) throw Error("Use callbacks apenas em eventos");
      attrs[k] = actions.push(v) - 1;
    }
  }
  return {tag,attrs,children};
}
const cache = new Map();
const ta = Object.freeze(Object.fromEntries(${JSON.stringify(technicals.map(t=>t.id.slice(3)))}.map(name=>[name,(...args)=>{
  const key = JSON.stringify([name,...args]);
  if (!cache.has(key)) {
    const response = JSON.parse(readSeries(key));
    if (response.error) throw Error("ta."+name+" · "+response.error);
    const series = response.series;
    if (Array.isArray(series[0])) series.forEach(Object.freeze);
    if (cache.size>=64) cache.delete(cache.keys().next().value);
    cache.set(key,Object.freeze(series));
  }
  return cache.get(key);
}])));
function dispatchPanelAction({revision=currentRevision,...e}) {
  // Um clique já enviado pode chegar após o filtro mudar a ordem dos botões.
  // Preserve o lote que originou o gesto, sem reaplicar um ID a outro controle.
  const callbacks = revision===currentRevision ? actions :
    revision===currentRevision-1 ? previousActions :
    revision===dispatchRevision ? dispatchActions : null;
  if (!callbacks || !Number.isInteger(e.id) || typeof callbacks[e.id]!=="function") return;
  dispatchActions=callbacks;
  dispatchRevision=revision;
  callbacks[e.id]({...e, target:{value:e.value,checked:e.checked}});
}
// A forma clássica ainda funciona em universos grandes, mas o histórico só
// atravessa a ponte para os símbolos lidos. Uma varredura usa eagle.scan.
let members;
function lazyMembers() {
  if (!members) {
    const list=[];
    let page;
    do {
      page=eagle.scan({fields:["symbol","sector"],limit:500,offset:list.length});
      for (const {symbol,sector} of page.rows) {
        let weeks;
        list.push({symbol,sector,get weeks(){
          return weeks ??= eagle.history(symbol,{period:"W",limit:260});
        }});
      }
    } while (list.length<page.total && page.rows.length);
    members=list;
  }
  return members;
}
function draw(command) {
  if ("width" in command) {
    data.width=command.width;
    data.height=command.height ?? data.height;
    data.areas=command.areas;
    data.layout=__eagleLayout(data.width,data.height);
  }
  if ("controls" in command) data.controls=Object.freeze(command.controls);
  previousActions=actions;
  currentRevision++;
  actions = [];
  if (typeof __EaglePanel !== "function") throw Error("Defina function Panel({ bars, state }) e retorne JSX.");
  const props={...data,get bars(){return panelBars()},state,ta,theme,eagle,ui};
  delete props.areas;
  if (data.lazyWeekly) {
    delete props.lazyWeekly;
    Object.defineProperty(props,"universe",{enumerable:true,get:lazyMembers});
  }
  __beginEagleLayout();
  __author.begin();
  const output = __EaglePanel(props);
  if (output == null) throw Error("Panel precisa retornar uma interface.");
  return __author.finish(output);
}
`;

export function startPanel(engine:QuickJSWASMModule, code:string, data:Data, logs:string[] = [], market?:ReturnType<typeof sdkMarket>) {
  if (code.length>100000) throw Error('Limite de 100.000 caracteres.');
  let js:string;
  try {
    js = transform(code,{transforms:['jsx'],production:true,jsxPragma:'__eagleElement',jsxFragmentPragma:'__EagleFragment'}).code;
  } catch (e) {
    const message = e instanceof Error ? e.message : 'Sintaxe inválida';
    const location = message.match(/\((\d+):(\d+)\)$/);
    throw Error((location ? 'Linha '+location[1]+' · ' : '') + message);
  }
  // The host resolves only actual SDK calls. The VM never sees a network
  // client and cannot send an arbitrary address, credentials or provider ID.
  const requests=new Map<string,HistoryDemand>();
  const quotes=quoteBudget();
  let expansions=0, grew=false;
  let notice:string|undefined;
  const request=data.source==='local' ? (demand:HistoryDemand)=>{
    grew=reserveHistory(requests,demand) || grew;
  } : undefined;
  const channel=request ? {
    data:undefined as QuoteData|undefined,
    notice(message:string) { notice??=message; },
    request(d:QuoteDemand) { grew=quotes.add(d) || grew; },
  } : undefined;
  let supplemental:Feed[]=[];
  let link=data.link;
  if (request) data={...data,originalSymbols:originalSymbols(data)};
  let sdk=createSDKBridge(data,market,request,channel);
  function refreshHistory(update?:HistoryUpdate, batch?:QuoteData, prices?:Prices, shared?:typeof market) {
    if (!request || !channel || (update && update.length>MAX_HISTORY_DEMANDS)) throw Error('Atualização de histórico inválida.');
    if (prices) {
      if (prices.source!==data.source || prices.symbol!==data.symbol || prices.period!==data.period) {
        throw Error('A seleção de mercado mudou. Reinicie o painel.');
      }
      if (prices.bars!==data.bars) evaluate('panelBars(true);cache.clear();').dispose();
      data={...data,...prices,originalSymbols:originalSymbols(prices)};
      market=shared;
    }
    if (update) supplemental=applyHistoryUpdate(supplemental,update);
    if (batch) channel.data=batch;
    if (!update && !prices) {
      // Quote TTLs do not invalidate immutable history, technicals or Pine.
      sdk.refreshQuotes();
      return;
    }
    const feeds=[...(data.feeds ?? []),...supplemental];
    const universe=data.universe && supplemental.length ? weeklyUniverse(feeds,data.liveThrough) : data.universe;
    sdk=createSDKBridge({...data,feeds,link,universe},supplemental.length ? undefined : market,request,channel);
    if (universe) {
      if (universe.length>eagerWeeklyMembers) {
        evaluate('members=undefined;data.lazyWeekly=true;data.universe=undefined;').dispose();
        return;
      }
      const value=vm.newString(JSON.stringify(universe));
      try {
        vm.setProp(vm.global,'__eagleWeeks',value);
        evaluate('members=undefined;data.lazyWeekly=false;data.universe=JSON.parse(__eagleWeeks);delete globalThis.__eagleWeeks;').dispose();
      } finally { value.dispose(); }
    }
  }
  const vm = engine.newContext();
  let deadline = 0, count = 0;
  vm.runtime.setMemoryLimit(24*1024*1024);
  vm.runtime.setMaxStackSize(320*1024);
  vm.runtime.setInterruptHandler(()=>Date.now()>deadline);
  // Only frames from the compiled author module refer to lines in the editor.
  // SDK helpers and the event dispatcher have their own unrelated line numbers.
  function evaluate(code:string, filename='eagle-runtime.js') {
    sdk.reset();
    count=0;
    deadline = Date.now()+350;
    const result = vm.evalCode(code,filename,{type:'global'});
    if (result.error) {
      const error = vm.dump(result.error);
      result.error.dispose();
      const line = typeof error?.stack==='string' && error.stack.match(/painel\.jsx:(\d+)/)?.[1];
      const message = error?.message==='interrupted' ? 'Tempo de execução excedido.' : error?.message;
      throw Error((line ? 'Linha '+line+' · ' : '') + (message ?? 'Falha ao executar o painel.'));
    }
    return result.value;
  }
  try {
    installConsole(vm,logs);
    const readSDK=vm.newFunction('readSDK',input=>{
      if (!input || vm.typeof(input)!=='string') return vm.null;
      return vm.newString(sdk.request(vm.getString(input)));
    });
    vm.setProp(vm.global,'readSDK',readSDK);
    readSDK.dispose();
    const series = vm.newFunction('readSeries',input=>{
      try {
        if (++count>64) throw Error('Limite de 64 cálculos técnicos por execução.');
        if (!input || vm.typeof(input)!=='string') throw Error('Parâmetros inválidos.');
        const request=vm.getString(input);
        if (request.length>300000) throw Error('Parâmetros técnicos muito grandes.');
        const call:unknown=JSON.parse(request);
        if (!Array.isArray(call) || typeof call[0]!=='string' || call.length>5) throw Error('Série inválida.');
        const values=calculateTechnical(data.bars,call[0],call.slice(1));
        return vm.newString(JSON.stringify({series:values}));
      } catch (e) {
        return vm.newString(JSON.stringify({error:e instanceof Error ? e.message.slice(0,200) : 'Falha ao calcular série.'}));
      }
    });
    vm.setProp(vm.global,'readSeries',series);
    series.dispose();
    // Os outros feeds ficam no worker. O autor só recebe o resultado das consultas.
    const {symbol,period,width,height=0,areas,controls={},accent}=data;
    const readBars=vm.newFunction('__readBars',()=>vm.newString(JSON.stringify(data.bars)));
    vm.setProp(vm.global,'__readBars',readBars);
    readBars.dispose();
    // O universo JSX e as consultas do Registry usam a mesma data de corte.
    const lazyWeekly=(data.universe?.length??0)>eagerWeeklyMembers;
    const universe=lazyWeekly ? undefined : data.snapshots ? data.universe?.map(member=>{
      const snapshot=data.snapshots?.[member.symbol];
      const sector=snapshot?.values.sector;
      return typeof sector==='string' && snapshot?.asOf===cutoff(member) ? {...member,sector} : member;
    }) : data.universe;
    // O lote de barras é dado, não precisa passar pelo compilador de JavaScript
    // como um literal escapado de vários megabytes.
    const payload=vm.newString(JSON.stringify({symbol,period,width,height,areas,controls,accent,universe,lazyWeekly:lazyWeekly||undefined}));
    try { vm.setProp(vm.global,'__eagleInput',payload); }
    finally { payload.dispose(); }
    evaluate('const data = JSON.parse(__eagleInput); delete globalThis.__eagleInput;'+bridge+consoleBridge).dispose();
    evaluate('const __EaglePanel = (()=>{"use strict";'+js+'\n;return typeof Panel==="function" ? Panel : null;})();','painel.jsx').dispose();
  } catch (error) {
    vm.dispose();
    throw error;
  }
  let pending:PanelEffect[]=[], revision=0, outgoing:SDKEvent[]=[], subscriptions:string[]=[];
  function batch(value:unknown) {
    if (!Array.isArray(value) || value.length>maxEvents) throw Error('Lote de eventos inválido.');
    return value.map(event=>validateSDKEvent(event));
  }
  return {
    revision:()=>revision,
    requests:()=>Array.from(requests.values()),
    quotes:quotes.current,
    notice:()=>notice,
    effects() { return pending; },
    events() { return outgoing; },
    subscriptions() { return subscriptions; },
    logs,
    render(command:Exclude<Command,{code:string}>|Record<string,never> = {}, shared?:typeof market): View {
      pending=[];
      outgoing=[];
      // Count all reservations in one discovery chain, including nested
      // queries. A settled view starts a new budget on its next TTL refresh.
      const continuation='history' in command && !command.renewal && grew;
      if (!continuation) { requests.clear(); quotes.clear(); expansions=0; }
      if ('history' in command) refreshHistory(command.history,command.quotes);
      if ('prices' in command) refreshHistory(undefined,undefined,command.prices,shared);
      grew=false;
      notice=undefined;
      if ('link' in command) {
        link=command.link!;
        sdk.update(link);
      }
      let writes:PanelEffect[]=[];
      let emitted:SDKEvent[]=[];
      // Receber uma mensagem só pode atualizar a VM local. Efeitos e emissões
      // são coletados exclusivamente a partir de uma interação do painel.
      if ('events' in command) {
        const messages=JSON.stringify(JSON.stringify(batch(command.events)));
        evaluate('__author.receive(JSON.parse('+messages+'))').dispose();
      }
      if ('event' in command) {
        sdk.begin();
        try {
          const result=evaluate('__author.dispatch(JSON.parse('+JSON.stringify(JSON.stringify(command.event))+'))');
          try { emitted=batch(JSON.parse(vm.getString(result))); }
          finally { result.dispose(); }
        }
        finally { writes=sdk.end(); }
      }
      const redraw='width' in command || 'controls' in command ? command : {};
      const value = evaluate('draw('+JSON.stringify(redraw)+')');
      let raw:string;
      try {
        if (vm.typeof(value)!=='string') throw Error('A saída precisa ser JSX.');
        raw = vm.getString(value);
      } finally { value.dispose(); }
      if (raw.length>1000000) throw Error('Interface acima de 1 MB.');
      const output=JSON.parse(raw);
      // Bound self-expanding lookbacks without counting normal TTL refreshes.
      if (continuation && grew && ++expansions>MAX_HISTORY_EXPANSIONS) {
        throw Error('Consultas de histórico em ciclo. Defina um limite estável.');
      }
      const tree=validateTree(output.tree,sdk.chart);
      subscriptions=validateEventNames(output.subscriptions);
      revision++;
      pending=writes;
      outgoing=emitted;
      return tree;
    },
    dispose:()=>vm.dispose(),
  };
}
