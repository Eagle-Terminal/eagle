import type { Fact, InputType, Snapshots, Snapshot } from './extension.ts';
import { inputTypes } from './extensions.ts';

export const maxMarketSymbols=5000;
const validated=new WeakSet<object>();

function object(value:unknown):value is Record<string,unknown> {
  return typeof value==='object' && value!==null && !Array.isArray(value);
}
function date(value:unknown):value is string {
  return typeof value==='string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value))
    && new Date(value).toISOString().slice(0,10)===value;
}
function fact(value:unknown,type:InputType,key:string):Fact {
  if (value===null) return null;
  switch(type) {
    case 'series':
      if (Array.isArray(value) && value.length<=512 && value.every(n=>n===null || Number.isFinite(n)))
        return Object.freeze([...value]);
      break;
    case 'flag': if (value===1 || value===0 || typeof value==='boolean') return Number(value); break;
    case 'date': if (date(value)) return value; break;
    case 'string':
      if (typeof value==='string' && value.trim() && value.length<=2048) return value.trim();
      break;
    case 'number': if (typeof value==='number' && Number.isFinite(value)) return value; break;
  }
  throw Error('Valor inválido em '+key+'. Tipo esperado: '+type+'.');
}

// Aceita somente o contrato público. Cada símbolo tem uma fotografia de dados já
// publicados no corte, não um histórico com informações divulgadas posteriormente.
export function validateSnapshots(input:unknown):Snapshots {
  // parseSnapshots já validou e congelou toda a árvore. Uma nova sessão pode
  // reutilizá-la sem copiar as séries ou confiar em objetos externos congelados.
  const invalid='Informe um objeto JSON com 1 a 5.000 símbolos.';
  if (!object(input)) throw Error(invalid);
  if (validated.has(input)) return input as Snapshots;
  const symbols=Object.keys(input);
  if (!symbols.length || symbols.length>maxMarketSymbols) throw Error(invalid);
  // Objetos do host podem reutilizar a mesma série milhares de vezes, sem
  // passar pelo limite de 4 MB do JSON. Limite também as cópias em memória.
  let samples=0;
  const result:Record<string,Snapshot>=Object.create(null);
  for (const symbol of symbols) {
    const entry=input[symbol];
    if (!/^[A-Z0-9._!:-]{1,60}$/.test(symbol) || !object(entry) || !date(entry.asOf) || !object(entry.values) ||
        Object.keys(entry).some(k=>k!=='asOf' && k!=='values')) {
      throw Error('Revise '+symbol.slice(0,60)+'. Cada símbolo em maiúsculas precisa de asOf (AAAA-MM-DD) e values.');
    }
    const values:Record<string,Fact>=Object.create(null);
    for (const [key,value] of Object.entries(entry.values)) {
      if (!Object.hasOwn(inputTypes,key)) throw Error('Insumo desconhecido em '+symbol+' — '+key.slice(0,80)+'.');
      if (Array.isArray(value) && (samples+=value.length)>4*1024*1024)
        throw Error('Limite de 4.194.304 amostras nas séries do SDK.');
      values[key]=fact(value,inputTypes[key],symbol+'.'+key);
    }
    result[symbol]=Object.freeze({asOf:entry.asOf,values:Object.freeze(values)});
  }
  validated.add(result);
  return Object.freeze(result);
}

export function parseSnapshots(json:string):Snapshots {
  if (json.length>4*1024*1024) throw Error('Dados do SDK acima de 4 MB.');
  let input:unknown;
  try { input=JSON.parse(json.replace(/^\uFEFF/,'')); }
  catch { throw Error('JSON inválido. Confira o modelo de dados do SDK.'); }
  return validateSnapshots(input);
}
