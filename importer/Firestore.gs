/**
 * Glitch importer — HTTP and Firestore helpers.
 * Writes go through the Firestore REST API with the script owner's Google credentials, which
 * act as an admin and are not limited by the security rules that apply to the website.
 */
function fetchJson_(url, options, allow404) {
  const res = UrlFetchApp.fetch(url, Object.assign({ muteHttpExceptions: true }, options || {}));
  const code = res.getResponseCode(), text = res.getContentText();
  if (code === 404 && allow404) return null;
  if (code < 200 || code >= 300) throw new Error('HTTP ' + code + ' from ' + url.split('?')[0] + ': ' + text.slice(0, 500));
  return text ? JSON.parse(text) : {};
}
function googleFetch_(url, method, body, headers, allow404) {
  const options = { method: method || 'get', headers: Object.assign({ Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, headers || {}) };
  if (body) { options.contentType = 'application/json'; options.payload = JSON.stringify(body); }
  return fetchJson_(url, options, allow404);
}

function fsRoot_() { return 'projects/' + CONFIG.FIREBASE_PROJECT_ID + '/databases/(default)/documents'; }
function fsUrl_() { return 'https://firestore.googleapis.com/v1/' + fsRoot_(); }

function fsValue_(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) && Math.abs(v) < 9e15 ? { integerValue: String(v) } : { doubleValue: v };
  if (typeof v === 'string') return { stringValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(fsValue_) } };
  return { mapValue: { fields: fsFields_(v) } };
}
function fsFields_(obj) {
  const fields = {};
  Object.keys(obj).forEach(function (k) { if (obj[k] !== undefined) fields[k] = fsValue_(obj[k]); });
  return fields;
}
function fsPlain_(value) {
  if ('stringValue' in value) return value.stringValue;
  if ('integerValue' in value) return Number(value.integerValue);
  if ('doubleValue' in value) return Number(value.doubleValue);
  if ('booleanValue' in value) return value.booleanValue;
  if ('timestampValue' in value) return value.timestampValue;
  if ('arrayValue' in value) return (value.arrayValue.values || []).map(fsPlain_);
  if ('mapValue' in value) return fsPlainFields_(value.mapValue.fields || {});
  return null;
}
function fsPlainFields_(fields) {
  const out = {};
  Object.keys(fields || {}).forEach(function (k) { out[k] = fsPlain_(fields[k]); });
  return out;
}

/** Every document in a collection, as plain objects with an `id`. */
function fsList_(collection) {
  const out = []; let pageToken = '';
  do {
    const res = googleFetch_(fsUrl_() + '/' + collection + '?pageSize=300' + (pageToken ? '&pageToken=' + encodeURIComponent(pageToken) : ''));
    (res.documents || []).forEach(function (d) { const o = fsPlainFields_(d.fields); o.id = d.name.split('/').pop(); out.push(o); });
    pageToken = res.nextPageToken || '';
  } while (pageToken);
  return out;
}
/** One document as a plain object, or null when it does not exist. */
function fsGet_(path) {
  const res = googleFetch_(fsUrl_() + '/' + path, 'get', null, null, true);
  return res ? fsPlainFields_(res.fields) : null;
}
/** A write for fsCommit_. With merge, only the fields present in `data` are replaced. */
function fsWrite_(path, data, merge) {
  const write = { update: { name: fsRoot_() + '/' + path, fields: fsFields_(data) } };
  if (merge) write.updateMask = { fieldPaths: Object.keys(data).filter(function (k) { return data[k] !== undefined; }) };
  return write;
}
/** Send writes in batches that stay well inside Firestore's request limits. */
function fsCommit_(writes) {
  let batch = [], size = 0;
  const flush = function () {
    if (!batch.length) return;
    googleFetch_('https://firestore.googleapis.com/v1/projects/' + CONFIG.FIREBASE_PROJECT_ID + '/databases/(default)/documents:commit', 'post', { writes: batch });
    batch = []; size = 0;
  };
  writes.forEach(function (w) {
    const bytes = JSON.stringify(w).length;
    if (batch.length >= 200 || size + bytes > 3500000) flush();
    batch.push(w); size += bytes;
  });
  flush();
}

/* ---------- dates ---------- */
function todayIso_() { return Utilities.formatDate(new Date(), CONFIG.TIMEZONE || 'Etc/UTC', 'yyyy-MM-dd'); }
function addDays_(iso, n) { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
function eachDay_(start, end) { const out = []; for (let d = start; d <= end; d = addDays_(d, 1)) out.push(d); return out; }
function ymd_(iso) { const p = iso.split('-'); return { year: Number(p[0]), month: Number(p[1]), day: Number(p[2]) }; }
function round_(n, digits) { const f = Math.pow(10, digits); return Math.round((Number(n) || 0) * f) / f; }

/* ---------- daily documents ---------- */
/**
 * Collects rows per game per day, adding up rows that share the same key.
 * acc[date + '|' + gameKey][rowKey] = row (an array; `sumFrom` marks where the numbers start).
 */
function addRow_(acc, date, gameKey, rowKey, row, sumFrom) {
  const id = date + '|' + gameKey, doc = acc[id] || (acc[id] = {}), cur = doc[rowKey];
  if (!cur) { doc[rowKey] = row; return; }
  for (let i = sumFrom; i < row.length; i++) if (typeof row[i] === 'number') cur[i] += row[i];
}
/** Rows as one compact JSON string. If a day is unusually large, small countries are merged into "ZZ". */
function packRows_(rows, countryIndex, valueIndex, sumFrom) {
  let json = JSON.stringify(rows);
  if (json.length <= 900000) return json;
  const byCountry = {};
  rows.forEach(function (r) { byCountry[r[countryIndex]] = (byCountry[r[countryIndex]] || 0) + r[valueIndex]; });
  const keep = {};
  Object.keys(byCountry).sort(function (a, b) { return byCountry[b] - byCountry[a]; }).slice(0, 40).forEach(function (c) { keep[c] = true; });
  const merged = {};
  rows.forEach(function (r) {
    const row = r.slice(); if (!keep[row[countryIndex]]) row[countryIndex] = 'ZZ';
    const key = row.slice(0, sumFrom).join('|');
    if (!merged[key]) { merged[key] = row; return; }
    for (let i = sumFrom; i < row.length; i++) if (typeof row[i] === 'number') merged[key][i] += row[i];
  });
  return JSON.stringify(Object.keys(merged).map(function (k) { return merged[k]; }));
}
/** Write one source's rows into the per-game daily documents, leaving the other sources' fields alone. */
function writeDaily_(field, acc, pack) {
  const now = new Date().toISOString(), writes = []; let records = 0;
  Object.keys(acc).forEach(function (id) {
    const parts = id.split('|'), rows = Object.keys(acc[id]).map(function (k) { return acc[id][k]; });
    records += rows.length;
    const data = { date: parts[0], gameKey: parts[1], updatedAt: now };
    data[field] = pack ? pack(rows) : rows;
    writes.push(fsWrite_('daily/' + parts[0] + '_' + parts[1], data, true));
  });
  fsCommit_(writes);
  return records;
}
function writeSync_(id, status, records, start, end, message) {
  fsCommit_([fsWrite_('sync/' + id, { status: status, records: records || 0, lastSync: new Date().toISOString(), rangeStart: start || '', rangeEnd: end || '', message: message || '' }, false)]);
}
