import { byLabel, cleanup, render } from '../../test/render.mjs';
import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { act, useState } from 'react';
import { DEFAULT_MARKET } from './marketData.ts';
import type { MarketData } from './marketData.ts';
import { WatchlistTable } from './WatchlistTable.tsx';

const symbols = ['AAPL', 'MSFT', 'NVDA', 'TSLA'];
const chosen: string[] = [];
let commit: (symbol?: string) => void;
function Table({ slow = false }: { slow?: boolean }) {
  const [selected, setSelected] = useState('AAPL');
  const data = DEFAULT_MARKET as MarketData;
  return <WatchlistTable list={data.lists[0]} data={data} symbols={symbols} pinned={new Set()} historical={false} selected={selected}
    selectSymbol={symbol => { chosen.push(symbol); commit = (applied = symbol) => setSelected(applied); if (!slow) commit(); }}
    update={async () => true} apply={async () => true} rowDragEnabled={false} emptyMessage="" showCompare={false} onCompare={() => {}} />;
}
const viewport = () => document.querySelector<HTMLElement>('.market-watch-table')!;
const ticker = (symbol: string) => [...document.querySelectorAll<HTMLButtonElement>('[scope="row"] button')].find(item => item.textContent === symbol)!;
async function press(target: Element, key: string, extra = {}) {
  const event = new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...extra });
  await act(async () => { target.dispatchEvent(event); });
  return event.defaultPrevented;
}
afterEach(async () => { await cleanup(); chosen.length = 0; });

describe('watchlist arrow keys', () => {
  it('steps through the rows in the order shown and stops at the ends', async () => {
    await render(<Table />);
    for (const key of ['ArrowDown', 'ArrowDown', 'ArrowUp', 'ArrowUp', 'ArrowUp']) assert.equal(await press(viewport(), key), true, 'the list does not scroll too');
    assert.deepEqual(chosen, ['MSFT', 'NVDA', 'MSFT', 'AAPL']);
  });

  it('takes the focus along when it is on a row', async () => {
    await render(<Table />);
    ticker('AAPL').focus();
    await press(ticker('AAPL'), 'ArrowDown');
    assert.equal(document.activeElement, ticker('MSFT'));
  });

  it('counts every press of a held key, before the choice is shown', async () => {
    await render(<Table slow />);
    for (let i = 0; i < 3; i++) await press(viewport(), 'ArrowDown');
    assert.deepEqual(chosen, ['MSFT', 'NVDA', 'TSLA']);
    await act(async () => commit());
    await press(viewport(), 'ArrowUp');
    assert.equal(chosen.at(-1), 'NVDA');
  });

  it('loses no step when an earlier choice is shown after a newer press', async () => {
    await render(<Table slow />);
    await press(viewport(), 'ArrowDown');
    await press(viewport(), 'ArrowDown');
    await act(async () => commit('MSFT'));
    await press(viewport(), 'ArrowDown');
    assert.deepEqual(chosen, ['MSFT', 'NVDA', 'TSLA']);
  });

  it('goes on from a ticker chosen elsewhere', async () => {
    await render(<Table slow />);
    await press(viewport(), 'ArrowDown');
    await act(async () => commit('TSLA'));
    await press(viewport(), 'ArrowUp');
    assert.deepEqual(chosen, ['MSFT', 'NVDA']);
  });

  it('leaves the other keys, the shortcuts with modifiers and the column headers alone', async () => {
    await render(<Table />);
    assert.equal(await press(viewport(), 'ArrowRight'), false);
    assert.equal(await press(viewport(), 'ArrowDown', { shiftKey: true }), false);
    assert.equal(await press(byLabel('Add column'), 'ArrowDown'), false);
    assert.deepEqual(chosen, []);
  });
});
