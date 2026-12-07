import type { MarketBriefSnapshot } from './marketBrief.ts';

export const PREVIEW_MARKET_BRIEF: MarketBriefSnapshot = {
  sentiment: 'Neutral',
  updatedAt: Date.parse('2026-03-16T13:45:00Z'),
  summary: [
    'In this example session, U.S. equities opened mixed. A pullback in Treasury yields helped lift growth shares, while a rise in crude made energy the strongest group. Industrials lagged after a softer manufacturing reading, leaving the broad market with little direction.',
    'The next test is whether strength in growth stocks spreads beyond the largest companies. The dollar is steady, and the next auction may clarify whether the drop in yields can hold. A reversal in yields would weaken one of the main supports for the early rally.',
  ],
  headlines: [
    { sentiment: 'Bullish', text: 'Treasury yields ease, giving growth stocks room to recover at the open.' },
    { sentiment: 'Bearish', text: 'A weaker manufacturing reading weighs on industrial shares.' },
    { sentiment: 'Neutral', text: 'The dollar holds near its prior close ahead of the Treasury auction.' },
    { sentiment: 'Bullish', text: 'Energy leads the advance as crude prices rise.' },
    { sentiment: 'Neutral', text: 'Major indexes trade mixed as gains remain concentrated in the largest growth stocks.' },
  ],
};
