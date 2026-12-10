import { INDEX_BASE } from './customIndex.ts';
import type { CustomIndex } from './customIndex.ts';

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

/** Papéis inventados, com nome preso à posição, para a cesta não mudar a cada abertura. */
export const previewIndexSymbols = (prefix: string, members: number) =>
  Array.from({ length: members }, (_, position) =>
    `${prefix}${LETTERS[Math.floor(position / 26) % 26]}${LETTERS[position % 26]}`);

/** Uma cesta pronta, para a caixa ter o que mostrar antes de o usuário montar a dele. */
export const PREVIEW_INDEXES: CustomIndex[] = [{
  id: 'preview-100',
  name: 'My 100',
  symbols: previewIndexSymbols('N', 100),
  start: '2026-05-25',
  base: INDEX_BASE,
  benchmark: 'SPY',
}];
