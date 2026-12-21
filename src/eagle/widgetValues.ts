export function text(value: unknown, max = 80): string {
  if (typeof value !== 'string' || value.length > max || !value.trim()) throw Error('Use textos de 1 a ' + max + ' caracteres.');
  return value.trim();
}

export function numeric(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || Math.abs(value) > 1e100) throw Error('Use números finitos de magnitude até 1e100.');
  return value;
}

export const numberOrNull = (value: unknown) => value === null ? null : numeric(value);

export function list(value: unknown, max: number): unknown[] {
  if (!Array.isArray(value) || value.length > max) throw Error('Use uma lista de até ' + max + ' itens.');
  return value;
}

export function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      ![null, Object.prototype].includes(Object.getPrototypeOf(value))) throw Error('Use um objeto simples.');
  return value as Record<string, unknown>;
}

export const colorPattern = /^(?:#(?:[a-fA-F0-9]{3}|[a-fA-F0-9]{6})|var\(--eagle-(?:accent|background|surface|text|muted|border|positive|negative|info|warning)\))$/;

export function widgetColor(value:unknown) {
  if (value !== undefined && (typeof value !== 'string' || !colorPattern.test(value))) {
    throw Error('Use uma cor #RGB, #RRGGBB ou do tema do Eagle.');
  }
  return value;
}

export function precision(value:unknown) {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 8) throw Error('Use digits de 0 a 8.');
  return value;
}
