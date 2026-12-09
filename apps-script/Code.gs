/**
 * Allenamento: API per la web app.
 * Va incollato nel Google Sheet "Ricettario Fitness" (Estensioni > Apps Script).
 * Legge e scrive le schede Diario e Peso. Ogni richiesta deve portare il TOKEN
 * salvato nelle proprietà dello script (Impostazioni progetto > Proprietà script).
 */

const TZ = 'Europe/Rome';
const DIARIO = 'Diario';
const PESO = 'Peso';

function doGet(e) {
  return handle_(e.parameter || {});
}

function doPost(e) {
  let body = {};
  try {
    body = JSON.parse((e.postData && e.postData.contents) || '{}');
  } catch (err) {
    return out_({ ok: false, error: 'Richiesta non valida' });
  }
  return handle_(body);
}

function handle_(p) {
  const token = PropertiesService.getScriptProperties().getProperty('TOKEN');
  if (!token || p.token !== token) return out_({ ok: false, error: 'Token non valido' });

  // Una richiesta ripetuta (per esempio dalla coda offline) non viene scritta due volte.
  if (p.id) {
    const cache = CacheService.getScriptCache();
    if (cache.get('done_' + p.id)) return out_({ ok: true, duplicate: true });
  }

  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
    let result;
    switch (p.action) {
      case 'sessions': result = { ok: true, sessions: sessions_() }; break;
      case 'session': result = { ok: true, rows: sessionRows_(Number(p.n)) }; break;
      case 'saveSet': result = saveSet_(p); break;
      case 'peso': result = { ok: true, peso: pesoInfo_(p.date) }; break;
      case 'savePeso': result = savePeso_(p); break;
      default: result = { ok: false, error: 'Azione sconosciuta' };
    }
    if (result.ok && p.id) CacheService.getScriptCache().put('done_' + p.id, '1', 21600);
    return out_(result);
  } catch (err) {
    return out_({ ok: false, error: String(err && err.message ? err.message : err) });
  } finally {
    lock.releaseLock();
  }
}

function out_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

function isDate_(d) {
  return !!d && typeof d.getTime === 'function' && !isNaN(d.getTime());
}

function fmt_(d) {
  return isDate_(d) ? Utilities.formatDate(d, TZ, 'yyyy-MM-dd') : String(d || '');
}

function numOrNull_(x) {
  return typeof x === 'number' ? x : null;
}

function numOrBlank_(x) {
  if (x === null || x === undefined || x === '') return '';
  const n = Number(x);
  return isNaN(n) ? '' : n;
}

// Colonne del Diario: A Data, B Esercizio, C Carico, D-F Rip serie 1-3, G Obiettivo,
// H Prossima volta, I Allenamento n., J Scheda, K Serie, L Rip max, M Note.
function readDiario_() {
  const sh = SpreadsheetApp.getActive().getSheetByName(DIARIO);
  const last = sh.getLastRow();
  if (last < 2) return [];
  return sh.getRange(2, 1, last - 1, 13).getValues().map(function (r, i) {
    return {
      row: i + 2,
      date: fmt_(r[0]),
      ex: String(r[1] || ''),
      carico: numOrNull_(r[2]),
      reps: [numOrNull_(r[3]), numOrNull_(r[4]), numOrNull_(r[5])],
      obiettivo: String(r[6] || ''),
      next: String(r[7] || ''),
      n: Number(r[8]) || null,
      scheda: String(r[9] || ''),
      serie: Number(r[10]) || 3,
      ripMax: Number(r[11]) || null,
      note: String(r[12] || '')
    };
  }).filter(function (r) { return r.ex; });
}

function sessions_() {
  const map = {};
  readDiario_().forEach(function (r) {
    if (!r.n) return;
    if (!map[r.n]) map[r.n] = { n: r.n, date: r.date, scheda: r.scheda, done: 0, total: 0 };
    map[r.n].total++;
    if (r.reps[0] !== null) map[r.n].done++;
  });
  return Object.keys(map).map(function (k) { return map[k]; }).sort(function (a, b) { return a.n - b.n; });
}

function sessionRows_(n) {
  const all = readDiario_();
  return all.filter(function (r) { return r.n === n; }).map(function (r) {
    let prev = null;
    for (let i = all.length - 1; i >= 0; i--) {
      const x = all[i];
      if (x.ex === r.ex && x.row < r.row && x.reps[0] !== null) { prev = x; break; }
    }
    r.prev = prev ? { date: prev.date, carico: prev.carico, reps: prev.reps, next: prev.next, note: prev.note } : null;
    return r;
  });
}

function saveSet_(p) {
  const sh = SpreadsheetApp.getActive().getSheetByName(DIARIO);
  const row = Number(p.row);
  if (!(row >= 2)) return { ok: false, error: 'Riga non valida' };
  const ex = String(sh.getRange(row, 2).getValue());
  if (ex !== p.ex) return { ok: false, error: 'Il Diario è cambiato: ricarica l\'allenamento' };
  const serie = Number(sh.getRange(row, 11).getValue()) || 3;
  const reps = Array.isArray(p.reps) ? p.reps : [];
  sh.getRange(row, 3, 1, 4).setValues([[
    numOrBlank_(p.carico),
    numOrBlank_(reps[0]),
    numOrBlank_(reps[1]),
    serie >= 3 ? numOrBlank_(reps[2]) : '—'
  ]]);
  if (p.note) {
    const cell = sh.getRange(row, 13);
    const old = String(cell.getValue() || '');
    if (old.indexOf(p.note) < 0) cell.setValue(old ? old + ' · ' + p.note : p.note);
  }
  SpreadsheetApp.flush();
  return { ok: true, next: String(sh.getRange(row, 8).getValue() || '') };
}

// Colonne di Peso: A Settimana, B Dal, C-E Peso 1-3, F Media, G Variazione,
// H Massa grassa, I Massa muscolare, J Acqua.
function pesoRow_(dateStr) {
  const sh = SpreadsheetApp.getActive().getSheetByName(PESO);
  const last = sh.getLastRow();
  const values = sh.getRange(2, 1, last - 1, 10).getValues();
  const parts = String(dateStr).split('-').map(Number);
  const day = new Date(parts[0], parts[1] - 1, parts[2], 12);
  for (let i = values.length - 1; i >= 0; i--) {
    const start = values[i][1];
    if (!isDate_(start)) continue;
    const diff = (day - start) / 86400000;
    if (diff >= 0 && diff < 7) return { sh: sh, row: i + 2, vals: values[i] };
  }
  return null;
}

function pesoInfo_(dateStr) {
  const r = pesoRow_(dateStr);
  if (!r) return null;
  return {
    settimana: String(r.vals[0]),
    pesi: [numOrNull_(r.vals[2]), numOrNull_(r.vals[3]), numOrNull_(r.vals[4])],
    media: numOrNull_(r.vals[5]),
    grasso: numOrNull_(r.vals[7]),
    muscolo: numOrNull_(r.vals[8]),
    acqua: numOrNull_(r.vals[9])
  };
}

function savePeso_(p) {
  const r = pesoRow_(p.date);
  if (!r) return { ok: false, error: 'Nella scheda Peso non c\'è una settimana per questa data' };
  const peso = numOrBlank_(p.peso);
  if (peso !== '') {
    const idx = [r.vals[2], r.vals[3], r.vals[4]].findIndex(function (x) { return x === '' || x === null; });
    if (idx < 0) return { ok: false, error: 'Questa settimana ha già 3 pesate' };
    r.sh.getRange(r.row, 3 + idx).setValue(peso);
  }
  ['grasso', 'muscolo', 'acqua'].forEach(function (k, j) {
    const v = numOrBlank_(p[k]);
    if (v !== '') r.sh.getRange(r.row, 8 + j).setValue(v);
  });
  SpreadsheetApp.flush();
  return { ok: true, peso: pesoInfo_(p.date) };
}
