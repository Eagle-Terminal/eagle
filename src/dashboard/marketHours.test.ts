import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  MARKET_PLACES, countdown, defaultMarketStatus, flipAt, localClock, marketPlaceOf, marketStatus, validMarketStatus,
} from './marketHours.ts';

const praca = (id: string) => marketPlaceOf(id)!;
/** Quarta-feira, 14:35 em Londres e 09:35 em Nova York. */
const quarta = new Date('2026-12-09T14:35:00Z');

describe('horário das praças', () => {
  it('diz que horas são em cada praça', () => {
    assert.deepEqual(localClock(quarta, 'America/New_York'), { day: 3, minutes: 575, clock: '09:35' });
    assert.equal(localClock(quarta, 'Asia/Tokyo').clock, '23:35');
    assert.equal(localClock(quarta, 'Asia/Tokyo').day, 3, 'ainda é quarta em Tóquio');
    assert.equal(localClock(new Date('2026-12-09T16:10:00Z'), 'Asia/Tokyo').day, 4, 'e depois vira quinta');
  });

  it('Nova York aberta fecha às quatro da tarde', () => {
    const status = marketStatus(praca('nyse'), quarta);
    assert.equal(status.state, 'open');
    assert.equal(status.clock, '09:35');
    assert.equal(Math.round(status.minutes ?? 0), 385, 'cinco minutos de pregão, faltam seis horas e vinte e cinco');
    assert.ok((status.progress ?? 0) > 0 && (status.progress ?? 0) < 0.02, 'mal começou');
  });

  it('antes e depois do pregão a praça fica no horário estendido', () => {
    const cedo = marketStatus(praca('nyse'), new Date('2026-12-09T12:00:00Z'));
    assert.equal(cedo.state, 'pre');
    assert.equal(Math.round(cedo.minutes ?? 0), 150, 'sete da manhã, abre às nove e meia');
    const tarde = marketStatus(praca('nyse'), new Date('2026-12-09T22:00:00Z'));
    assert.equal(tarde.state, 'after');
    assert.equal(Math.round(tarde.minutes ?? 0), 180, 'cinco da tarde, o estendido vai até as oito');
  });

  it('o almoço de Tóquio é intervalo, não fechamento', () => {
    /* Meio-dia em Tóquio, quinta-feira. */
    const status = marketStatus(praca('tse'), new Date('2026-12-10T03:00:00Z'));
    assert.equal(status.state, 'break');
    assert.equal(Math.round(status.minutes ?? 0), 30, 'volta às 12:30');
  });

  it('de madrugada a praça está fechada e conta para a abertura', () => {
    /* Três da manhã em São Paulo, quinta. */
    const status = marketStatus(praca('b3'), new Date('2026-12-10T06:00:00Z'));
    assert.equal(status.state, 'closed');
    assert.equal(status.clock, '03:00');
    assert.equal(Math.round(status.minutes ?? 0), 420, 'abre às dez');
  });

  it('no fim de semana a conta pula para segunda', () => {
    /* Sábado de manhã em Nova York. */
    const status = marketStatus(praca('nyse'), new Date('2026-12-12T15:00:00Z'));
    assert.equal(status.state, 'closed');
    const dias = (status.minutes ?? 0) / 1440;
    assert.ok(dias > 1.8 && dias < 2.1, `faltam ${dias} dias para segunda`);
    assert.equal(status.at?.toISOString(), '2026-12-14T14:30:00.000Z');
  });

  it('o câmbio fecha na sexta à tarde, não à meia-noite', () => {
    const status = marketStatus(praca('fx'), quarta);
    assert.equal(status.state, 'open');
    assert.equal(status.at?.toISOString(), '2026-12-11T22:00:00.000Z', 'sexta, cinco da tarde em Nova York');
    const parado = marketStatus(praca('fx'), new Date('2026-12-12T15:00:00Z'));
    assert.equal(parado.state, 'closed');
    assert.equal(parado.at?.toISOString(), '2026-12-13T22:00:00.000Z', 'volta domingo às cinco');
  });

  it('o futuro só para uma hora por dia', () => {
    const noite = marketStatus(praca('cme'), new Date('2026-12-10T00:00:00Z'));
    assert.equal(noite.state, 'open', 'sete da noite em Nova York e o futuro está rodando');
    const parada = marketStatus(praca('cme'), new Date('2026-12-09T22:30:00Z'));
    assert.equal(parada.state, 'break');
    assert.equal(Math.round(parada.minutes ?? 0), 30, 'volta às seis da tarde');
  });

  it('cripto não fecha', () => {
    const status = marketStatus(praca('crypto'), quarta);
    assert.equal(status.state, 'open');
    assert.equal(status.minutes, undefined, 'não há virada para contar');
  });

  it('a virada atravessa a mudança de hora sem perder sessenta minutos', () => {
    /* Sexta antes do horário de verão americano começar no domingo. */
    const sexta = new Date('2027-03-12T21:00:00Z');
    const abre = flipAt(sexta, 'America/New_York', 3, 9 * 60 + 30);
    assert.equal(localClock(abre, 'America/New_York').clock, '09:30');
    assert.equal(abre.toISOString(), '2027-03-15T13:30:00.000Z', 'segunda já no horário de verão');
  });

  it('escreve a espera do jeito que se fala', () => {
    assert.equal(countdown(385), '6h 25m');
    assert.equal(countdown(42), '42m');
    assert.equal(countdown(2 * 1440 + 14 * 60), '2d 14h');
    assert.equal(countdown(0.4), 'under a minute');
    assert.equal(countdown(0), 'any moment');
  });

  it('recusa escolha estragada', () => {
    assert.ok(validMarketStatus(defaultMarketStatus));
    assert.ok(validMarketStatus({ places: [] }), 'nenhuma praça é uma escolha');
    assert.ok(!validMarketStatus({ places: ['nyse', 'nyse'] }), 'repetida não');
    assert.ok(!validMarketStatus({ places: ['marte'] }));
    assert.equal(MARKET_PLACES.length, new Set(MARKET_PLACES.map(place => place.id)).size);
  });
});
