import { PineDraw } from './pineDraw.ts';
import { panelRows, type PanelData } from './panel.ts';
import { PineTa } from './pineTa.ts';
import { aggregate, expressionPlan } from './pineTimeframe.ts';
import { minutes, resolveFrame, type Frame, type Market } from './pineMarket.ts';
import type { Node, Plan, Statement } from './pinePlan.ts';
import type { Bar } from './series.ts';
import { fail, rgb, withTransparency } from './pine.ts';

import { matrixCall, PineMap, PineMatrix, PineObject, type Scalar, type Value } from './pineMatrix.ts';
type Slot = { value: Value; type?: string; historyKey?: string };
type Scope = Map<string, Slot>;
export type PineResult = {
  barColors?: (string | undefined)[];
  components?: (PanelData | undefined)[];
  series: (number | null)[][]; colors: (string | undefined)[]; draw: PineDraw;
  plotColors: (string | null | undefined)[][]; fills: { from: number; to: number; colors: (string | null)[] }[];
};
const isColor = (value: Value): value is string => typeof value === 'string' && /^#[\da-f]{6}([\da-f]{2})?$/i.test(value);
function number(value: Value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) fail('Esperado um número.');
  return value;
}
function integer(value: Value) {
  if (!Number.isSafeInteger(number(value))) fail('Esperado um número inteiro.');
  return value as number;
}
function scalar(value: Value): Scalar {
  if (Array.isArray(value)) fail('Não são permitidos arrays aninhados.');
  return value;
}
function checked(value: Value, type?: string): Value {
  if (value === null || !type) return value;
  if (value instanceof PineObject && type === value.type) return value;
  if (value instanceof PineMap && type === 'map<'+value.key+','+value.item+'>') return value;
  if (value instanceof PineMatrix && (type === 'matrix' || type === 'matrix<' + value.type + '>')) return value;
  if ((type === 'array' || type.startsWith('array<')) && Array.isArray(value)) return value;
  if (type === 'string' && typeof value === 'string') return value;
  if (type === 'color' && isColor(value)) return value;
  if (type === 'bool' && (typeof value === 'boolean' || value === 0 || value === 1)) return !!value;
  if (['box', 'line', 'linefill', 'table', 'label', 'float'].includes(type) && typeof value === 'number') return value;
  if (type === 'int' && Number.isSafeInteger(value)) return value;
  fail('Valor incompatível com o tipo ' + type + '.');
}
function finite(n: number) {
  return Number.isFinite(n) && Math.abs(n) <= 1e100 ? n : null;
}
function binary(op: string, a: Value, b: Value): Scalar {
  if (a === null || b === null) return ['<', '>', '>=', '<=', '==', '!='].includes(op) ? false : null;
  if (op === '==') return a === b;
  if (op === '!=') return a !== b;
  if (op === '+' && typeof a === 'string' && typeof b === 'string') {
    if (a.length + b.length > 2048) fail('Texto excede 2.048 caracteres.');
    return a + b;
  }
  const x = number(a), y = number(b);
  switch (op) {
    case '<': return x < y;
    case '>': return x > y;
    case '>=': return x >= y;
    case '<=': return x <= y;
    case '+': return finite(x + y);
    case '-': return finite(x - y);
    case '*': return finite(x * y);
    case '/': return y ? finite(x / y) : null;
    case '%': return y ? finite(x % y) : null;
    default: fail('Operação inválida.');
  }
}
function format(value: Value, pattern: Value) {
  if (value == null) return 'NaN';
  if (typeof value !== 'number') return String(scalar(value));
  if (pattern === 'format.volume') {
    const order = Math.min(4, Math.max(0, Math.floor(Math.log10(Math.abs(value) || 1) / 3)));
    return Number((value / 1000 ** order).toFixed(3)) + ['', 'K', 'M', 'B', 'T'][order];
  }
  if (typeof pattern === 'string' && /^[#0]+(\.[#0]+)?$/.test(pattern)) {
    const decimals = pattern.split('.')[1] ?? '';
    const raw = value.toFixed(Math.min(decimals.length, 12));
    return decimals.includes('#') ? String(Number(raw)) : raw;
  }
  return String(value);
}

const BREAK = Symbol(), CONTINUE = Symbol();
type Flow = Value | typeof BREAK | typeof CONTINUE;

// Cada execução tem memória própria. Não há compilação para JS nem acesso a propriedades arbitrárias.
export function runPine(plan: Plan, bars: readonly Bar[], market?: Market): PineResult {
  if (bars.length > 50000) fail('Limite de 50.000 barras.');
  const budget = { remaining: Math.max(10000, Math.min(bars.length, 50000)) * 3500 };
  if (!plan.timeframe) return executePlan(plan, bars, budget, market);
  const { period, gaps } = plan.timeframe;
  const frame = market ? resolveFrame(bars, market, market.symbol, period)! : aggregate(bars, period);
  const count = (frame.confirmed.at(-1) ?? -1) + 1;
  const result = executePlan(plan, frame.bars.slice(0, count), budget, market && { ...market, period });
  const expand = <T>(values: T[], missing: T) => Array.from(frame.confirmed, (pos, i) =>
    pos < 0 || (gaps && (pos === frame.confirmed[i - 1] || frame.bars[pos].closeTime! < bars[i].openTime!)) ? missing : values[pos]);
  result.series = result.series.map(column => expand(column, null));
  result.plotColors = result.plotColors.map(column => expand(column, undefined));
  if (result.barColors) result.barColors = expand(result.barColors, undefined);
  for (const fill of result.fills) fill.colors = expand(fill.colors, null);
  // Vários alertas do período menor podem pertencer à mesma barra do gráfico.
  let chartIndex = 0, kept = 0;
  for (const event of result.draw.alerts) {
    const close = frame.bars[event.index].closeTime!;
    while (chartIndex < bars.length && bars[chartIndex].closeTime! < close) chartIndex++;
    if (chartIndex < bars.length && bars[chartIndex].openTime! <= close) {
      event.index = chartIndex;
      result.draw.alerts[kept++] = event;
    }
  }
  result.draw.alerts.length = kept;
  return result;
}

function executePlan(plan: Plan, bars: readonly Bar[], budget: { remaining: number }, market?: Market,
  capture?: { expression: Node; values: Value[] }): PineResult {
  const draw = new PineDraw(plan.limits), ta = new PineTa();
  let barColors: PineResult['barColors'];
  // The chart supplies snapshots, not ticks. Once coverage reaches the next
  // boundary, the former live bar belongs to confirmed history.
  const last = bars.length - 1;
  const through = market?.liveThrough;
  const live = last >= 0 && through !== undefined && bars[last].openTime! <= through && through <= bars[last].closeTime!;
  const lastHistory = live ? last - 1 : last;
  const series = plan.outputs.map(() => Array<number | null>(bars.length).fill(null));
  const components: (PanelData | undefined)[] = plan.outputs.map(({widget}) =>
    widget?.kind === 'scatter' ? {points:[]} : undefined);
  const colors = plan.outputs.map(o => o.color);
  const plotColors = plan.outputs.map(() => Array<string | null | undefined>(bars.length));
  const fills = plan.fills.map(link => ({ ...link, colors: Array<string | null>(bars.length).fill(null) }));
  let obv: number[] | undefined;
  const persistent = new Map<string, Slot>();
  const history = new Map<string, Value[]>();
  const intrabars = new WeakSet<Scalar[]>();
  const arrayType = new WeakMap<Scalar[], string>();
  const frames = new Map<string, Frame | undefined>();
  const requests = new Map<string, Value[]>();
  const events = new Map<string,{ index:number; last:number|null; count:number; values:Scalar[]; result:Scalar }>();
  const intervals = new Map<number, string>();
  let capturedSize = 0;
  let path = '', index = 0, line = 1, work = 0, historySize = 0, allocations = 0;
  let scopes: Scope[] = [];
  function charge(count = 1) {
    budget.remaining -= count;
    work += count;
    if (work > 120000 || budget.remaining < 0) fail('Limite de operações excedido. Reduza os laços ou o histórico.');
  }
  function allocate(count: number) {
    if ((allocations += count) > 500000) fail('Limite de memória das coleções excedido.');
  }
  function field(target: Value, name: string) {
    if (!(target instanceof PineObject)) fail('Esperado um objeto para ler “' + name + '”.');
    return target.fields.get(name) ?? fail('Campo desconhecido “' + name + '” em ' + target.type + '.');
  }
  function record(key: string, v: Value) {
    if (Array.isArray(v) && !intrabars.has(v)) fail('Histórico de arrays sem suporte.');
    let data = history.get(key);
    if (!data) {
      if ((historySize += bars.length) > 2000000) fail('Limite do histórico excedido.');
      history.set(key, data = []);
    }
    data[index] = v;
    return data;
  }
  function lookup(name: string) {
    for (let i = scopes.length - 1; i >= 0; i--) {
      const slot = scopes[i].get(name);
      if (slot) return slot;
    }
    return fail('Variável indisponível “' + name + '”.');
  }
  function read(name: string, i: number): Value {
    if (i < 0) return null;
    const bar = bars[i];
    switch (name) {
      case 'open': case 'close': case 'high': case 'low': case 'volume': return bar[name];
      case 'hl2': return (bar.high + bar.low) / 2;
      case 'hlc3': return (bar.high + bar.low + bar.close) / 3;
      case 'ohlc4': return (bar.open + bar.high + bar.low + bar.close) / 4;
      case 'bar_index': return i;
      case 'time': return bar.openTime ?? null;
      case 'time_close': return bar.closeTime == null ? null : bar.closeTime + 1;
      case 'last_bar_index': return bars.length - 1;
      case 'barstate.islastconfirmedhistory': return i === lastHistory;
      case 'barstate.islast': return i === last;
      case 'barstate.isrealtime': return i > lastHistory;
      case 'barstate.isfirst': return i === 0;
      case 'barstate.isconfirmed': case 'barstate.ishistory': return i <= lastHistory;
      case 'ta.tr': return ta.call(name, [], bar, bars[i - 1], i, name);
      case 'ta.obv': {
        if (!obv) {
          let sum = 0;
          obv = bars.map(({ close, volume }, j) => {
            if (j) sum += Math.sign(close - bars[j - 1].close) * volume;
            return sum;
          });
        }
        return obv[i];
      }
      default: {
        const slot = lookup(name);
        if (i === index) return slot.value;
        if (Array.isArray(slot.value) && !intrabars.has(slot.value)) fail('Histórico de arrays sem suporte.');
        return history.get(slot.historyKey ?? name)?.[i] ?? null;
      }
    }
  }
  function mapCall(op:string,args:Value[]):Value {
    if (op.startsWith('new<')) {
      if (args.length) fail('map.new não recebe argumentos.');
      allocate(1);
      const [key,item] = op.slice(4,-1).split(',');
      return new PineMap(key,item);
    }
    const [map,key,value] = args;
    if (!(map instanceof PineMap)) fail('Esperado um mapa.');
    const entries = map.entries;
    const expected = op === 'put' ? 3 : ['get','remove','contains','put_all'].includes(op) ? 2 : 1;
    if (args.length !== expected) fail('Parâmetros inválidos em map.'+op+'.');
    function put(k:Scalar,v:Scalar) {
      if (!entries.has(k)) {
        if (entries.size >= 10000) fail('Limite de 10.000 pares por mapa.');
        allocate(2);
      }
      entries.set(k,v);
    }
    switch (op) {
      case 'size': return entries.size;
      case 'clear': charge(entries.size); entries.clear(); return null;
      case 'keys': case 'values': {
        charge(entries.size);
        allocate(1+entries.size);
        const result = Array.from(op==='keys' ? entries.keys() : entries.values());
        arrayType.set(result,op==='keys' ? map.key : map.item);
        return result;
      }
      case 'copy': {
        allocate(1+entries.size*2);
        charge(entries.size);
        const copy = new PineMap(map.key,map.item);
        entries.forEach((v,k)=>copy.entries.set(k,v));
        return copy;
      }
      case 'put_all': {
        if (!(key instanceof PineMap) || key.key!==map.key || key.item!==map.item) fail('Mapas incompatíveis.');
        charge(key.entries.size);
        key.entries.forEach((v,k)=>put(k,v));
        return null;
      }
      case 'put': case 'get': case 'remove': case 'contains': {
        if (key === null) fail('Chave ausente no mapa.');
        const k = scalar(checked(key,map.key));
        if (op==='put') { put(k,scalar(checked(value,map.item))); return null; }
        if (op==='contains') return entries.has(k);
        const previous = entries.get(k) ?? null;
        if (op==='remove') entries.delete(k);
        return previous;
      }
      default: fail('Método de mapa desconhecido “'+op+'”.');
    }
  }
  function arrayCall(name: string, args: Value[]): Value {
    const op = name.slice(6);
    if (op.startsWith('new') || op === 'from') {
      const size = op === 'from' ? args.length : integer(args[0] ?? 0);
      if (size < 0 || size > 10000 || (allocations += size + 1) > 500000) fail('Limite de memória dos arrays excedido.');
      charge(size);
      const first = op === 'from' ? args.find(v=>v!==null) : null;
      const type = op.startsWith('new_') ? op.slice(4) : first instanceof PineObject ? first.type
        : typeof first === 'number' ? 'float' : typeof first === 'string' ? 'string' : typeof first === 'boolean' ? 'bool' : undefined;
      const data = op === 'from' ? args.map(scalar) : Array<Scalar>(size).fill(scalar(checked(args[1] ?? null, type)));
      if (type) arrayType.set(data, type);
      return data;
    }
    const a = args[0];
    if (!Array.isArray(a)) fail('Esperado um array.');
    const item = (v: Value) => scalar(checked(v, arrayType.get(a)));
    if (op === 'copy') {
      allocate(a.length+1);
      charge(a.length);
      const clone = a.slice();
      if (arrayType.has(a)) arrayType.set(clone,arrayType.get(a)!);
      return clone;
    }
    if (op === 'size') return a.length;
    if (op === 'reverse') { charge(a.length); a.reverse(); return null; }
    if (op === 'sort' || op === 'sort_indices') {
      const order = args[1] ?? 'order.ascending';
      if (order !== 'order.ascending' && order !== 'order.descending') fail('Ordem inválida.');
      charge(a.length*Math.ceil(Math.log2(a.length+1)));
      const compare = (x: Scalar,y: Scalar) => {
        const dir = order==='order.ascending' ? 1 : -1;
        if (x===null || y===null) return dir*(Number(x===null)-Number(y===null));
        if (typeof x==='string' && typeof y==='string') return dir*(x<y ? -1 : x>y ? 1 : 0);
        return dir*(number(x)-number(y));
      };
      if (op === 'sort') { a.sort(compare); return null; }
      allocate(a.length+1);
      // Na ordem decrescente o Pine inverte também os empates, inclusive entre dois na.
      const indices = a.map((_,i)=>i).sort((i,j)=>compare(a[i],a[j]) || (order==='order.descending' ? j-i : i-j));
      arrayType.set(indices,'int');
      return indices;
    }
    if (op === 'clear') { a.length = 0; return null; }
    if (['push', 'unshift', 'insert'].includes(op)) {
      if (a.length >= 10000 || ++allocations > 500000) fail('Limite de memória dos arrays excedido.');
      if (op === 'push') a.push(item(args[1]));
      else {
        charge(a.length);
        const offset = op === 'insert' ? integer(args[1]) : 0;
        if (offset < 0 || offset > a.length) fail('Índice fora do array.');
        a.splice(offset, 0, item(op === 'insert' ? args[2] : args[1]));
      }
      return null;
    }
    if (op === 'includes' || op === 'indexof') {
      charge(a.length);
      const pos = a.indexOf(scalar(args[1]));
      return op === 'includes' ? pos >= 0 : pos;
    }
    if (['sum', 'avg', 'min', 'max', 'variance', 'stdev'].includes(op)) {
      charge(a.length);
      const nums = a.filter(v => v !== null).map(number);
      if (!nums.length) return null;
      if (op === 'max') return Math.max(...nums);
      if (op === 'min') return Math.min(...nums);
      const sum = nums.reduce((s, n) => s + n, 0);
      if (op === 'sum') return finite(sum);
      const avg = sum/nums.length;
      if (op === 'avg') return finite(avg);
      const divisor = nums.length - Number(args[1] === false);
      if (!divisor) return null;
      const variance = nums.reduce((s,n)=>s+(n-avg)**2,0)/divisor;
      return finite(op === 'stdev' ? Math.sqrt(variance) : variance);
    }
    if (!['first','last','get','set','remove','shift','pop'].includes(op)) fail('Método de array desconhecido “' + op + '”.');
    const pos = op === 'first' || op === 'shift' ? 0 : op === 'last' || op === 'pop' ? a.length - 1 : integer(args[1]);
    if (pos < 0 || pos >= a.length) fail('Índice fora do array em ' + name + '.');
    if (op === 'set') { a[pos] = item(args[2]); return null; }
    if (['remove', 'shift', 'pop'].includes(op)) {
      charge(a.length - pos);
      return a.splice(pos, 1)[0];
    }
    return a[pos];
  }
  function eventCall(name:string, args:Value[], site:string): Scalar {
    if (args.length !== (name==='ta.valuewhen' ? 3 : 1)) fail('Parâmetros inválidos em '+name+'.');
    let state = events.get(site);
    if (!state) {
      state = {index:-1,last:null,count:0,values:[],result:null};
      events.set(site,state);
    }
    if (state.index === index) return state.result;
    state.index = index;
    const [arg,source,occurrence] = args;
    if (name==='ta.cum') {
      if (arg===null) return state.result=null;
      state.last=finite((state.last ?? 0)+number(arg));
      return state.result=state.last;
    }
    if (arg!==null && typeof arg!=='boolean' && arg!==1 && arg!==0) fail('Use uma condição em '+name+'.');
    if (name==='ta.barssince') {
      if (arg) state.last=index;
      return state.result=state.last===null ? null : index-state.last;
    }
    const n=integer(occurrence);
    if (n<0 || n>5000) fail('Ocorrência fora de 0 a 5.000.');
    if (arg) {
      if (state.count<5001) allocate(1);
      state.values[state.count++ % 5001]=scalar(source);
    }
    return state.result=state.count<=n ? null : state.values[(state.count-n-1)%5001];
  }
  function invoke(node: Node): Value {
    let name = node.name!;
    let args = node.args.map(evaluate);
    const receiver = args[0];
    if (name.startsWith('@')) {
      const method = name.slice(1);
      const family = Array.isArray(receiver) ? 'array' : receiver instanceof PineMatrix ? 'matrix' : receiver instanceof PineMap ? 'map'
        : receiver instanceof PineObject ? receiver.type
        : Number.isSafeInteger(receiver) && plan.functions.has('int.'+method) ? 'int' : typeof receiver === 'number' ? 'float'
        : typeof receiver === 'boolean' ? 'bool' : 'string';
      const itemType = Array.isArray(receiver) ? arrayType.get(receiver) : receiver instanceof PineMatrix ? receiver.type
        : receiver instanceof PineMap ? receiver.key+','+receiver.item : undefined;
      const typed = family + '<' + itemType + '>.' + method;
      name = itemType && plan.functions.has(typed) ? typed : family + '.' + method;
      if (!plan.functions.has(name) && !['array','matrix','map'].includes(family) && !(receiver instanceof PineObject && method === 'copy'))
        fail('Método desconhecido “' + method + '”.');
    }
    function bind(params: string[], defaults: (Node | undefined)[]) {
      const assigned = new Map<string,Value>();
      args.forEach((v,i)=>{
        const key = node.keys?.[i] || params[i];
        if (!params.includes(key) || assigned.has(key)) fail('Argumento inválido ou repetido em ' + name + '.');
        assigned.set(key,v);
      });
      return params.map((p,i)=>assigned.has(p) ? assigned.get(p)! : defaults[i] ? evaluate(defaults[i]!)
        : fail('Falta o argumento “' + p + '” em ' + name + '.'));
    }
    const fn = plan.functions.get(name);
    if (fn) {
      args = bind(fn.params,fn.defaults);
      if (fn.params.length !== args.length || path.length > 120) fail('Parâmetros ou profundidade inválidos em ' + name + '.');
      const previous = scopes, previousPath = path;
      path += '.' + node.id;
      scopes = [previous[0], new Map(fn.params.map((p, i) => [p, {
        type: fn.types[i], value: checked(args[i],fn.types[i]), historyKey: path + ':' + p,
      }]))];
      const value = execute(fn.body);
      remember(scopes[1]);
      scopes = previous;
      path = previousPath;
      if (typeof value === 'symbol') fail('Controle de laço inválido.');
      return value;
    }
    const [owner,operation] = name.split('.');
    const fields = plan.types.get(owner);
    if (fields && (operation === 'new' || operation === 'copy')) {
      allocate(fields.length+1);
      charge(fields.length);
      const object = new PineObject(owner);
      if (operation === 'copy') {
        if (!(receiver instanceof PineObject) || receiver.type !== owner || args.length !== 1) fail('Objeto inválido em copy.');
        for (const [key,slot] of receiver.fields) object.fields.set(key,{...slot});
      } else {
        const values = bind(fields.map(f=>f.name),fields.map(f=>f.initial));
        fields.forEach(({name,type},i)=>object.fields.set(name,{type,value:checked(values[i],type)}));
      }
      return object;
    }
    if (name.startsWith('matrix.')) {
      if (operation.startsWith('new_') && node.keys?.some(Boolean))
        args = bind(['rows','columns','initial_value'],[0,0,null].map(value=>({op:'literal',value,id:-1,args:[]})));
      else if (node.keys?.some(Boolean)) fail('Use argumentos posicionais em ' + name + '.');
      const result = matrixCall(operation,args,charge,allocate,(v,t)=>scalar(checked(v,t)));
      if (Array.isArray(result) && receiver instanceof PineMatrix) arrayType.set(result,receiver.type);
      return result;
    }
    if (name.startsWith('map.')) return mapCall(operation,args);
    if (name.startsWith('array.')) return arrayCall(name, args);
    if (name === 'timeframe.in_seconds') {
      const period = args[0] || market?.period;
      if (typeof period !== 'string' || args.length > 1) fail('Informe o intervalo para timeframe.in_seconds.');
      return minutes(period)*60;
    }
    if (name === 'input' || name.startsWith('input.')) return args[Math.max(0, node.keys!.indexOf('defval'))];
    if (name==='ta.dmi' || name==='ta.kc' || name==='ta.supertrend') {
      return ta.tuple(name,args,bars[index],bars[index-1],index,path+':'+node.id);
    }
    if (name === 'ta.macd' || name === 'ta.bb' || name === 'ta.bbw') {
      const step = (method: string, value: Value, period: Value, part: string) =>
        ta.call(method, [value, period], bars[index], bars[index - 1], index, path + ':' + node.id + ':' + part);
      const [source, length, third, signalLength] = args;
      if (args.length !== (name === 'ta.macd' ? 4 : 3)) fail('Confira os parâmetros de ' + name + '.');
      if (name === 'ta.macd') {
        const fast = step('ta.ema', source, length, 'fast');
        const slow = step('ta.ema', source, third, 'slow');
        const macd = binary('-', fast, slow);
        const signal = step('ta.ema', macd, signalLength, 'signal');
        return [macd, signal, binary('-', macd, signal)];
      }
      const basis = step('ta.sma', source, length, 'basis');
      const width = binary('*', step('ta.stdev', source, length, 'dev'), third);
      const upper = binary('+', basis, width), lower = binary('-', basis, width);
      return name === 'ta.bb' ? [basis, upper, lower] : binary('/', binary('-', upper, lower), basis);
    }
    if (name==='ta.barssince' || name==='ta.valuewhen' || name==='ta.cum')
      return eventCall(name,args,path+':'+node.id);
    if (name.startsWith('ta.') || name === 'math.sum') {
      // O desvio absoluto exige percorrer a janela, mesmo com a média em cache.
      if (name==='ta.dev' || name==='ta.cci') charge(Math.max(0,integer(args[1])));
      return ta.call(name, args, bars[index], bars[index - 1], index, path + ':' + node.id);
    }
    const [a, b] = args;
    if (name === 'na') return a === null;
    if (name === 'nz') return a ?? (args.length > 1 ? b : 0);
    if (name === 'str.tostring') {
      if (!Array.isArray(a)) return format(a,b);
      charge(a.length);
      let text = '[';
      for (const item of a) {
        text += (text.length>1 ? ', ' : '') + format(item,b);
        if (text.length>2047) fail('Texto excede 2.048 caracteres.');
      }
      return text+']';
    }
    if (name === 'color.rgb') return rgb(args);
    if (name === 'color.new') return withTransparency(a, b);
    if (name.startsWith('math.') || ['bool', 'float', 'int'].includes(name)) {
      if (args.includes(null)) return null;
      const nums = args.map(number);
      switch (name) {
        case 'math.max': return Math.max(...nums);
        case 'math.min': return Math.min(...nums);
        case 'math.abs': return Math.abs(nums[0]);
        case 'math.floor': return Math.floor(nums[0]);
        case 'math.ceil': return Math.ceil(nums[0]);
        case 'math.sqrt': return finite(Math.sqrt(nums[0]));
        case 'math.pow': return finite(Math.pow(nums[0], nums[1]));
        case 'math.round': return finite(Number(nums[0].toFixed(Math.min(12, Math.max(0, nums[1] ?? 0)))));
        case 'int': return Math.trunc(nums[0]);
        case 'float': return nums[0];
        case 'bool': return !!nums[0];
      }
    }
    const named: Record<string, Value> = Object.create(null);
    const positional = args.filter((v, i) => {
      const key = node.keys![i];
      if (key) named[key] = v;
      return !key;
    });
    if (name === 'bgcolor') {
      const color = Object.hasOwn(named, 'color') ? named.color : positional[0];
      if (color !== null && !isColor(color)) fail('Cor de fundo inválida.');
      if (color) draw.background[index] = color;
      return null;
    }
    if (name === 'barcolor') {
      const color = Object.hasOwn(named, 'color') ? named.color : positional[0];
      if (color !== null && !isColor(color)) fail('Cor inválida em barcolor.');
      const display = named.display ?? positional[5] ?? 'display.all';
      if (display !== 'display.all' && display !== 'display.none') fail('Use display.none ou display.all em barcolor.');
      const offset = integer(named.offset ?? positional[1] ?? 0);
      const count = integer(named.show_last ?? positional[3] ?? bars.length);
      if (count < 0) fail('Use show_last não negativo em barcolor.');
      const target = index + offset;
      if (color && display !== 'display.none' && index >= bars.length - count && target >= 0 && target < bars.length) {
        barColors ??= Array(bars.length).fill(undefined);
        barColors[target] = color;
      }
      return null;
    }
    if (name === 'plotshape') {
      const readArg = (key: string, pos: number, fallback: Value) =>
        Object.hasOwn(named, key) ? named[key] : pos < positional.length ? positional[pos] : fallback;
      const value = readArg('series', 0, null);
      const location = readArg('location', 3, 'location.abovebar');
      const color = readArg('color', 4, '#4285f4');
      if (value === null || value === false || color === null) return null;
      if (!isColor(color)) fail('Cor inválida em plotshape.');
      const bar = bars[index];
      let price: number;
      if (location === 'location.absolute') price = number(value);
      else if (location === 'location.abovebar' || location === 'location.belowbar') {
        if (!value) return null;
        price = location === 'location.abovebar' ? bar.high : bar.low;
      } else fail('Posição sem suporte em plotshape.');
      const offset = integer(readArg('offset', 5, 0));
      if (Math.abs(offset) > 5000) fail('Deslocamento fora dos limites em plotshape.');
      const textColor = readArg('textcolor', 7, '#ffffff');
      draw.addMarker({ index: index + offset, price, color,
        shape: String(readArg('style', 2, 'shape.circle')), size: String(readArg('size', 9, 'size.small')),
        text: String(readArg('text', 6, '')).slice(0, 100), textColor: isColor(textColor) ? textColor : '#ffffff' });
      return null;
    }
    if (name === 'alertcondition') {
      const condition = named.condition ?? positional[0];
      if (condition !== null && condition !== undefined && typeof condition !== 'boolean' && condition !== 0 && condition !== 1) {
        fail('Use uma condição booleana em alertcondition.');
      }
    }
    return draw.call(name, positional, named, index) as Value;
  }
  function security(node: Node, columns?: number): Value[] {
    const [interval, expression, gaps, ahead, ticker, skipSymbol, skipTf] = node.args;
    const lower = node.op === 'intrabar';
    const raw = interval.name === 'timeframe.period' ? '' : evaluate(interval);
    const id = ticker.name === 'syminfo.tickerid' ? '' : evaluate(ticker);
    if (typeof raw !== 'string' || typeof id !== 'string') fail('Use texto para o ativo e o intervalo.');
    if (capture) fail('Consultas de intervalo aninhadas sem suporte.');
    const symbol = id.trim().toUpperCase() || market?.symbol || '';
    const tf = raw || market?.period || '';
    const key = JSON.stringify([symbol, tf]);
    if (!plan.dynamic && intervals.has(node.id) && intervals.get(node.id) !== key) fail('O ativo e o intervalo devem ser fixos sem consultas dinâmicas.');
    intervals.set(node.id, key);
    if (!lower && symbol === (market?.symbol ?? '') && !raw && (!plan.dynamic || !market)) return [evaluate(expression)];
    if (path && !plan.dynamic) fail('Use Pine v6 ou dynamic_requests=true para consultar dentro de funções.');
    const empty = () => lower ? Array.from({ length: columns ?? 1 }, () => [] as Scalar[]) : [null];
    let frame = frames.get(key);
    if (!frames.has(key)) {
      if (frames.size >= 8) fail('Use até oito combinações de ativo e intervalo por execução.');
      if (!market && symbol) frame = undefined;
      else frame = resolveFrame(bars, market, symbol, tf);
      frames.set(key, frame);
    }
    if (!frame) {
      if (evaluate(skipSymbol) === true) return empty();
      if (market?.localFrame) fail('No data for ' + symbol + '. This chart only provides ' + market.symbol + '.');
      fail('Sem dados para o ativo ' + symbol + '. Confira o símbolo ou carregue um CSV.');
    }
    if (lower && frame.higher) {
      if (evaluate(skipTf) === true) return empty();
      fail('request.security_lower_tf exige intervalo igual ou menor que o gráfico.');
    }
    const requestId = node.id + ':' + key;
    let request = requests.get(requestId);
    if (!request) {
      if (frame.higher && ahead.value) {
        const previous = (n: Node) => n.op === 'history' && Number(n.args[1].value) >= 1;
        if (!(expression.op === 'list' ? expression.args.every(previous) : previous(expression))) {
          fail('Use [1] ou um deslocamento histórico positivo com lookahead_on para evitar dados futuros.');
        }
      }
      if (requests.size >= 16) fail('Use até 16 consultas por execução.');
      const values: Value[] = [];
      executePlan(expressionPlan(plan, expression), frame.bars, budget,
        market && { symbol, period: tf, feeds: [], liveThrough: symbol === market.symbol ? market.liveThrough : undefined },
        { expression, values });
      for (const value of values) {
        capturedSize += Array.isArray(value) ? value.length : 1;
        if (capturedSize > 2000000) fail('Limite de memória das consultas de intervalo excedido.');
      }
      request = values;
      requests.set(requestId, request);
    }
    const start = frame.first[index], end = frame.last[index];
    if (lower) {
      const result = empty() as Scalar[][];
      const count = start < 0 ? 0 : end - start + 1;
      charge(count * result.length);
      if (count > 10000 || (allocations += count * result.length) > 500000) fail('Limite de memória dos arrays excedido.');
      for (let j = 0; j < count; j++) {
        const item = request[start + j];
        if (columns === undefined) result[0].push(scalar(item));
        else {
          if (!Array.isArray(item) || item.length !== columns) fail('Número de séries incompatível com a tupla intrabar.');
          item.forEach((v, k) => result[k].push(v));
        }
      }
      return result;
    }
    const positions = ahead.value && (frame.lower || frame.higher) ? frame.first : frame.confirmed;
    let target = positions[index];
    if (frame.lower && start < 0) target = gaps.value ? -1 : frame.confirmed[index];
    if (target < 0 || (gaps.value && (positions[index - 1] === target ||
      (!ahead.value && frame.bars[target].closeTime! < bars[index].openTime!)))) return [null];
    const value = request[target];
    return [Array.isArray(value) ? value.slice() : value];
  }
  function evaluate(node: Node): Value {
    charge();
    const [a, b, c] = node.args;
    switch (node.op) {
      case 'literal': return node.value ?? null;
      case 'name': return read(node.name!, index);
      case 'member': return field(evaluate(a),node.name!).value;
      case 'call': return invoke(node);
      case 'security': return security(node)[0];
      case 'intrabar': {
        const values = security(node)[0] as Scalar[];
        intrabars.add(values);
        return values;
      }
      case 'context': {
        const symbol = market?.symbol ?? '', period = market?.period ?? '';
        const separator = symbol.indexOf(':');
        if (node.name === 'syminfo.tickerid') return symbol;
        if (node.name === 'syminfo.ticker') return symbol.slice(separator + 1);
        if (node.name === 'syminfo.prefix') return symbol.slice(0, Math.max(0, separator));
        if (node.name === 'timeframe.period') return period;
        if (node.name === 'timeframe.multiplier') return period ? parseInt(period, 10) || 1 : null;
        if (node.name === 'timeframe.isminutes' || node.name === 'timeframe.isintraday') return /^\d+$/.test(period);
        if (node.name === 'timeframe.isdaily') return period.endsWith('D');
        if (node.name === 'timeframe.isweekly') return period.endsWith('W');
        if (node.name === 'timeframe.ismonthly') return period.endsWith('M');
        if (node.name === 'timeframe.isdwm') return /[DWM]$/.test(period);
        if (node.name === 'timeframe.isseconds' || node.name === 'timeframe.isticks') return false;
        return fail('Contexto reservado para request.security.');
      }
      case 'list': return node.args.map(item => scalar(evaluate(item)));
      case 'unarynot': return !evaluate(a);
      case 'unary-': return binary('-', 0, evaluate(a));
      case 'unary+': return evaluate(a);
      case 'and': return !!evaluate(a) && !!evaluate(b);
      case 'or': return !!evaluate(a) || !!evaluate(b);
      case '?': return evaluate(a) ? evaluate(b) : evaluate(c);
      case 'history': {
        const offset = integer(evaluate(b));
        if (offset < 0 || offset > 5000) fail('Histórico fora de 0 a 5.000 barras.');
        if (a.op === 'name') return read(a.name!, index - offset);
        return record(path + ':expr:' + a.id, evaluate(a))[index - offset] ?? null;
      }
      case 'switch': {
        const selector = evaluate(a);
        for (let i = 1; i < node.args.length; i += 2) {
          if (node.args[i].op === 'default' || evaluate(node.args[i]) === selector) return evaluate(node.args[i + 1]);
        }
        return null;
      }
      default: return binary(node.op, evaluate(a), evaluate(b));
    }
  }
  function nested(body: Statement[], local: Scope = new Map()) {
    scopes.push(local);
    const result = execute(body);
    remember(local);
    scopes.pop();
    return result;
  }
  function remember(scope: Scope) {
    for (const [name, slot] of scope) {
      if (plan.history.has(name) && (!Array.isArray(slot.value) || intrabars.has(slot.value)) && (scope === scopes[0] || slot.historyKey)) {
        record(slot.historyKey ?? name, slot.value);
      }
    }
  }
  function execute(body: Statement[]): Flow {
    let result: Flow = null;
    for (const statement of body) {
      charge();
      line = statement.line;
      const name = statement.name!, expr = statement.expr!;
      switch (statement.kind) {
        case 'break': return BREAK;
        case 'continue': return CONTINUE;
        case 'eval': result = evaluate(expr); break;
        case 'if': {
          const selected = evaluate(expr) ? statement.body : statement.otherwise;
          result = selected ? nested(selected) : null;
          if (typeof result === 'symbol') return result;
          break;
        }
        case 'each': {
          const collection = evaluate(expr);
          const names = statement.names!;
          if (collection instanceof PineMap) {
            if (names.length!==2) fail('Use for [chave, valor] in mapa.');
            const size = collection.entries.size;
            let count = 0;
            for (const [k,v] of collection.entries) {
              charge();
              if (++count>size) fail('O mapa mudou durante a iteração.');
              const local:Scope = new Map();
              if (names[0]!=='_') local.set(names[0],{value:k});
              if (names[1]!=='_') local.set(names[1],{value:v});
              const value = nested(statement.body!,local);
              if (value===BREAK) break;
              if (value!==CONTINUE) result=value;
            }
            break;
          }
          if (!Array.isArray(collection) && !(collection instanceof PineMatrix)) fail('Use for…in com array, mapa ou matriz.');
          const length = Array.isArray(collection) ? collection.length : collection.rows;
          for (let i=0;i<length;i++) {
            charge();
            const local: Scope = new Map();
            if (names.length === 2 && names[0] !== '_') local.set(names[0],{value:i});
            const item = Array.isArray(collection) ? collection[i]
              : matrixCall('row',[collection,i],charge,allocate,scalar);
            if (item === undefined) fail('A coleção mudou de tamanho durante a iteração.');
            if (names.at(-1) !== '_') local.set(names.at(-1)!,{value:item});
            const value = nested(statement.body!,local);
            if (value === BREAK) break;
            if (value !== CONTINUE) result = value;
          }
          break;
        }
        case 'for': case 'while': {
          const counted = statement.kind === 'for';
          let i = counted ? integer(evaluate(expr)) : 0;
          const end = counted ? integer(evaluate(statement.end!)) : 0;
          const inc = statement.step ? integer(evaluate(statement.step)) : 1;
          if (inc <= 0) fail('O passo de for deve ser positivo.');
          const step = end < i ? -inc : inc;
          let iterations = 0;
          while (counted ? (step > 0 ? i <= end : i >= end) : evaluate(expr)) {
            line = statement.line;
            if (++iterations > 10000) fail('Limite de 10.000 iterações atingido.');
            const local: Scope = new Map();
            if (counted) local.set(name, { value: i });
            const value = nested(statement.body!, local);
            if (value === BREAK) break;
            if (value !== CONTINUE) result = value;
            i += step;
          }
          break;
        }
        case 'tuple': {
          const names = statement.names!, tuple = expr.op === 'intrabar' ? security(expr, names.length) : evaluate(expr);
          if (tuple !== null && (!Array.isArray(tuple) || tuple.length !== names.length)) fail('Número de saídas incompatível com a tupla.');
          names.forEach((key, i) => {
            const value = tuple?.[i] ?? null;
            if (Array.isArray(value)) intrabars.add(value);
            if (key !== '_') scopes.at(-1)!.set(key, {
              value, historyKey: scopes.length > 1 ? path + ':tuple:' + statement.line + ':' + i : undefined,
            });
          });
          result = expr.op === 'intrabar' ? null : tuple as Value;
          break;
        }
        case '=': {
          const key = path + ':local:' + line;
          let slot = statement.persistent ? persistent.get(key) : undefined;
          if (!slot) {
            slot = { type: statement.type, value: checked(evaluate(expr), statement.type),
              historyKey: scopes.length > 1 ? key : undefined };
            if (statement.persistent) {
              if (persistent.size >= 4096) fail('Limite de variáveis persistentes.');
              persistent.set(key, slot);
            }
          }
          scopes.at(-1)!.set(name, slot);
          result = slot.value;
          break;
        }
        case 'panelRows': {
          // As expressões podem ter estado por barra. Só a fotografia final sai do worker.
          const [labels,...cols] = expr.args.map(evaluate);
          if (index === bars.length-1) components[statement.index!] = {rows:panelRows(labels,cols)};
          break;
        }
        case 'scatter': {
          const i = statement.index!, meta = plan.outputs[i].widget, data = components[i];
          const x = evaluate(expr), y = evaluate(statement.end!);
          if (meta?.kind === 'scatter' && data && 'points' in data && index >= bars.length-meta.length &&
            x !== null && y !== null) data.points.push({index,x:number(x),y:number(y)});
          break;
        }
        case 'output': {
          const i = statement.index!, value = evaluate(expr);
          series[i][index] = value === null ? null : typeof value === 'boolean' ? Number(value) : finite(number(value));
          if (plan.outputs[i].horizontal && (typeof value !== 'number' || (index > 0 && value !== series[i][0]))) {
            fail('Use um preço fixo em hline. Para valores que mudam por barra, use plot.');
          }
          if (statement.end) {
            const color = evaluate(statement.end);
            if (isColor(color)) colors[i] = plotColors[i][index] = color;
            else if (color === null) plotColors[i][index] = null;
            else fail('Cor inválida em plot.');
          }
          break;
        }
        case 'fill': {
          const color = evaluate(expr);
          if (color !== null && !isColor(color)) fail('Cor inválida em fill.');
          fills[statement.index!].colors[index] = color;
          break;
        }
        default: {
          const [base,...fields] = name.split('.');
          const slot = fields.reduce<Slot>((slot,key)=>field(slot.value,key),lookup(base));
          const right = evaluate(expr);
          const value = statement.kind === ':=' ? right : binary(statement.kind[0], slot.value, right);
          result = slot.value = checked(value, slot.type);
        }
      }
    }
    return result;
  }

  try {
    for (; index < bars.length; index++) {
      work = 0;
      scopes = [new Map()];
      execute(plan.body);
      if (capture) {
        const value = evaluate(capture.expression);
        if (Array.isArray(value) && value.length > 32) fail('Use até 32 elementos em uma tupla.');
        capture.values.push(value);
      }
      remember(scopes[0]);
    }
    for (const event of draw.alerts) {
      event.message = event.message.replace(/\{\{([^{}]+)\}\}/g, (original, field: string) => {
        const bar = bars[event.index];
        if (field === 'open' || field === 'high' || field === 'low' || field === 'close' || field === 'volume') {
          return Number.isFinite(bar[field]) ? String(bar[field]) : original;
        }
        const plotIndex = /^plot_(\d+)$/.exec(field);
        const plotName = /^plot\("(.+)"\)$/.exec(field);
        const i = plotIndex ? Number(plotIndex[1]) : plotName ? plan.outputs.findIndex(plot => plot.label === plotName[1]) : -1;
        return series[i]?.[event.index]?.toString() ?? original;
      });
    }
    return { series, colors, draw, plotColors, fills, barColors, ...(plan.panel && {components}) };
  } catch (e) {
    fail('Linha ' + line + ' · Barra ' + (index + 1) + ' · ' + (e instanceof Error ? e.message : 'Erro no cálculo.'));
  }
}
