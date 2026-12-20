import type { QuickJSWASMModule } from 'quickjs-emscripten-core';
import { sdkMarket } from '../../eagle/sdk.ts';
import { startPanel, type Response } from './runtime.ts';
import { panelsPerWorker, type Prices, type HostRequest, type HostReply } from './panelMessages.ts';
import { applyHistoryUpdate } from './panelHistory.ts';
import type { Feed } from '../pineMarket.ts';
import { panelChoices } from './panelChoices.ts';

// The most recently posted snapshot and its field cache can be adopted by
// another panel. A peer still on the previous snapshot retains its own view.
export function panelHost(engine:QuickJSWASMModule) {
  let inputs:Prices|undefined;
  let cache:ReturnType<typeof sdkMarket>|undefined;
  const panels=new Map<number,ReturnType<typeof startPanel>>();
  // Keep the last transmitted windows until the explicit close message:
  // another panel may already have queued a reference before a render error.
  const windows=new Map<number,Feed[]>();
  function close(id:number) {
    const panel=panels.get(id);
    panels.delete(id);
    panel?.dispose();
  }
  function handle(message:HostRequest):HostReply|undefined {
    const {id}=message;
    if ('close' in message) { windows.delete(id); close(id); return; }
    let logs:string[]=[];
    try {
      if (message.catalog) {
        const options='code' in message ? message.config : 'update' in message && 'link' in message.update ? message.update : undefined;
        if (options?.link) options.link.choices=panelChoices;
      }
      if ('code' in message) {
        if (panels.has(id) || panels.size>=panelsPerWorker) throw Error('Instância de painel inválida.');
        if (message.prices) {
          if (inputs) throw Error('O conjunto de dados do worker já foi definido.');
          inputs=message.prices;
        }
        if (!inputs) throw Error('Dados de mercado indisponíveis.');
        cache ??= sdkMarket(inputs);
        panels.set(id,startPanel(engine,message.code,{...inputs,...message.config},logs,cache));
      }
      const panel=panels.get(id);
      if (!panel) throw Error('Painel encerrado.');
      logs=panel.logs;
      if ('refresh' in message) {
        if (!inputs) throw Error('Dados de mercado indisponíveis.');
        if (message.prices) {
          inputs=message.prices;
          cache=sdkMarket(inputs);
        } else if ('clock' in message) inputs={...inputs,liveThrough:message.clock};
      }
      let update='update' in message ? message.update : 'refresh' in message ? {prices:inputs!} : undefined;
      if ('update' in message && 'history' in message.update) {
        const {historyFrom}=message;
        const sent=message.update.history;
        if (sent || historyFrom!==undefined) {
          const prior=windows.get(historyFrom??id);
          if (historyFrom!==undefined && !prior) throw Error('Série compartilhada indisponível.');
          const history=sent ? applyHistoryUpdate(prior??[],sent) : prior!;
          windows.set(id,history);
          update={...message.update,history};
        }
      }
      const tree=panel.render(update,cache);
      const result:Response={tree,revision:panel.revision(),effects:panel.effects()};
      const requests=panel.requests();
      if (requests.length) result.requests=requests;
      const quotes=panel.quotes();
      if (quotes) result.quotes=quotes;
      const notice=panel.notice();
      if (notice) result.notice=notice;
      const names=panel.subscriptions();
      if (names.length) result.subscriptions=names;
      if (update && 'event' in update) {
        const events=panel.events();
        if (events.length) result.events=events;
      }
      if (logs.length) result.logs=logs;
      return {id,result};
    } catch (e) {
      close(id);
      const result:Response={error:(e instanceof Error ? e.message : 'Erro no painel.').slice(0,600)};
      if (logs.length) result.logs=logs;
      return {id,result};
    }
  }
  return {
    handle,
    dispose:()=>{windows.clear();for(const id of panels.keys()) close(id);},
  };
}
