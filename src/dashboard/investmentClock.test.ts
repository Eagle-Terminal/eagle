import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { CLOCK_PHASES, clockPhaseOf, investmentClock } from './investmentClock.ts';
import type { ClockMonth, ClockPhase } from './investmentClock.ts';
import { previewClockSeries } from './investmentClockPreview.ts';

const DEMO = previewClockSeries(96, 24_300);

/** Os quatro cantos do mostrador, do jeito que o relatório os põe. */
describe('relógio de investimento', () => {
  it('cruza nível do crescimento com direção da inflação', () => {
    assert.equal(clockPhaseOf(false, false), 'reflation');
    assert.equal(clockPhaseOf(true, false), 'goldilocks');
    assert.equal(clockPhaseOf(true, true), 'overheat');
    assert.equal(clockPhaseOf(false, true), 'stagflation');
  });

  it('gira no sentido horário, sem pular quadrante', () => {
    const phases = investmentClock(DEMO).map(item => item.phase);
    const turns = phases.filter((phase, index) => index === 0 || phase !== phases[index - 1]);
    assert.ok(turns.length >= 4, 'a série de demonstração dá a volta ao menos uma vez');
    for (let index = 1; index < turns.length; index++) {
      const from = CLOCK_PHASES.indexOf(turns[index - 1]);
      assert.equal(turns[index], CLOCK_PHASES[(from + 1) % 4], `pulou de ${turns[index - 1]} para ${turns[index]}`);
    }
  });

  it('segura a fase enquanto a leitura nova não repete', () => {
    // Crescimento firme acima da tendência e um único mês de inflação acelerando.
    const series: ClockMonth[] = Array.from({ length: 10 }, (_, index) => ({
      month: `2026-${String(index + 1).padStart(2, '0')}`,
      gap: 1, inflation: index === 7 ? 3 : 2,
    }));
    const readings = investmentClock(series);
    const last = readings[readings.length - 1];
    assert.equal(readings[7].raw, 'overheat', 'o mês cru acusa a aceleração');
    assert.equal(readings[7].phase, 'goldilocks', 'mas a fase não muda com um mês só');
    assert.equal(last.phase, 'goldilocks');
  });

  it('troca de fase quando a leitura nova se confirma', () => {
    const series: ClockMonth[] = Array.from({ length: 12 }, (_, index) => ({
      month: `2026-${String(index + 1).padStart(2, '0')}`,
      gap: 1, inflation: index < 6 ? 2 : 2 + (index - 5) * 0.4,
    }));
    const phases = investmentClock(series).map(item => item.phase as ClockPhase);
    assert.equal(phases[0], 'goldilocks');
    assert.equal(phases[phases.length - 1], 'overheat');
  });
});
