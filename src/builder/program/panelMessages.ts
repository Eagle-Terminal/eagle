import type { Command, Data, PanelSize, Response } from './runtime.ts';

export const panelsPerWorker=2;
// Configuração de cada painel, independente dos preços compartilhados no worker.
export type PanelOptions = Pick<Data,keyof PanelSize|'accent'|'link'|'controls'>;
export type Prices = Omit<Data,keyof PanelOptions>;
export type Update = Exclude<Command,{code:string}>;
export type HostRequest = {id:number} & (
  | {code:string; config:PanelOptions; prices?:Prices}
  | {update:Update}
  | {close:true}
);
export type HostReply={id:number; result:Response};
