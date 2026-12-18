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

function esc(t) {
  return String(t == null ? '' : t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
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
  if (/manubri/i.test(name)) return 2;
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

function makeStepper(value, step, label, placeholder) {
  const wrap = document.createElement('div');
  wrap.className = 'set-row';
  wrap.innerHTML = `<div class="set-label"></div>
    <div class="stepper">
      <button type="button" class="minus" aria-label="Meno">−</button>
      <input type="number" inputmode="decimal">
      <button type="button" class="plus" aria-label="Più">+</button>
    </div>`;
  $('.set-label', wrap).textContent = label;
  const input = $('input', wrap);
  input.value = value ?? '';
  if (placeholder != null) input.placeholder = String(placeholder);
  // Con il campo vuoto, + e − partono dal valore suggerito invece che da zero.
  const start = () => parseNum(input.value) ?? parseNum(input.placeholder) ?? 0;
  $('.minus', wrap).addEventListener('click', () => {
    input.value = Math.max(0, Math.round((start() - (input.value === '' ? 0 : step)) * 10) / 10);
  });
  $('.plus', wrap).addEventListener('click', () => {
    input.value = Math.round((start() + (input.value === '' ? 0 : step)) * 10) / 10;
  });
  return { wrap, input };
}

// Come si fa ogni esercizio (uguale alla scheda Allenamento del foglio).
const HOWTO = {
  'Goblet squat con manubrio': 'Manubrio al petto, piedi poco più larghi delle spalle. Scendi finché le cosce sono parallele al pavimento, schiena dritta, ginocchia nella direzione delle punte.',
  'Panca piana con manubri': 'Scapole strette e appoggiate alla panca. Scendi finché i manubri sono ai lati del petto, gomiti a circa 45°, poi spingi.',
  'Lat machine presa larga': 'Tira la barra verso la parte alta del petto, petto in fuori, senza dondolare con il busto. Risali piano.',
  'Hip thrust': 'Bordo della panca appena sotto le punte delle scapole, non i gomiti. Manubrio sulla piega dell\'anca, tibie verticali in alto. Spingi con i talloni, mento verso il petto, stringi i glutei e tieni 2 secondi in alto. Scendi in 3 secondi.',
  'Alzate laterali con manubri': 'Braccia appena piegate, sali fino all\'altezza delle spalle, senza slancio del busto. Scendi piano.',
  'Plank (secondi)': 'Gomiti sotto le spalle, corpo in linea dalla testa ai talloni. Spingi il pavimento lontano con gli avambracci, addome e glutei contratti.',
  'Leg press': 'Piedi alla larghezza delle spalle. Scendi solo finché la zona lombare resta attaccata allo schienale, poi spingi senza bloccare le ginocchia.',
  'Stacco rumeno con manubri': 'Ginocchia appena sbloccate e ferme. Porta il bacino indietro e fai scorrere i manubri lungo le gambe fino a metà tibia, schiena dritta, sguardo a terra davanti a te. Risali spingendo il bacino in avanti.',
  'Rematore con manubrio (per lato)': 'Una mano e un ginocchio sulla panca, schiena piatta. Tira il manubrio verso il fianco, non verso la spalla.',
  'Shoulder press con manubri seduto': 'Schiena appoggiata allo schienale. Spingi i manubri sopra la testa senza inarcare la schiena, poi scendi fino all\'altezza delle orecchie.',
  'Curl con manubri': 'Gomiti fermi ai fianchi, palmi in avanti. Sali senza dondolare, stringi in alto, scendi in 2-3 secondi.',
  'Push-down ai cavi': 'Gomiti attaccati ai fianchi e fermi. Spingi fino a distendere le braccia, risali piano fino al petto.',
  'Dead bug (per lato)': 'Sdraiato, schiena attaccata a terra, braccia e gambe in alto. Estendi lentamente braccio e gamba opposti, poi cambia lato.',
  'Squat bulgaro (per gamba)': 'Piede dietro su una sedia o sul divano. Scendi finché il ginocchio dietro sfiora il pavimento, busto dritto.',
  'Piegamenti': 'Corpo in linea, petto quasi a terra. Se non arrivi a 8, mani su un tavolo o sul bordo del letto.',
  'Rematore con zaino': 'Zaino carico di libri o bottiglie. Busto inclinato in avanti con la schiena dritta, tira lo zaino verso l\'ombelico.',
  'Ponte glutei a una gamba (per lato)': 'Sdraiato, un piede a terra e l\'altra gamba tesa. Spingi con il tallone e stringi il gluteo in alto.',
  'Pike push-up': 'A V rovesciata, fianchi in alto. Piega i gomiti portando la testa verso il pavimento, poi spingi.',
  'Dip su sedia': 'Mani sul bordo di una sedia stabile, gambe piegate. Scendi finché i gomiti sono a 90°.'
};

function renderWarmup(box) {
  const s = state.sessions[state.index];
  if (!s) return;
  const items = WARMUP.common.concat(state.bodyweight ? [] : (WARMUP[s.scheda] || []));
  const key = 'warmup_' + s.n;
  const done = loadJSON(key, {});
  const allDone = () => items.every((_, j) => done[j]);
  const el = document.createElement('details');
  el.className = 'card warmup' + (allDone() ? ' saved' : '');
  el.open = !allDone() && !state.rows.some((r) => r.reps[0] != null);
  el.innerHTML = `<summary><span class="ex-name">Riscaldamento</span><span class="ex-goal">circa 10 min</span></summary>
    <p class="muted">Spunta mentre lo fai. Non si salva nel foglio.</p>`;
  items.forEach((text, i) => {
    const row = document.createElement('label');
    row.className = 'warmup-item';
    row.innerHTML = '<input type="checkbox"><span></span>';
    $('input', row).checked = !!done[i];
    $('span', row).textContent = text;
    $('input', row).addEventListener('change', (e) => {
      done[i] = e.target.checked;
      saveJSON(key, done);
      el.classList.toggle('saved', allDone());
      if (allDone()) el.open = false;
    });
    el.appendChild(row);
  });
  box.appendChild(el);
}

function updateProgress() {
  const s = state.sessions[state.index];
  if (!s) return;
  const done = state.rows.filter((r) => r.reps[0] != null || r.reps[1] != null).length;
  $('#session-sub').textContent = `${niceDate(s.date)} · ${done}/${state.rows.length} esercizi fatti`;
}

function summaryText(r) {
  const reps = r.reps.slice(0, r.serie).map((x) => (x == null ? '–' : nice(x))).join(' / ');
  const unit = isTimed(r.ex) ? ' s' : '';
  const load = r.carico != null && r.carico !== '' ? `${nice(r.carico)} kg · ` : '';
  return `${load}${reps}${unit}`;
}

function renderExercise(r, idx, box) {
  const name = state.bodyweight && BODYWEIGHT[r.ex] ? BODYWEIGHT[r.ex] : r.ex;
  const saved = r.reps[0] != null || r.reps[1] != null;
  const el = document.createElement('article');
  el.className = 'card exercise' + (saved ? ' saved' : '');

  const head = document.createElement('div');
  head.className = 'ex-head';
  head.innerHTML = '<h2 class="ex-name"></h2><span class="ex-goal"></span>';
  $('.ex-name', head).textContent = `${idx + 1}. ${name}`;
  $('.ex-goal', head).textContent = r.obiettivo;
  el.appendChild(head);

  // Riepilogo quando è già salvato: un tocco su Modifica riapre il modulo.
  const summary = document.createElement('div');
  summary.className = 'ex-summary';
  const form = document.createElement('div');
  form.className = 'ex-form';
  el.appendChild(summary);
  el.appendChild(form);

  const showSummary = () => {
    summary.innerHTML = `<div class="done-line">✓ <span></span></div><div class="ex-next"></div>
      <button type="button" class="link-btn">Modifica</button>`;
    $('.done-line span', summary).textContent = summaryText(r);
    $('.ex-next', summary).textContent = r.next ? `Prossima volta: ${r.next}` : '';
    $('.link-btn', summary).addEventListener('click', () => { summary.hidden = true; form.hidden = false; });
    summary.hidden = false;
    form.hidden = true;
  };

  // Suggerimento per oggi e storico.
  const info = document.createElement('div');
  info.className = 'ex-info';
  const tips = [];
  const sugg = noLoad(r.ex) ? null : suggestedLoad(r);
  if (state.bodyweight && BODYWEIGHT[r.ex]) tips.push(`<div>Al posto di: ${esc(r.ex)}</div>`);
  if (sugg != null && !saved) tips.push(`<div class="today">Oggi: <strong>${nice(sugg)} kg</strong>${r.prev && r.prev.next === 'Aumenta' ? ' (aumentato)' : ''}</div>`);
  if (r.prev) {
    tips.push(`<div class="muted">Ultima volta (${shortDate(r.prev.date)}): ${esc(summaryText(Object.assign({}, r.prev, { ex: r.ex, serie: r.serie })))}</div>`);
  } else if (!saved && sugg == null) {
    tips.push(`<div class="muted">${noLoad(r.ex) ? 'Prima volta: fai quello che riesci con una buona tecnica.' : 'Prima volta: scegli un peso con cui potresti fare 3-4 ripetizioni in più.'}</div>`);
  }
  if (r.note) tips.push(`<div class="muted note">${esc(r.note)}</div>`);
  info.innerHTML = tips.join('');
  form.appendChild(info);

  const howto = HOWTO[name] || HOWTO[r.ex];
  if (howto) {
    const d = document.createElement('details');
    d.className = 'howto';
    d.innerHTML = '<summary>Come si fa</summary><p></p>';
    $('p', d).textContent = howto;
    form.appendChild(d);
  }

  let loadInput = null;
  if (!noLoad(r.ex)) {
    const l = makeStepper(r.carico ?? sugg ?? '', loadStep(r.ex), 'Peso (kg)', null);
    l.wrap.classList.add('load');
    form.appendChild(l.wrap);
    loadInput = l.input;
  }

  const low = lowReps(r.obiettivo);
  const repInputs = [];
  for (let i = 0; i < r.serie; i++) {
    const prevRep = r.prev ? r.prev.reps[i] : null;
    const unit = isTimed(r.ex) ? 'secondi' : 'ripetizioni';
    const s = makeStepper(r.reps[i] ?? '', isTimed(r.ex) ? 5 : 1, `Serie ${i + 1} · ${unit}`, prevRep ?? low);
    form.appendChild(s.wrap);
    repInputs.push(s.input);
  }

  const note = document.createElement('input');
  note.type = 'text';
  note.className = 'note-input';
  note.placeholder = 'Nota (facoltativa): es. serie 1 con 25 kg';
  form.appendChild(note);

  const btn = document.createElement('button');
  btn.className = 'primary';
  btn.textContent = 'Salva';
  const result = document.createElement('div');
  result.className = 'ex-result';
  form.appendChild(btn);
  form.appendChild(result);

  btn.addEventListener('click', async () => {
    const reps = repInputs.map((x) => parseNum(x.value));
    if (reps.some((x) => x == null)) {
      result.textContent = 'Scrivi le ripetizioni di tutte le serie (i numeri grigi sono solo suggerimenti).';
      result.className = 'ex-result warn';
      return;
    }
    const carico = loadInput ? parseNum(loadInput.value) : '';
    if (loadInput && carico == null) {
      result.textContent = 'Scrivi il peso che hai usato.';
      result.className = 'ex-result warn';
      return;
    }
    const notes = [state.bodyweight ? `corpo libero: ${name}` : '', note.value.trim()].filter(Boolean).join(' · ');
    btn.disabled = true;
    result.textContent = 'Salvo…';
    result.className = 'ex-result';
    const res = await send({ action: 'saveSet', row: r.row, ex: r.ex, carico, reps, note: notes });
    btn.disabled = false;
    if (res.ok) {
      r.reps = reps.concat([null, null, null]).slice(0, 3);
      r.carico = carico;
      r.next = res.next || '';
      if (notes) r.note = r.note && r.note.indexOf(notes) < 0 ? `${r.note} · ${notes}` : (r.note || notes);
      saveJSON('session_' + state.sessions[state.index].n, state.rows);
      el.classList.add('saved');
      el.classList.toggle('queued', !!res.queued);
      showSummary();
      if (res.queued) $('.ex-next', summary).textContent = 'Salvato sul telefono: lo invio appena torna la rete';
      updateProgress();
    } else {
      result.textContent = 'Errore: ' + res.error;
      result.className = 'ex-result error';
    }
  });

  if (saved) showSummary(); else summary.hidden = true;
  box.appendChild(el);
}

function renderExercises() {
  const box = $('#exercises');
  box.innerHTML = '';
  if (!state.rows.length) return;
  renderWarmup(box);
  state.rows.forEach((r, i) => renderExercise(r, i, box));
  updateProgress();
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
