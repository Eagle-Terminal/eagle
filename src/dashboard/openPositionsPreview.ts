import type { OpenPosition } from './openPositions.ts';

// Simulated positions for the preview branch. They are never added to the user's holdings.
export const previewOpenPositions: OpenPosition[] = [
  { id: 'preview-orbx', ticker: 'ORBX', side: 'long', shares: 24, averagePrice: 102.5, currentPrice: 108, stop: 99 },
  { id: 'preview-nrtx', ticker: 'NRTX', side: 'long', shares: 15, averagePrice: 75.1, currentPrice: 72, stop: 69 },
  { id: 'preview-qora', ticker: 'QORA', side: 'short', shares: 30, averagePrice: 37.25, currentPrice: 35, stop: 39 },
];
