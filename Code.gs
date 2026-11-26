/**
 * Miles To Go — Google Apps Script backend
 * Maria only ever receives days up to today. Writing needs the PIN.
 */

const ADMIN_PIN = 'CHANGE-ME';   // pick your PIN, then run setup()
const START = '2026-09-17';
const DUE = '2027-02-12';

/* ---------- One-time setup ---------- */

function setup() {
  if (ADMIN_PIN === 'CHANGE-ME') {
    throw new Error('Set ADMIN_PIN at the top of Code.gs, save, then run setup again.');
  }
  sheet_('Days', ['date', 'message', 'photoId', 'songTitle', 'songUrl', 'dateIdea', 'updatedAt'], true);
  sheet_('Opened', ['date', 'openedAt'], true);
  sheet_('Backups', ['message', 'photoId', 'addedAt'], false);
  sheet_('Settings', ['key', 'value'], false);
  const props = PropertiesService.getScriptProperties();
  if (!props.getProperty('FOLDER_ID')) {
    props.setProperty('FOLDER_ID', DriveApp.createFolder('Miles To Go photos').getId());
  }
  Logger.log('Setup complete. Now deploy as a web app.');
}

/* ---------- Routes ---------- */

function doGet(e) {
  try {
    return json_(feed_());
  } catch (err) {
    return json_({ error: err.message });
  }
}

function doPost(e) {
  let body;
  try {
    body = JSON.parse(e.postData.contents);
  } catch (err) {
    return json_({ error: 'Bad request' });
  }
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    switch (body.action) {
      case 'open':       return json_(markOpened_(body.date));
      case 'list':       pin_(body); return json_(adminList_());
      case 'save':       pin_(body); return json_(saveDay_(body));
      case 'reclaim':    pin_(body); return json_(reclaim_());
      case 'addPhotos':  pin_(body); return json_(addPhotos_(body));
      case 'addFromFolder': pin_(body); return json_(addFromFolder_(body));
      case 'addBackup':  pin_(body); return json_(addBackup_(body));
      case 'setArrival': pin_(body); return json_(setArrival_(body));
      default:           return json_({ error: 'Unknown action' });
    }
  } catch (err) {
    return json_({ error: err.message });
  } finally {
    lock.releaseLock();
  }
}

/* ---------- Maria's feed ---------- */

function feed_() {
  const today = today_();
  const end = today < DUE ? today : DUE;
  const days = indexBy_(rows_('Days'), 'date');
  const opened = indexBy_(rows_('Opened'), 'date');
  const backups = rows_('Backups').filter(b => b.message || b.photoId);
  const out = [];

  for (let d = START; d <= end; d = addDays_(d, 1)) {
    const row = days[d];
    let entry;
    if (row && (row.message || row.photoId)) {
      entry = publicDay_(row);
      if (!entry.message && backups.length) {
        entry.message = str_(backups[hash_(d) % backups.length].message);
      }
    } else if (backups.length) {
      const b = backups[hash_(d) % backups.length];
      entry = { date: d, message: str_(b.message), photoId: str_(b.photoId), backup: true };
    } else {
      entry = { date: d, empty: true };
    }
    entry.opened = !!opened[d];
    out.push(entry);
  }

  const a = settings_();
  const arrived = String(a.arrived) === 'true';
  return {
    today: today,
    days: out,
    arrival: arrived
      ? { arrived: true, date: str_(a.arrivalDate), message: str_(a.arrivalMessage), photoId: str_(a.arrivalPhotoId) }
      : { arrived: false }
  };
}

function markOpened_(date) {
  if (!validDate_(date) || date > today_()) throw new Error('Invalid date');
  const opened = indexBy_(rows_('Opened'), 'date');
  if (!opened[date]) sh_('Opened').appendRow([date, new Date()]);
  return { ok: true };
}

/* ---------- Josh's side ---------- */

function adminList_() {
  const opened = indexBy_(rows_('Opened'), 'date');
  const a = settings_();
  return {
    today: today_(),
    days: rows_('Days').map(r => Object.assign(publicDay_(r), { opened: !!opened[r.date] })),
    backups: rows_('Backups').map(b => ({ message: str_(b.message), photoId: str_(b.photoId) })),
    arrival: {
      arrived: String(a.arrived) === 'true',
      date: str_(a.arrivalDate),
      message: str_(a.arrivalMessage),
      photoId: str_(a.arrivalPhotoId)
    }
  };
}

function saveDay_(b) {
  if (!validDate_(b.date) || b.date < START || b.date > DUE) throw new Error('Invalid date');
  const sheet = sh_('Days');
  const existing = rows_('Days').find(r => r.date === b.date);
  const photoId = b.photo ? upload_(b.photo, 'day-' + b.date)
    : b.removePhoto ? '' : (existing ? str_(existing.photoId) : '');
  const values = [b.date, safe_(b.message), photoId, safe_(b.songTitle), safe_(b.songUrl), safe_(b.dateIdea), new Date()];
  if (existing) sheet.getRange(existing._row, 1, 1, values.length).setValues([values]);
  else sheet.appendRow(values);
  return { day: { date: b.date, message: str_(b.message), photoId: photoId, songTitle: str_(b.songTitle), songUrl: str_(b.songUrl), dateIdea: str_(b.dateIdea) } };
}

/* Move anything written past the due date onto the last open days before it. */

function reclaim_() {
  const sheet = sh_('Days');
  const all = rows_('Days');
  const stranded = all.filter(r => r.date > DUE && (str_(r.message) || str_(r.photoId)))
                      .sort(function (a, b) { return a.date < b.date ? -1 : 1; });
  if (!stranded.length) return { moved: [], left: 0 };

  const byDate = indexBy_(all, 'date');
  const tomorrow = addDays_(today_(), 1);
  const free = [];
  for (let d = tomorrow > START ? tomorrow : START; d <= DUE; d = addDays_(d, 1)) {
    const row = byDate[d];
    if (!row || (!str_(row.message) && !str_(row.photoId))) free.push(d);
  }
  free.reverse(); // fill the days closest to the due date first

  const moved = [];
  stranded.forEach(function (src, i) {
    if (i >= free.length) return;
    const date = free[i];
    const values = [date, str_(src.message), str_(src.photoId), str_(src.songTitle), str_(src.songUrl), str_(src.dateIdea), new Date()];
    const dest = byDate[date];
    if (dest) sheet.getRange(dest._row, 1, 1, values.length).setValues([values]);
    else sheet.appendRow(values);
    sheet.getRange(src._row, 2, 1, 5).clearContent();
    moved.push({ from: src.date, to: date, message: str_(src.message), photoId: str_(src.photoId), songTitle: str_(src.songTitle), songUrl: str_(src.songUrl), dateIdea: str_(src.dateIdea) });
  });
  return { moved: moved, left: stranded.length - moved.length };
}

/* Albums: each photo lands on a random future day that has no photo yet. */

function addPhotos_(b) {
  const photos = (b.photos || []).filter(p => p && p.data);
  if (!photos.length) throw new Error('No photos');
  const slots = openPhotoDays_();
  const placed = [];
  photos.forEach((p, i) => {
    if (i >= slots.days.length) return;
    const date = slots.days[i];
    const id = upload_(p, 'day-' + date);
    setDayPhoto_(slots.byDate[date], date, id);
    placed.push({ date: date, photoId: id });
  });
  return { placed: placed, skipped: photos.length - placed.length };
}

function addFromFolder_(b) {
  const match = String(b.folder || '').match(/folders\/([\w-]+)/);
  const folderId = match ? match[1] : String(b.folder || '').trim();
  let folder;
  try { folder = DriveApp.getFolderById(folderId); } catch (err) { throw new Error('Folder not found'); }

  const used = {};
  rows_('Days').forEach(r => { if (r.photoId) used[r.photoId] = true; });
  const files = [];
  const it = folder.getFiles();
  while (it.hasNext()) {
    const f = it.next();
    if (/^image\//.test(f.getMimeType()) && !used[f.getId()]) files.push(f);
  }
  if (!files.length) throw new Error('No new photos in that folder');

  shuffle_(files);
  const slots = openPhotoDays_();
  const placed = [];
  for (let i = 0; i < files.length && i < slots.days.length; i++) {
    const date = slots.days[i];
    files[i].setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    setDayPhoto_(slots.byDate[date], date, files[i].getId());
    placed.push({ date: date, photoId: files[i].getId() });
  }
  return { placed: placed, skipped: files.length - placed.length };
}

function openPhotoDays_() {
  const byDate = indexBy_(rows_('Days'), 'date');
  const tomorrow = addDays_(today_(), 1);
  const days = [];
  for (let d = tomorrow > START ? tomorrow : START; d <= DUE; d = addDays_(d, 1)) {
    if (!byDate[d] || !str_(byDate[d].photoId)) days.push(d);
  }
  return { days: shuffle_(days), byDate: byDate };
}

function setDayPhoto_(row, date, photoId) {
  const sheet = sh_('Days');
  if (row) {
    sheet.getRange(row._row, 3).setValue(photoId);
    sheet.getRange(row._row, 7).setValue(new Date());
  } else {
    sheet.appendRow([date, '', photoId, '', '', '', new Date()]);
  }
}

function shuffle_(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const t = a[i]; a[i] = a[j]; a[j] = t;
  }
  return a;
}

function addBackup_(b) {
  if (!b.message && !b.photo) throw new Error('Empty backup');
  const photoId = b.photo ? upload_(b.photo, 'backup') : '';
  sh_('Backups').appendRow([safe_(b.message), photoId, new Date()]);
  return { backups: rows_('Backups').map(r => ({ message: str_(r.message), photoId: str_(r.photoId) })) };
}

function setArrival_(b) {
  const current = settings_();
  const photoId = b.photo ? upload_(b.photo, 'arrival') : b.removePhoto ? '' : str_(current.arrivalPhotoId);
  setSetting_('arrived', b.arrived ? 'true' : 'false');
  setSetting_('arrivalDate', b.date || '');
  setSetting_('arrivalMessage', b.message || '');
  setSetting_('arrivalPhotoId', photoId);
  return adminList_().arrival;
}

/* ---------- Helpers ---------- */

function upload_(photo, name) {
  if (!photo || !photo.data) return '';
  const folder = DriveApp.getFolderById(PropertiesService.getScriptProperties().getProperty('FOLDER_ID'));
  const blob = Utilities.newBlob(Utilities.base64Decode(photo.data), photo.mime || 'image/jpeg', name + '-' + Date.now() + '.jpg');
  const file = folder.createFile(blob);
  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  return file.getId();
}

function publicDay_(r) {
  return {
    date: r.date, message: str_(r.message), photoId: str_(r.photoId),
    songTitle: str_(r.songTitle), songUrl: str_(r.songUrl), dateIdea: str_(r.dateIdea)
  };
}

function settings_() {
  const out = {};
  rows_('Settings').forEach(r => {
    out[r.key] = r.value instanceof Date ? Utilities.formatDate(r.value, tz_(), 'yyyy-MM-dd') : r.value;
  });
  return out;
}

function setSetting_(key, value) {
  const sheet = sh_('Settings');
  const row = rows_('Settings').find(r => r.key === key);
  if (row) sheet.getRange(row._row, 2).setValue(safe_(value));
  else sheet.appendRow([key, safe_(value)]);
}

function sheet_(name, headers, textDates) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(name) || ss.insertSheet(name);
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(headers);
    sheet.setFrozenRows(1);
  }
  if (textDates) sheet.getRange('A:A').setNumberFormat('@');
  return sheet;
}

function sh_(name) {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name);
  if (!sheet) throw new Error('Run setup() first');
  return sheet;
}

function rows_(name) {
  const values = sh_(name).getDataRange().getValues();
  const headers = values.shift() || [];
  return values.map((r, i) => {
    const o = { _row: i + 2 };
    headers.forEach((h, j) => {
      let v = r[j];
      if (h === 'date' && v instanceof Date) v = Utilities.formatDate(v, tz_(), 'yyyy-MM-dd');
      o[h] = v;
    });
    return o;
  }).filter(o => name !== 'Days' && name !== 'Opened' ? true : validDate_(o.date));
}

function indexBy_(list, key) {
  const o = {};
  list.forEach(x => { o[x[key]] = x; });
  return o;
}

function tz_() { return Session.getScriptTimeZone(); }
function today_() { return Utilities.formatDate(new Date(), tz_(), 'yyyy-MM-dd'); }

function addDays_(s, n) {
  const d = new Date(s + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function validDate_(s) { return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s); }
function hash_(s) { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; }
function str_(v) { return v == null ? '' : String(v); }
function safe_(v) { const s = str_(v).trim(); return /^[=+\-@]/.test(s) ? "'" + s : s; }
function pin_(b) { if (String(b.pin) !== ADMIN_PIN) throw new Error('Wrong PIN'); }

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
