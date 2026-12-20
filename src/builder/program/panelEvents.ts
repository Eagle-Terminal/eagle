// Contrato de mensagens compartilhado pelo worker e o roteador do dashboard.
// As chaves do painel, do grupo e do dashboard nunca vêm da mensagem do autor.
export type SDKEvent={name:string;data:unknown};
export const maxEvents=8;
const reserved=new Set(['__proto__','prototype','constructor']);

function eventName(value:unknown):string {
  if (typeof value!=='string' || !/^[A-Za-z][A-Za-z0-9._:-]{0,63}$/.test(value) || reserved.has(value)) {
    throw Error('Use um nome de evento de até 64 caracteres, começando por uma letra.');
  }
  return value;
}

export function validateEventNames(input:unknown):string[] {
  if (!Array.isArray(input) || input.length>24) throw Error('Limite de 24 assinaturas de eventos por painel.');
  if (!input.length) return [];
  const names=input.map(eventName);
  if (new Set(names).size!==names.length) throw Error('Use apenas uma assinatura por nome de evento.');
  return names;
}

export function validateSDKEvent(input:unknown):SDKEvent {
  if (!input || typeof input!=='object' || !Object.hasOwn(input,'name') || !Object.hasOwn(input,'data')) {
    throw Error('Evento de painel inválido. Informe nome e dados.');
  }
  const {name,data}=input as SDKEvent;
  eventName(name);
  let count=0;
  function visit(value:unknown,level:number) {
    if (++count>256 || level>6) throw Error('Limite de 256 valores e 6 níveis por evento.');
    if (value===null || typeof value==='string' || typeof value==='boolean' || Number.isFinite(value)) return;
    if (Array.isArray(value)) {
      for (const element of value) visit(element,level+1);
      return;
    }
    if (!value || typeof value!=='object' || ![Object.prototype,null].includes(Object.getPrototypeOf(value))) {
      throw Error('Use dados JSON no evento.');
    }
    for (const key of Object.keys(value)) {
      if (reserved.has(key)) throw Error('Chave reservada nos dados do evento.');
      visit((value as Record<string,unknown>)[key],level+1);
    }
  }
  visit(data,0);
  if (JSON.stringify(data).length>4096) throw Error('Limite de 4.096 caracteres JSON nos dados do evento.');
  return {name,data};
}
