// Vilma 360 – serviços no servidor (Firebase Cloud Functions, 2ª geração)
// - vigia: a cada 5 min, avisa se remédio ou atividade não foi confirmado
// - avisar: quando nasce um aviso, manda push e Telegram para os filhos
// - resumoDiario: resumo do dia às 21h no Telegram
// - telegram: webhook do bot (vincular conta e marcar aviso como resolvido)
// - companheira: conversa e quiz da Companheira, via Claude API
// - saude: recebe medições do app Android (Health Connect)
// - iniciativa: a Companheira puxa conversa com a Vilma (manhã, tarde, noite) e manda notificação
// - resumoSemanal: domingo 18h, resumo da semana da Companheira para os filhos
const { onSchedule } = require('firebase-functions/v2/scheduler');
const { onDocumentCreated } = require('firebase-functions/v2/firestore');
const { onCall, onRequest, HttpsError } = require('firebase-functions/v2/https');
const { defineSecret, defineString } = require('firebase-functions/params');
const logger = require('firebase-functions/logger');
const { initializeApp } = require('firebase-admin/app');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const { getMessaging } = require('firebase-admin/messaging');
const crypto = require('node:crypto');
const { late, eventsOn, slots, spNow, alertText, ALT, buyAlerts, vitalOut, dueReminders } = require('./logic');
const { COMP, COMP_TASK } = require('./persona');
const C = require('./comp');

initializeApp();
const db = getFirestore();
const REGION = 'southamerica-east1';
const TZ = 'America/Sao_Paulo';
const ANTHROPIC_API_KEY = defineSecret('ANTHROPIC_API_KEY');
const TELEGRAM_TOKEN = defineSecret('TELEGRAM_TOKEN');
const TELEGRAM_WEBHOOK_SECRET = defineSecret('TELEGRAM_WEBHOOK_SECRET');
const APP_URL = defineString('APP_URL', { default: '' });
const CLAUDE_MODEL = defineString('CLAUDE_MODEL', { default: 'claude-opus-5-5' });
const FAMILY = ['admin', 'familia'];

const list = async (col) => (await db.collection(col).get()).docs.map((d) => ({ ...d.data(), id: d.id }));
const stamp = (o) => ({ ...o, by: 'Vilma 360 (servidor)', at: new Date().toISOString() });

// ---------- vigia ----------
exports.vigia = onSchedule({ schedule: 'every 5 minutes', timeZone: TZ, region: REGION }, async () => {
  const now = spNow();
  const [meds, events, dieta, insumos, limSnap] = await Promise.all([list('meds'), list('events'), list('dieta'), list('insumos'), db.doc('cfg/limites').get()]);
  const L = limSnap.data() || {};
  const doses = (await db.collection('doses').where('date', '==', now.date).get()).docs.map((d) => d.id);
  const todo = [...late({ meds, events, doseIds: new Set(doses), now, graceMin: +L.doseTol || 60, evGrace: +L.ativTol || 60 }), ...buyAlerts({ meds, insumos, dieta })];
  for (const a of todo) {
    try {
      await db.doc('alerts/' + a.id).create(stamp({ type: a.type, text: a.text, status: 'aberto', date: now.date }));
      logger.info('aviso criado', a.id);
    } catch (e) {
      if (e.code !== 6) logger.error(e); // 6 = ALREADY_EXISTS: já avisado
    }
  }
  // avisos da agenda: hora de se arrumar e hora de sair
  for (const r of dueReminders(events, now)) {
    try {
      await db.doc('lembretes/' + r.id).create({ text: r.text, date: now.date, at: new Date().toISOString() });
      await pushToRoles(['vilma', 'cuidadora'], 'Vilma 360: agenda', r.text, 'inicio');
    } catch (e) { if (e.code !== 6) logger.error(e); }
  }
});

// ---------- medição fora do limite (inclui as que chegam do Health Connect) ----------
exports.limites = onDocumentCreated({ document: 'vitals/{id}', region: REGION }, async (ev) => {
  const v = ev.data?.data();
  if (!v) return;
  const L = (await db.doc('cfg/limites').get()).data() || {};
  const t = vitalOut(v, L);
  if (!t) return;
  try { await db.doc('alerts/vit_' + ev.params.id).create(stamp({ type: 'sensor', text: `${t} em ${v.date.split('-').reverse().join('/')} ${v.time || ''}.`, status: 'aberto', date: spNow().date })); }
  catch (e) { if (e.code !== 6) logger.error(e); }
});

// ---------- envio de avisos ----------
async function familyTargets() {
  const members = (await db.collection('members').get()).docs.filter((d) => FAMILY.includes(d.data().role));
  const uids = members.map((d) => d.id);
  const tokens = [], chats = [];
  for (const uid of uids) {
    const t = await db.doc('tokens/' + uid).get();
    if (t.exists) tokens.push(...(t.data().tokens || []).map((tk) => ({ uid, tk })));
  }
  const tg = await db.collection('telegram').get();
  tg.forEach((d) => { if (uids.includes(d.data().uid)) chats.push(d.id); });
  return { tokens, chats };
}
async function tgSend(chatId, text, extra = {}) {
  const r = await fetch(`https://api.telegram.org/bot${TELEGRAM_TOKEN.value()}/sendMessage`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, text, ...extra }),
  });
  if (!r.ok) logger.warn('telegram', chatId, r.status, await r.text());
}
exports.avisar = onDocumentCreated({ document: 'alerts/{id}', region: REGION, secrets: [TELEGRAM_TOKEN] }, async (ev) => {
  const a = ev.data?.data();
  if (!a || a.status !== 'aberto') return;
  const title = 'Vilma 360: ' + (ALT[a.type || 'sos'] || 'Aviso');
  const body = alertText(a);
  const { tokens, chats } = await familyTargets();
  const link = (APP_URL.value() || '') + '#painel';
  if (tokens.length) {
    const res = await getMessaging().sendEachForMulticast({
      tokens: tokens.map((t) => t.tk),
      notification: { title, body },
      webpush: { fcmOptions: { link }, notification: { requireInteraction: ['sos', 'duvida', 'ajuda_remedio', 'sensor'].includes(a.type || 'sos') } },
      data: { alertId: ev.params.id },
    });
    // remove tokens inválidos
    res.responses.forEach((r, i) => {
      if (!r.success && /registration-token-not-registered|invalid-registration-token/.test(r.error?.code || '')) {
        db.doc('tokens/' + tokens[i].uid).update({ tokens: FieldValue.arrayRemove(tokens[i].tk) }).catch(() => {});
      }
    });
  }
  for (const c of chats) {
    await tgSend(c, `${title}\n${body}`, { reply_markup: { inline_keyboard: [[{ text: 'Resolvido', callback_data: 'ok:' + ev.params.id }]] } });
  }
});

// ---------- resumo diário ----------
exports.resumoDiario = onSchedule({ schedule: '0 21 * * *', timeZone: TZ, region: REGION, secrets: [TELEGRAM_TOKEN] }, async () => {
  const now = spNow();
  const [meds, events] = await Promise.all([list('meds'), list('events')]);
  const doses = (await db.collection('doses').where('date', '==', now.date).get()).docs.map((d) => ({ ...d.data(), id: d.id }));
  const day = (await db.doc('daily/' + now.date).get()).data() || {};
  const ativ = (await db.collection('ativ').where('date', '==', now.date).get()).docs.map((d) => d.data());
  const sl = slots(meds, now.date);
  const ok = sl.filter((s) => doses.find((d) => d.id === s.key && d.status === 'tomado')).length;
  const humor = ['', 'Mal', 'Não muito bem', 'Mais ou menos', 'Bem', 'Muito bem'][day.humorV || day.humor || 0] || 'não registrado';
  const txt = [`Vilma 360: resumo de hoje (${now.date.split('-').reverse().join('/')})`,
    `Remédios: ${ok} de ${sl.length} doses confirmadas`,
    `Atividades com a Companheira: ${ativ.length}`,
    `Atividade cognitiva: ${day.cog ? 'sim' : 'não'} · física: ${day.fis ? 'sim' : 'não'} · social: ${day.soc ? 'sim' : 'não'}`,
    `Água: ${day.agua || 0} copos · Humor: ${humor}`,
    eventsOn(events, now.date).length ? `Agenda: ${eventsOn(events, now.date).map((e) => `${e.time || ''} ${e.title}${e['d_' + now.date] ? ' (feito)' : ''}`).join('; ')}` : '',
    day.obs ? `Observações: ${day.obs}` : ''].filter(Boolean).join('\n');
  const { chats } = await familyTargets();
  for (const c of chats) await tgSend(c, txt);
});

// ---------- bot do Telegram ----------
exports.telegram = onRequest({ region: REGION, secrets: [TELEGRAM_TOKEN, TELEGRAM_WEBHOOK_SECRET] }, async (req, res) => {
  if (req.get('X-Telegram-Bot-Api-Secret-Token') !== TELEGRAM_WEBHOOK_SECRET.value()) { res.status(403).send('no'); return; }
  const u = req.body || {};
  try {
    if (u.message?.text) {
      const chat = String(u.message.chat.id);
      const m = u.message.text.match(/^\/start\s+(\S+)/);
      if (m) {
        const link = await db.doc('tglinks/' + m[1]).get();
        if (!link.exists || Date.parse(link.data().exp) < Date.now()) { await tgSend(chat, 'Código inválido ou vencido. Gere um novo no Vilma 360.'); }
        else {
          await db.doc('telegram/' + chat).set({ uid: link.data().uid, name: link.data().name || '', at: new Date().toISOString() });
          await link.ref.delete();
          await tgSend(chat, `Pronto, ${link.data().name || ''}! Você vai receber aqui os avisos e o resumo diário da Vilma.`);
        }
      } else if (/^\/parar/.test(u.message.text)) {
        await db.doc('telegram/' + chat).delete();
        await tgSend(chat, 'Você não vai mais receber avisos aqui.');
      } else {
        await tgSend(chat, 'Este bot só envia avisos do Vilma 360. Para parar, envie /parar.');
      }
    } else if (u.callback_query) {
      const cq = u.callback_query, chat = String(cq.message.chat.id);
      const who = await db.doc('telegram/' + chat).get();
      const id = String(cq.data || '').replace(/^ok:/, '');
      if (who.exists && id) {
        const ref = db.doc('alerts/' + id);
        if ((await ref.get()).exists) await ref.update({ status: 'resolvido', okBy: who.data().name || 'Telegram', okAt: new Date().toISOString() });
      }
      await fetch(`https://api.telegram.org/bot${TELEGRAM_TOKEN.value()}/answerCallbackQuery`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ callback_query_id: cq.id, text: who.exists ? 'Marcado como resolvido' : 'Conta não vinculada' }),
      });
    }
  } catch (e) { logger.error(e); }
  res.send('ok');
});

// ---------- Companheira (Claude API) ----------
async function askClaude(messages, maxTokens = 4000) {
  const Anthropic = require('@anthropic-ai/sdk').default;
  const client = new Anthropic({ apiKey: ANTHROPIC_API_KEY.value() });
  const r = await client.beta.messages.create({
    model: CLAUDE_MODEL.value(),
    max_tokens: maxTokens,
    output_config: { effort: 'low' },
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    messages: typeof messages === 'string' ? [{ role: 'user', content: messages }] : messages,
  });
  if (r.stop_reason === 'refusal') return { refused: true, text: '' };
  return { text: r.content.filter((b) => b.type === 'text').map((b) => b.text).join('').trim(), truncated: r.stop_reason === 'max_tokens' };
}
const DAILY_LIMIT = 300;
exports.companheira = onCall({ region: REGION, secrets: [ANTHROPIC_API_KEY], timeoutSeconds: 120 }, async (req) => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
  const mem = await db.doc('members/' + req.auth.uid).get();
  if (!mem.exists) throw new HttpsError('permission-denied', 'Acesso não liberado.');
  const { input } = req.data || {};
  let messages = typeof input === 'string' ? [{ role: 'user', content: input }] : Array.isArray(input) ? input : null;
  if (!messages || !messages.length) throw new HttpsError('invalid-argument', 'Mensagem vazia.');
  // junta turnos seguidos do mesmo papel e limita o tamanho
  messages = messages.filter((t) => t && (t.role === 'user' || t.role === 'assistant') && String(t.content || '').trim())
    .reduce((a, t) => { const c = String(t.content).slice(0, 60000); if (a.length && a[a.length - 1].role === t.role) a[a.length - 1].content += '\n' + c; else a.push({ role: t.role, content: c }); return a; }, []);
  if (!messages.length || messages[0].role !== 'user' || messages[messages.length - 1].role !== 'user') throw new HttpsError('invalid-argument', 'Formato inválido.');
  const day = spNow().date, uref = db.doc(`usage/${req.auth.uid}_${day}`);
  const n = ((await uref.get()).data()?.n || 0);
  if (n >= DAILY_LIMIT) throw new HttpsError('resource-exhausted', 'Limite diário atingido.');
  await uref.set({ n: FieldValue.increment(1), uid: req.auth.uid, date: day }, { merge: true });

  const Anthropic = require('@anthropic-ai/sdk').default;
  try {
    const r = await askClaude(messages);
    if (r.refused) throw new HttpsError('failed-precondition', 'refused');
    if (!r.text) throw new HttpsError('internal', 'empty');
    return { text: r.text, truncated: r.truncated };
  } catch (e) {
    if (e instanceof HttpsError) throw e;
    if (e instanceof Anthropic.RateLimitError) throw new HttpsError('resource-exhausted', 'rate_limited');
    if (e instanceof Anthropic.APIError) { logger.error('claude', e.status, e.message); throw new HttpsError('unavailable', 'upstream_error'); }
    logger.error(e); throw new HttpsError('internal', 'upstream_error');
  }
});

// ---------- medições do Health Connect (app Android) ----------
const TYPES = ['peso', 'gord', 'musc', 'pa', 'fc', 'passos', 'sono', 'spo2', 'temp', 'glic'];
exports.saude = onRequest({ region: REGION }, async (req, res) => {
  if (req.method !== 'POST') { res.status(405).send('POST'); return; }
  const key = (req.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  if (!key) { res.status(401).send('sem chave'); return; }
  const hash = crypto.createHash('sha256').update(key).digest('hex');
  const dev = await db.collection('devices').where('hash', '==', hash).limit(1).get();
  if (dev.empty || dev.docs[0].data().revoked) { res.status(401).send('chave inválida'); return; }
  const recs = Array.isArray(req.body?.records) ? req.body.records.slice(0, 500) : [];
  const batch = db.batch(); let n = 0;
  for (const r of recs) {
    if (!TYPES.includes(r.type) || !/^\d{4}-\d\d-\d\d$/.test(r.date) || !Number.isFinite(+r.value) || !r.id) continue;
    const id = 'hc_' + crypto.createHash('sha1').update(String(r.id) + r.type).digest('hex').slice(0, 24);
    const d = { type: r.type, value: +r.value, date: r.date, time: /^\d\d:\d\d$/.test(r.time) ? r.time : '', src: ['okok', 'relogio'].includes(r.src) ? r.src : 'relogio', origin: String(r.origin || '').slice(0, 80), by: 'Health Connect', at: new Date().toISOString() };
    if (Number.isFinite(+r.value2)) d.value2 = +r.value2;
    batch.set(db.doc('vitals/' + id), d); n++;
  }
  if (n) await batch.commit();
  await dev.docs[0].ref.update({ lastSync: new Date().toISOString(), lastCount: n });
  res.json({ saved: n });
});

// ---------- Companheira proativa ----------
const since = (col, field, date) => db.collection(col).where(field, '>=', date).get().then((q) => q.docs.map((d) => ({ ...d.data(), id: d.id })));
async function compData(now) {
  const d7 = C.addDays(now.date, -7);
  const [cfg, week, events, meds, doses, recados, people, mem, perfil, conv, daily, ativ, apoio] = await Promise.all([
    db.doc('cfg/companheira').get().then((x) => x.data() || {}), list('week'), list('events'), list('meds'),
    since('doses', 'date', now.date), since('recados', 'date', C.addDays(now.date, -3)), list('people'), list('mem'), list('perfil'),
    since('conv', 'date', d7), since('daily', 'date', d7), since('ativ', 'date', d7), list('apoio')]);
  daily.forEach((x) => { x.id = x.id || x.date; });
  return { cfg, week, events, meds, doses, recados, people, mem, perfil, conv, daily, ativ, apoio };
}
async function pushToRoles(roles, title, body, hash) {
  const uids = (await db.collection('members').get()).docs.filter((d) => roles.includes(d.data().role)).map((d) => d.id);
  const tokens = [];
  for (const uid of uids) { const t = await db.doc('tokens/' + uid).get(); if (t.exists) tokens.push(...(t.data().tokens || [])); }
  if (!tokens.length) return 0;
  await getMessaging().sendEachForMulticast({ tokens, notification: { title, body }, webpush: { fcmOptions: { link: (APP_URL.value() || '') + '#' + hash } } });
  return tokens.length;
}
exports.iniciativa = onSchedule({ schedule: 'every 10 minutes', timeZone: TZ, region: REGION, secrets: [ANTHROPIC_API_KEY] }, async () => {
  const now = spNow();
  const cfg = (await db.doc('cfg/companheira').get()).data() || {};
  const k = C.dueSlot(cfg, now);
  if (!k) return;
  const ref = db.doc(`conv/ini_${now.date}_${k}`);
  if ((await ref.get()).exists) return; // o app da Vilma já puxou a conversa
  const data = await compData(now);
  const r = await askClaude(`${COMP}\n\n${C.buildCtx(data, now)}\n\nAGORA: ${COMP_TASK[k]}`, 1500);
  if (r.refused || !r.text) { logger.warn('iniciativa sem texto', k); return; }
  const { clean, acts } = C.parseActs(r.text);
  try {
    await ref.create({ who: 'c', text: clean, date: now.date, kind: 'inicio', per: k, acts: acts.filter((a) => a.t === 'recado' || a.t === 'convite'), by: 'Companheira', at: new Date().toISOString() });
  } catch (e) { if (e.code === 6) return; throw e; }
  for (const a of acts) {
    if (a.t === 'avisar') await db.collection('alerts').add(stamp({ type: 'conversa', text: 'Na conversa com a Companheira: ' + a.text, status: 'aberto', date: now.date }));
    if (a.t === 'lembrar' && a.text) await db.collection('perfil').add(stamp({ cat: a.cat, text: a.text.slice(0, 400), src: 'conversa', status: 'novo' }));
  }
  const n = await pushToRoles(['vilma'], 'Sua Companheira', clean.split(/(?<=[.!?])\s/)[0].slice(0, 140), 'conversa');
  logger.info('iniciativa', k, 'push', n);
});

// ---------- resumo semanal da Companheira ----------
exports.resumoSemanal = onSchedule({ schedule: '0 18 * * 0', timeZone: TZ, region: REGION, secrets: [ANTHROPIC_API_KEY, TELEGRAM_TOKEN] }, async () => {
  const now = spNow();
  const d7 = C.addDays(now.date, -7);
  const [daily, ativ, conv] = await Promise.all([since('daily', 'date', d7), since('ativ', 'date', d7), since('conv', 'date', d7)]);
  daily.forEach((x) => { x.id = x.id || x.date; });
  const r = await askClaude(C.weekPrompt({ daily, ativ, conv, today: now.date }), 2000);
  if (r.refused || !r.text) { logger.warn('resumo semanal sem texto'); return; }
  const id = C.addDays(now.date, -6);
  await db.doc('insights/' + id).set({ text: r.text, by: 'Vilma 360 (servidor)', at: new Date().toISOString() });
  const { chats } = await familyTargets();
  for (const c of chats) await tgSend(c, `Vilma 360: resumo da semana da Companheira\n\n${r.text}`);
});
