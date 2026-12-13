const test = require('node:test');
const assert = require('node:assert');
const { late, eventsOn, spNow } = require('./logic');

const meds = [{ id: 'm1', name: 'Remédio A', dose: '1 comp', times: ['08:00', '20:00'] }, { id: 'm2', name: 'Suspenso', times: ['08:00'], active: false }];

test('avisa dose sem registro depois de 60 minutos', () => {
  const r = late({ meds, events: [], doseIds: new Set(), now: { date: '2027-01-04', min: 9 * 60 + 1 } });
  assert.deepStrictEqual(r.map((x) => x.id), ['late_2027-01-04_m1_0800']);
});
test('não avisa antes de 60 minutos nem se a dose foi registrada', () => {
  assert.strictEqual(late({ meds, events: [], doseIds: new Set(), now: { date: '2027-01-04', min: 8 * 60 + 59 } }).length, 0);
  assert.strictEqual(late({ meds, events: [], doseIds: new Set(['2027-01-04_m1_0800']), now: { date: '2027-01-04', min: 12 * 60 } }).length, 0);
});
test('atividade semanal não marcada gera aviso', () => {
  const events = [{ id: 'e1', title: 'Pilates', type: 'atividade', date: '2026-12-14', time: '19:00', repeat: 'semanal' }];
  assert.strictEqual(eventsOn(events, '2027-01-04').length, 1); // segunda-feira
  assert.strictEqual(eventsOn(events, '2027-01-05').length, 0);
  const r = late({ meds: [], events, doseIds: new Set(), now: { date: '2027-01-04', min: 20 * 60 + 5 } });
  assert.strictEqual(r[0].id, 'ev_e1_2027-01-04');
  events[0]['d_2027-01-04'] = { by: 'x' };
  assert.strictEqual(late({ meds: [], events, doseIds: new Set(), now: { date: '2027-01-04', min: 21 * 60 } }).length, 0);
});
test('hora de São Paulo', () => {
  assert.deepStrictEqual(spNow(new Date('2027-01-04T12:30:00Z')), { date: '2027-01-04', min: 9 * 60 + 30, hm: '09:30' });
});
