// Mimo no servidor: monta o contexto e lê as ações. Funções puras, testáveis.
const { tMin, slots, eventsOn, evMarks, hmOf } = require('./logic');

const DIAS = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const CAT = { pessoa: 'Pessoas', gosto: 'Gostos e interesses', historia: 'Histórias de vida', rotina: 'Rotina e hábitos', cuidado: 'Cuidados e sinais', outro: 'Outros' };
const PERIODOS = ['manha', 'tarde', 'noite'];
const ROLES = { vilma: 'Vilma', filho: 'Filho ou filha', familia: 'Familiar', cuidadora: 'Profissional de apoio', medico: 'Médico', fisio: 'Fisioterapeuta', nutri: 'Nutricionista', saude: 'Outro profissional de saúde', curso: 'Curso ou professor', esporte: 'Atividade esportiva', fornecedor: 'Fornecedor' };
function apoioOn(apoio, date) { const wd = dow(date); return apoio.filter((a) => a.date === date || (a.repeat === 'semanal' && a.date <= date && dow(a.date) === wd)); }
function presentTxt(apoio, people, now) {
  const y = addDays(now.date, -1), n = now.min, nm = (id) => people.find((p) => p.id === id)?.name || '';
  const here = [...apoioOn(apoio, now.date).filter((a) => { const i = tMin(a.inicio), f = tMin(a.fim); return f > i ? n >= i && n < f : n >= i; }),
    ...apoioOn(apoio, y).filter((a) => tMin(a.fim) <= tMin(a.inicio) && n < tMin(a.fim))];
  return here.map((a) => `${(a.pids || []).map(nm).filter(Boolean).join(' e ')} (até ${a.fim})`).join('; ');
}
const DEFAULT_CFG = { ativa: true, manha: '08:30', tarde: '15:30', noite: '19:00', sobre: '', interesses: '', evitar: '', familiaVe: false };

const parts = (ymd) => ymd.split('-').map(Number);
const dow = (ymd) => { const [y, m, d] = parts(ymd); return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); };
const addDays = (ymd, n) => { const [y, m, d] = parts(ymd); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };
const dLong = (ymd) => { const [y, m, d] = parts(ymd); return `${d} de ${MESES[m - 1]} de ${y}`; };
const dShort = (ymd) => { const [, m, d] = parts(ymd); return `${DIAS[dow(ymd)].slice(0, 3)} ${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}`; };
const per = (min) => (min < 720 ? 'manhã' : min < 1080 ? 'tarde' : 'noite');
const hmSP = (iso) => { try { return new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' }).format(new Date(iso)); } catch (e) { return ''; } };

// Período cujo horário chegou há no máximo `janela` minutos (ex.: manhã às 08:30, até 09:00).
function dueSlot(cfg, now, janela = 30) {
  const c = { ...DEFAULT_CFG, ...cfg };
  if (!c.ativa) return null;
  for (const k of PERIODOS) {
    const t = c[k];
    if (/^\d\d:\d\d$/.test(t || '') && now.min >= tMin(t) && now.min < tMin(t) + janela) return k;
  }
  return null;
}

function weekGoals({ daily, ativ, conv, today }) {
  const d7 = Array.from({ length: 7 }, (_, i) => addDays(today, -i));
  const dm = Object.fromEntries(daily.map((d) => [d.id, d]));
  const cog = Math.max(ativ.filter((a) => d7.includes(a.date) && a.kind !== 'conversa').length, d7.filter((d) => dm[d]?.cog).length);
  return { cog, fis: d7.filter((d) => dm[d]?.fis).length, soc: d7.filter((d) => dm[d]?.soc).length,
    conversas: conv.filter((c) => c.who === 'v' && d7.includes(c.date)).length, agua: dm[today]?.agua || 0, d7, dm };
}

// Mesmo contexto que o app monta (ctxText + compCtx), a partir dos dados do Firestore.
function buildCtx(d, now) {
  const td = now.date, c = { ...DEFAULT_CFG, ...(d.cfg || {}) };
  const w = d.week.find((x) => x.id === String(dow(td))) || {};
  const up = Array.from({ length: 8 }, (_, i) => addDays(td, i)).flatMap((x) => eventsOn(d.events, x).map((e) => `${dShort(x)} ${e.time || ''} ${e.title}${e.local ? ' em ' + e.local : ''}${e.who ? ' (com ' + e.who + ')' : ''}${evMarks(e).map((k) => '; ' + (k.k === 'sair' ? 'sair às ' : 'se arrumar às ') + hmOf(k.min)).join('')}`));
  const dd = Object.fromEntries(d.doses.map((x) => [x.id, x]));
  const rec = d.recados.filter((r) => r.date >= addDays(td, -3)).sort((a, b) => (b.at || '').localeCompare(a.at || '')).slice(0, 4);
  const mem = d.mem.filter((m) => m.status !== 'pendente').slice(0, 80).map((m) => `#${m.id} | ${m.title} | quem: ${m.people || ''} | onde: ${m.place || ''} | quando: ${m.when || ''} | história: ${String(m.text || '').slice(0, 600)} | dica: ${m.hint || ''}${(m.narr || []).length ? ' | Vilma já contou: ' + m.narr.map((x) => x.text).join(' / ').slice(0, 500) : ''}`).join('\n');
  const facts = d.perfil.filter((f) => f.status !== 'descartado').map((f) => `- (${CAT[f.cat] || 'Outros'}) ${f.text}`).join('\n');
  const all = d.conv.slice().sort((a, b) => (a.at || '').localeCompare(b.at || ''));
  const fim = all.map((m) => m.kind).lastIndexOf('fim');
  const conv = all.slice(fim + 1).slice(-30).map((m) => `[${dShort(m.date)} ${hmSP(m.at)}] ${m.who === 'v' ? 'Vilma' : 'Mimo'}: ${m.text}`).join('\n');
  const g = weekGoals({ daily: d.daily, ativ: d.ativ, conv: d.conv, today: td });
  return `AGORA: ${DIAS[dow(td)]}, ${dLong(td)}, ${now.hm} (${per(now.min)}).
PROGRAMAÇÃO DE HOJE: manhã: ${w.m || 'livre'}; tarde: ${w.t || 'livre'}; noite: ${w.n || 'livre'}.
AGENDA (próximos 8 dias): ${up.join('; ') || 'nada marcado'}.
REMÉDIOS DE HOJE: ${slots(d.meds, td).map((s) => `${s.t} ${s.m.name}: ${dd[s.key] ? (dd[s.key].status === 'tomado' ? 'registrado como tomado às ' + hmSP(dd[s.key].at) : 'não quis tomar') : 'ainda não registrado'}`).join('; ') || 'lista não cadastrada'}.
RECADOS DA FAMÍLIA: ${rec.map((r) => `${r.by}: "${r.text}"`).join('; ') || 'nenhum'}.
PESSOAS: ${d.people.filter((p) => p.role !== 'fornecedor').map((p) => `${p.name} (${[ROLES[p.role] || p.role, p.rel].filter(Boolean).join(', ')})${p.sobre ? ': ' + String(p.sobre).slice(0, 300) : ''}`).join('; ')}.
QUEM ESTÁ NA CASA AGORA: ${presentTxt(d.apoio || [], d.people, now) || 'ninguém escalado'}.
MEMÓRIAS DA FAMÍLIA:
${mem || 'nenhuma cadastrada ainda'}
SOBRE A VILMA (escrito pela família): ${c.sobre || 'não preenchido'}
INTERESSES: ${c.interesses || 'não preenchido'}
ASSUNTOS A EVITAR OU TRATAR COM CUIDADO: ${c.evitar || 'nenhum informado'}
O QUE VOCÊ SABE (aprendido nas conversas e revisado pela família):
${facts || 'nada ainda'}
METAS DA SEMANA (últimos 7 dias): atividades de estimulação ${g.cog} de 5; dias com atividade física ${g.fis} de 5; dias com convivência ${g.soc} de 7. Água hoje: ${g.agua} copo(s).
CONVERSA RECENTE:
${conv || '(ainda não conversaram)'}`;
}

function parseActs(text) {
  const acts = []; let m;
  const re = /\[(AVISAR|RECADO|LEMBRAR|CONVITE):([^\]]*)\]/g;
  while ((m = re.exec(text))) {
    const [a, b] = m[2].split('|').map((s) => s.trim());
    if (m[1] === 'AVISAR') acts.push({ t: 'avisar', text: a });
    else if (m[1] === 'RECADO' && b) acts.push({ t: 'recado', to: a, text: b, state: 'pendente' });
    else if (m[1] === 'LEMBRAR') acts.push({ t: 'lembrar', cat: CAT[(a || '').toLowerCase()] ? a.toLowerCase() : 'outro', text: b || a });
    else if (m[1] === 'CONVITE' && ['jogos', 'memorias', 'dia'].includes((a || '').toLowerCase())) acts.push({ t: 'convite', a: a.toLowerCase() });
  }
  return { clean: text.replace(re, '').replace(/\n{2,}/g, '\n').trim(), acts };
}

// Texto para o resumo semanal dos filhos.
function weekPrompt({ daily, ativ, conv, today }) {
  const g = weekGoals({ daily, ativ, conv, today });
  const reg = g.d7.slice().reverse().map((d) => { const x = g.dm[d] || {}; return `${dShort(d)}: humor ${x.humorV || x.humor || '-'}, cognitiva ${x.cog ? 'sim' : 'não'}, física ${x.fis ? 'sim' : 'não'}, convivência ${x.soc ? 'sim' : 'não'}, água ${x.agua || 0}${x.obs ? ', obs: ' + x.obs : ''}`; }).join('\n');
  const atv = ativ.filter((a) => g.d7.includes(a.date)).map((a) => `${dShort(a.date)} ${a.kind}: ${a.title || ''}${a.score != null ? ' (' + a.score + ')' : ''}`).join('\n');
  const cv = conv.filter((m) => m.who !== 's' && g.d7.includes(m.date)).sort((a, b) => (a.at || '').localeCompare(b.at || '')).map((m) => `${m.who === 'v' ? 'Vilma' : 'Mimo'}: ${m.text}`).join('\n').slice(-30000);
  return `Você escreve para os filhos de Vilma (86 anos) o resumo semanal do Mimo do Vilma 360, à luz do Plano de Qualidade de Vida (cognição, corpo, emoções e convivência, saúde, segurança). Português do Brasil, até 8 frases curtas, sem markdown. Diga: como ela esteve (ânimo, interesse), o que ela gostou ou contou de importante, pessoas que mencionou, sinais que merecem atenção (sem diagnóstico), e 2 sugestões práticas para a família na próxima semana. Preserve a privacidade: não copie falas longas. Use só os dados abaixo.

METAS: estimulação ${g.cog} de 5; atividade física ${g.fis} de 5 dias; convivência ${g.soc} de 7 dias.

REGISTROS DO DIA:
${reg}

ATIVIDADES:
${atv || 'nenhuma'}

CONVERSAS:
${cv || 'nenhuma'}`;
}

module.exports = { presentTxt, DEFAULT_CFG, PERIODOS, addDays, dueSlot, buildCtx, parseActs, weekPrompt, weekGoals };
