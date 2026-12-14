// Regras de negócio puras (sem Firebase), testáveis com `npm test`.
const pad = (n) => String(n).padStart(2, '0');
const tMin = (t) => { const [h, m] = String(t).split(':').map(Number); return h * 60 + (m || 0); };
const dow = (ymd) => { const [y, m, d] = ymd.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); };

const ALT = {
  sos: 'Pedido de ajuda', dose_atrasada: 'Remédio não confirmado', duvida: 'Dúvida sobre remédio',
  recusa: 'Recusou o remédio', conferir: 'Tomou o remédio sem ninguém junto', ajuda_remedio: 'Não encontrou o remédio',
  atividade: 'Atividade não realizada', conversa: 'Aviso da Companheira', mensagem: 'Recado da Vilma',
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
function late({ meds, events, doseIds, now, graceMin = 60 }) {
  const out = [];
  for (const s of slots(meds, now.date)) {
    if (!doseIds.has(s.key) && now.min > tMin(s.t) + graceMin) {
      out.push({ id: 'late_' + s.key, type: 'dose_atrasada', text: `${s.m.name}${s.m.dose ? ' (' + s.m.dose + ')' : ''} das ${s.t} ainda não foi confirmado.` });
    }
  }
  for (const e of eventsOn(events, now.date)) {
    if (e.time && ['atividade', 'terapia', 'consulta', 'exame'].includes(e.type) && !e['d_' + now.date] && now.min > tMin(e.time) + graceMin) {
      out.push({ id: 'ev_' + e.id + '_' + now.date, type: 'atividade', text: `${e.title} das ${e.time} não foi marcado como feito.` });
    }
  }
  return out;
}
const alertText = (a) => a.text || (a.type === 'sos' || !a.type ? `${a.by || 'Vilma'} pediu ajuda. Em emergência ligue SAMU 192.` : '');

module.exports = { pad, tMin, spNow, slots, eventsOn, late, alertText, ALT };
