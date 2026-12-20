import type { QuickJSWASMModule } from 'quickjs-emscripten-core';
import { sdkMarket } from '../../eagle/sdk.ts';
import { startPanel, type Response } from './runtime.ts';
import { panelsPerWorker, type Prices, type HostRequest, type HostReply } from './panelMessages.ts';

// Um worker atende apenas um conjunto imutável de dados de mercado. A segunda
// instância usa as mesmas séries e o mesmo cache de campos, nunca o mesmo runtime.
export function panelHost(engine:QuickJSWASMModule) {
  let inputs:Prices|undefined;
  let cache:ReturnType<typeof sdkMarket>|undefined;
  const panels=new Map<number,ReturnType<typeof startPanel>>();
  function close(id:number) {
    const panel=panels.get(id);
    panels.delete(id);
    panel?.dispose();
  }
  function handle(message:HostRequest):HostReply|undefined {
    const {id}=message;
    if ('close' in message) { close(id); return; }
    let logs:string[]=[];
    try {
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
      const update='update' in message ? message.update : undefined;
      const tree=panel.render(update);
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
    dispose:()=>{for(const id of panels.keys()) close(id);},
  };
}
