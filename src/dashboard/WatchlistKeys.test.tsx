import { byLabel, cleanup, click, render } from '../../test/render.mjs';
import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { act, useState } from 'react';
import { DEFAULT_MARKET } from './marketData.ts';
import type { MarketData } from './marketData.ts';
import { WatchlistTable } from './WatchlistTable.tsx';

const shortList = ['AAPL', 'MSFT', 'NVDA', 'TSLA'];
const longList = Array.from({ length: 2000 }, (_, i) => 'T' + i);
const chosen: string[] = [];
let commit: (symbol?: string) => void;
function Table({ slow = false, symbols = shortList, start = 'AAPL' }: { slow?: boolean; symbols?: string[]; start?: string }) {
  const [selected, setSelected] = useState(start);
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

it('refreshes every cached numeric cell when the quote or history mode changes', async () => {
  const list = { ...DEFAULT_MARKET.lists[0], columns: [
    { id: 'Ticker' as const }, ...Array.from({ length: 20 }, (_, i) => ({
      id: `custom:Formula:${i}` as const, label: 'Value ' + i, formula: 'PRICE',
    })),
  ] };
  let updatePrice: (price: number) => void, showHistory: () => void;
  function WideTable() {
    const [price, setPrice] = useState(123);
    const [historical, setHistory] = useState(false);
    updatePrice = setPrice;
    showHistory = () => setHistory(true);
    return <WatchlistTable data={{ ...DEFAULT_MARKET, watchMetrics: { AAPL: { PRICE: price } } }}
      list={list} symbols={['AAPL']} pinned={new Set()} historical={historical} selected="AAPL"
      selectSymbol={() => {}} update={async () => true} apply={async () => true}
      rowDragEnabled={false} emptyMessage="" showCompare={false} onCompare={() => {}} />;
  }
  await render(<WideTable />);
  const values = () => [...viewport().querySelectorAll('tbody td[data-column]')].map(cell => cell.textContent);
  assert.deepEqual(values(), Array(20).fill('123,00'));
  await act(async () => updatePrice(456));
  assert.deepEqual(values(), Array(20).fill('456,00'));
  await act(async () => showHistory());
  assert.deepEqual(values(), Array(20).fill('—'));
});

it('keeps the column chooser open until its own columns are saved', async t => {
  t.mock.method(console, 'error', () => {});
  let answer = async () => false;
  const list = { ...DEFAULT_MARKET.lists[0], columns: [{ id: 'custom:Formula:1' as const, label: 'Value', formula: 'PRICE' }] };
  await render(<WatchlistTable list={list} data={DEFAULT_MARKET as MarketData} symbols={['AAPL']} pinned={new Set()}
    historical={false} selected="AAPL" selectSymbol={() => {}} update={() => answer()} apply={async () => true}
    rowDragEnabled={false} emptyMessage="" showCompare={false} onCompare={() => {}} />);
  const menu = () => document.querySelector('[role="menu"][aria-label="Add column"]');
  const add = () => click([...menu()!.querySelectorAll('button')].find(button => button.textContent === 'Ticker')!);
  await click(byLabel('Add column'));
  await add();
  assert.ok(menu(), 'refused');
  answer = async () => { throw new Error('Storage unavailable'); };
  await add();
  assert.ok(menu(), 'failed');
  let finish!: (saved: boolean) => void;
  answer = () => new Promise<boolean>(resolve => { finish = resolve; });
  await add();
  await click(byLabel('Add column'));
  await click(byLabel('Add column'));
  await act(async () => finish(true));
  assert.ok(menu(), 'a newer chooser stays');
  answer = async () => true;
  await add();
  assert.equal(menu(), null);
});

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

  it('goes on from a ticker far from the mounted rows of a long list, and scrolls to it', async () => {
    await render(<Table symbols={longList} start="T1500" />);
    assert.equal(ticker('T1501'), undefined, 'the row starts outside the document');
    assert.equal(await press(viewport(), 'ArrowDown'), true);
    assert.deepEqual(chosen, ['T1501']);
    assert.ok(viewport().scrollTop >= 1501 * 28, 'scrolled to the row: ' + viewport().scrollTop);
    await press(viewport(), 'ArrowUp');
    assert.deepEqual(chosen, ['T1501', 'T1500']);
  });

  it('gives the focus to a row of a long list that was not mounted', async () => {
    await render(<Table symbols={longList} start="T1500" />);
    await act(async () => ticker('T0').focus());
    await press(ticker('T0'), 'ArrowDown');
    assert.equal(document.activeElement, ticker('T1501'));
    for (let i = 0; i < 30; i++) await press(document.activeElement!, 'ArrowDown');
    assert.equal(document.activeElement, ticker('T1531'));
    assert.equal(chosen.length, 31);
    assert.ok(document.querySelectorAll('.market-stock-row').length < 80);
  });
});
