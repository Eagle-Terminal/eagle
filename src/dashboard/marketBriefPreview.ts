import type { MarketBriefSnapshot } from './marketBrief.ts';

export const PREVIEW_MARKET_BRIEF: MarketBriefSnapshot = {
  sentiment: 'Neutral',
  updatedAt: Date.parse('2026-03-16T13:45:00Z'),
  summary: [
    'In this example session, U.S. equities opened mixed as Treasury yields fell and crude prices rose. Lower yields helped growth shares recover after a weak start. Energy also advanced on firmer crude, while airlines and transport shares slipped as investors weighed the effect of higher fuel costs on margins.',
    'The index moves mask a narrower rally. Gains are concentrated in the largest growth companies, with smaller names struggling to participate. Industrials lagged after a soft manufacturing reading, and a steady dollar offered little confirmation that investors were moving broadly into riskier assets.',
    'The main things to watch are the next Treasury auction and participation across sectors. A stable bond market and stronger breadth would give the early rebound more support. If yields reverse higher or energy prices keep climbing, the crosscurrents that shaped the opening trade could carry into the afternoon.',
  ],
  headlines: [
    { sentiment: 'Bullish', text: 'Lower Treasury yields help growth stocks recover after a weak open.' },
    { sentiment: 'Bearish', text: 'Rising fuel costs pressure airlines and transport shares as crude moves higher.' },
    { sentiment: 'Neutral', text: 'The dollar holds near its prior close while traders wait for the Treasury auction.' },
    { sentiment: 'Bullish', text: 'Energy leads the advance as firmer crude improves the outlook for producers.' },
    { sentiment: 'Bearish', text: 'A weaker manufacturing reading weighs on industrial shares.' },
    { sentiment: 'Neutral', text: 'Major indexes trade mixed as gains remain concentrated in the largest growth stocks.' },
    { sentiment: 'Bearish', text: 'Smaller companies trail the early rebound, leaving breadth weaker than the index moves suggest.' },
    { sentiment: 'Neutral', text: 'The next Treasury auction may show whether the morning decline in yields can hold.' },
  ],
};
