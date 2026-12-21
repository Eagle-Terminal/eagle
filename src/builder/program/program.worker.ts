import variant from '@jitl/quickjs-wasmfile-release-sync';
import wasmLocation from '@jitl/quickjs-wasmfile-release-sync/wasm?url';
import { newQuickJSWASMModuleFromVariant, newVariant } from 'quickjs-emscripten-core';
import { panelHost } from './panelHost.ts';
import type { HostRequest } from './panelMessages.ts';

const host=newQuickJSWASMModuleFromVariant(newVariant(variant,{wasmLocation})).then(panelHost);
self.onmessage=async ({data}:MessageEvent<HostRequest>)=>{
  try {
    const reply=(await host).handle(data);
    if (reply) self.postMessage(reply);
  } catch {
    self.postMessage({id:data.id,result:{error:'Erro ao carregar o motor JSX.'}});
  }
};
