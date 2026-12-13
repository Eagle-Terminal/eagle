import { validCalendarDate } from './calendarDates.ts';

const marketSentiments = ['Bullish', 'Bearish', 'Neutral'] as const;
export type MarketSentiment = typeof marketSentiments[number];

export type MarketBriefSnapshot = {
  sentiment: MarketSentiment;
  updatedAt: number;
  asOf?: string;
  source?: string;
  summary: string[];
  headlines: { sentiment: MarketSentiment; text: string }[];
};

const isSentiment = (value: MarketSentiment) => marketSentiments.includes(value);
const hasText = (value: unknown) => typeof value === 'string' && value.trim().length > 0;

export function validMarketBrief(brief: MarketBriefSnapshot) {
  return !!brief && isSentiment(brief.sentiment) &&
    Number.isSafeInteger(brief.updatedAt) && brief.updatedAt > 0 && brief.updatedAt <= 8.64e15 &&
    (brief.asOf === undefined || validCalendarDate(brief.asOf)) &&
    (brief.source === undefined || hasText(brief.source)) &&
    Array.isArray(brief.summary) && brief.summary.length > 0 && brief.summary.every(hasText) &&
    Array.isArray(brief.headlines) && brief.headlines.every(headline =>
      !!headline && isSentiment(headline.sentiment) && hasText(headline.text));
}
