import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { easter, hasCalendar, holidayOn, holidayYear, lastWeekday, nthWeekday, partialCalendar } from './marketHolidays.ts';
import { marketPlaceOf, marketStatus } from './marketHours.ts';

const praca = (id: string) => marketPlaceOf(id)!;
const nome = (place: string, date: string) => holidayOn(place, date)?.name;

describe('feriado de bolsa', () => {
  it('a Páscoa sai pelo cálculo, não pela lista', () => {
    assert.equal(easter(2024), '2024-03-31');
    assert.equal(easter(2026), '2026-04-05');
    assert.equal(easter(2027), '2027-03-28');
    assert.equal(easter(2030), '2030-04-21');
  });

  it('conta a enésima segunda e a última do mês', () => {
    assert.equal(nthWeekday(2026, 1, 1, 3), '2026-01-19', 'terceira segunda de janeiro');
    assert.equal(nthWeekday(2026, 11, 4, 4), '2026-11-26', 'quarta quinta de novembro');
    assert.equal(lastWeekday(2026, 5, 1), '2026-05-25', 'última segunda de maio');
    assert.equal(lastWeekday(2026, 8, 1), '2026-08-31');
  });

  it('Nova York fecha nos dez de sempre', () => {
    assert.equal(nome('nyse', '2026-01-01'), "New Year's Day");
    assert.equal(nome('nyse', '2026-01-19'), 'Martin Luther King Jr. Day');
    assert.equal(nome('nyse', '2026-04-03'), 'Good Friday');
    assert.equal(nome('nyse', '2026-05-25'), 'Memorial Day');
    assert.equal(nome('nyse', '2026-11-26'), 'Thanksgiving');
    assert.equal(nome('nyse', '2026-12-25'), 'Christmas Day');
    assert.equal(nome('nyse', '2026-03-17'), undefined, 'dia comum é dia comum');
  });

  it('feriado no fim de semana anda para o dia útil vizinho', () => {
    /* Quatro de julho de 2026 cai no sábado: a bolsa fecha na sexta. */
    assert.equal(nome('nyse', '2026-07-03'), 'Independence Day');
    assert.equal(holidayOn('nyse', '2026-07-03')?.close, undefined, 'e é dia fechado, não meio expediente');
    /* Já em 2027 ele cai no domingo e a folga vai para a segunda. */
    assert.equal(nome('nyse', '2027-07-05'), 'Independence Day');
    /* Ano-Novo de 2028 cai no sábado, e é o único feriado que a NYSE não antecipa:
       a sexta anterior é pregão normal. */
    assert.equal(holidayOn('nyse', '2027-12-31'), undefined);
    assert.equal([...holidayYear('nyse', 2028).values()].some(day => day.name === "New Year's Day"), false);
  });

  it('meio expediente fecha à uma da tarde', () => {
    assert.equal(holidayOn('nyse', '2026-11-27')?.close, 13 * 60, 'a sexta depois do Thanksgiving');
    assert.equal(holidayOn('nyse', '2026-12-24')?.close, 13 * 60, 'véspera de Natal numa quinta');
    assert.equal(holidayOn('nyse', '2026-07-02'), undefined, 'sem véspera quando o feriado já foi antecipado');
    assert.equal(holidayOn('cme', '2026-12-24')?.close, 13 * 60 + 15, 'o futuro fica quinze minutos a mais');
  });

  it('a B3 fecha no carnaval e não antecipa fim de semana', () => {
    assert.equal(nome('b3', '2026-02-16'), 'Carnaval');
    assert.equal(nome('b3', '2026-02-17'), 'Carnaval');
    assert.equal(nome('b3', '2026-04-03'), 'Sexta-feira Santa');
    assert.equal(nome('b3', '2026-06-04'), 'Corpus Christi');
    assert.equal(nome('b3', '2026-11-20'), 'Consciência Negra');
    assert.equal(nome('b3', '2026-12-31'), 'Véspera de Ano-Novo');
    /* Sete de setembro de 2026 é segunda; em 2025 foi domingo e não vira folga. */
    assert.equal(nome('b3', '2026-09-07'), 'Independência');
    assert.equal(nome('b3', '2025-09-08'), undefined);
  });

  it('Londres empurra o Natal de sábado para os dois dias úteis seguintes', () => {
    assert.equal(nome('lse', '2027-12-27'), 'Christmas Day');
    assert.equal(nome('lse', '2027-12-28'), 'Boxing Day');
    assert.equal(holidayOn('lse', '2026-12-24')?.close, 12 * 60 + 30, 'véspera fecha meio-dia e meia');
    assert.equal(nome('lse', '2026-04-06'), 'Easter Monday');
  });

  it('Toronto tira a segunda antes de 25 de maio, mesmo quando o 25 é segunda', () => {
    assert.equal(nome('tsx', '2026-05-18'), 'Victoria Day');
    assert.equal(nome('tsx', '2026-05-25'), undefined);
    assert.equal(nome('tsx', '2027-05-24'), 'Victoria Day');
  });

  it('Tóquio fecha o começo do ano e empurra feriado de domingo', () => {
    assert.equal(nome('tse', '2026-01-01'), "New Year's Day");
    assert.equal(nome('tse', '2026-01-02'), 'Exchange holiday');
    assert.equal(nome('tse', '2026-05-03'), 'Constitution Day');
    assert.equal(nome('tse', '2026-05-06'), 'Constitution Day observed', 'o dia 3 caiu num domingo');
    assert.ok(nome('tse', '2026-03-20')?.includes('Equinox'));
  });

  it('praça de calendário lunar fica marcada como parcial', () => {
    assert.ok(partialCalendar('hkex') && partialCalendar('sse') && partialCalendar('nse'));
    assert.ok(!partialCalendar('nyse') && !partialCalendar('b3'));
    assert.ok(hasCalendar('tse') && !hasCalendar('crypto'), 'cripto não tem feriado nenhum');
    assert.equal(nome('sse', '2026-10-01'), 'National Day', 'o que é data fixa está lá');
  });

  it('o ano fica guardado para não recalcular a cada segundo', () => {
    assert.equal(holidayYear('nyse', 2026), holidayYear('nyse', 2026));
    assert.ok(holidayYear('nyse', 2026).size >= 12);
  });
});

describe('a praça no dia de feriado', () => {
  it('no Natal a praça não abre e a conta pula para o próximo pregão', () => {
    /* Sexta de Natal de 2026, dez da manhã em Nova York. */
    const status = marketStatus(praca('nyse'), new Date('2026-12-25T15:00:00Z'));
    assert.equal(status.state, 'closed');
    assert.equal(status.holiday?.name, 'Christmas Day');
    assert.equal(status.holiday?.half, false);
    assert.equal(status.at?.toISOString(), '2026-12-28T14:30:00.000Z', 'volta na segunda');
  });

  it('em meio expediente a praça abre e vai embora na hora certa', () => {
    const meio = marketStatus(praca('nyse'), new Date('2026-12-24T17:00:00Z'));
    assert.equal(meio.state, 'open', 'meio-dia da véspera e ainda está rodando');
    assert.equal(Math.round(meio.minutes ?? 0), 60, 'fecha à uma');
    assert.equal(meio.holiday?.half, true);
    const depois = marketStatus(praca('nyse'), new Date('2026-12-24T19:30:00Z'));
    assert.equal(depois.state, 'after', 'duas e meia é estendido, que também encurta');
    assert.equal(depois.at?.toISOString(), '2026-12-24T22:00:00.000Z');
  });

  it('a véspera não conta como pregão para quem espera abrir', () => {
    /* Quinta-feira santa à noite: o próximo pregão é na segunda, não na sexta. */
    const status = marketStatus(praca('b3'), new Date('2026-04-02T23:00:00Z'));
    assert.equal(status.state, 'closed');
    assert.equal(status.at?.toISOString(), '2026-04-06T13:00:00.000Z', 'segunda às dez da manhã em São Paulo');
  });

  it('o futuro também respeita o feriado inteiro', () => {
    const status = marketStatus(praca('cme'), new Date('2026-12-25T15:00:00Z'));
    assert.equal(status.state, 'closed');
    assert.equal(status.holiday?.name, 'Christmas Day');
  });
});
