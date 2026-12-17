// Regras de negócio puras (sem Firebase), testáveis com `npm test`.
const pad = (n) => String(n).padStart(2, '0');
const tMin = (t) => { const [h, m] = String(t).split(':').map(Number); return h * 60 + (m || 0); };
const dow = (ymd) => { const [y, m, d] = ymd.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); };

const ALT = {
  sos: 'Pedido de ajuda', dose_atrasada: 'Remédio não confirmado', duvida: 'Dúvida sobre remédio',
  recusa: 'Recusou o remédio', conferir: 'Tomou o remédio sem ninguém junto', ajuda_remedio: 'Não encontrou o remédio',
  atividade: 'Atividade não realizada', conversa: 'Aviso da Companheira', mensagem: 'Recado da Vilma', compra: 'Hora de comprar', sensor: 'Medição fora do limite',
};

// Data e hora atuais em São Paulo
function spNow(date = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(date).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, min: (+p.hour) * 60 + (+p.minute), hm: `${p.hour}:${p.minute}` };
}

// Doses previstas no dia (mesma regra do app)
function slots(meds, date) {
  return meds.filter((m) => m.active !== false && (!m.from || m.from <= date) && (!m.until || m.until >= date))
    .flatMap((m) => (m.times || []).map((t) => ({ m, t, key: date + '_' + m.id + '_' + String(t).replace(':', '') })))
    .sort((a, b) => tMin(a.t) - tMin(b.t));
}
function eventsOn(events, date) {
  const wd = dow(date);
  return events.filter((e) => e.date === date || (e.repeat === 'semanal' && e.date <= date && dow(e.date) === wd))
    .sort((a, b) => (a.time || '').localeCompare(b.time || ''));
}

// Avisos que devem existir agora: dose sem registro 60 min após o horário,
// atividade com horário não marcada como feita 60 min depois.
function late({ meds, events, doseIds, now, graceMin = 60, evGrace = graceMin }) {
  const out = [];
  for (const s of slots(meds, now.date)) {
    if (!doseIds.has(s.key) && now.min > tMin(s.t) + graceMin) {
      out.push({ id: 'late_' + s.key, type: 'dose_atrasada', text: `${s.m.name}${s.m.dose ? ' (' + s.m.dose + ')' : ''} das ${s.t} ainda não foi confirmado.` });
    }
  }
  for (const e of eventsOn(events, now.date)) {
    if (e.time && ['atividade', 'terapia', 'consulta', 'exame'].includes(e.type) && !e['d_' + now.date] && now.min > tMin(e.time) + evGrace) {
      out.push({ id: 'ev_' + e.id + '_' + now.date, type: 'atividade', text: `${e.title} das ${e.time} não foi marcado como feito.` });
    }
  }
  return out;
}
const alertText = (a) => a.text || (a.type === 'sos' || !a.type ? `${a.by || 'Vilma'} pediu ajuda. Em emergência ligue SAMU 192.` : '');


// ---------- estoque, sensores e lembretes (mesma regra do app) ----------
// Horário de Brasília sem horário de verão (desde 2019): UTC-3.
const at = (ymd, hm) => Date.parse(`${ymd}T${hm}:00-03:00`);
const addDays = (ymd, n) => { const [y, m, d] = ymd.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };
const slug = (s) => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 40);
function medStock(m, nowMs = Date.now()) {
  if (m.qty === '' || m.qty == null || !m.stockAt) return null;
  const per = +m.perDose || 1, times = m.times || [], s0 = Date.parse(m.stockAt);
  let n = 0;
  for (let d = spNow(new Date(s0)).date, end = spNow(new Date(nowMs)).date, i = 0; d <= end && i < 2000; d = addDays(d, 1), i++) {
    if (m.active === false || (m.from && m.from > d) || (m.until && m.until < d)) continue;
    for (const t of times) { const x = at(d, t); if (x > s0 && x <= nowMs) n++; }
  }
  const rem = Math.max(0, +m.qty - n * per), daily = m.active === false ? 0 : per * times.length, days = daily ? Math.floor(rem / daily) : Infinity;
  const ends = !!(m.until && daily && m.until < addDays(spNow(new Date(nowMs)).date, days));
  return { rem: Math.round(rem * 10) / 10, days, daily, ends, buy: !ends && daily > 0 && days <= (+m.alertDays || 7) };
}
function insDaily(id, dieta) {
  return dieta.filter((r) => r.active !== false).reduce((a, r) => { const k = r.dias ? r.dias.split(',').length / 7 : 1; return a + (r.itens || []).filter((i) => i.ins === id).reduce((b, i) => b + (+i.qtd || 0), 0) * k; }, 0);
}
function insStock(i, dieta, nowMs = Date.now()) {
  if (i.qtd === '' || i.qtd == null || !i.updAt) return null;
  const daily = insDaily(i.id, dieta), el = Math.max(0, (nowMs - Date.parse(i.updAt)) / 864e5);
  const rem = Math.max(0, +i.qtd - daily * el), days = daily ? Math.floor(rem / daily) : Infinity;
  return { rem: Math.round(rem * 10) / 10, days, daily, buy: daily > 0 && days <= (+i.alertDays || 3) };
}
const num = (n) => String(n).replace('.', ',');
function buyAlerts({ meds, insumos, dieta, nowMs = Date.now() }) {
  const out = [];
  for (const m of meds) { const s = medStock(m, nowMs); if (s?.buy) out.push({ id: `compra_med_${m.id}_${slug(m.stockAt)}`, type: 'compra', text: `Comprar ${m.name}: restam cerca de ${num(s.rem)} ${m.unit || 'unidades'}, para ${s.days} dia(s).` }); }
  for (const i of insumos) { const s = insStock(i, dieta, nowMs); if (s?.buy) out.push({ id: `compra_ins_${i.id}_${slug(i.refill || i.updAt)}`, type: 'compra', text: `Comprar ${i.nome}: restam cerca de ${num(s.rem)} ${i.un || ''}, para ${s.days} dia(s).` }); }
  return out;
}
const VNAME = { peso: ['Peso', 'kg'], gord: ['Gordura corporal', '%'], musc: ['Massa muscular', 'kg'], pa: ['Pressão arterial', 'mmHg'], fc: ['Frequência cardíaca', 'bpm'], passos: ['Passos', 'passos'], sono: ['Sono', 'h'], spo2: ['Oxigenação', '%'], temp: ['Temperatura', '°C'], glic: ['Glicemia', 'mg/dL'] };
function vitalOut(v, limites) {
  const L = limites?.v?.[v.type]; if (!L) return '';
  const n = +v.value, o = [], [nm, u] = VNAME[v.type] || [v.type, ''];
  const has = (x) => x !== '' && x != null;
  if (has(L.min) && n < +L.min) o.push(`${nm} ${num(n)} ${u}, abaixo do limite (${L.min})`);
  if (has(L.max) && n > +L.max) o.push(`${nm} ${num(n)} ${u}, acima do limite (${L.max})`);
  if (v.type === 'pa' && v.value2 != null) { const d = +v.value2; if (has(L.min2) && d < +L.min2) o.push(`Pressão diastólica ${d}, abaixo do limite (${L.min2})`); if (has(L.max2) && d > +L.max2) o.push(`Pressão diastólica ${d}, acima do limite (${L.max2})`); }
  return o.join('; ');
}
const hmOf = (m) => pad(Math.floor((((m % 1440) + 1440) % 1440) / 60)) + ':' + pad(((m % 60) + 60) % 60);
function evMarks(e) {
  if (!e.time) return [];
  const t = tMin(e.time), d = +e.desloc || 0, p = +e.prep || 0, o = [];
  if (p) o.push({ k: 'prep', min: t - d - p, text: `Daqui a ${p + d} minutos é hora de sair para ${e.title}${e.local ? ', em ' + e.local : ''}. Vamos começar a se arrumar?` });
  if (d) o.push({ k: 'sair', min: t - d, text: `Está na hora de sair para ${e.title}${e.local ? ', em ' + e.local : ''}. Começa às ${e.time}.${e.who ? ' Quem acompanha: ' + e.who + '.' : ''}` });
  return o;
}
// Lembretes de agenda cujo horário chegou há menos de `janela` minutos.
function dueReminders(events, now, janela = 5) {
  return eventsOn(events, now.date).flatMap((e) => evMarks(e).filter((k) => now.min >= k.min && now.min < k.min + janela).map((k) => ({ id: `lem_${e.id}_${now.date}_${k.k}`, text: k.text })));
}

module.exports = { pad, tMin, spNow, slots, eventsOn, late, alertText, ALT, medStock, insStock, buyAlerts, vitalOut, evMarks, dueReminders, hmOf, addDays };
