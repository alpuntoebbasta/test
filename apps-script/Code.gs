/**
 * Ricettario Fitness: API unica per le web app Allenamento e Cucina.
 * Lo stesso file va bene in entrambi i progetti Apps Script (quello collegato al
 * foglio e quello separato "Cucina"): così non importa in quale lo incolli.
 * Ogni progetto ha la sua chiave TOKEN nelle proprietà dello script.
 */

const SHEET_ID = '1ELsDtcK3Yozxv_-FUQ54JHBcdcaVM33LnSwtJLqpZBs';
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
      case 'data': result = { ok: true, data: data_() }; break;
      case 'toggleSpesa': result = toggleSpesa_(p); break;
      case 'togglePrep': result = togglePrep_(p); break;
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
  const sh = book_().getSheetByName(DIARIO);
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
  const sh = book_().getSheetByName(DIARIO);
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
  const sh = book_().getSheetByName(PESO);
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

// ---------- Cucina: menu, ricette, spesa, preparazione ----------

function book_() {
  return SpreadsheetApp.openById(SHEET_ID);
}

function values_(name) {
  const sh = book_().getSheetByName(name);
  if (!sh) throw new Error('Manca la scheda ' + name);
  const last = sh.getLastRow();
  const cols = sh.getLastColumn();
  if (last < 2) return [];
  return sh.getRange(2, 1, last - 1, cols).getValues();
}

function num_(x) {
  return typeof x === 'number' ? x : null;
}

function str_(x) {
  return x === null || x === undefined ? '' : String(x);
}

function data_() {
  // Ricette: A Piatto, B Pasto, C kcal, D Proteine, E Tempo, F Ingredienti, G Come si fa,
  // H Proteina principale, I Frigo, J Congelabile, K Costo, L Provato, M Voto, N Note.
  const ricette = values_('Ricette').filter(function (r) { return r[0]; }).map(function (r) {
    return {
      nome: str_(r[0]), pasto: str_(r[1]), kcal: num_(r[2]), proteine: num_(r[3]),
      tempo: num_(r[4]), ingredienti: str_(r[5]), come: str_(r[6]), proteina: str_(r[7]),
      frigo: num_(r[8]), congelabile: r[9] === true, costo: num_(r[10]),
      provato: r[11] === true, voto: num_(r[12]), note: str_(r[13])
    };
  });

  // Menu settimana: A Giorno, B Pranzo, C Cena, D Colazione, E Spuntino mattina,
  // F Spuntino pomeriggio, G kcal, H Proteine, I Da dove.
  const menu = values_('Menu settimana').filter(function (r) { return r[0]; }).map(function (r) {
    return {
      giorno: str_(r[0]), pranzo: str_(r[1]), cena: str_(r[2]), colazione: str_(r[3]),
      spuntino1: str_(r[4]), spuntino2: str_(r[5]), kcal: num_(r[6]), proteine: num_(r[7]),
      daDove: str_(r[8])
    };
  });

  // Spesa: A Prodotto, B Quantità, C Per, D Preso. Una riga senza casella è un titolo di reparto.
  const spesa = values_('Spesa').map(function (r, i) {
    return {
      row: i + 2, prodotto: str_(r[0]), quantita: str_(r[1]), per: str_(r[2]),
      preso: r[3] === true,
      haCasella: (r[3] === true || r[3] === false) && (str_(r[1]) !== '' || str_(r[2]) !== '')
    };
  }).filter(function (r) { return r.prodotto; });

  // Preparazione (facoltativa): A Quando, B Cosa prepari, C Porzioni, D Tempo, E Come organizzarti, F Fatto.
  let preparazione = [];
  if (book_().getSheetByName('Preparazione')) {
    preparazione = values_('Preparazione').map(function (r, i) {
      return {
        row: i + 2, quando: str_(r[0]), cosa: str_(r[1]), porzioni: str_(r[2]),
        tempo: str_(r[3]), come: str_(r[4]), fatto: r[5] === true
      };
    }).filter(function (r) { return r.quando || r.cosa; });
  }

  return { ricette: ricette, menu: menu, spesa: spesa, preparazione: preparazione };
}

function togglePrep_(p) {
  const sh = book_().getSheetByName('Preparazione');
  const row = Number(p.row);
  if (!sh || !(row >= 2)) return { ok: false, error: 'Riga non valida' };
  if (str_(sh.getRange(row, 2).getValue()) !== p.cosa) {
    return { ok: false, error: 'Le preparazioni sono cambiate: ricarica' };
  }
  sh.getRange(row, 6).setValue(p.fatto === true);
  return { ok: true };
}

function toggleSpesa_(p) {
  const sh = book_().getSheetByName('Spesa');
  const row = Number(p.row);
  if (!(row >= 2)) return { ok: false, error: 'Riga non valida' };
  if (str_(sh.getRange(row, 1).getValue()) !== p.prodotto) {
    return { ok: false, error: 'La lista della spesa è cambiata: ricarica' };
  }
  sh.getRange(row, 4).setValue(p.preso === true);
  return { ok: true };
}
