export type SplitOptions={
  direction:'row'|'column';ratio:number;min:number;max:number;label:string;onResize?:number;key?:string|number;
};

export function splitOptions(attrs:unknown):SplitOptions {
  if (!attrs || typeof attrs!=='object' || Array.isArray(attrs)) throw Error('Eagle.Split inválido.');
  const {direction='row',ratio=.5,min=.15,max=.85,label='Redimensionar áreas',onResize,key,...extra}=attrs as Record<string,unknown>;
  if (Object.keys(extra).length) throw Error('Opção inválida de Eagle.Split · '+Object.keys(extra)[0]);
  if (direction!=='row' && direction!=='column') throw Error('Use direction="row" ou "column" em Eagle.Split.');
  if (typeof min!=='number' || typeof max!=='number' || typeof ratio!=='number' ||
      !(min>0 && min<max && max<1 && ratio>=min && ratio<=max))
    throw Error('Em Eagle.Split use 0 < min ≤ ratio ≤ max < 1 e limites distintos.');
  if (typeof label!=='string' || !label.trim() || label.length>120) throw Error('Use um label curto em Eagle.Split.');
  if (onResize!==undefined && (!Number.isSafeInteger(onResize) || Number(onResize)<0)) throw Error('Use uma função em onResize de Eagle.Split.');
  if (key!=null && typeof key!=='number' && typeof key!=='string') throw Error('Key inválida em Eagle.Split.');
  return {direction,ratio,min,max,label,onResize:onResize as number|undefined,key:key??undefined};
}

export const splitBridge=`
  function Split({children,bind,onResize,...props}) {
    if (onResize!=null && typeof onResize!=="function") throw Error("Use uma função em onResize de Eagle.Split.");
    if (bind!=null) {
      const field=__bindField(bind);
      props.ratio=state[field] ?? props.ratio;
      props.onResize=e=>{state[field]=e.ratio;onResize?.(e)};
    } else if (onResize) props.onResize=onResize;
    return h("eagle-split",props,children);
  }
`;
