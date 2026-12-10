import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  MAX_NEWS, NEWS_GROUPS, defaultNews, newsAge, newsDays, newsFor, newsGroupName, validNews, validNewsItems,
} from './news.ts';
import type { NewsItem } from './news.ts';
import { NEWS_UNIVERSE, previewNews } from './newsPreview.ts';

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

  it('as manchetes de demonstração saem das duas pilhas e dos papéis em cena', () => {
    const items = previewNews(['NRTX', 'ORBX'], agora);
    assert.ok(validNewsItems(items), 'o feed de demonstração passa pela validação do de verdade');
    assert.ok(items.length <= MAX_NEWS);
    const macro = newsFor(items, 'macro');
    const empresas = newsFor(items, 'companies', { symbols: ['NRTX', 'ORBX'] });
    assert.ok(macro.length >= 20, 'o mural vem cheio');
    assert.ok(empresas.length >= 4, 'cada papel da watchlist rende manchete');
    assert.ok(empresas.every(item => item.title.includes('NRTX') || item.title.includes('ORBX')));
    assert.ok(items.every(item => Date.parse(item.at) < agora.getTime()), 'nada do futuro');
    assert.deepEqual(previewNews(['NRTX', 'ORBX'], agora), items, 'as mesmas manchetes a cada desenho');
    assert.ok(previewNews([], agora).some(item => item.feed === 'companies'
      && item.symbols.some(symbol => NEWS_UNIVERSE.includes(symbol))), 'sem watchlist, o universo padrão');
  });

  it('o mural de macro não fala de empresa, e se filtra por prateleira', () => {
    const mural = newsFor(previewNews(['NRTX', 'ORBX'], agora), 'macro');
    const semPapel = mural.filter(item => item.group !== 'markets');
    assert.ok(semPapel.length > 15, 'quase todo o mural é só macro');
    assert.ok(semPapel.every(item => !item.symbols.length), 'dado e banco central não carregam ticker');
    assert.ok(mural.every(item => NEWS_GROUPS.some(group => group.id === item.group)), 'toda manchete tem prateleira');
    assert.ok(mural.every(item => item.region && item.impact), 'e tem de onde veio e o tamanho do baque');
    const bancos = newsFor(previewNews([], agora), 'macro', { group: 'central-banks' });
    assert.ok(bancos.length >= 3);
    assert.ok(bancos.every(item => item.group === 'central-banks'));
    assert.equal(newsGroupName('central-banks'), 'Central banks');
  });

  it('fundo e índice não ganham manchete de empresa', () => {
    const empresas = previewNews(['SPY', 'QQQ', 'AAPL'], agora).filter(item => item.feed === 'companies');
    assert.deepEqual([...new Set(empresas.flatMap(item => item.symbols))], ['AAPL']);
    const macro = previewNews(['SPY', 'QQQ', 'AAPL'], agora).filter(item => item.feed === 'macro');
    assert.ok(macro.some(item => item.symbols.includes('SPY')), 'no macro o fundo continua valendo');
  });

  it('recusa ajuste estragado', () => {
    assert.ok(validNews(defaultNews));
    assert.ok(validNews({ feed: 'companies', scope: 'list-7', group: 'rates' }));
    assert.ok(!validNews({ feed: 'cripto', scope: 'all', group: 'all' }));
    assert.ok(!validNews({ feed: 'macro', scope: '', group: 'all' }));
    assert.ok(!validNews({ feed: 'macro', scope: 'all' }), 'sem a prateleira do mural não vale');
    assert.ok(!validNewsItems([manchete({ at: 'ontem' })]));
    assert.ok(!validNewsItems([manchete({}), manchete({})]), 'duas manchetes com o mesmo id');
  });
});
