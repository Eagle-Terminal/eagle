import { createContext } from 'react';
import type { MarketData } from '../dashboard/marketData.ts';

// The editor reads the dashboard selection without mutating its saved layout.
export const PreviewMarket = createContext<MarketData | undefined>(undefined);
