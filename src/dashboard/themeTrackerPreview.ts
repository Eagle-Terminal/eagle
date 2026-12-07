import { PREVIEW_BREADTH_BARS } from './marketPreview.ts';
import type { ThemeBasket, ThemeQuotes } from './themeTracker.ts';

// Independent Eagle baskets for the preview. All symbols and quotes are fixtures.
export const PREVIEW_THEME_BASKETS: readonly ThemeBasket[] = [
  { id: 'aerospace', name: 'Aerospace', symbols: ['ORBX', 'INH1', 'INH2', 'INL1'] },
  { id: 'semiconductors', name: 'Semiconductors', symbols: ['NRTX', 'TEH1', 'TEH2'] },
  { id: 'clean-energy', name: 'Clean Energy', symbols: ['LUMA', 'UTH1', 'UTL1'] },
  { id: 'infrastructure', name: 'Infrastructure', symbols: ['VYRA', 'INH3', 'INL2', 'INL3'] },
  { id: 'software', name: 'Software', symbols: ['QORA', 'TEH3', 'TEL1', 'TEL2'] },
  { id: 'robotics', name: 'Robotics', symbols: ['VELX', 'INH4', 'TEH4', 'INL4'] },
  { id: 'digital-payments', name: 'Digital Payments', symbols: ['FIH1', 'FIH2', 'FIL1'] },
  { id: 'precision-medicine', name: 'Precision Medicine', symbols: ['HCH1', 'HCL1', 'HCL2'] },
  { id: 'energy-services', name: 'Energy Services', symbols: ['ENH1', 'ENH2', 'ENH3'] },
  { id: 'consumer-brands', name: 'Consumer Brands', symbols: ['CDH1', 'CDL1', 'CDL2', 'CDL3'] },
  { id: 'cloud-computing', name: 'Cloud Computing', symbols: ['TEH5', 'TEH6', 'TEL3'] },
  { id: 'grid-modernization', name: 'Grid Modernization', symbols: ['UTH2', 'UTL2', 'UTL3'] },
];

export const PREVIEW_THEME_QUOTES: ThemeQuotes = Object.fromEntries(Object.entries(PREVIEW_BREADTH_BARS)
  .map(([symbol, history]) => [symbol, history.map(({ date, close, open, high, low }, index) => ({
    date, close, open: open ?? low + (high - low) * (.25 + index % 7 / 12),
  }))]));
