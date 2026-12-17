// Vilma 360 – camada de plataforma (Firebase).
// Oferece ao app as mesmas interfaces do protótipo: claude.use('db' | 'user' | 'assets' | 'sample' | 'tts' | 'dictation').
import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js';
import { getAuth, GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult, onAuthStateChanged, signOut } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js';
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager, doc, collection, query, where, orderBy, limit, getDoc, getDocs, setDoc, updateDoc, deleteDoc, addDoc, onSnapshot, arrayUnion } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js';
import { getStorage, ref as sref, uploadBytes, getDownloadURL } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-storage.js';
import { getFunctions, httpsCallable } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-functions.js';
import { getMessaging, getToken, onMessage, isSupported } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-messaging.js';

const CFG = window.VILMA360_CONFIG;
const app = initializeApp(CFG.firebase);
const auth = getAuth(app);
const fs = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });
const storage = getStorage(app);
const fns = getFunctions(app, CFG.region || 'southamerica-east1');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------- db: mesma interface do protótipo ----------
const code = (e) => (e && e.code === 'permission-denied' ? 'invalid_argument' : e && e.code === 'resource-exhausted' ? 'resource_exhausted' : 'unavailable');
const wrapErr = (p) => p.catch((e) => { throw { code: code(e), message: e.message }; });
const wSnap = (s) => ({ id: s.id, exists: s.exists(), data: () => s.data(), metadata: s.metadata });
const wQS = (qs) => ({ docs: qs.docs.map(wSnap), size: qs.size, empty: qs.empty, metadata: qs.metadata, docChanges: () => qs.docChanges() });
function mkDoc(path) {
  const r = doc(fs, path);
  return {
    id: r.id, path,
    get: async () => wSnap(await wrapErr(getDoc(r))),
    set: (d) => wrapErr(setDoc(r, d)),
    update: (d) => wrapErr(updateDoc(r, d)),
    delete: () => wrapErr(deleteDoc(r)),
    onSnapshot: (n, e) => onSnapshot(r, (s) => n(wSnap(s)), (err) => e && e({ code: code(err), message: err.message })),
    collection: (p) => mkQuery(path + '/' + p),
  };
}
function mkQuery(path, cons = []) {
  const q = () => (cons.length ? query(collection(fs, path), ...cons) : collection(fs, path));
  return {
    path,
    where: (f, o, v) => mkQuery(path, [...cons, where(f, o, v)]),
    orderBy: (f, d) => mkQuery(path, [...cons, orderBy(f, d || 'asc')]),
    limit: (n) => mkQuery(path, [...cons, limit(n)]),
    get: async () => wQS(await wrapErr(getDocs(q()))),
    onSnapshot: (n, e) => onSnapshot(q(), (qs) => n(wQS(qs)), (err) => e && e({ code: code(err), message: err.message })),
    doc: (id) => mkDoc(path + '/' + (id || doc(collection(fs, path)).id)),
    add: async (d) => mkDoc((await wrapErr(addDoc(collection(fs, path), d))).path),
  };
}
const DB = { doc: mkDoc, collection: (p) => mkQuery(p) };

// ---------- voz: síntese do navegador ----------
const TTS = 'speechSynthesis' in window ? (() => {
  let h = [];
  // Voz do Mimo: prefere uma voz masculina em português, se o aparelho tiver.
  const MALE = /male|mascul|antonio|antônio|daniel|ricardo|felipe|f[aá]bio|thiago|henrique|paulo/i;
  const voice = () => { const pt = speechSynthesis.getVoices().filter((v) => /^pt/i.test(v.lang)); return pt.find((v) => MALE.test(v.name) && !/female|feminin/i.test(v.name)) || pt.find((v) => /pt[-_]BR/i.test(v.lang)) || pt[0]; };
  return {
    speak: (text, o = {}) => new Promise((ok, no) => {
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(String(text)); u.lang = 'pt-BR'; u.rate = o.rate || 0.9; const v = voice(); if (v) u.voice = v;
      u.onend = () => { h.forEach((f) => f({ state: 'idle', reason: 'completed' })); ok({ playedMs: 0 }); };
      u.onerror = (e) => no({ code: 'stopped', message: e.error });
      h.forEach((f) => f({ state: 'speaking' })); speechSynthesis.speak(u);
    }),
    stop: async () => speechSynthesis.cancel(),
    onState: (f) => { h.push(f); return () => { h = h.filter((x) => x !== f); }; },
    active: () => speechSynthesis.speaking,
  };
})() : null;

// ---------- ditado: reconhecimento de fala do Chrome ----------
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
const DICT = SR ? (() => {
  let rec = null, on = false; const H = { p: [], f: [], s: [] };
  const emit = (k, v) => H[k].forEach((f) => f(v));
  return {
    start: () => new Promise((ok, no) => {
      if (on) return ok();
      rec = new SR(); rec.lang = 'pt-BR'; rec.interimResults = true; rec.continuous = true;
      rec.onstart = () => { on = true; emit('s', { state: 'listening' }); ok(); };
      rec.onresult = (e) => { let part = ''; for (let i = e.resultIndex; i < e.results.length; i++) { const t = e.results[i][0].transcript; if (e.results[i].isFinal) emit('f', { text: ' ' + t.trim() }); else part += t; } emit('p', { text: part }); };
      rec.onerror = (e) => { if (!on) no({ code: e.error === 'not-allowed' ? 'not_granted' : 'upstream_error' }); };
      rec.onend = () => { on = false; emit('p', { text: '' }); emit('s', { state: 'idle', reason: 'stopped' }); };
      rec.start();
    }),
    stop: async () => { if (rec && on) rec.stop(); },
    active: () => on,
    onPartial: (f) => { H.p.push(f); return () => {}; },
    onFinal: (f) => { H.f.push(f); return () => {}; },
    onState: (f) => { H.s.push(f); return () => {}; },
  };
})() : null;

// ---------- Companheira: chama a função no servidor ----------
const callComp = httpsCallable(fns, 'companheira', { timeout: 120000 });
const mapFnErr = (e) => ({ code: /resource-exhausted/.test(e.code) ? 'rate_limited' : /permission|unauth/.test(e.code) ? 'not_granted' : /failed-precondition/.test(e.code) ? 'refused' : 'upstream_error', message: e.message });
async function SAMPLE(input, opts = {}) {
  if (opts.signal?.aborted) throw { code: 'cancelled' };
  let r;
  try { r = await callComp({ input }); } catch (e) { throw mapFnErr(e); }
  if (opts.signal?.aborted) throw { code: 'cancelled' };
  const text = r.data.text;
  opts.onText && opts.onText({ text, delta: text });
  return { text, truncated: !!r.data.truncated };
}
SAMPLE.json = async (input, opts) => {
  const { text } = await SAMPLE(input + '\nResponda apenas com JSON válido.', opts);
  const t = text.trim();
  for (const cand of [t, (t.match(/```(?:json)?\s*([\s\S]*?)```/) || [])[1], t.slice(Math.min(...['{', '['].map((c) => (t.indexOf(c) + 1 || 1e9) - 1)), Math.max(t.lastIndexOf('}'), t.lastIndexOf(']')) + 1)]) {
    try { if (cand) return JSON.parse(cand); } catch (e) { /* tenta o próximo */ }
  }
  throw { code: 'invalid_json', text };
};

// ---------- fotos ----------
const ASSETS = {
  upload: async (blob) => {
    const id = `mem/${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const r = sref(storage, id);
    await uploadBytes(r, blob, { contentType: blob.type || 'image/jpeg' });
    return { id, url: await getDownloadURL(r), sizeBytes: blob.size, contentType: blob.type };
  },
};

// ---------- login e acesso ----------
let member = null;
function gate(html) {
  let g = document.getElementById('gate');
  if (!g) { g = document.createElement('div'); g.id = 'gate'; g.style.cssText = 'position:fixed;inset:0;z-index:50;background:var(--teal,#0d5961);color:#fff;display:flex;align-items:center;justify-content:center;padding:24px;text-align:center'; document.body.append(g); }
  g.innerHTML = `<div style="max-width:520px;display:grid;gap:18px;font-size:1.2rem">${html}</div>`;
  return g;
}
const ungate = () => document.getElementById('gate')?.remove();
async function login() {
  const p = new GoogleAuthProvider();
  try { await signInWithPopup(auth, p); } catch (e) { if (/popup/.test(e.code || '')) await signInWithRedirect(auth, p); else throw e; }
}
getRedirectResult(auth).catch(() => {});
async function resolveMember(u) {
  const m = await getDoc(doc(fs, 'members', u.uid));
  if (m.exists()) return m.data();
  const email = (u.email || '').toLowerCase();
  const inv = await getDoc(doc(fs, 'invites', email)).catch(() => null);
  if (inv && inv.exists()) {
    const d = { role: inv.data().role, pid: inv.data().pid || '', name: inv.data().name || u.displayName || '', email, at: new Date().toISOString() };
    await setDoc(doc(fs, 'members', u.uid), d);
    return d;
  }
  return null;
}
const ready = new Promise((resolve) => {
  onAuthStateChanged(auth, async (u) => {
    if (!u) {
      const g = gate(`<h1 style="font-size:2.4rem;margin:0">Vilma 360</h1><p>Entre com a sua conta Google para continuar.</p><button id="gin" style="font-size:1.3rem;padding:.8em 1.4em;border-radius:14px;border:0;background:#ffc94a;color:#13201f;font-weight:700;cursor:pointer">Entrar com Google</button><p id="gerr" style="font-size:1rem"></p>`);
      g.querySelector('#gin').onclick = () => login().catch((e) => { g.querySelector('#gerr').textContent = 'Não foi possível entrar: ' + (e.code || e.message); });
      return;
    }
    member = await resolveMember(u).catch(() => null);
    if (!member) {
      const g = gate(`<h1 style="margin:0">Acesso ainda não liberado</h1><p>A conta <b>${esc(u.email)}</b> ainda não foi convidada. Peça a quem administra o Vilma 360 para liberar este e-mail.</p><button id="gout" style="font-size:1.1rem;padding:.7em 1.2em;border-radius:12px;border:0;cursor:pointer">Entrar com outra conta</button>`);
      g.querySelector('#gout').onclick = () => signOut(auth);
      return;
    }
    ungate();
    // primeira vez neste aparelho: liga o aparelho à pessoa do convite
    try { if (!localStorage.getItem('v360.who') && member.role === 'vilma') localStorage.setItem('v360.who', JSON.stringify({ pid: member.pid, name: 'Vilma', role: 'vilma', view: 'inicio' })); } catch (e) { /* sem armazenamento */ }
    resolve(u);
  });
});

const USER = {
  id: async () => (await ready).uid,
  isOwner: async () => member?.role === 'admin',
  canEdit: async () => member?.role === 'admin',
  can: async (what) => (what === 'data.write' ? member?.role !== 'leitura' : null),
};
const CAPS = { db: DB, user: USER, assets: ASSETS, sample: SAMPLE, tts: TTS, dictation: DICT };
window.__v360resolve(async (name) => { await ready; return CAPS[name] ?? null; });

// ---------- configurações exclusivas do app próprio ----------
const ROLES = { admin: 'Administrador (filho ou filha)', familia: 'Família (recebe avisos)', cuidadora: 'Profissional de apoio', vilma: 'Vilma (celular, tablet, TV)', leitura: 'Só leitura' };
async function sha256(s) { const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)); return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join(''); }
async function enablePush(out) {
  if (!(await isSupported())) { out.textContent = 'Este navegador não recebe notificações. No iPhone, instale o app na tela inicial primeiro.'; return; }
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') { out.textContent = 'Permissão de notificação negada.'; return; }
  const reg = await navigator.serviceWorker.ready;
  const token = await getToken(getMessaging(app), { vapidKey: CFG.vapidKey, serviceWorkerRegistration: reg });
  await setDoc(doc(fs, 'tokens', auth.currentUser.uid), { tokens: arrayUnion(token), name: member.name || '' }, { merge: true });
  out.textContent = 'Pronto! Este aparelho vai receber os avisos.';
}
async function telegramLink(out) {
  const code = crypto.randomUUID().replace(/-/g, '').slice(0, 20);
  await setDoc(doc(fs, 'tglinks', code), { uid: auth.currentUser.uid, name: member.name || auth.currentUser.displayName || '', exp: new Date(Date.now() + 864e5).toISOString() });
  const url = `https://t.me/${CFG.telegramBot}?start=${code}`;
  out.innerHTML = `Abra este link no celular e toque em "Iniciar": <a href="${esc(url)}" target="_blank" rel="noopener">${esc(url)}</a> (vale por 24 horas)`;
}
window.V360 = {
  role: () => member?.role || '',
  async renderSettings(el) {
    await ready;
    const admin = member.role === 'admin';
    el.innerHTML = `<h2 style="margin-top:24px">Avisos neste aparelho</h2><div class="grid">
      <section class="card"><h3>Notificação no celular</h3><p>Receba aqui os avisos de remédio, atividade e pedidos de ajuda.</p><button class="pri" id="vpush">Ativar notificações</button><p class="small" id="vpusho"></p></section>
      ${CFG.telegramBot ? `<section class="card"><h3>Telegram</h3><p>Receba os avisos e um resumo do dia às 21h no Telegram, com botão "Resolvido".</p><button id="vtg">Conectar ao Telegram</button><p class="small" id="vtgo"></p></section>` : ''}
      <section class="card"><h3>Sua conta</h3><p>${esc(auth.currentUser.email)}<br><span class="small mut">${esc(ROLES[member.role] || member.role)}</span></p><button id="vout">Sair</button></section></div>
      ${admin ? `<h2 style="margin-top:24px">Acessos</h2><section class="card"><p class="small mut">Convide pelo e-mail da conta Google. A pessoa entra no endereço do app com essa conta.</p>
        <form id="vinv" class="row"><input name="email" type="email" placeholder="email@gmail.com" required style="flex:2 1 220px"><input name="name" placeholder="Nome" style="flex:1 1 140px"><select name="role" style="flex:1 1 200px">${Object.entries(ROLES).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('')}</select><button class="pri">Convidar</button></form>
        <div id="vmem" class="list" style="margin-top:10px"></div></section>
        <h2 style="margin-top:24px">Relógio e balança (Health Connect)</h2><section class="card"><p>Gere uma chave e digite no app Android "Vilma 360 Saúde", instalado no celular da Vilma. Ele envia peso, passos, frequência cardíaca, sono e pressão a cada hora.</p>
        <div class="row"><input id="vdevn" placeholder="Nome do aparelho, ex.: Celular da Vilma" style="flex:1 1 240px"><button id="vdev">Gerar chave</button></div><p id="vdevo" style="font-size:1.2rem"></p><div id="vdevs" class="list"></div></section>` : ''}`;
    el.querySelector('#vpush').onclick = () => enablePush(el.querySelector('#vpusho')).catch((e) => { el.querySelector('#vpusho').textContent = 'Erro: ' + e.message; });
    el.querySelector('#vtg') && (el.querySelector('#vtg').onclick = () => telegramLink(el.querySelector('#vtgo')));
    el.querySelector('#vout').onclick = () => signOut(auth).then(() => location.reload());
    if (!admin) return;
    const loadMembers = async () => {
      const [ms, inv, devs] = await Promise.all([getDocs(collection(fs, 'members')), getDocs(collection(fs, 'invites')), getDocs(collection(fs, 'devices'))]);
      el.querySelector('#vmem').innerHTML = [...ms.docs.map((d) => `<div><b>${esc(d.data().name || d.data().email)}</b> <span class="small mut">${esc(d.data().email)} · ${esc(ROLES[d.data().role] || d.data().role)}</span></div>`),
        ...inv.docs.filter((i) => !ms.docs.some((m) => m.data().email === i.id)).map((i) => `<div><b>${esc(i.data().name || i.id)}</b> <span class="small mut">${esc(i.id)} · convite pendente · ${esc(ROLES[i.data().role] || '')}</span></div>`)].join('');
      el.querySelector('#vdevs').innerHTML = devs.docs.map((d) => `<div>${esc(d.data().name)} <span class="small mut">${d.data().lastSync ? 'última sincronização ' + esc(new Date(d.data().lastSync).toLocaleString('pt-BR')) : 'ainda não sincronizou'}${d.data().revoked ? ' · revogada' : ''}</span> ${d.data().revoked ? '' : `<button data-rev="${esc(d.id)}" style="min-height:36px">Revogar</button>`}</div>`).join('');
      el.querySelectorAll('[data-rev]').forEach((b) => { b.onclick = async () => { await updateDoc(doc(fs, 'devices', b.dataset.rev), { revoked: true }); loadMembers(); }; });
    };
    el.querySelector('#vinv').onsubmit = async (e) => {
      e.preventDefault(); const f = e.target;
      await setDoc(doc(fs, 'invites', f.email.value.trim().toLowerCase()), { role: f.role.value, name: f.name.value.trim(), by: auth.currentUser.email, at: new Date().toISOString() });
      f.reset(); loadMembers();
    };
    el.querySelector('#vdev').onclick = async () => {
      const key = [...crypto.getRandomValues(new Uint8Array(18))].map((x) => x.toString(36).padStart(2, '0')).join('').slice(0, 24);
      await addDoc(collection(fs, 'devices'), { name: el.querySelector('#vdevn').value.trim() || 'Celular', hash: await sha256(key), createdBy: auth.currentUser.email, at: new Date().toISOString() });
      el.querySelector('#vdevo').innerHTML = `Chave (anote, ela não aparece de novo): <b style="letter-spacing:.05em">${esc(key)}</b><br><span class="small">Endereço do servidor: ${esc(CFG.saudeUrl || '')}</span>`;
      loadMembers();
    };
    loadMembers();
  },
};

// notificação com o app aberto
isSupported().then((ok) => { if (ok) onMessage(getMessaging(app), (p) => { const t = document.getElementById('toast'); if (t) { t.textContent = p.notification?.title + ': ' + p.notification?.body; t.classList.add('show'); setTimeout(() => t.classList.remove('show'), 6000); } }); }).catch(() => {});
