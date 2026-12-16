/**
 * Glitch importer — entry points. Run these from the Apps Script editor's function menu.
 *
 *   setup()            first run: checks settings, makes you Super Admin, finds your games,
 *                      schedules the import and runs it once
 *   runImport()        what the schedule runs: re-imports the last few days from every source
 *   backfill()         loads history (BACKFILL_DAYS); continues by itself if it runs out of time
 *   discoverGames()    refreshes the games registry (in Games.gs)
 *   testConnections()  tries each source and logs what works, without writing data
 */
const SOURCES_ = [
  { id: 'adMob', name: 'AdMob', on: function () { return !!CONFIG.ADMOB_PUBLISHER_ID; }, run: importAdMob_ },
  { id: 'max', name: 'AppLovin MAX', on: function () { return !!PropertiesService.getScriptProperties().getProperty('MAX_REPORT_KEY'); }, run: importMax_ },
  { id: 'googleAds', name: 'Google Ads', on: function () { return (CONFIG.GOOGLE_ADS_CUSTOMER_IDS || []).length > 0; }, run: importGoogleAds_ },
  { id: 'firebase', name: 'Firebase / Google Analytics', on: ga4Enabled_, run: importGa4_ },
  { id: 'engagement', name: 'Engagement (Firebase Analytics)', on: ga4Enabled_, run: importEngagement_ }
];

function checkConfig_() {
  if (!CONFIG.FIREBASE_PROJECT_ID || CONFIG.FIREBASE_PROJECT_ID === 'your-firebase-project-id') throw new Error('Set FIREBASE_PROJECT_ID in Config.gs first.');
  if (!SOURCES_.some(function (s) { return s.on(); })) throw new Error('No source is set up yet. Add at least one ID in Config.gs, or the MAX_REPORT_KEY script property.');
}
/** Import one date range from every source that is set up. One failing source does not stop the others. */
function importRange_(start, end) {
  const reg = loadRegistry_(), summary = [];
  SOURCES_.forEach(function (s) {
    if (!s.on()) { writeSync_(s.id, 'skipped', 0, '', '', 'Not set up in the importer'); summary.push(s.name + ': not set up'); return; }
    try {
      const res = s.run(reg, start, end);
      saveRegistry_(reg);
      writeSync_(s.id, 'ok', res.records, start, end, res.note);
      summary.push(s.name + ': ' + res.records + ' rows' + (res.note ? ' (' + res.note + ')' : ''));
    } catch (e) {
      writeSync_(s.id, 'error', 0, start, end, String(e.message || e).slice(0, 400));
      summary.push(s.name + ': FAILED — ' + (e.message || e));
    }
  });
  try { saveRegistry_(reg); } catch (e) { summary.push('Games registry: FAILED to save — ' + (e.message || e)); }
  Logger.log('Import ' + start + ' to ' + end + '\n' + summary.join('\n'));
  return summary;
}
function runImport() {
  checkConfig_();
  const today = todayIso_(), props = PropertiesService.getScriptProperties();
  if (props.getProperty('LAST_DISCOVERY') !== today) {      // once a day, pick up new apps and new Firebase projects
    try { discoverGames(); props.setProperty('LAST_DISCOVERY', today); } catch (e) { Logger.log('Game discovery failed: ' + (e.message || e)); }
  }
  return importRange_(addDays_(today, -Math.max(0, CONFIG.LOOKBACK_DAYS)), today);
}
/** Load history a week at a time. If the six-minute limit gets close, it schedules itself to carry on. */
function backfill() {
  checkConfig_();
  const props = PropertiesService.getScriptProperties(), today = todayIso_(), began = Date.now();
  let cursor = props.getProperty('BACKFILL_CURSOR') || addDays_(today, -Math.max(1, CONFIG.BACKFILL_DAYS));
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'backfill') ScriptApp.deleteTrigger(t); });
  while (cursor <= today) {
    const end = addDays_(cursor, 3) > today ? today : addDays_(cursor, 3);
    importRange_(cursor, end);
    cursor = addDays_(end, 1);
    props.setProperty('BACKFILL_CURSOR', cursor);
    if (cursor <= today && Date.now() - began > 200000) {
      ScriptApp.newTrigger('backfill').timeBased().after(60000).create();
      Logger.log('Backfill paused at ' + cursor + ' and will continue by itself in about a minute.');
      return;
    }
  }
  props.deleteProperty('BACKFILL_CURSOR');
  Logger.log('Backfill finished.');
}
function installTriggers() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'runImport') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('runImport').timeBased().everyHours(Math.max(1, CONFIG.IMPORT_EVERY_HOURS)).create();
  Logger.log('The import now runs every ' + CONFIG.IMPORT_EVERY_HOURS + ' hours.');
}
/** Make sure the people who should be able to open the dashboard first are on the access list. */
function ensureAdmins_() {
  const roles = {}, allowed = ['Super Admin', 'Admin', 'Manager', 'Viewer'];
  Object.keys(CONFIG.FIRST_USERS || {}).forEach(function (raw) { const role = CONFIG.FIRST_USERS[raw]; roles[String(raw).trim().toLowerCase()] = allowed.indexOf(role) >= 0 ? role : 'Viewer'; });
  roles[String(Session.getEffectiveUser().getEmail()).trim().toLowerCase()] = 'Super Admin';
  const writes = [];
  Object.keys(roles).forEach(function (email) {
    if (!email || fsGet_('users/' + email)) return;         // never overwrite an existing person
    const role = roles[email];
    writes.push(fsWrite_('users/' + email, { email: email, name: email, role: role, allGames: role === 'Super Admin' || role === 'Admin', teamIds: [], gameKeys: [], status: 'active' }, false));
  });
  fsCommit_(writes);
  return writes.length;
}
function setup() {
  checkConfig_();
  const added = ensureAdmins_();
  Logger.log(added ? added + ' person/people added to the access list.' : 'Access list is already set up.');
  discoverGames();
  PropertiesService.getScriptProperties().setProperty('LAST_DISCOVERY', todayIso_());
  installTriggers();
  runImport();
  Logger.log('Setup finished. Run backfill() next to load history.');
}
/** Try each source with a tiny request and log the outcome. Writes nothing. */
function testConnections() {
  const today = todayIso_(), yesterday = addDays_(today, -1), log = [];
  const attempt = function (name, on, fn) { if (!on) { log.push(name + ': not set up'); return; } try { log.push(name + ': OK — ' + fn()); } catch (e) { log.push(name + ': FAILED — ' + (e.message || e)); } };
  attempt('Firestore', true, function () { return fsList_('games').length + ' game(s) in the registry'; });
  attempt('AdMob', !!CONFIG.ADMOB_PUBLISHER_ID, function () { return (googleFetch_('https://admob.googleapis.com/v1/accounts/' + CONFIG.ADMOB_PUBLISHER_ID + '/apps?pageSize=5').apps || []).length + ' app(s) listed'; });
  attempt('AppLovin MAX', SOURCES_[1].on(), function () { const r = fetchJson_('https://r.applovin.com/maxReport?api_key=' + encodeURIComponent(PropertiesService.getScriptProperties().getProperty('MAX_REPORT_KEY')) + '&start=' + yesterday + '&end=' + yesterday + '&columns=day,estimated_revenue&format=json'); return 'yesterday: $' + (((r.results || [])[0] || {}).estimated_revenue || 0); });
  attempt('Google Ads', SOURCES_[2].on(), function () { return (CONFIG.GOOGLE_ADS_CUSTOMER_IDS || []).map(function (id) { id = String(id).replace(/\D/g, ''); const c = (adsSearch_(id, 'SELECT customer.descriptive_name, customer.currency_code FROM customer LIMIT 1')[0] || {}).customer || {}; return id + ' ' + (c.descriptiveName || '') + ' (' + (c.currencyCode || '?') + ')'; }).join(', '); });
  attempt('Google Analytics', SOURCES_[3].on(), function () { const list = ga4Properties_(); return list.length + ' propert' + (list.length === 1 ? 'y' : 'ies') + (list.length ? ': ' + list.slice(0, 30).map(function (p) { return p.name || p.id; }).join(', ') : ''); });
  Logger.log(log.join('\n'));
  return log;
}
