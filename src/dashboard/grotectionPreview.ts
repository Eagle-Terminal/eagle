import { previewCloses } from './previewPrices.ts';
import type { GrotectionPrices } from './grotection.ts';

/**
 * Índices de demonstração até existir a composição de verdade. Os papéis vêm na ordem do
 * peso, que é o que a linha dos líderes usa para pegar os dez maiores.
 */
export const GROTECTION_INDEXES = [
  { id: 'SPY', name: 'S&P 500', members: 60 },
  { id: 'QQQ', name: 'Nasdaq 100', members: 48 },
  { id: 'DIA', name: 'Dow 30', members: 30 },
  { id: 'IWM', name: 'Russell 2000', members: 64 },
] as const;

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

/** Papéis inventados, com nome preso à posição, para o painel não mudar a cada abertura. */
export const previewMembers = (index: string, members: number) =>
  Array.from({ length: members }, (_, position) =>
    `${index[0]}${LETTERS[Math.floor(position / 26) % 26]}${LETTERS[position % 26]}`);

export const previewGrotectionPrices = (symbols: string[]): GrotectionPrices => previewCloses(symbols);
