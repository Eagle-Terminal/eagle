import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  MAX_NEWS, NEWS_GROUPS, defaultNews, newsAge, newsDays, newsFor, newsGroupName, validNews, validNewsItems,
} from './news.ts';
import type { NewsItem } from './news.ts';

const agora = new Date('2026-12-09T19:30:00Z');
const manchete = (patch: Partial<NewsItem>): NewsItem => ({
  id: 'a', at: '2026-12-09T18:00:00Z', title: 'Manchete', source: 'Wire', feed: 'macro', symbols: [], ...patch,
});

describe('news', () => {
  it('separa macro de empresas', () => {
    const items = [
      manchete({ id: 'm', feed: 'macro' }),
      manchete({ id: 'c', feed: 'companies', symbols: ['AAPL'] }),
    ];
    assert.deepEqual(newsFor(items, 'macro').map(item => item.id), ['m']);
    assert.deepEqual(newsFor(items, 'companies').map(item => item.id), ['c']);
  });

  it('a watchlist deixa só o que toca os papéis dela, nas duas pilhas', () => {
    const items = [
      manchete({ id: 'juros', symbols: ['TLT', 'SPY'] }),
      manchete({ id: 'petroleo', symbols: ['XOM'] }),
      manchete({ id: 'empresa', feed: 'companies', symbols: ['xom'] }),
    ];
    assert.deepEqual(newsFor(items, 'macro', { symbols: ['SPY'] }).map(item => item.id), ['juros']);
    assert.deepEqual(newsFor(items, 'macro', { symbols: ['XOM'] }).map(item => item.id), ['petroleo']);
    assert.deepEqual(newsFor(items, 'companies', { symbols: ['XOM'] }).map(item => item.id), ['empresa'],
      'o papel da notícia pode vir em minúscula');
    assert.deepEqual(newsFor(items, 'macro', { symbols: ['NVDA'] }), [], 'watchlist sem notícia fica vazia');
  });

  it('a mais nova em cima', () => {
    const items = [
      manchete({ id: 'velha', at: '2026-12-08T14:00:00Z' }),
      manchete({ id: 'nova', at: '2026-12-09T14:00:00Z' }),
    ];
    assert.deepEqual(newsFor(items, 'macro').map(item => item.id), ['nova', 'velha']);
  });

  it('diz há quanto tempo saiu', () => {
    assert.equal(newsAge('2026-12-09T19:29:40Z', agora), 'now');
    assert.equal(newsAge('2026-12-09T19:18:00Z', agora), '12m');
    assert.equal(newsAge('2026-12-09T16:30:00Z', agora), '3h');
    assert.equal(newsAge('2026-12-07T19:30:00Z', agora), '2d');
  });

  it('quebra a lista por pregão, sem bagunçar a ordem', () => {
    const items = newsFor([
      manchete({ id: 'a', at: '2026-12-09T15:00:00Z' }),
      manchete({ id: 'b', at: '2026-12-09T14:00:00Z' }),
      manchete({ id: 'c', at: '2026-12-08T14:00:00Z' }),
    ], 'macro');
    const days = newsDays(items);
    assert.deepEqual(days.map(day => day.date), ['2026-12-09', '2026-12-08']);
    assert.deepEqual(days[0].items.map(item => item.id), ['a', 'b']);
  });

  it('a noite de Nova York ainda é o pregão do dia', () => {
    const days = newsDays([manchete({ at: '2026-12-10T01:30:00Z' })]);
    assert.deepEqual(days.map(day => day.date), ['2026-12-09'], '20:30 em Nova York');
  });

  it('recusa ajuste estragado', () => {
    assert.ok(validNews(defaultNews));
    assert.ok(validNews({ feed: 'companies', scope: 'list-7' }));
    assert.ok(!validNews({ feed: 'cripto', scope: 'all' }));
    assert.ok(!validNews({ feed: 'macro', scope: '' }));
    assert.ok(!validNewsItems([manchete({ at: 'ontem' })]));
    assert.ok(!validNewsItems([manchete({}), manchete({})]), 'duas manchetes com o mesmo id');
  });
});
