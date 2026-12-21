import { parsePine, type Node, type Plan } from '../builder/pinePlan.ts';
import type { Parameter } from '../builder/pine.ts';

export type BuilderPineInput = Parameter & { key: string; type: string };
export type BuilderPinePlan = Omit<Plan, 'inputs'> & { inputs: BuilderPineInput[] };

// Persist values by declaration and type, never by position in a particular revision.
// A setting is data, not a Pine expression: only replace the default argument of the
// already parsed input call. A stale preference leaves the new default intact.
function override(input: BuilderPineInput, raw: string, id: number): Node | undefined {
  if (typeof raw !== 'string' || raw.length > 120 || input.options && !input.options.includes(raw)) return;
  const literal = (value: string | number | boolean): Node => ({ id, op: 'literal', value, args: [] });
  switch (input.type) {
    case 'source':
      return input.options?.includes(raw) ? { id, op: 'name', name: raw, args: [] } : undefined;
    case 'color':
      if (!/^#[a-f0-9]{6}([a-f0-9]{2})?$/i.test(raw)) return;
      return literal(raw.length === 7 ? raw + input.value.slice(7) : raw);
    case 'bool':
      return raw === 'true' || raw === 'false' ? literal(raw === 'true') : undefined;
    case 'int': case 'float': {
      if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(raw)) return;
      const number = Number(raw);
      if (!Number.isFinite(number) || input.type === 'int' && !Number.isSafeInteger(number) ||
        number < (input.min ?? -Infinity) || number > (input.max ?? Infinity)) return;
      return literal(number);
    }
    case 'timeframe':
      if (raw && !/^(?:[1-9]\d{0,3}|[1-3]?D|[12]?W|(?:[1-9]|1[0-2])?M)$/.test(raw)) return;
      if (Number(raw) > 1440) return;
      return literal(raw);
    case 'symbol': case 'string': case 'enum':
      return literal(raw);
  }
}

export function validBuilderPineValue(input: BuilderPineInput, raw: string) {
  return override(input, raw, 0) !== undefined;
}

export function builderPinePlan(source: string, inputs?: Record<string, string>): BuilderPinePlan {
  if (source.length > 100_000) throw Error('Indicator scripts support up to 100,000 characters.');
  const plan = parsePine(source);
  if (plan.panel || !plan.title) throw Error('Declare a chart indicator using indicator("Name").');
  if (plan.inputs.length > 128) throw Error('Indicator settings support up to 128 inputs.');
  const declarations = new Map(plan.body.map(statement => [statement.line, statement]));
  const parameters = plan.inputs.map(input => {
    const statement = declarations.get(input.line);
    const call = statement?.expr;
    if (!statement?.name || !call?.name?.startsWith('input.')) throw Error('Invalid input declaration.');
    const type = call.name.slice(6);
    const key = statement.name + '.' + type;
    const item = { ...input, type, key };
    if (inputs && Object.hasOwn(inputs, key)) {
      const value = override(item, inputs[key], call.args[0].id);
      if (value) {
        call.args[0] = value;
        item.value = String(value.name ?? value.value);
      }
    }
    return item;
  });
  return { ...plan, inputs: parameters };
}
