import type { MarketBriefSnapshot, MarketSentiment } from './marketBrief.ts';

const timestamp = new Intl.DateTimeFormat('en-US', {
  month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
});

function SentimentBadge({ sentiment }: { sentiment: MarketSentiment }) {
  return <span className="market-brief-sentiment" data-sentiment={sentiment}>{sentiment}</span>;
}

export function MarketBrief({ snapshot }: { snapshot?: MarketBriefSnapshot | null }) {
  const brief = snapshot;
  if (!brief) return <p className="market-brief-empty" role="status">No market brief available.</p>;

  return <section className="market-brief" aria-label="Market briefing">
    <div className="market-brief-meta">
      <div className="market-brief-overall">
        <span>{brief.source ? 'Advance / Decline' : 'Sentiment'}</span>
        <SentimentBadge sentiment={brief.sentiment} />
      </div>
      <div className="market-brief-update">
        {brief.asOf ? <time dateTime={brief.asOf}>As of {brief.asOf}</time> :
          <time dateTime={new Date(brief.updatedAt).toISOString()}>Updated: {timestamp.format(brief.updatedAt)}</time>}
      </div>
    </div>
    <div className="market-brief-summary" aria-label="Market summary">
      {brief.source && <small className="panel-price-source">{brief.source}</small>}
      {brief.summary.map((paragraph, index) => <p key={index}>{paragraph}</p>)}
    </div>
    {brief.headlines.length > 0 && <ul className="market-brief-headlines" aria-label="Key headlines">
      {brief.headlines.map((headline, index) => <li key={index}>
        <SentimentBadge sentiment={headline.sentiment} />
        <span>{headline.text}</span>
      </li>)}
    </ul>}
  </section>;
}
