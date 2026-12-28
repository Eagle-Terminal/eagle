import type { Bar } from './series.ts';
import type { Node, Plan, Statement } from './pinePlan.ts';
import { fail } from './pine.ts';

const minute = 60000, day = 1440 * minute;
export type Timeframe = { bars: readonly Bar[]; current: Int32Array; confirmed: Int32Array };

// UTC. Séries com calendário de dias úteis excluem o fim de semana.
function boundary(time: number, tf: string, weekdays: boolean) {
  const d = new Date(time);
  let start: number, end: number;
  if (/^[1-9]\d{0,3}$/.test(tf) && Number(tf) <= 1440) {
    const duration = Number(tf) * minute;
    const midnight = Math.floor(time / day) * day;
    start = midnight + Math.floor((time - midnight) / duration) * duration;
    end = Math.min(start + duration, midnight + day);
  } else if (/^1?D$/.test(tf)) {
    start = Math.floor(time / day) * day;
    end = start + day;
  } else if (/^1?W$/.test(tf)) {
    start = (Math.floor(time / day) - (d.getUTCDay() + 6) % 7) * day;
    end = start + 7 * day;
  } else if (/^([1-9]|1[0-2])?M$/.test(tf)) {
    const months = Number(tf.slice(0, -1)) || 1;
    const month = Math.floor((d.getUTCFullYear() * 12 + d.getUTCMonth()) / months) * months;
    start = Date.UTC(Math.floor(month / 12), month % 12, 1);
    end = Date.UTC(Math.floor(month / 12), month % 12 + months, 1);
  } else fail('Intervalo sem suporte. Use minutos de 1 a 1440, D, W ou de 1M a 12M.');
  if (weekdays && /[WM]$/.test(tf)) {
    while ([0, 6].includes(new Date(end - 1).getUTCDay())) end -= day;
  }
  return { start, end };
}

export function aggregate(bars: readonly Bar[], tf: string): Timeframe {
  const current = new Int32Array(bars.length), confirmed = new Int32Array(bars.length);
  const groups: Bar[] = [];
  let previousClose = -Infinity, last = -1;
  for (const [i, bar] of bars.entries()) {
    const { openTime, closeTime } = bar;
    if (openTime === undefined || closeTime === undefined || !Number.isSafeInteger(openTime) ||
      !Number.isSafeInteger(closeTime) || openTime <= previousClose || closeTime < openTime) {
      fail('Multi-timeframe exige horários de abertura e fechamento em ordem, em milissegundos.');
    }
    previousClose = closeTime;
    const { start, end } = boundary(openTime, tf, bar.calendar === 'weekdays');
    if (closeTime >= end) fail('O intervalo solicitado é menor que o disponível ou não se alinha aos candles de origem.');
    const group = groups.at(-1);
    if (!group || group.openTime !== start) {
      groups.push({ ...bar, openTime: start, closeTime: end - 1 });
    } else {
      group.high = Math.max(group.high, bar.high);
      group.low = Math.min(group.low, bar.low);
      group.close = bar.close;
      group.volume += bar.volume;
    }
    current[i] = groups.length - 1;
    if (closeTime === end - 1) last = current[i];
    confirmed[i] = last;
  }
  return { bars: groups, current, confirmed };
}

// Recalcula somente as declarações necessárias no novo histórico, sem disparar os desenhos do gráfico.
export function expressionPlan(plan: Plan, expr: Node): Plan {
  const needed = new Set<string>(), functions = new Set<string>();
  const inspect = (node?: Node) => {
    if (!node) return;
    if (node.op === 'name') {
      if (node.name === 'last_bar_index' || node.name === 'barstate.islast') fail('O fim do histórico é indisponível em request.security.');
      needed.add(node.name!);
    }
    if (node.op === 'security' || node.op === 'intrabar') fail('Consultas de intervalo aninhadas sem suporte.');
    if (node.op === 'call') {
      const name = node.name!;
      if (/^(box|line|linefill|table|label|array)\.|^(plot|fill|plotshape|bgcolor|barcolor|alertcondition)$/.test(name)) {
        fail('Use apenas cálculos em request.security.');
      }
      const fn = plan.functions.get(name);
      if (fn && !functions.has(name)) {
        functions.add(name);
        fn.body.forEach(visit);
      }
    }
    node.args.forEach(inspect);
  };
  function visit(statement: Statement) {
    inspect(statement.expr);
    inspect(statement.end);
    inspect(statement.step);
    statement.body?.forEach(visit);
    statement.otherwise?.forEach(visit);
  }
  inspect(expr);
  const body: Statement[] = [];
  for (let i = plan.body.length - 1; i >= 0; i--) {
    const stmt = plan.body[i];
    if ((stmt.name && needed.has(stmt.name)) || stmt.names?.some(name => needed.has(name))) {
      if (stmt.persistent || !['=', 'tuple'].includes(stmt.kind)) fail('Use uma série imutável ou uma função em request.security.');
      visit(stmt);
      body.push(stmt);
    }
  }
  function checkUpdates(items: Statement[]) {
    for (const stmt of items) {
      if (stmt.name && needed.has(stmt.name) && [':=', '+=', '-=', '*=', '/=', '%='].includes(stmt.kind)) {
        fail('Use uma série imutável ou uma função em request.security.');
      }
      if (stmt.body) checkUpdates(stmt.body);
      if (stmt.otherwise) checkUpdates(stmt.otherwise);
    }
  }
  checkUpdates(plan.body);
  return { ...plan, body: body.reverse(), outputs: [], fills: [] };
}
