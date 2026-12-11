/**
 * Glitch importer — the games registry.
 *
 * Every source names an app differently, so each game keeps all of its identifiers:
 *   storeId      Android package name, or the numeric App Store ID on iOS (AdMob, MAX and Google Ads use this)
 *   bundleId     iOS bundle ID (MAX and Google Analytics use this)
 *   admobAppId   ca-app-pub-…~…
 *   ga4StreamId  Google Analytics data stream
 * Games the importer has not seen before are added automatically, so no revenue or spend is dropped.
 */
function gameKey_(platform, storeId) {
  return (platform === 'iOS' ? 'ios' : 'android') + '_' + String(storeId).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
}
function platformName_(p) {
  p = String(p || '').toLowerCase();
  return (p === 'ios' || p === 'iphone' || p === 'apple_app_store') ? 'iOS' : 'Android';
}
function loadRegistry_() {
  const reg = { games: [], byKey: {}, byStore: {}, byBundle: {}, byAdmob: {}, byStream: {}, dirty: {} };
  fsList_('games').forEach(function (g) { g.gameKey = g.gameKey || g.id; delete g.id; reg.games.push(g); indexGame_(reg, g); });
  return reg;
}
function indexGame_(reg, g) {
  reg.byKey[g.gameKey] = g;
  if (g.storeId) reg.byStore[g.platform + '|' + String(g.storeId).toLowerCase()] = g;
  if (g.bundleId) reg.byBundle[g.platform + '|' + String(g.bundleId).toLowerCase()] = g;
  if (g.admobAppId) reg.byAdmob[g.admobAppId] = g;
  if (g.ga4StreamId) reg.byStream[String(g.ga4StreamId)] = g;
}
function findGame_(reg, platform, ids) {
  if (ids.admobAppId && reg.byAdmob[ids.admobAppId]) return reg.byAdmob[ids.admobAppId];
  const names = [ids.storeId, ids.bundleId].filter(Boolean).map(function (x) { return platform + '|' + String(x).toLowerCase(); });
  for (let i = 0; i < names.length; i++) { const g = reg.byStore[names[i]] || reg.byBundle[names[i]]; if (g) return g; }
  return null;
}
/** Remember a change so saveRegistry_ writes only the fields the importer set. */
function touchGame_(reg, g, fields) {
  const d = reg.dirty[g.gameKey] || (reg.dirty[g.gameKey] = {});
  Object.keys(fields).forEach(function (k) { g[k] = fields[k]; d[k] = fields[k]; });
  indexGame_(reg, g);
}
/** Find the game for an app, filling in identifiers we did not have; add the game if it is new. */
function ensureGame_(reg, platform, ids, name, source) {
  let g = findGame_(reg, platform, ids);
  if (!g) {
    const storeId = ids.storeId || ids.bundleId || '';
    if (!storeId && !ids.admobAppId) return null;
    const key = storeId ? gameKey_(platform, storeId) : gameKey_(platform, 'admob_' + String(ids.admobAppId).split('~').pop());
    g = reg.byKey[key];
    if (!g) {
      g = { gameKey: key }; reg.games.push(g);
      touchGame_(reg, g, { gameKey: key, name: name || storeId || key, platform: platform, storeId: ids.storeId || '', status: 'active', source: source, createdAt: new Date().toISOString() });
    }
  }
  const add = {};
  if (ids.admobAppId && !g.admobAppId) add.admobAppId = ids.admobAppId;
  if (ids.bundleId && !g.bundleId && platform === 'iOS') add.bundleId = ids.bundleId;
  if (ids.storeId && !g.storeId) add.storeId = ids.storeId;
  if (Object.keys(add).length) touchGame_(reg, g, add);
  return g;
}
function saveRegistry_(reg) {
  const writes = Object.keys(reg.dirty).map(function (key) { return fsWrite_('games/' + key, reg.dirty[key], true); });
  fsCommit_(writes); reg.dirty = {};
  return writes.length;
}

/** The Analytics properties to read: the IDs in Config.gs, or every property this account can see. */
let ga4PropertyCache_ = null;
function ga4Properties_() {
  if (ga4PropertyCache_) return ga4PropertyCache_;
  const cfg = CONFIG.GA4_PROPERTY_IDS, out = [];
  if (Array.isArray(cfg)) cfg.forEach(function (id) { out.push({ id: String(id), name: '' }); });
  else if (cfg === 'all') {
    let pageToken = '';
    do {
      const res = googleFetch_('https://analyticsadmin.googleapis.com/v1beta/accountSummaries?pageSize=200' + (pageToken ? '&pageToken=' + encodeURIComponent(pageToken) : ''));
      (res.accountSummaries || []).forEach(function (a) { (a.propertySummaries || []).forEach(function (p) { out.push({ id: String(p.property).split('/').pop(), name: p.displayName || '' }); }); });
      pageToken = res.nextPageToken || '';
    } while (pageToken);
  }
  ga4PropertyCache_ = out;
  return out;
}
function ga4Enabled_() { const c = CONFIG.GA4_PROPERTY_IDS; return c === 'all' || (Array.isArray(c) && c.length > 0); }
/** The bundle ID behind a numeric App Store ID, or '' when Apple does not return one. */
function lookupBundle_(storeId) {
  if (!/^\d+$/.test(String(storeId || ''))) return '';
  try { const hit = (fetchJson_('https://itunes.apple.com/lookup?id=' + storeId).results || [])[0]; return (hit && hit.bundleId) || ''; }
  catch (e) { Logger.log('Bundle ID lookup failed for ' + storeId + ': ' + e.message); return ''; }
}

/** Add every app in the AdMob account to the registry. */
function discoverAdMobApps_(reg) {
  if (!CONFIG.ADMOB_PUBLISHER_ID) return 0;
  let pageToken = '', count = 0;
  do {
    const res = googleFetch_('https://admob.googleapis.com/v1/accounts/' + CONFIG.ADMOB_PUBLISHER_ID + '/apps?pageSize=1000' + (pageToken ? '&pageToken=' + encodeURIComponent(pageToken) : ''));
    (res.apps || []).forEach(function (app) {
      const linked = app.linkedAppInfo || {}, manual = app.manualAppInfo || {}, platform = platformName_(app.platform);
      const ids = { storeId: linked.appStoreId || '', admobAppId: app.appId };
      // an iOS game first seen through Analytics is known by bundle ID only, so fetch it before matching
      if (platform === 'iOS' && ids.storeId && !findGame_(reg, platform, ids)) ids.bundleId = lookupBundle_(ids.storeId);
      if (ensureGame_(reg, platform, ids, linked.displayName || manual.displayName, 'admob')) count++;
    });
    pageToken = res.nextPageToken || '';
  } while (pageToken);
  return count;
}
/** iOS games are known by App Store ID; look up their bundle ID so MAX and Analytics rows match. */
function fillBundleIds_(reg) {
  reg.games.forEach(function (g) {
    if (g.platform !== 'iOS' || g.bundleId) return;
    const bundle = lookupBundle_(g.storeId);
    if (bundle) touchGame_(reg, g, { bundleId: bundle });
  });
}
/**
 * Link each Google Analytics app data stream to its game by package name or bundle ID.
 * An app that no other source has reported yet is added as a new game, named after its Firebase project.
 */
function linkGa4Streams_(reg) {
  let linked = 0, added = 0; const failed = [];
  ga4Properties_().forEach(function (prop) {
    try {
      let pageToken = '';
      do {
        const res = googleFetch_('https://analyticsadmin.googleapis.com/v1beta/properties/' + prop.id + '/dataStreams?pageSize=200' + (pageToken ? '&pageToken=' + encodeURIComponent(pageToken) : ''));
        (res.dataStreams || []).forEach(function (s) {
          const android = s.androidAppStreamData, ios = s.iosAppStreamData; if (!android && !ios) return;
          const platform = android ? 'Android' : 'iOS', appName = android ? android.packageName : ios.bundleId, streamId = s.name.split('/').pop();
          if (!appName) return;
          const ids = android ? { storeId: appName } : { bundleId: appName };
          let g = findGame_(reg, platform, ids);
          if (!g) { g = ensureGame_(reg, platform, ids, prop.name || s.displayName || appName, 'analytics'); added++; }
          if (String(g.ga4StreamId || '') !== streamId || String(g.ga4PropertyId || '') !== prop.id) touchGame_(reg, g, { ga4StreamId: streamId, ga4PropertyId: prop.id });
          linked++;
        });
        pageToken = res.nextPageToken || '';
      } while (pageToken);
    } catch (e) { failed.push(prop.id); Logger.log('Could not read the streams of Analytics property ' + prop.id + ': ' + e.message); }
  });
  return { linked: linked, added: added, failed: failed };
}
/** Refresh the registry from every source that can list apps. Safe to run at any time. */
function discoverGames() {
  const reg = loadRegistry_();
  const found = discoverAdMobApps_(reg);
  fillBundleIds_(reg);
  const ga = ga4Enabled_() ? linkGa4Streams_(reg) : { linked: 0, added: 0, failed: [] };
  const saved = saveRegistry_(reg);
  Logger.log('Games: ' + reg.games.length + ' in the registry, ' + found + ' seen in AdMob, ' + ga.linked + ' linked to Analytics streams (' + ga.added + ' new from Analytics), ' + saved + ' updated.' + (ga.failed.length ? ' Unreadable properties: ' + ga.failed.join(', ') : ''));
  return reg;
}
