// Vilma 360 – serviços no servidor (Firebase Cloud Functions, 2ª geração)
// - vigia: a cada 5 min, avisa se remédio ou atividade não foi confirmado
// - avisar: quando nasce um aviso, manda push e Telegram para os filhos
// - resumoDiario: resumo do dia às 21h no Telegram
// - telegram: webhook do bot (vincular conta e marcar aviso como resolvido)
// - companheira: conversa e quiz da Companheira, via Claude API
// - saude: recebe medições do app Android (Health Connect)
const { onSchedule } = require('firebase-functions/v2/scheduler');
const { onDocumentCreated } = require('firebase-functions/v2/firestore');
const { onCall, onRequest, HttpsError } = require('firebase-functions/v2/https');
const { defineSecret, defineString } = require('firebase-functions/params');
const logger = require('firebase-functions/logger');
const { initializeApp } = require('firebase-admin/app');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const { getMessaging } = require('firebase-admin/messaging');
const crypto = require('node:crypto');
const { late, eventsOn, slots, spNow, alertText, ALT } = require('./logic');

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
  const [meds, events] = await Promise.all([list('meds'), list('events')]);
  const doses = (await db.collection('doses').where('date', '==', now.date).get()).docs.map((d) => d.id);
  const todo = late({ meds, events, doseIds: new Set(doses), now });
  for (const a of todo) {
    try {
      await db.doc('alerts/' + a.id).create(stamp({ type: a.type, text: a.text, status: 'aberto', date: now.date }));
      logger.info('aviso criado', a.id);
    } catch (e) {
      if (e.code !== 6) logger.error(e); // 6 = ALREADY_EXISTS: já avisado
    }
  }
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
      webpush: { fcmOptions: { link }, notification: { requireInteraction: ['sos', 'duvida', 'ajuda_remedio'].includes(a.type || 'sos') } },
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
  const client = new Anthropic({ apiKey: ANTHROPIC_API_KEY.value() });
  try {
    const r = await client.beta.messages.create({
      model: CLAUDE_MODEL.value(),
      max_tokens: 4000,
      output_config: { effort: 'low' },
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      messages,
    });
    if (r.stop_reason === 'refusal') throw new HttpsError('failed-precondition', 'refused');
    const text = r.content.filter((b) => b.type === 'text').map((b) => b.text).join('').trim();
    if (!text) throw new HttpsError('internal', 'empty');
    return { text, truncated: r.stop_reason === 'max_tokens' };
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
