const formats=new Map<number,Intl.NumberFormat>();
export function format(value:number|null,digits:number,suffix='',signed=false) {
  if (value==null) return '—';
  if (!formats.has(digits)) formats.set(digits,new Intl.NumberFormat('pt-BR',{minimumFractionDigits:digits,maximumFractionDigits:digits}));
  return (signed && value>0 ? '+' : '')+formats.get(digits)!.format(value)+suffix;
}
