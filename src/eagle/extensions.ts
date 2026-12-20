import type { Inputs, Reader, Register } from './extension.ts';
import type { MarketField } from './fields.ts';
import { inventory } from './inventory.generated.ts';
import { company, companyInputs } from './company.ts';
import { estimates, estimateInputs } from './estimates.ts';
import { rankings, ratingInputs } from './rankings.ts';
import { priceExtras, priceInputs } from './priceExtras.ts';
import { fundamentals, fundamentalInputs } from './fundamentals.ts';

const catalog=new Map(inventory.map(row=>[row.id,row]));
const active=new Set<string>();
export const extensions:MarketField[]=[];
export const extensionReaders=new Map<string,Reader>();
export const inputTypes:Inputs=Object.create(null);
// Candles alone cannot supply these fields. A missing financial snapshot
// must not trigger a history download for every member of a mixed list.
export const snapshotFields=new Set<string>();
function register(module:Register,inputs:Inputs,requiresSnapshot=false) {
  for (const [key,type] of Object.entries(inputs)) {
    if (inputTypes[key] && inputTypes[key]!==type) throw Error('Insumo de tipos conflitantes: '+key);
    inputTypes[key]=type;
  }
  module((canonical,id,description,read,options={})=>{
    const canonicalId=typeof canonical==='number'?'LAB-'+canonical:canonical;
    const source=catalog.get(canonicalId);
    if (!source || active.has(canonicalId) || extensionReaders.has(id)) throw Error('Campo inválido ou duplicado: '+canonicalId+' / '+id);
    active.add(canonicalId);
    const {name,category}=source;
    extensions.push({id,canonicalId,name,category,description,type:'number',mode:'calculated',...options});
    extensionReaders.set(id,read);
    if (requiresSnapshot) snapshotFields.add(id);
  });
}
register(company,companyInputs,true);
register(fundamentals,fundamentalInputs,true);
register(priceExtras,priceInputs);
register(estimates,estimateInputs,true);
register(rankings,ratingInputs);
Object.freeze(inputTypes);
