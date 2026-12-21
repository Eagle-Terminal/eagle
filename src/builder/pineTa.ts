import type { Bar } from './series.ts';

type Value = number | null;
type Step = (value: Value, flag: boolean, extra?: Value, low?: Value) => Value;
type Outputs = [Value, Value] | [Value, Value, Value];
type Bundle = {name:string; index:number; result:Outputs; upper?:number; lower?:number; direction?:number};
type State = { name: string; period: number; index: number; result: Value; step: Step; right?: number };

function number(value: unknown): Value {
  if (value == null || Number.isNaN(value)) return null;
  if (typeof value !== 'number') throw new Error('Esperada uma série numérica.');
  return Number.isFinite(value) && Math.abs(value) <= 1e100 ? value : null;
}

function flag(value: unknown): boolean {
  if (typeof value === 'boolean') return value;
  if (value === 1 || value === 0) return value === 1;
  throw new Error('Esperado true ou false.');
}

function periodOf(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 5000) {
    throw new Error('Use um período inteiro de 1 a 5000.');
  }
  return value;
}

function range(bar: Bar, previous: Bar | undefined, fallback: boolean): Value {
  const close = number(previous?.close);
  if (close === null) return fallback ? number(bar.high - bar.low) : null;
  return number(Math.max(bar.high - bar.low, Math.abs(bar.high - close), Math.abs(bar.low - close)));
}

// Fila monotônica circular. Cada amostra entra e sai uma única vez.
function extremum(period: number, highest: boolean, right?: number, offset = false, skipMissing = false): Step {
  const values = new Float64Array(period);
  const indices = new Float64Array(period);
  let head = 0, size = 0, count = 0;
  return value => {
    if (value === null && !skipMissing) {
      head = size = count = 0;
      return null;
    }
    if (size && indices[head] <= count - period) {
      head = (head + 1) % period;
      size--;
    }
    if (value === null) {
      count++;
      return count >= period && size ? values[head] : null;
    }
    while (size) {
      const last = values[(head + size - 1) % period];
      if (highest ? last > value : last < value) break;
      size--;
    }
    const tail = (head + size++) % period;
    values[tail] = value;
    indices[tail] = count++;
    // O empate pertence à ocorrência mais recente. Um pivô só existe após as barras à direita.
    if (count < period || (right !== undefined && indices[head] !== count - 1 - right)) return null;
    return offset ? indices[head] - (count - 1) : values[head];
  };
}

// Pesos de 1 a N. Ao avançar a janela todos os pesos anteriores diminuem em um.
function weighted(period: number, regression: boolean): Step {
  const buffer = new Float64Array(period);
  const center = (period + 1) / 2;
  const variance = period * (period * period - 1) / 12;
  let count = 0, sum = 0, moment = 0, origin = 0;
  return (value, _, offset = 0) => {
    if (value === null) {
      if (regression) count = sum = moment = 0;
      else if (count >= period) return origin + moment / (period * center);
      return null;
    }
    const slot = count % period;
    if (count >= period) {
      moment -= sum;
      sum -= buffer[slot] - origin;
    }
    buffer[slot] = value;
    count++;
    // Reancora uma vez por janela para limitar o erro acumulado no momento.
    if (count % period === 0) {
      origin = buffer[0];
      sum = moment = 0;
      for (let i = 0; i < period; i++) {
        const delta = buffer[i] - origin;
        sum += delta;
        moment += (i + 1) * delta;
      }
    } else if (count > period) {
      sum += value - origin;
      moment += period * (value - origin);
    }
    if (count < period) return null;
    if (!regression) return origin + moment / (period * center);
    const slope = (moment - center * sum) / variance;
    return origin + sum / period + slope * (period - center - (offset ?? 0));
  };
}

function paired(period: number, correlation: boolean): Step {
  const xs = new Float64Array(period), ys = new Float64Array(period);
  let count = 0, mx = 0, my = 0, xx = 0, yy = 0, xy = 0;
  let result: Value = null;
  return (x, _, y) => {
    if (x == null || y == null) return result;
    const slot = count % period;
    const a = xs[slot], b = ys[slot];
    xs[slot] = x;
    ys[slot] = y;
    if (!correlation) {
      xy += x * y - a * b;
      yy += y - b;
      result = ++count < period || !yy ? null : xy / yy;
    } else {
      // Covariância centrada para preservar a precisão de séries como bar_index.
      if (period === 1) return null;
      if (count >= period) {
        const dx = a - mx, dy = b - my;
        mx -= dx / (period - 1);
        my -= dy / (period - 1);
        xx -= dx * (a - mx);
        yy -= dy * (b - my);
        xy -= dx * (b - my);
      }
      const size = Math.min(++count, period);
      const dx = x - mx, dy = y - my;
      mx += dx / size;
      my += dy / size;
      xx += dx * (x - mx);
      yy += dy * (y - my);
      xy += dx * (y - my);
      result = size < period || xx <= 0 || yy <= 0 ? null : Math.max(-1, Math.min(1, xy / Math.sqrt(xx * yy)));
    }
    return result;
  };
}

function windowStep(name: string, period: number): Step {
  const buffer = new Float64Array(period);
  let count = 0, sum = 0, mean = 0, deviations = 0;
  return (value, biased) => {
    const slot = count % period;
    const oldest = count >= period ? buffer[slot] : null;
    if (name === 'ta.change' || name === 'ta.roc') {
      count++;
      buffer[slot] = value ?? NaN;
      if (value === null || oldest === null || Number.isNaN(oldest)) return null;
      if (name === 'ta.change') return value - oldest;
      return oldest === 0 ? null : (value / oldest - 1) * 100;
    }
    if (value === null) {
      if (name === 'ta.sma') return count < period ? null : sum / period;
      count = sum = mean = deviations = 0;
      return null;
    }
    if (period === 1) {
      sum = value;
      count = 1;
      return name !== 'ta.stdev' && name !== 'ta.variance' ? value : biased ? 0 : null;
    }
    buffer[slot] = value;
    count++;
    if (name === 'ta.stdev' || name === 'ta.variance') {
      // Welford com remoção da barra que deixou a janela.
      if (oldest !== null) {
        const delta = oldest - mean;
        mean -= delta / (period - 1);
        deviations -= delta * (oldest - mean);
      }
      const delta = value - mean;
      mean += delta / Math.min(count, period);
      deviations += delta * (value - mean);
      const divisor = biased ? period : period - 1;
      if (count < period || !divisor) return null;
      const variance = Math.max(0, deviations) / divisor;
      return name === 'ta.variance' ? variance : Math.sqrt(variance);
    }
    sum += value - (oldest ?? 0);
    if (count < period) return null;
    return name === 'ta.sma' ? sum / period : sum;
  };
}

// Uma cotação da barra em formação pode ser consultada sem confirmar a barra.
// Tanto o histórico Pine quanto o mercado usam a mesma média de Wilder.
export function createRsi(period:number) {
  let count=0, gains=0, losses=0, previous:Value=null;
  return (value:Value, commit:boolean)=>{
    if (value===null || previous===null) {
      if (commit) {
        previous=value;
        count=gains=losses=0;
      }
      return null;
    }
    const weight=Math.min(count,period-1);
    const gain=(weight*gains+Math.max(value-previous,0))/(weight+1);
    const loss=(weight*losses+Math.max(previous-value,0))/(weight+1);
    const result=count+1<period || gain+loss===0 ? null : 100*gain/(gain+loss);
    if (commit) {
      count++;
      previous=value;
      gains=gain;
      losses=loss;
    }
    return result;
  };
}

function smoothing(name: string, period: number): Step {
  if (name==='ta.rsi') {
    const rsi=createRsi(period);
    return value=>rsi(value,true);
  }
  let count = 0, sum = 0;
  let last: Value = null;
  return value => {
    const previous = last;
    if (name === 'ta.ema') {
      // TradingView inicia pela média de N amostras válidas. A lacuna não apaga o estado.
      if (value === null) return null;
      if (previous === null) {
        sum += value;
        if (++count < period) return null;
        last = sum / period;
      } else last = previous + (value - previous) * 2 / (period + 1);
      return last;
    }
    // ATR e RMA usam a mesma suavização de Wilder, ignorando observações ausentes.
    if (value === null) return previous;
    if (previous === null) {
      sum += value;
      if (++count < period) return null;
      last = sum / period;
    } else last = (previous * (period - 1) + value) / period;
    return last;
  };
}

function crossing(name: string): Step {
  let last: Value = null;
  return difference => {
    const previous = last;
    last = difference;
    if (previous === null || difference === null) return 0;
    const up = difference > 0 && previous <= 0;
    const down = difference < 0 && previous >= 0;
    return Number(name === 'ta.crossover' ? up : name === 'ta.crossunder' ? down : up || down);
  };
}

const crosses = new Set(['ta.cross', 'ta.crossover', 'ta.crossunder']);
const smooth = new Set(['ta.ema', 'ta.rsi', 'ta.atr', 'ta.rma']);
const windows = new Set(['ta.sma', 'ta.change', 'ta.mom', 'ta.roc', 'ta.stdev', 'ta.variance', 'ta.sum', 'math.sum', 'ta.linreg', 'ta.wma']);
const pairs = new Set(['ta.vwma', 'ta.correlation']);
const extremes = new Set(['ta.highest','ta.lowest','ta.highestbars','ta.lowestbars']);
const oscillators = new Set(['ta.stoch','ta.wpr','ta.mfi','ta.cmo','ta.range','ta.rising','ta.falling','ta.hma','ta.dev','ta.cci','ta.swma']);

function oscillator(name:string, period:number):Step {
  if (name==='ta.hma') {
    const half=weighted(Math.max(1,Math.floor(period/2)),false), full=weighted(period,false);
    const hull=weighted(Math.floor(Math.sqrt(period)),false);
    return x=>{
      const a=half(x,true), b=full(x,true);
      return hull(a===null || b===null ? null : 2*a-b,true);
    };
  }
  if (name==='ta.swma') {
    let a:Value=null,b:Value=null,c:Value=null;
    return x=>{
      const v=x===null || a===null || b===null || c===null ? null : (a+2*b+2*c+x)/6;
      a=b; b=c; c=x;
      return v;
    };
  }
  if (name==='ta.dev' || name==='ta.cci') {
    const buffer=new Float64Array(period);
    let count=0, mean=0,dev=0;
    return x=>{
      if (x!==null) {
        buffer[count++%period]=x;
        if (count>=period) {
          // Recalcular a partir de uma referência evita resíduos de janelas antigas quando o preço fica constante.
          let delta=0, sum=0;
          for (let j=1;j<period;j++) delta+=buffer[j]-buffer[0];
          mean=buffer[0]+delta/period;
          for (let j=0;j<period;j++) sum+=Math.abs(buffer[j]-mean);
          dev=sum/period;
        }
      }
      if (count<period) return null;
      if (name==='ta.dev') return dev;
      return x===null || !dev ? null : (x-mean)/(0.015*dev);
    };
  }
  if (name==='ta.mfi' || name==='ta.cmo') {
    const up=windowStep('ta.sum',period), down=windowStep('ta.sum',period);
    let previous:Value=null;
    return (x,_,volume)=>{
      const before=previous;
      previous=x;
      let a:Value=null,b:Value=null;
      if (x!==null) {
        if (name==='ta.mfi' && volume!=null) {
          // Na primeira amostra, as duas comparações com na são falsas.
          a=before!==null && x<=before ? 0 : x*volume;
          b=before!==null && x>=before ? 0 : x*volume;
        } else if (name==='ta.cmo' && before!==null) {
          a=Math.max(0,x-before);
          b=Math.max(0,before-x);
        }
      }
      const positive=up(a,true), negative=down(b,true);
      if (positive===null || negative===null || positive+negative===0) return null;
      return 100*(name==='ta.cmo' ? positive-negative : positive)/(positive+negative);
    };
  }
  if (name==='ta.rising' || name==='ta.falling') {
    const rising=name==='ta.rising';
    let prior:Value=null,streak=0;
    return x=>{
      if (x===null) return 0;
      streak=prior!==null && (rising ? x>prior : x<prior) ? streak+1 : 0;
      prior=x;
      return Number(streak>=period);
    };
  }
  // No StochRSI a janela cobre barras, mesmo antes de existir o primeiro RSI.
  const limit=(high:boolean)=>extremum(period,high,undefined,false,name==='ta.stoch');
  const max=limit(true),min=limit(false);
  return (value,_,high,low)=>{
    const upper=max(high===undefined ? value : high,true),lower=min(low===undefined ? value : low,true);
    if (upper===null || lower===null) return null;
    if (name==='ta.range') return upper-lower;
    if (value===null || upper===lower) return null;
    return 100*(value-(name==='ta.wpr'?upper:lower))/(upper-lower);
  };
}

export function createTaStep(name: string, period: number): Step {
  if (name === 'ta.linreg' || name === 'ta.wma') return weighted(period, name === 'ta.linreg');
  if (pairs.has(name)) return paired(period, name === 'ta.correlation');
  if (extremes.has(name)) return extremum(period,name.startsWith('ta.highest'),undefined,name.endsWith('bars'));
  if (oscillators.has(name)) return oscillator(name,period);
  if (crosses.has(name)) return crossing(name);
  if (smooth.has(name)) return smoothing(name, period);
  return windowStep(name === 'ta.mom' ? 'ta.change' : name, period);
}

// Uma instância por execução histórica. Cada chamada sintática tem seu próprio estado.
export class PineTa {
  private readonly states = new Map<string, State>();
  private readonly bundles = new Map<string, Bundle>();
  private allocated = 0;

  private reserve(slots:number) {
    if (this.states.size+this.bundles.size>=1024 || this.allocated+slots>250000) {
      throw new Error('Limite de memória das séries técnicas atingido.');
    }
    this.allocated+=slots;
  }

  tuple(name:string,args:unknown[],bar:Bar,previous:Bar|undefined,index:number,site:string):Outputs {
    const kc=name==='ta.kc';
    if (!kc && name!=='ta.dmi' && name!=='ta.supertrend') throw Error('Tupla técnica desconhecida.');
    if (kc ? args.length!==3 && args.length!==4 : args.length!==2) throw Error('Confira os parâmetros de '+name+'.');
    let state=this.bundles.get(site);
    if (!state) {
      this.reserve(0);
      state={name,index:-1,result:[null,null]};
      this.bundles.set(site,state);
    }
    if (name!==state.name || index<state.index) throw Error('Sequência de barras inválida em '+name+'.');
    if (state.index===index) return state.result;
    const step=(fn:string,key:string,...values:unknown[])=>this.call(fn,values,bar,previous,index,site+':'+key);
    let result:Outputs;
    if (kc) {
      const basis=step('ta.ema','basis',args[0],args[1]);
      const tr=args.length===3 || flag(args[3]) ? range(bar,previous,false) : bar.high-bar.low;
      const span=step('ta.ema','span',tr,args[1]), mult=number(args[2]);
      result=basis===null || span===null || mult===null ? [null,null,null]
        : [basis,number(basis+mult*span),number(basis-mult*span)];
    } else if (name==='ta.dmi') {
      const up=bar.high-(previous?.high ?? bar.high), down=(previous?.low ?? bar.low)-bar.low;
      const tr=step('ta.rma','tr',range(bar,previous,false),args[0]);
      const rise=step('ta.rma','up',previous ? up>down && up>0 ? up : 0 : null,args[0]);
      const fall=step('ta.rma','down',previous ? down>up && down>0 ? down : 0 : null,args[0]);
      const plus=tr && rise!==null ? number(100*rise/tr) : null;
      const minus=tr && fall!==null ? number(100*fall/tr) : null;
      const ratio=plus===null || minus===null ? null : 100*Math.abs(plus-minus)/(plus+minus || 1);
      result=[plus,minus,step('ta.rma','adx',ratio,args[1])];
    } else {
      const factor=number(args[0]), atr=step('ta.atr','atr',args[1]);
      if (factor===null || atr===null) result=[null,null];
      else {
        const mid=(bar.high+bar.low)/2;
        const rawHigh=mid+factor*atr,rawLow=mid-factor*atr;
        const upper=state.upper===undefined || !previous || previous.close>state.upper ? rawHigh : Math.min(state.upper,rawHigh);
        const lower=state.lower===undefined || !previous || previous.close<state.lower ? rawLow : Math.max(state.lower,rawLow);
        const direction=state.direction===undefined ? 1 :
          state.direction===1 ? bar.close>upper ? -1 : 1 : bar.close<lower ? 1 : -1;
        state.upper=upper;
        state.lower=lower;
        state.direction=direction;
        result=[number(direction===1?upper:lower),direction];
      }
    }
    state.index=index;
    state.result=result;
    return result;
  }

  call(name: string, args: unknown[], bar: Bar, previous: Bar | undefined, index: number, site: string): Value {
    if (name === 'ta.tr') {
      if (args.length > 1) throw new Error('ta.tr aceita um único parâmetro booleano.');
      return range(bar, previous, args.length === 1 && flag(args[0]));
    }
    if (name==='ta.kcw') {
      const [basis,upper,lower]=this.tuple('ta.kc',args,bar,previous,index,site);
      return basis && upper!=null && lower!=null ? number((upper-lower)/basis) : null;
    }
    const pivot = name === 'ta.pivothigh' || name === 'ta.pivotlow';
    const extreme = extremes.has(name) || pivot;
    const cross = crosses.has(name);
    if (!cross && !extreme && !smooth.has(name) && !windows.has(name) && !pairs.has(name) && !oscillators.has(name)) throw new Error('Função desconhecida ' + name + '.');
    const triple = name === 'ta.linreg' || name === 'ta.correlation';
    const single = name==='ta.atr' || name==='ta.wpr' || name==='ta.swma';
    const variance=name==='ta.stdev' || name==='ta.variance';
    const min = name==='ta.stoch' ? 4 : pivot ? 2 : triple ? 3 : extreme || single || name === 'ta.change' ? 1 : 2;
    const max = name==='ta.stoch' ? 4 : pivot || triple || variance ? 3 : single ? 1 : 2;
    if (args.length < min || args.length > max) throw new Error('Confira os parâmetros de ' + name + '.');
    const implicit = extreme && args.length === (pivot ? 2 : 1);
    const right = pivot ? periodOf(args.at(-1)) : undefined;
    const period = name==='ta.swma' ? 4 : name==='ta.stoch' ? periodOf(args[3]) : right !== undefined ? periodOf(periodOf(args.at(-2)) + right + 1)
      : cross || (name === 'ta.change' && args.length === 1)
      ? 1 : periodOf(args[implicit || single ? 0 : name === 'ta.correlation' ? 2 : 1]);
    if (name === 'ta.linreg' && (period < 2 || !Number.isSafeInteger(args[2]))) {
      throw new Error('Use período de pelo menos 2 e deslocamento inteiro em ta.linreg.');
    }
    let state = this.states.get(site);
    if (!state) {
      const slots = name==='ta.rising' || name==='ta.falling' ? 0
        : oscillators.has(name) ? 4*period : extreme || pairs.has(name) ? 2 * period : windows.has(name) ? period : 0;
      this.reserve(slots);
      const step = pivot ? extremum(period, name === 'ta.pivothigh', right) : createTaStep(name, period);
      state = { name, period, index: -1, result: null, step, right };
      this.states.set(site, state);
    }
    if (state.name !== name || state.period !== period || state.right !== right) throw new Error('A função e o período devem ser fixos por chamada.');
    if (state.index === index) return state.result;
    if (state.index > index) throw new Error('As barras devem ser processadas em ordem.');
    let value = name === 'ta.atr' ? range(bar, previous, true)
      : name==='ta.wpr' ? number(bar.close)
      : implicit ? number(name.startsWith('ta.highest') || name === 'ta.pivothigh' ? bar.high : bar.low) : number(args[0]);
    if (cross) {
      const other = number(args[1]);
      value = value === null || other === null ? null : value - other;
    }
    const extra = name === 'ta.vwma' || name==='ta.mfi' ? number(bar.volume)
      : name==='ta.wpr' ? number(bar.high) : name === 'ta.correlation' || name==='ta.stoch' ? number(args[1])
      : name === 'ta.linreg' ? number(args[2]) : undefined;
    const low=name==='ta.wpr' ? number(bar.low) : name==='ta.stoch' ? number(args[2]) : undefined;
    state.result = number(state.step(value, !variance || args.length < 3 || flag(args[2]), extra,low));
    state.index = index;
    return state.result;
  }
}
