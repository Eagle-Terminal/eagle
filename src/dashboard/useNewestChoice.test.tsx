import { cleanup, render } from '../../test/render.mjs';
import assert from 'node:assert/strict';
import { afterEach, it } from 'node:test';
import { useNewestChoice } from './useNewestChoice.ts';

let choose: ReturnType<typeof useNewestChoice>;
function Page() { choose = useNewestChoice(); return null; }
const wait = (ms: number) => new Promise(done => setTimeout(done, ms));
afterEach(cleanup);

it('makes the first choice at once and, of those asked while it is saved and shown, only the newest', async () => {
  await render(<Page />);
  const made: string[] = [], saved: (() => void)[] = [];
  const pick = (symbol: string, key = 'gold') => choose(key, () => { made.push(symbol); return new Promise<void>(done => saved.push(done)); });
  for (const symbol of ['A', 'B', 'C', 'D']) pick(symbol);
  assert.deepEqual(made, ['A']);
  pick('X', 'blue');
  assert.deepEqual(made, ['A', 'X'], 'another group does not wait');
  saved[0]();
  await wait(150);
  assert.deepEqual(made, ['A', 'X', 'D']);
  saved[2]();
  await wait(150);
  pick('E');
  assert.deepEqual(made, ['A', 'X', 'D', 'E'], 'at rest the next choice is immediate again');
});

it('goes on after a choice that could not be saved', async () => {
  await render(<Page />);
  const made: string[] = [];
  choose('gold', () => { made.push('A'); return Promise.reject(new Error('full')); });
  choose('gold', async () => { made.push('B'); });
  await wait(150);
  assert.deepEqual(made, ['A', 'B']);
});
