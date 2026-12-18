const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const C = require('./comp');

test('lê as ações do Mimo e limpa o texto', () => {
  const r = C.parseActs('Mando sim, Vilma.\n[RECADO: Aluizio | Venha no domingo]\n[LEMBRAR: gosto | Gosta de samba]\n[AVISAR: disse que está triste]\n[CONVITE: jogos]');
  assert.strictEqual(r.clean, 'Mando sim, Vilma.');
  assert.deepStrictEqual(r.acts.map((a) => a.t), ['recado', 'lembrar', 'avisar', 'convite']);
  assert.deepStrictEqual(r.acts[0], { t: 'recado', to: 'Aluizio', text: 'Venha no domingo', state: 'pendente' });
  assert.strictEqual(r.acts[1].cat, 'gosto');
});
test('puxa conversa só na janela do horário e se estiver ativa', () => {
  const cfg = { manha: '08:30', tarde: '15:30', noite: '19:00' };
  assert.strictEqual(C.dueSlot(cfg, { min: 8 * 60 + 29 }), null);
  assert.strictEqual(C.dueSlot(cfg, { min: 8 * 60 + 30 }), 'manha');
  assert.strictEqual(C.dueSlot(cfg, { min: 9 * 60 }), null);
  assert.strictEqual(C.dueSlot(cfg, { min: 15 * 60 + 40 }), 'tarde');
  assert.strictEqual(C.dueSlot({ ...cfg, ativa: false }, { min: 8 * 60 + 35 }), null);
});
test('contexto traz data, metas e fatos não descartados', () => {
  const now = { date: '2027-01-04', min: 8 * 60 + 30, hm: '08:30' };
  const ctx = C.buildCtx({ cfg: { evitar: 'perdas recentes' }, week: [{ id: '1', m: 'Caminhada leve' }], events: [], meds: [], doses: [], recados: [], people: [{ name: 'Aluizio', role: 'filho' }], mem: [],
    perfil: [{ cat: 'gosto', text: 'Gosta de samba' }, { cat: 'gosto', text: 'Odeia samba', status: 'descartado' }], conv: [], daily: [{ id: '2027-01-04', agua: 2, cog: true }], ativ: [] }, now);
  assert.match(ctx, /segunda-feira, 4 de janeiro de 2027/);
  assert.match(ctx, /manhã: Caminhada leve/);
  assert.match(ctx, /Gosta de samba/);
  assert.doesNotMatch(ctx, /Odeia samba/);
  assert.match(ctx, /estimulação 1 de 5/);
  assert.match(ctx, /perdas recentes/);
});
test('texto do Mimo no servidor é o mesmo do app', () => {
  const src = fs.readFileSync(__dirname + '/../web/index.html', 'utf8');
  const a = src.indexOf('const COMP=`'), b = src.indexOf('function compCtx()');
  const web = new Function(src.slice(a, b) + ';return {COMP,COMP_TASK}')();
  assert.deepStrictEqual(require('./persona'), web, 'rode npm run persona');
});
test('contexto mostra quem está na casa e esconde memórias pendentes', () => {
  const now = { date: '2027-01-04', min: 10 * 60, hm: '10:00' };
  const ctx = C.buildCtx({ cfg: {}, week: [], events: [], meds: [], doses: [], recados: [], people: [{ id: 'p3', name: 'Maria', role: 'cuidadora', sobre: 'adora forró' }], mem: [{ id: 'x', title: 'Pendente', status: 'pendente' }, { id: 'y', title: 'Ok' }],
    perfil: [], conv: [], daily: [], ativ: [], apoio: [{ date: '2027-01-04', inicio: '07:00', fim: '19:00', pids: ['p3'] }] }, now);
  assert.match(ctx, /QUEM ESTÁ NA CASA AGORA: Maria \(até 19:00\)/);
  assert.match(ctx, /adora forró/);
  assert.doesNotMatch(ctx, /Pendente/);
});
test('conversa encerrada não entra no contexto', () => {
  const now = { date: '2027-01-04', min: 600, hm: '10:00' };
  const ctx = C.buildCtx({ cfg: {}, week: [], events: [], meds: [], doses: [], recados: [], people: [], mem: [], perfil: [], daily: [], ativ: [],
    conv: [{ who: 'v', text: 'antiga', at: '2027-01-04T10:00:00Z', date: '2027-01-04' }, { who: 's', kind: 'fim', at: '2027-01-04T11:00:00Z', date: '2027-01-04' }, { who: 'v', text: 'nova', at: '2027-01-04T12:00:00Z', date: '2027-01-04' }] }, now);
  assert.doesNotMatch(ctx, /antiga/);
  assert.match(ctx, /nova/);
});
