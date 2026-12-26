import { useEffect, useRef, useState, type ReactNode } from 'react';

const listId = '2134025174383022255';
const listUrl = 'https://x.com/i/lists/' + listId;
// X Publish renders this timeline in its own frame. Loading it directly keeps
// widgets.js out of the Eagle document and avoids its document.domain write.
const timeline = 'https://syndication.twitter.com/srv/timeline-list/screen-name/mbergesch_/slug/' + listId;

type TimelineTheme = 'light' | 'dark';

export function XFeed({ header }: { header: (actions: ReactNode) => ReactNode }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [theme, setTheme] = useState<TimelineTheme>(() => document.documentElement.dataset.theme === 'light' ? 'light' : 'dark');
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const root = frame.current?.ownerDocument.documentElement;
    if (!root) return;
    const update = () => setTheme(root.dataset.theme === 'light' ? 'light' : 'dark');
    const observer = new MutationObserver(update);
    observer.observe(root, { attributes: true, attributeFilter: ['data-theme'] });
    update();
    return () => observer.disconnect();
  }, []);

  return <>
    {header(<>
      <button type="button" className="chart-head-button" aria-label="Refresh feed" title="Refresh feed"
        onClick={() => setRevision(value => value + 1)}>
        <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M13 6a5.2 5.2 0 1 0 .1 4M13 2v4H9" /></svg>
      </button>
      <a className="chart-head-button" href={listUrl} target="_blank" rel="noopener noreferrer"
        aria-label="Open on X" title="Open on X">
        <svg viewBox="0 0 18 18" width="12" height="12" aria-hidden="true"><path d="M9 3h6v6m0-6-7 7m5 1v4H3V5h4" /></svg>
      </a>
    </>)}
    <div className="grid-panel-content x-feed">
      <iframe key={revision} ref={frame} title="Eagle list on X"
        sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox" referrerPolicy="no-referrer"
        src={timeline + '?dnt=true&hideHeader=true&hideFooter=true&hideBorder=true&theme=' + theme} />
    </div>
  </>;
}
