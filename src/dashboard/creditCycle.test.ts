import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { CREDIT_PHASES, creditCycle, creditPhaseOf } from './creditCycle.ts';
import type { CreditMonth, CreditPhase } from './creditCycle.ts';
import { previewCreditSeries } from './creditCyclePreview.ts';

const DEMO = previewCreditSeries(300, 24_300);

/** Um mês de spread, para montar série à mão. */
const month = (index: number, spread: number): CreditMonth =>
  ({ month: `2026-${String(index + 1).padStart(2, '0')}`, spread });

describe('ciclo de crédito', () => {
  it('cruza nível do spread com direção do spread', () => {
    assert.equal(creditPhaseOf(false, false), 'expansion');
    assert.equal(creditPhaseOf(false, true), 'downturn');
    assert.equal(creditPhaseOf(true, true), 'repair');
    assert.equal(creditPhaseOf(true, false), 'recovery');
  });

  it('gira no sentido horário, sem pular quadrante', () => {
    const phases = creditCycle(DEMO).map(item => item.phase);
    const turns = phases.filter((phase, index) => index === 0 || phase !== phases[index - 1]);
    assert.ok(turns.length >= 4, 'a série de demonstração dá a volta ao menos uma vez');
    for (let index = 1; index < turns.length; index++) {
      const from = CREDIT_PHASES.indexOf(turns[index - 1]);
      assert.equal(turns[index], CREDIT_PHASES[(from + 1) % 4], `pulou de ${turns[index - 1]} para ${turns[index]}`);
    }
  });

  it('segura a fase enquanto o susto não repete', () => {
    // Spread que fecha de 8 até 3 e dá um único mês de abertura lá embaixo.
    const series = [8, 8, 8, 8, 7, 6, 5, 4, 3, 3, 3, 3.4, 3, 3].map((spread, index) => month(index, spread));
    const readings = creditCycle(series);
    assert.equal(readings[11].raw, 'downturn', 'o mês cru acusa a abertura');
    assert.equal(readings[11].phase, 'expansion', 'mas a fase não muda com um mês só');
    assert.equal(readings[readings.length - 1].phase, 'expansion');
  });

  it('troca de fase quando a abertura se confirma', () => {
    // Fecha de 8 até 2,5 e volta a abrir com força, dois meses seguidos.
    const series = [8, 8, 8, 8, 7, 6, 5, 4, 3, 2.5, 3, 3.5, 4].map((spread, index) => month(index, spread));
    const phases = creditCycle(series).map(item => item.phase as CreditPhase);
    assert.equal(phases[0], 'recovery');
    assert.equal(phases[phases.length - 1], 'downturn');
  });
});
