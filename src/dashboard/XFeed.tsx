import { useEffect, useRef, useState, type ReactNode } from 'react';

const listUrl = 'https://x.com/i/lists/2134025174383022255';
const timelineUrl = 'https://x.com/mbergesch_/lists/2134025174383022255';

type TimelineTheme = 'light' | 'dark';

function timelineDocument(theme: TimelineTheme) {
  const background = theme === 'light' ? '#fff' : '#000';
  const text = theme === 'light' ? '#151515' : '#e5e5e5';
  return `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
  :root { color-scheme: ${theme}; }
  html, body { height: 100%; overflow: hidden; }
  body { margin: 0; background: ${background}; color: ${text}; font: 12px Arial, sans-serif; }
  a.twitter-timeline { display: inline-block; margin: 8px; color: inherit; }
  iframe.twitter-timeline {
    display: block;
    width: 100% !important;
    min-width: 0 !important;
    height: 100% !important;
    border: 0;
  }
</style>
<a class="twitter-timeline" href="${timelineUrl}" target="_blank" rel="noopener noreferrer"
  data-theme="${theme}" data-dnt="true" data-chrome="noheader nofooter noborders">View list on X</a>
<script async src="https://platform.twitter.com/widgets.js"></script>
</html>`;
}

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
        sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox" srcDoc={timelineDocument(theme)} />
    </div>
  </>;
}
