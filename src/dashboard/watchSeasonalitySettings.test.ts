import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { validWatchSeasonality, watchSeasonalityTracks } from './watchSeasonalitySettings.ts';

describe('sazonalidade da watchlist', () => {
  it('aceita o que a barra de cima oferece', () => {
    assert.ok(validWatchSeasonality({}));
    assert.ok(validWatchSeasonality({ model: 'intra-month', month: 0, style: 'lines', direction: 'Columns', size: 'Large', count: 8 }));
    assert.ok(validWatchSeasonality({ direction: 'Rows', count: 4 }));
  });

  it('recusa estado fora do formato', () => {
    assert.ok(!validWatchSeasonality({ model: 'monthly-3y' as 'weekday' }));
    assert.ok(!validWatchSeasonality({ style: 'dots' as 'lines' }));
    assert.ok(!validWatchSeasonality({ size: 'Huge' as 'Large' }));
    assert.ok(!validWatchSeasonality({ month: 13 }));
    assert.ok(!validWatchSeasonality({ count: 9 }), 'no máximo oito colunas');
    assert.ok(!validWatchSeasonality({ direction: 'Rows', count: 5 }), 'deitado, no máximo quatro linhas');
  });

  it('o teto de faixas muda com a direção', () => {
    assert.equal(watchSeasonalityTracks('Columns'), 8);
    assert.equal(watchSeasonalityTracks('Rows'), 4);
  });
});
