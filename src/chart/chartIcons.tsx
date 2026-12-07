import type { ReactNode } from 'react';
import type { ChartType } from './chartSettings.ts';
import type { ToolId } from './engine/index.ts';

// Compact line icons for toolbar shortcuts. The toolbar's `.chart-head-button svg`
// rule forces fill:none/stroke:currentColor, and the attributes below carry the
// same styling so the icons also render correctly inside the picker tree.
const icon = (children: ReactNode) => <svg viewBox="0 0 16 16" width="15" height="15" fill="none"
  stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>;

export const CHART_TYPE_ICONS: Partial<Record<ChartType, ReactNode>> = {
  classicHlc: icon(<><path d="M8 3v10" /><path d="M8 9h3" /></>),
  candlestick: icon(<><path d="M8 2v3M8 11v3" /><rect x="5.5" y="5" width="5" height="6" rx="0.5" /></>),
  hollowCandles: icon(<><path d="M8 2v3M8 11v3" /><rect x="5.5" y="5" width="5" height="6" rx="0.5" /></>),
  ohlc: icon(<><path d="M8 2v12" /><path d="M5 5h3" /><path d="M8 10h3" /></>),
  hlc: icon(<><path d="M8 2v12" /><path d="M8 9h3" /></>),
  line: icon(<path d="M2 11l4-4 3 2 5-6" />),
  lineMarkers: icon(<><path d="M2 11l4-4 3 2 5-6" /><circle cx="2" cy="11" r="1.1" /><circle cx="6" cy="7" r="1.1" /><circle cx="9" cy="9" r="1.1" /><circle cx="14" cy="3" r="1.1" /></>),
  step: icon(<path d="M2 12h3V8h4V5h5" />),
  area: icon(<path d="M2 11l4-4 3 2 5-6V14H2Z" />),
  columns: icon(<><rect x="3" y="9" width="2" height="5" rx="0.3" /><rect x="7" y="5" width="2" height="9" rx="0.3" /><rect x="11" y="10" width="2" height="4" rx="0.3" /></>),
  heikinAshi: icon(<><path d="M5 3v2M5 11v2" /><rect x="3" y="5" width="4" height="6" rx="0.5" /><path d="M11 4v2M11 12v1" /><rect x="9" y="6" width="4" height="6" rx="0.5" /></>),
  baseline: icon(<><path d="M2 8h12" /><path d="M2 11l4-5 3 3 5-5" /></>),
};

export const DRAWING_ICONS: Record<ToolId, ReactNode> = {
  trendline: icon(<path d="M4 12L12 4" />),
  extendedLine: icon(<path d="M1.5 14.5L14.5 1.5" />),
  ray: icon(<><path d="M3 13L13 3" /><path d="M13 3l-3.5.6M13 3l-.6 3.5" /></>),
  infoLine: icon(<><path d="M4 12l8-8" /><circle cx="4" cy="12" r="1.2" /><circle cx="12" cy="4" r="1.2" /></>),
  horizontalLine: icon(<path d="M2 8h12" />),
  horizontalRay: icon(<><path d="M2 8h11" /><path d="M13 8l-3-1.8M13 8l-3 1.8" /></>),
  verticalLine: icon(<path d="M8 2v12" />),
  crossLine: icon(<><path d="M8 2v12" /><path d="M2 8h12" /></>),
  parallelChannel: icon(<><path d="M2.5 10L10 3" /><path d="M6 13L13.5 6" /></>),
  flatTopBottom: icon(<><path d="M3 5h10" /><path d="M3 11h10" /></>),
  fibChannel: icon(<><path d="M2 11L9 4" /><path d="M4.5 12.5L11.5 5.5" /><path d="M7 14L14 7" /></>),
  fibRetracement: icon(<><path d="M2 4h12" /><path d="M2 7h12" /><path d="M2 10h12" /><path d="M2 13h12" /></>),
  rectangle: icon(<rect x="3" y="4" width="10" height="8" rx="0.5" />),
  arrow: icon(<><path d="M3 13L13 3" /><path d="M13 3L8.6 3.5M13 3L12.5 7.4" /></>),
  text: icon(<><path d="M4 4h8" /><path d="M8 4v9" /></>),
  measure: icon(<><path d="M3 8h10" /><path d="M3 8l2.2-2M3 8l2.2 2" /><path d="M13 8l-2.2-2M13 8l-2.2 2" /></>),
  priceRange: icon(<><path d="M8 3v10" /><path d="M8 3l-2 2M8 3l2 2" /><path d="M8 13l-2-2M8 13l2-2" /></>),
  dateRange: icon(<><path d="M3 5v6" /><path d="M13 5v6" /><path d="M3 8h10" /></>),
};
