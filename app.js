'use strict';

// Esercizio della palestra → esercizio a corpo libero (dalla scheda Allenamento).
const BODYWEIGHT = {
  'Goblet squat con manubrio': 'Squat bulgaro (per gamba)',
  'Leg press': 'Squat bulgaro (per gamba)',
  'Panca piana con manubri': 'Piegamenti',
  'Lat machine presa larga': 'Rematore con zaino',
  'Rematore con manubrio (per lato)': 'Rematore con zaino',
  'Hip thrust': 'Ponte glutei a una gamba (per lato)',
  'Stacco rumeno con manubri': 'Ponte glutei a una gamba (per lato)',
  'Shoulder press con manubri seduto': 'Pike push-up',
  'Push-down ai cavi': 'Dip su sedia',
  'Curl con manubri': 'Curl con zaino',
  'Alzate laterali con manubri': 'Alzate laterali con bottiglie d\'acqua'
};

// Riscaldamento mostrato in cima a ogni allenamento, uguale a quello della scheda Allenamento.
const WARMUP = {
  common: [
    '5 min di cardio leggero: bici, ellittica o camminata e corsa piano',
    'Mobilit\u00e0, 10 per tipo: rotazioni delle spalle all\'indietro, cerchi con le braccia, rotazioni delle anche, 10 squat a corpo libero, 10 affondi alternati'
  ],
  A: [
    'Spalle (importante dopo il fastidio della prima volta): 10 rotazioni delle braccia tese avanti e indietro e 10 alzate laterali senza peso',
    '1 serie di avvicinamento di goblet squat: 10 ripetizioni con circa met\u00e0 del carico',
    '1 serie di avvicinamento di panca: 10 ripetizioni con manubri leggeri'
  ],
  B: [
    '10 ponti glutei a terra e 10 inclinazioni del busto in avanti a gambe tese (good morning a corpo libero)',
    '1 serie di avvicinamento di leg press: 10 ripetizioni con circa met\u00e0 del carico',
    '1 serie di avvicinamento di stacco rumeno: 10 ripetizioni con manubri leggeri, per sentire la posizione della schiena'
  ]
};

const state = {
  cfg: loadJSON('cfg', { url: '', token: '' }),
  sessions: [],
  index: -1,
  rows: [],
  bodyweight: false
};

const $ = (sel, root = document) => root.querySelector(sel);

// ---------- utilità ----------

function loadJSON(key, fallback) {
  try {
    const v = JSON.parse(localStorage.getItem(key));
    return v == null ? fallback : v;
  } catch (e) {
    return fallback;
  }
}

function saveJSON(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* storage pieno o non disponibile */ }
}

function todayStr() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function nice(n) {
  return n == null || n === '' ? '—' : Number(n).toLocaleString('it-IT', { maximumFractionDigits: 1 });
}

function niceDate(s) {
  if (!s) return '';
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' });
}

function shortDate(s) {
  if (!s) return '';
  const [, m, d] = s.split('-');
  return `${d}/${m}`;
}

function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

function setStatus(text, kind = '') {
  const el = $('#status');
  el.textContent = text;
  el.className = 'status ' + kind;
}

function parseNum(v) {
  if (v === '' || v == null) return null;
  const n = Number(String(v).replace(',', '.'));
  return isNaN(n) ? null : n;
}

// ---------- rete e coda offline ----------

async function call(payload) {
  if (!state.cfg.url || !state.cfg.token) throw new Error('config');
  if (!/^https:\/\/script\.google\.com\/.+\/exec$/.test(state.cfg.url)) throw new Error('url');
  const res = await fetch(state.cfg.url, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(Object.assign({}, payload, { token: state.cfg.token }))
  });
  return res.json();
}

// Le scritture passano da qui: se manca la rete vanno in coda e partono dopo.
async function send(payload) {
  payload.id = payload.id || uid();
  try {
    const r = await call(payload);
    return r;
  } catch (e) {
    if (e.message === 'config' || e.message === 'url') return { ok: false, error: 'Configura lo script in Impostazioni' };
    // Solo un errore di rete (TypeError) va in coda; una risposta strana dello script no.
    if (!(e instanceof TypeError)) return { ok: false, error: 'Risposta non valida dallo script: controlla il deployment' };
    const q = loadJSON('queue', []);
    q.push(payload);
    saveJSON('queue', q);
    updateQueueInfo();
    return { ok: true, queued: true };
  }
}

async function flushQueue() {
  let q = loadJSON('queue', []);
  if (!q.length || !navigator.onLine) return;
  const remaining = [];
  const errors = [];
  for (const item of q) {
    try {
      const r = await call(item);
      if (!r.ok) errors.push(r.error);
    } catch (e) {
      if (e instanceof TypeError) remaining.push(item);
      else errors.push('risposta non valida dallo script');
    }
  }
  saveJSON('queue', remaining);
  updateQueueInfo();
  if (errors.length) setStatus('Errore: ' + errors[0], 'error');
  else if (!remaining.length) setStatus('Dati in coda inviati', 'ok');
}

function updateQueueInfo() {
  const n = loadJSON('queue', []).length;
  $('#queue-info').textContent = n ? `${n} salvataggi in attesa di rete.` : '';
  if (n) setStatus(`${n} in attesa di rete`, 'warn');
}

// ---------- allenamento ----------

function isTimed(name) { return /plank/i.test(name); }
function noLoad(name) { return state.bodyweight || /plank|dead bug/i.test(name); }

function loadStep(name) {
  if (/leg press/i.test(name)) return 5;
  if (/lat machine|push-down|cavi/i.test(name)) return 2.5;
  return 1;
}

function lowReps(goal) {
  const m = /×\s*(\d+)/.exec(goal);
  return m ? Number(m[1]) : 10;
}

function suggestedLoad(r) {
  if (r.carico != null) return r.carico;
  const fromNote = /Usa\s+([\d.,]+)\s*kg/i.exec(r.note || '');
  if (fromNote) return parseNum(fromNote[1]);
  if (r.prev && r.prev.carico != null) {
    return r.prev.next === 'Aumenta' ? r.prev.carico + loadStep(r.ex) : r.prev.carico;
  }
  return null;
}

async function loadSessions() {
  setStatus('Caricamento…');
  try {
    const r = await call({ action: 'sessions' });
    if (!r.ok) throw new Error(r.error);
    state.sessions = r.sessions;
    saveJSON('sessions', r.sessions);
  } catch (e) {
    state.sessions = loadJSON('sessions', []);
    if (e.message === 'config' || e.message === 'url') { showView('settings'); setStatus('Configura lo script', 'warn'); return; }
    setStatus(state.sessions.length ? 'Offline: dati salvati' : 'Errore: ' + e.message, state.sessions.length ? 'warn' : 'error');
  }
  if (!state.sessions.length) { renderEmpty(); return; }
  const today = todayStr();
  let i = state.sessions.findIndex((s) => s.date === today);
  if (i < 0) i = state.sessions.findIndex((s) => s.date >= today);
  if (i < 0) i = state.sessions.length - 1;
  await openSession(i);
}

async function openSession(i) {
  state.index = Math.max(0, Math.min(i, state.sessions.length - 1));
  const s = state.sessions[state.index];
  $('#session-title').textContent = `Allenamento ${s.n} · Scheda ${s.scheda}`;
  $('#session-sub').textContent = niceDate(s.date) + (s.done ? ` · ${s.done}/${s.total} esercizi segnati` : '');
  $('#prev-session').disabled = state.index === 0;
  $('#next-session').disabled = state.index === state.sessions.length - 1;
  $('#exercises').innerHTML = '<p class="muted">Caricamento…</p>';
  try {
    const r = await call({ action: 'session', n: s.n });
    if (!r.ok) throw new Error(r.error);
    state.rows = r.rows;
    saveJSON('session_' + s.n, r.rows);
    setStatus('');
    updateQueueInfo();
  } catch (e) {
    state.rows = loadJSON('session_' + s.n, []);
    setStatus(state.rows.length ? 'Offline: dati salvati' : 'Errore: ' + e.message, state.rows.length ? 'warn' : 'error');
  }
  renderExercises();
}

function renderEmpty() {
  $('#session-title').textContent = 'Nessun allenamento';
  $('#session-sub').textContent = 'Il Diario è vuoto o non raggiungibile';
  $('#exercises').innerHTML = '';
}

function stepper(root, step, min = 0) {
  const input = $('input', root);
  $('.minus', root).addEventListener('click', () => {
    const v = parseNum(input.value) ?? 0;
    input.value = Math.max(min, Math.round((v - step) * 10) / 10);
  });
  $('.plus', root).addEventListener('click', () => {
    const v = parseNum(input.value) ?? 0;
    input.value = Math.round((v + step) * 10) / 10;
  });
  return input;
}

function makeStepper(value, step, label) {
  const wrap = document.createElement('div');
  wrap.innerHTML = `<div class="set-label">${label}</div>
    <div class="stepper">
      <button type="button" class="minus" aria-label="Meno">−</button>
      <input type="number" inputmode="numeric">
      <button type="button" class="plus" aria-label="Più">+</button>
    </div>`;
  const input = stepper($('.stepper', wrap), step);
  input.value = value ?? '';
  return { wrap, input };
}

// Riscaldamento fisso, uguale per tutti, più due esercizi specifici per scheda.
const WARMUP_BASE = [
  '5 minuti di cardio leggero: bici, ellittica o corsa lenta',
  'Mobilità: 10 rotazioni di spalle avanti e indietro, 10 cerchi con le anche, 10 per caviglia',
  '10 squat a corpo libero e 10 affondi alternati'
];
const WARMUP_SPECIFIC = {
  A: ['Goblet squat: 1 serie da 10 con metà del peso di lavoro', 'Panca con manubri: 1 serie da 10 con metà del peso'],
  B: ['Leg press: 1 serie da 12 con metà del peso di lavoro', 'Stacco rumeno: 10 ripetizioni senza pesi, solo il movimento del bacino']
};

function renderWarmup(box) {
  const s = state.sessions[state.index];
  if (!s) return;
  const items = WARMUP_BASE.concat(state.bodyweight ? [] : (WARMUP_SPECIFIC[s.scheda] || []));
  const key = 'warmup_' + s.n;
  const done = loadJSON(key, {});
  const el = document.createElement('article');
  el.className = 'card exercise warmup';
  el.innerHTML = `<div class="ex-head"><h2 class="ex-name">Riscaldamento</h2><span class="ex-goal">8-10 min</span></div>
    <div class="ex-hint">Spunta mentre lo fai. Non si salva nel foglio.</div>`;
  items.forEach((text, i) => {
    const row = document.createElement('label');
    row.className = 'warmup-item';
    row.innerHTML = `<input type="checkbox" ${done[i] ? 'checked' : ''}><span></span>`;
    $('span', row).textContent = text;
    $('input', row).addEventListener('change', (e) => {
      done[i] = e.target.checked;
      saveJSON(key, done);
      el.classList.toggle('saved', items.every((_, j) => done[j]));
    });
    el.appendChild(row);
  });
  if (items.every((_, j) => done[j])) el.classList.add('saved');
  box.appendChild(el);
}

function renderWarmup(box) {
  const s = state.sessions[state.index];
  const extra = (s && WARMUP[s.scheda]) || [];
  const el = document.createElement('details');
  el.className = 'card warmup';
  el.open = !state.rows.some((r) => r.reps[0] != null);
  el.innerHTML = `<summary><h2 class="ex-name">Riscaldamento</h2><span class="ex-goal">circa 10 min</span></summary>
    <ol>${WARMUP.common.concat(extra).map((t) => `<li>${t}</li>`).join('')}</ol>`;
  box.appendChild(el);
}

function renderExercises() {
  const box = $('#exercises');
  box.innerHTML = '';
  if (state.rows.length) renderWarmup(box);
  if (state.rows.length) renderWarmup(box);
  const tpl = $('#tpl-exercise');
  state.rows.forEach((r) => {
    const node = tpl.content.firstElementChild.cloneNode(true);
    const name = state.bodyweight && BODYWEIGHT[r.ex] ? BODYWEIGHT[r.ex] : r.ex;
    $('.ex-name', node).textContent = name;
    $('.ex-goal', node).textContent = r.obiettivo;

    const hint = [];
    if (state.bodyweight && BODYWEIGHT[r.ex]) hint.push(`Al posto di: ${r.ex}`);
    if (r.prev) {
      const reps = r.prev.reps.filter((x) => x != null).join(' / ');
      const load = r.prev.carico != null ? `${nice(r.prev.carico)} kg · ` : '';
      hint.push(`Ultima volta (${shortDate(r.prev.date)}): ${load}${reps}`);
      if (r.prev.next === 'Aumenta' && !state.bodyweight) hint.push('<strong>Aumenta il carico</strong>');
    } else {
      hint.push(noLoad(r.ex) ? 'Prima volta: fai quello che riesci con una buona tecnica' : 'Prima volta: scegli un carico con cui potresti fare 3-4 ripetizioni in più');
    }
    if (r.note) hint.push(r.note.replace(/</g, '&lt;'));
    $('.ex-hint', node).innerHTML = hint.join('<br>');

    const loadField = $('.load', node);
    const loadInput = stepper($('.stepper', loadField), loadStep(r.ex));
    if (noLoad(r.ex)) loadField.hidden = true;
    else loadInput.value = suggestedLoad(r) ?? '';

    const sets = $('.sets', node);
    const repInputs = [];
    const low = lowReps(r.obiettivo);
    for (let i = 0; i < r.serie; i++) {
      const prevRep = r.prev ? r.prev.reps[i] : null;
      const value = r.reps[i] ?? prevRep ?? low;
      const unit = isTimed(r.ex) ? 'secondi' : 'ripetizioni';
      const s = makeStepper(value, isTimed(r.ex) ? 5 : 1, `Serie ${i + 1} · ${unit}`);
      sets.appendChild(s.wrap);
      repInputs.push(s.input);
    }

    const result = $('.ex-result', node);
    if (r.reps[0] != null) {
      node.classList.add('saved');
      result.textContent = r.next ? `Salvato · Prossima volta: ${r.next}` : 'Salvato';
      result.className = 'ex-result ok';
    }

    const btn = $('.save-ex', node);
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      const payload = {
        action: 'saveSet',
        row: r.row,
        ex: r.ex,
        carico: noLoad(r.ex) ? '' : parseNum(loadInput.value),
        reps: repInputs.map((x) => parseNum(x.value)),
        note: state.bodyweight ? `corpo libero: ${name}` : ''
      };
      const res = await send(payload);
      btn.disabled = false;
      node.classList.remove('saved', 'queued');
      if (res.ok && res.queued) {
        node.classList.add('queued');
        result.textContent = 'Salvato sul telefono: lo invio appena torna la rete';
        result.className = 'ex-result warn';
      } else if (res.ok) {
        node.classList.add('saved');
        r.reps = payload.reps;
        r.carico = payload.carico;
        r.next = res.next || '';
        result.textContent = res.next ? `Salvato · Prossima volta: ${res.next}` : 'Salvato';
        result.className = 'ex-result ok';
        saveJSON('session_' + state.sessions[state.index].n, state.rows);
      } else {
        result.textContent = 'Errore: ' + res.error;
        result.className = 'ex-result error';
      }
    });

    box.appendChild(node);
  });
}

// ---------- peso ----------

async function loadPeso() {
  const date = $('#peso-date').value || todayStr();
  const isMonday = new Date(date + 'T12:00:00').getDay() === 1;
  $('#peso-extra').open = isMonday;
  const last = loadJSON('lastPeso', null);
  $('#peso-value').value = last ?? '';
  $('#peso-week').textContent = '';
  try {
    const r = await call({ action: 'peso', date });
    if (!r.ok) throw new Error(r.error);
    if (!r.peso) { $('#peso-week').textContent = 'Nessuna settimana per questa data nella scheda Peso.'; return; }
    const p = r.peso;
    const label = /^\d+$/.test(p.settimana) ? `Settimana ${p.settimana}` : p.settimana;
    $('#peso-week').textContent = `${label}: ${p.pesi.map(nice).join(' · ')}${p.media != null ? ` · media ${nice(p.media)} kg` : ''}`;
    const known = p.pesi.filter((x) => x != null);
    if (known.length) $('#peso-value').value = known[known.length - 1];
  } catch (e) {
    if (e.message !== 'config') $('#peso-week').textContent = 'Offline: il peso verrà inviato appena torna la rete.';
  }
}

async function savePeso() {
  const btn = $('#save-peso');
  const peso = parseNum($('#peso-value').value);
  const payload = {
    action: 'savePeso',
    date: $('#peso-date').value || todayStr(),
    peso,
    grasso: parseNum($('#peso-grasso').value),
    muscolo: parseNum($('#peso-muscolo').value),
    acqua: parseNum($('#peso-acqua').value)
  };
  if (peso == null && payload.grasso == null && payload.muscolo == null && payload.acqua == null) {
    setStatus('Inserisci almeno un valore', 'warn');
    return;
  }
  btn.disabled = true;
  const res = await send(payload);
  btn.disabled = false;
  if (res.ok) {
    if (peso != null) saveJSON('lastPeso', peso);
    ['#peso-grasso', '#peso-muscolo', '#peso-acqua'].forEach((s) => { $(s).value = ''; });
    setStatus(res.queued ? 'Peso in attesa di rete' : 'Peso salvato', res.queued ? 'warn' : 'ok');
    if (!res.queued) loadPeso();
  } else {
    setStatus('Errore: ' + res.error, 'error');
  }
}

// ---------- navigazione e avvio ----------

function showView(name) {
  document.querySelectorAll('.view').forEach((v) => { v.hidden = v.id !== 'view-' + name; });
  document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('active', b.dataset.view === name));
  if (name === 'peso') loadPeso();
}

function init() {
  document.querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', () => showView(b.dataset.view)));
  $('#prev-session').addEventListener('click', () => openSession(state.index - 1));
  $('#next-session').addEventListener('click', () => openSession(state.index + 1));
  $('#bodyweight').addEventListener('change', (e) => { state.bodyweight = e.target.checked; renderExercises(); });

  stepper($('#view-peso .stepper'), 0.1);
  $('#peso-date').value = todayStr();
  $('#peso-date').addEventListener('change', loadPeso);
  $('#save-peso').addEventListener('click', savePeso);

  $('#cfg-url').value = state.cfg.url;
  $('#cfg-token').value = state.cfg.token;
  $('#save-cfg').addEventListener('click', async () => {
    state.cfg = { url: $('#cfg-url').value.trim(), token: $('#cfg-token').value.trim() };
    if (!state.cfg.url) { setStatus('Manca l\'indirizzo dello script', 'error'); return; }
    if (!state.cfg.token) { setStatus('Manca la chiave segreta', 'error'); return; }
    if (!/^https:\/\/script\.google\.com\/.+\/exec$/.test(state.cfg.url)) {
      setStatus('L\'indirizzo deve iniziare con https://script.google.com e finire con /exec', 'error');
      return;
    }
    saveJSON('cfg', state.cfg);
    try {
      const r = await call({ action: 'sessions' });
      if (!r.ok) throw new Error(r.error);
      setStatus('Collegato al foglio', 'ok');
      showView('workout');
      loadSessions();
    } catch (e) {
      setStatus('Non riesco a collegarmi: ' + e.message, 'error');
    }
  });

  window.addEventListener('online', flushQueue);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) flushQueue(); });

  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

  updateQueueInfo();
  flushQueue();
  if (!state.cfg.url || !state.cfg.token) { showView('settings'); setStatus('Configura lo script', 'warn'); }
  else loadSessions();
}

document.addEventListener('DOMContentLoaded', init);
