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

const L2 = require('./logic');
test('estoque de remédio desconta as doses prescritas e avisa compra', () => {
  const m = { id: 'm1', name: 'A', times: ['08:00', '20:00'], perDose: 1, qty: 20, stockAt: '2027-01-01T12:00:00-03:00', alertDays: 7, unit: 'comprimidos' };
  const s = L2.medStock(m, Date.parse('2027-01-04T12:00:00-03:00'));
  assert.strictEqual(s.rem, 14); // 20h dia 1, 2x dias 2 e 3, 8h dia 4
  assert.strictEqual(s.days, 7);
  assert.strictEqual(s.buy, true);
  assert.strictEqual(L2.medStock({ ...m, until: '2027-01-05' }, Date.parse('2027-01-04T12:00:00-03:00')).buy, false);
  const a = L2.buyAlerts({ meds: [m], insumos: [], dieta: [], nowMs: Date.parse('2027-01-04T12:00:00-03:00') });
  assert.strictEqual(a[0].type, 'compra');
});
test('estoque de ingrediente usa o consumo da dieta', () => {
  const dieta = [{ itens: [{ ins: 'ins_frango', qtd: 120 }] }];
  const s = L2.insStock({ id: 'ins_frango', qtd: 300, updAt: '2027-01-04T12:00:00Z', alertDays: 3 }, dieta, Date.parse('2027-01-05T12:00:00Z'));
  assert.strictEqual(s.rem, 180);
  assert.strictEqual(s.buy, true);
});
test('limites de sensores e lembretes da agenda', () => {
  assert.match(L2.vitalOut({ type: 'fc', value: 130 }, { v: { fc: { max: 100 } } }), /acima do limite \(100\)/);
  assert.strictEqual(L2.vitalOut({ type: 'fc', value: 80 }, { v: { fc: { min: 50, max: 100 } } }), '');
  const ev = [{ id: 'e1', title: 'Pilates', date: '2027-01-04', time: '19:00', prep: 30, desloc: 20 }];
  assert.deepStrictEqual(L2.dueReminders(ev, { date: '2027-01-04', min: 18 * 60 + 10 }).map((r) => r.id), ['lem_e1_2027-01-04_prep']);
  assert.deepStrictEqual(L2.dueReminders(ev, { date: '2027-01-04', min: 18 * 60 + 40 }).map((r) => r.id), ['lem_e1_2027-01-04_sair']);
  assert.strictEqual(L2.dueReminders(ev, { date: '2027-01-04', min: 18 * 60 + 46 }).length, 0);
});
test('tolerância de confirmação configurável', () => {
  const meds = [{ id: 'm1', name: 'A', times: ['08:00'] }];
  assert.strictEqual(L2.late({ meds, events: [], doseIds: new Set(), now: { date: '2027-01-04', min: 8 * 60 + 40 }, graceMin: 30 }).length, 1);
});
