import { act, useState } from 'react';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../../test/historyPilotEnv.mjs';
import { byLabel, click, dispatch, render } from '../../test/render.mjs';
import { News, NewsControls } from './News.tsx';
import { defaultNews } from './news.ts';

test('company news follows the selected watchlist and the macro tab uses its own headlines', async t => {
  const requests: string[] = [];
  t.mock.method(globalThis, 'fetch', async (input: string) => {
    requests.push(input);
    const symbol = new URL(input, 'https://eagle.example').searchParams.get('symbols') ?? 'MSFT';
    return Response.json({ items: [{
      id: symbol, at: '2026-12-11T19:00:00Z', title: symbol + ' report', source: 'Benzinga',
      feed: 'companies', symbols: [symbol], link: 'https://eagle.example/article',
    }] });
  });
  function Widget() {
    const [settings, setSettings] = useState(defaultNews);
    const lists = [{ id: 'list-a', name: 'Favorites', symbols: ['AAPL'] }];
    return <>
      <NewsControls settings={settings} lists={lists} onSettings={setSettings} />
      <News settings={settings} lists={lists} />
    </>;
  }
  const { container, unmount } = await render(<Widget />);
  try {
    await act(async () => {});
    assert.equal(container.querySelector('.news-item a')?.textContent, 'MSFT report');
    const scope = byLabel('News universe') as HTMLSelectElement;
    scope.value = 'list-a';
    await dispatch(scope, new window.Event('change', { bubbles: true }));
    assert.equal(container.querySelector('.news-item a')?.textContent, 'AAPL report');
    await click([...container.querySelectorAll('button')].find(button => button.textContent === 'Macro')!);
    assert.equal(container.querySelector('.news-item'), null);
    assert.deepEqual(requests, ['/api/news', '/api/news?symbols=AAPL']);
  } finally {
    await unmount();
  }
});
