import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  averageSeries, defaultGrotection, grotectionBreadth, grotectionReading, grotectionStateOf, rsiSeries,
  testLabel, testSeries, validGrotection,
} from './grotection.ts';
import type { GrotectionPrices, GrotectionTest } from './grotection.ts';
import { GROTECTION_INDEXES, previewGrotectionPrices, previewMembers } from './grotectionPreview.ts';

const dias = (closes: number[], first = 1) => Object.fromEntries(
  closes.map((close, index) => [`2026-01-${String(first + index).padStart(2, '0')}`, close]));

describe('grotection', () => {
  it('põe a fatia no estado pelos limiares', () => {
    assert.equal(grotectionStateOf(0), 'protect');
    assert.equal(grotectionStateOf(40), 'protect');
    assert.equal(grotectionStateOf(40.1), 'neutral');
    assert.equal(grotectionStateOf(59.9), 'neutral');
    assert.equal(grotectionStateOf(60), 'grow');
    assert.equal(grotectionStateOf(100), 'grow');
  });

  it('a média simples só começa quando fecha a janela', () => {
    const line = averageSeries([1, 2, 3, 4, 5], { period: 3, type: 'sma' });
    assert.deepEqual(line, [undefined, undefined, 2, 3, 4]);
  });

  it('a ponderada pesa mais o que é recente', () => {
    const line = averageSeries([1, 2, 3], { period: 3, type: 'wma' });
    assert.equal(line[2], (1 * 1 + 2 * 2 + 3 * 3) / 6);
  });

  it('a exponencial nasce da simples e depois persegue o preço', () => {
    const line = averageSeries([10, 10, 10, 20], { period: 3, type: 'ema' });
    assert.equal(line[2], 10, 'a primeira é a média das três');
    assert.equal(line[3], 20 * 0.5 + 10 * 0.5, 'a seguinte já corre atrás');
    assert.ok((line[3] ?? 0) > 10 && (line[3] ?? 0) < 20);
  });

  it('conta quantos papéis fecharam acima da própria média', () => {
    const prices: GrotectionPrices = {
      SOBE: dias([10, 11, 12, 13, 14]),
      CAI: dias([14, 13, 12, 11, 10]),
    };
    const breadth = grotectionBreadth(['SOBE', 'CAI'], prices, { kind: 'average', period: 3, type: 'sma' });
    assert.equal(breadth.length, 3, 'os dois primeiros dias não têm média');
    for (const day of breadth) {
      assert.equal(day.count, 2);
      assert.equal(day.above, 1, `${day.date} devia ter só o que sobe acima da média`);
      assert.equal(day.share, 50);
    }
  });

  it('não conta papel sem barras que bastem para a média', () => {
    const prices: GrotectionPrices = { LONGO: dias([1, 2, 3, 4, 5]), CURTO: dias([9, 9]) };
    const breadth = grotectionBreadth(['LONGO', 'CURTO'], prices, { kind: 'average', period: 4, type: 'sma' });
    assert.deepEqual(breadth.map(day => day.count), [1, 1]);
  });

  it('diz quando o estado virou e de onde veio', () => {
    const breadth = [20, 30, 50, 55, 52].map((share, index) =>
      ({ date: `2026-02-0${index + 1}`, above: share, count: 100, share }));
    const reading = grotectionReading(breadth);
    assert.equal(reading?.state, 'neutral');
    assert.deepEqual(reading?.since, { date: '2026-02-03', from: 'protect' });
  });

  it('sem virada no histórico, não inventa data', () => {
    const breadth = [70, 80, 90].map((share, index) =>
      ({ date: `2026-02-0${index + 1}`, above: share, count: 100, share }));
    assert.equal(grotectionReading(breadth)?.since, undefined);
    assert.equal(grotectionReading([]), undefined);
  });

  it('o índice de demonstração dá leitura nas três médias', () => {
    const index = GROTECTION_INDEXES[0];
    const symbols = previewMembers(index.id, index.members);
    assert.equal(new Set(symbols).size, symbols.length, 'nenhum papel repetido');
    const prices = previewGrotectionPrices(symbols);
    for (const row of defaultGrotection.rows) {
      const reading = grotectionReading(grotectionBreadth(symbols, prices, row.test));
      assert.ok(reading, `${testLabel(row.test)} ficou sem leitura`);
      assert.equal(reading.count, symbols.length);
      assert.ok(reading.share >= 0 && reading.share <= 100);
    }
  });

  it('cada indicador responde a sua pergunta', () => {
    const subindo = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    const acima = testSeries(subindo, { kind: 'average', period: 3, type: 'sma' });
    assert.deepEqual(acima.slice(0, 3), [undefined, undefined, true]);
    const faixa = testSeries(subindo, { kind: 'range', period: 5 });
    assert.deepEqual(faixa.slice(0, 5), [undefined, undefined, undefined, undefined, true],
      'quem fecha no topo da faixa está na metade de cima');
    const variacao = testSeries([10, 10, 10, 9], { kind: 'change', period: 2, level: 0 });
    assert.deepEqual(variacao, [undefined, undefined, false, false]);
    const forca = testSeries(subindo, { kind: 'rsi', period: 3, level: 50 });
    assert.equal(forca[9], true, 'só subiu, o RSI tem de estar acima de 50');
  });

  it('o RSI de uma série que só sobe é 100, e o nome da linha conta a conta', () => {
    const rsi = rsiSeries([1, 2, 3, 4, 5, 6], 3);
    assert.deepEqual(rsi.slice(0, 3), [undefined, undefined, undefined]);
    assert.equal(rsi[3], 100);
    assert.equal(testLabel({ kind: 'average', period: 21, type: 'ema' }), '21 EMA');
    assert.equal(testLabel({ kind: 'rsi', period: 14, level: 50 }), 'RSI 14 > 50');
    assert.equal(testLabel({ kind: 'change', period: 60, level: 0 }), '60d change > 0%');
    assert.equal(testLabel({ kind: 'range', period: 250 }), '250d range');
  });

  it('recusa configuração estragada', () => {
    assert.ok(validGrotection(defaultGrotection));
    const linha = (test: GrotectionTest) => ({ ...defaultGrotection, rows: [{ id: 'a', test }] });
    assert.ok(validGrotection(linha({ kind: 'rsi', period: 14, level: 50 })));
    assert.ok(!validGrotection(linha({ kind: 'average', period: 0, type: 'ema' })));
    assert.ok(!validGrotection(linha({ kind: 'average', period: 50, type: 'kama' } as unknown as GrotectionTest)));
    assert.ok(!validGrotection(linha({ kind: 'rsi', period: 14, level: 140 })));
    assert.ok(!validGrotection(linha({ kind: 'macd', period: 12 } as unknown as GrotectionTest)));
    assert.ok(!validGrotection({ ...defaultGrotection, rows: [] }), 'uma tabela sem linha nenhuma');
    assert.ok(!validGrotection({ ...defaultGrotection, rows: [defaultGrotection.rows[0], defaultGrotection.rows[0]] }),
      'duas linhas com o mesmo id');
    assert.ok(!validGrotection({ ...defaultGrotection, leaders: 'yes' }));
    assert.ok(!validGrotection({ ...defaultGrotection, source: { kind: 'theme', id: 'x' } }));
    assert.ok(!validGrotection({ ...defaultGrotection, source: { kind: 'index', id: '' } }));
  });
});
