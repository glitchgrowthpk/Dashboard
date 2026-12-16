/**
 * Glitch importer — one function per source. Each returns { records, note } and writes its own
 * field into the per-game daily documents:
 *   admob / max  [country, network, revenue, impressions]
 *   ads          [country, campaignId, campaignName, spend, installs, clicks, impressions, network]
 *   fb           { adRevenue, iapRevenue, totalRevenue, activeUsers, newUsers }
 */

/* ---------- AdMob ---------- */
function admobMetric_(v, micros) {
  if (!v) return 0;
  if (v.microsValue !== undefined) return Number(v.microsValue) / 1e6;
  if (v.micros_value !== undefined) return Number(v.micros_value) / 1e6;
  if (v.integerValue !== undefined) return Number(v.integerValue) / (micros ? 1e6 : 1);
  if (v.doubleValue !== undefined) return Number(v.doubleValue);
  const dec = v.decimalValue !== undefined ? v.decimalValue : v.decimal_value;
  return dec !== undefined ? Number(dec) / (micros ? 1e6 : 1) : 0;
}
function importAdMob_(reg, start, end) {
  const acc = {}, url = 'https://admob.googleapis.com/v1/accounts/' + CONFIG.ADMOB_PUBLISHER_ID + '/mediationReport:generate';
  eachDay_(start, end).forEach(function (day) {         // one request per day keeps each report under the 100,000-row cap
    const res = googleFetch_(url, 'post', { reportSpec: {
      dateRange: { startDate: ymd_(day), endDate: ymd_(day) },
      dimensions: ['DATE', 'APP', 'COUNTRY', 'AD_SOURCE', 'PLATFORM'],
      metrics: ['ESTIMATED_EARNINGS', 'IMPRESSIONS'],
      localizationSettings: { currencyCode: 'USD', languageCode: 'en-US' },
      maxReportRows: 100000
    } });
    (Array.isArray(res) ? res : [res]).forEach(function (item) {
      const row = item.row; if (!row) return;
      const d = row.dimensionValues || {}, m = row.metricValues || {};
      const revenue = admobMetric_(m.ESTIMATED_EARNINGS, true), impressions = admobMetric_(m.IMPRESSIONS, false);
      if (!revenue && !impressions) return;
      const app = d.APP || {}, g = ensureGame_(reg, platformName_((d.PLATFORM || {}).value), { admobAppId: app.value }, app.displayLabel, 'admob');
      if (!g) return;
      const raw = String((d.DATE || {}).value || ''), date = raw.length === 8 ? raw.slice(0, 4) + '-' + raw.slice(4, 6) + '-' + raw.slice(6, 8) : day;
      const country = (d.COUNTRY || {}).value || 'ZZ', network = (d.AD_SOURCE || {}).displayLabel || (d.AD_SOURCE || {}).value || 'AdMob Network';
      addRow_(acc, date, g.gameKey, country + '|' + network, [country, network, revenue, impressions], 2);
    });
  });
  Object.keys(acc).forEach(function (id) { Object.keys(acc[id]).forEach(function (k) { acc[id][k][2] = round_(acc[id][k][2], 6); }); });
  return { records: writeDaily_('admob', acc, function (rows) { return packRows_(rows, 0, 2, 2); }), note: '' };
}

/* ---------- AppLovin MAX ---------- */
function importMax_(reg, start, end) {
  const key = PropertiesService.getScriptProperties().getProperty('MAX_REPORT_KEY');
  const earliest = addDays_(todayIso_(), -44);            // the API serves the last 45 days only
  if (start < earliest) start = earliest;
  const dropGoogle = CONFIG.MAX_EXCLUDE_GOOGLE && !!CONFIG.ADMOB_PUBLISHER_ID, acc = {}, limit = 50000; let dropped = 0;
  eachDay_(start, end).forEach(function (day) {
    for (let offset = 0; ; offset += limit) {
      const res = fetchJson_('https://r.applovin.com/maxReport?api_key=' + encodeURIComponent(key) + '&start=' + day + '&end=' + day +
        '&columns=day,application,package_name,platform,store_id,country,network,estimated_revenue,impressions&format=json&not_zero=1&limit=' + limit + '&offset=' + offset);
      const rows = res.results || [];
      rows.forEach(function (r) {
        const network = String(r.network || 'Unknown');
        if (dropGoogle && /google|admob/i.test(network)) { dropped += Number(r.estimated_revenue) || 0; return; }
        const platform = platformName_(r.platform), store = String(r.store_id || ''), pkg = String(r.package_name || '');
        const g = ensureGame_(reg, platform, platform === 'iOS' ? { storeId: /^\d+$/.test(store) ? store : '', bundleId: pkg || store } : { storeId: store || pkg }, r.application, 'max');
        if (!g) return;
        const country = String(r.country || 'ZZ').toUpperCase();
        addRow_(acc, r.day || day, g.gameKey, country + '|' + network, [country, network, Number(r.estimated_revenue) || 0, Number(r.impressions) || 0], 2);
      });
      if (rows.length < limit) break;
    }
  });
  Object.keys(acc).forEach(function (id) { Object.keys(acc[id]).forEach(function (k) { acc[id][k][2] = round_(acc[id][k][2], 6); }); });
  return { records: writeDaily_('max', acc, function (rows) { return packRows_(rows, 0, 2, 2); }), note: dropGoogle ? 'Google networks left out ($' + round_(dropped, 2) + '), counted through AdMob instead' : '' };
}

/* ---------- Google Ads ---------- */
function adsSearch_(customerId, query) {
  const url = 'https://googleads.googleapis.com/' + CONFIG.GOOGLE_ADS_API_VERSION + '/customers/' + customerId + '/googleAds:search';
  const headers = {}; if (CONFIG.GOOGLE_ADS_LOGIN_CUSTOMER_ID) headers['login-customer-id'] = String(CONFIG.GOOGLE_ADS_LOGIN_CUSTOMER_ID);
  const out = []; let pageToken = '';
  do {
    const body = { query: query }; if (pageToken) body.pageToken = pageToken;
    const res = googleFetch_(url, 'post', body, headers);
    (res.results || []).forEach(function (r) { out.push(r); });
    pageToken = res.nextPageToken || '';
  } while (pageToken);
  return out;
}
/** Google Ads location IDs (2840) to ISO country codes (US). Cached for six hours. */
function adsCountries_(customerId) {
  const cache = CacheService.getScriptCache(), hit = cache.get('adsCountries');
  if (hit) return JSON.parse(hit);
  const map = {};
  adsSearch_(customerId, "SELECT geo_target_constant.id, geo_target_constant.country_code FROM geo_target_constant WHERE geo_target_constant.target_type = 'Country'")
    .forEach(function (r) { const g = r.geoTargetConstant || {}; if (g.id && g.countryCode) map[String(g.id)] = g.countryCode; });
  cache.put('adsCountries', JSON.stringify(map), 21600);
  return map;
}
/**
 * Turn the Google Ads query results into spend rows. Kept free of network calls so it can be tested.
 * totals / geo rows: { date, cid, country?, cost, clicks, impressions, conversions }
 * installs rows:     { date, cid, country?, installs }  (null when that query was not available)
 */
function buildAdsRows_(campaigns, totals, geo, installTotals, installGeo, fx) {
  const key = function (r) { return r.date + '|' + r.cid; }, geoBy = {}, instBy = {}, instGeoBy = {}, out = [];
  geo.forEach(function (r) { const k = key(r), m = geoBy[k] || (geoBy[k] = {}), c = m[r.country] || (m[r.country] = { cost: 0, clicks: 0, impressions: 0, conversions: 0 }); c.cost += r.cost; c.clicks += r.clicks; c.impressions += r.impressions; c.conversions += r.conversions; });
  (installTotals || []).forEach(function (r) { instBy[key(r)] = (instBy[key(r)] || 0) + r.installs; });
  (installGeo || []).forEach(function (r) { const m = instGeoBy[key(r)] || (instGeoBy[key(r)] = {}); m[r.country] = (m[r.country] || 0) + r.installs; });
  const sumBy = {};
  totals.forEach(function (r) { const k = key(r), t = sumBy[k] || (sumBy[k] = { date: r.date, cid: r.cid, cost: 0, clicks: 0, impressions: 0, conversions: 0 }); t.cost += r.cost; t.clicks += r.clicks; t.impressions += r.impressions; t.conversions += r.conversions; });
  Object.keys(sumBy).forEach(function (k) {
    const t = sumBy[k], camp = campaigns[t.cid]; if (!camp || !camp.gameKey) return;
    const installs = installTotals ? (instBy[k] || 0) : t.conversions;
    if (!t.cost && !installs && !t.clicks) return;
    const countries = geoBy[k] || {}, names = Object.keys(countries), geoCost = names.reduce(function (a, c) { return a + countries[c].cost; }, 0);
    if (!names.length || geoCost <= 0) {
      out.push({ date: t.date, gameKey: camp.gameKey, row: ['ALL', t.cid, camp.name, round_(t.cost * fx, 4), round_(installs, 2), t.clicks, t.impressions, 'Google Ads'] });
      return;
    }
    const exact = installGeo && instGeoBy[k], conv = names.reduce(function (a, c) { return a + countries[c].conversions; }, 0);
    const exactSum = exact ? Object.keys(exact).reduce(function (a, c) { return a + exact[c]; }, 0) : 0;
    names.forEach(function (c) {
      const g = countries[c], share = g.cost / geoCost;
      // installs per country: the exact per-country count when available (scaled to the campaign total),
      // otherwise split by conversions, otherwise by spend
      const inst = exact && exactSum > 0 ? (exact[c] || 0) * installs / exactSum : conv > 0 ? installs * g.conversions / conv : installs * share;
      out.push({ date: t.date, gameKey: camp.gameKey, row: [c, t.cid, camp.name, round_(t.cost * share * fx, 4), round_(inst, 2), g.clicks, g.impressions, 'Google Ads'] });
    });
  });
  return out;
}
function importGoogleAds_(reg, start, end) {
  const acc = {}, notes = []; let skipped = 0;
  const between = "segments.date BETWEEN '" + start + "' AND '" + end + "'";
  const metric = function (r) { const m = r.metrics || {}; return { cost: Number(m.costMicros || 0) / 1e6, clicks: Number(m.clicks || 0), impressions: Number(m.impressions || 0), conversions: Number(m.conversions || 0) }; };
  (CONFIG.GOOGLE_ADS_CUSTOMER_IDS || []).forEach(function (rawId) {
    const customerId = String(rawId).replace(/\D/g, '');
    const currency = ((adsSearch_(customerId, 'SELECT customer.currency_code FROM customer LIMIT 1')[0] || {}).customer || {}).currencyCode || 'USD';
    let fx = 1;
    if (currency !== 'USD') { fx = Number((CONFIG.GOOGLE_ADS_FX_TO_USD || {})[customerId]) || 0; if (!fx) { fx = 1; notes.push('Account ' + customerId + ' bills in ' + currency + ' and has no rate in GOOGLE_ADS_FX_TO_USD, so its spend is not converted'); } }
    const countryOf = adsCountries_(customerId), campaigns = {};
    adsSearch_(customerId, 'SELECT campaign.id, campaign.name, campaign.app_campaign_setting.app_id, campaign.app_campaign_setting.app_store FROM campaign').forEach(function (r) {
      const c = r.campaign || {}, app = c.appCampaignSetting || {}, id = String(c.id);
      let gameKey = (CONFIG.GOOGLE_ADS_CAMPAIGN_GAMES || {})[id] || '';
      if (!gameKey && app.appId) { const g = ensureGame_(reg, platformName_(app.appStore), { storeId: String(app.appId) }, c.name, 'googleAds'); gameKey = g ? g.gameKey : ''; }
      campaigns[id] = { name: c.name || id, gameKey: gameKey };
    });
    const totals = adsSearch_(customerId, 'SELECT segments.date, campaign.id, metrics.cost_micros, metrics.clicks, metrics.impressions, metrics.conversions FROM campaign WHERE ' + between)
      .map(function (r) { return Object.assign({ date: r.segments.date, cid: String(r.campaign.id) }, metric(r)); });
    let geo = [];
    try {
      geo = adsSearch_(customerId, 'SELECT segments.date, campaign.id, geographic_view.country_criterion_id, metrics.cost_micros, metrics.clicks, metrics.impressions, metrics.conversions FROM geographic_view WHERE ' + between)
        .map(function (r) { return Object.assign({ date: r.segments.date, cid: String(r.campaign.id), country: countryOf[String((r.geographicView || {}).countryCriterionId)] || 'ZZ' }, metric(r)); });
    } catch (e) { notes.push('No country split for ' + customerId + ' (' + e.message.slice(0, 120) + ')'); }
    // Installs: primary conversions in the "download" category, the figure behind Cost / Install in Google Ads.
    // (all_conversions would also count secondary actions and overstate installs.) If refused, fall back to all primary conversions.
    let installTotals = null, installGeo = null;
    try {
      installTotals = adsSearch_(customerId, "SELECT segments.date, campaign.id, segments.conversion_action_category, metrics.conversions FROM campaign WHERE " + between + " AND segments.conversion_action_category = 'DOWNLOAD'")
        .map(function (r) { return { date: r.segments.date, cid: String(r.campaign.id), installs: Number((r.metrics || {}).conversions || 0) }; });
    } catch (e) { notes.push('Installs for ' + customerId + ' use all conversions (' + e.message.slice(0, 120) + ')'); }
    if (installTotals) {
      try {
        installGeo = adsSearch_(customerId, "SELECT segments.date, campaign.id, geographic_view.country_criterion_id, segments.conversion_action_category, metrics.conversions FROM geographic_view WHERE " + between + " AND segments.conversion_action_category = 'DOWNLOAD'")
          .map(function (r) { return { date: r.segments.date, cid: String(r.campaign.id), country: countryOf[String((r.geographicView || {}).countryCriterionId)] || 'ZZ', installs: Number((r.metrics || {}).conversions || 0) }; });
      } catch (e) { installGeo = null; }
    }
    const spendWithoutGame = totals.filter(function (t) { return t.cost > 0 && !(campaigns[t.cid] || {}).gameKey; });
    skipped += Object.keys(spendWithoutGame.reduce(function (a, t) { a[t.cid] = 1; return a; }, {})).length;
    buildAdsRows_(campaigns, totals, geo, installTotals, installGeo, fx).forEach(function (x) { addRow_(acc, x.date, x.gameKey, x.row[0] + '|' + x.row[1], x.row, 3); });
  });
  if (skipped) notes.push(skipped + ' campaign(s) with spend are not App campaigns and are not in GOOGLE_ADS_CAMPAIGN_GAMES, so they were left out');
  return { records: writeDaily_('ads', acc, function (rows) { return packRows_(rows, 0, 3, 3); }), note: notes.join('. ') };
}

/* ---------- Firebase / Google Analytics ---------- */
function importGa4_(reg, start, end) {
  const acc = {}, crash = {}, unknown = {}, failed = [], crashFailed = [], props = ga4Properties_(); let records = 0;
  props.forEach(function (prop) {
    const limit = 100000;
    try {                                                    // one unreadable property must not stop the others
    for (let offset = 0; ; offset += limit) {
      const res = googleFetch_('https://analyticsdata.googleapis.com/v1beta/properties/' + prop.id + ':runReport', 'post', {
        dateRanges: [{ startDate: start, endDate: end }],
        dimensions: [{ name: 'date' }, { name: 'streamId' }],
        metrics: [{ name: 'totalAdRevenue' }, { name: 'purchaseRevenue' }, { name: 'totalRevenue' }, { name: 'activeUsers' }, { name: 'newUsers' }],
        currencyCode: 'USD', limit: String(limit), offset: String(offset)
      });
      const rows = res.rows || [];
      rows.forEach(function (r) {
        const d = r.dimensionValues || [], m = (r.metricValues || []).map(function (x) { return Number(x.value) || 0; });
        const raw = String((d[0] || {}).value || ''), streamId = String((d[1] || {}).value || ''), g = reg.byStream[streamId];
        if (!g) { unknown[streamId] = 1; return; }
        const id = raw.slice(0, 4) + '-' + raw.slice(4, 6) + '-' + raw.slice(6, 8) + '|' + g.gameKey;
        const o = acc[id] || (acc[id] = { adRevenue: 0, iapRevenue: 0, totalRevenue: 0, activeUsers: 0, newUsers: 0 });
        o.adRevenue += m[0]; o.iapRevenue += m[1]; o.totalRevenue += m[2]; o.activeUsers += m[3]; o.newUsers += m[4];
      });
      if (rows.length < limit) break;
    }
    } catch (e) { failed.push(prop.id + ' (' + String(e.message || e).slice(0, 90) + ')'); return; }
    try { importCrashes_(reg, prop.id, start, end, crash); } catch (e) { crashFailed.push(prop.id + ' (' + String(e.message || e).slice(0, 90) + ')'); }
  });
  if (props.length && failed.length === props.length) throw new Error('No Analytics property could be read. First error: ' + failed[0]);
  const now = new Date().toISOString(), ids = {};
  Object.keys(acc).concat(Object.keys(crash)).forEach(function (id) { ids[id] = 1; });
  const writes = Object.keys(ids).map(function (id) {
    const p = id.split('|'), o = acc[id], data = { date: p[0], gameKey: p[1], updatedAt: now }; records++;
    if (o) data.fb = { adRevenue: round_(o.adRevenue, 4), iapRevenue: round_(o.iapRevenue, 4), totalRevenue: round_(o.totalRevenue, 4), activeUsers: o.activeUsers, newUsers: o.newUsers };
    if (crash[id]) data.crash = JSON.stringify(Object.keys(crash[id]).map(function (v) { return crash[id][v]; }));
    return fsWrite_('daily/' + p[0] + '_' + p[1], data, true);
  });
  fsCommit_(writes);
  const missing = Object.keys(unknown).length, notes = [props.length + ' Analytics propert' + (props.length === 1 ? 'y' : 'ies') + ' read'];
  if (missing) notes.push(missing + ' stream(s) are not linked to a game (web streams, or run discoverGames())');
  if (failed.length) notes.push(failed.length + ' could not be read: ' + failed.slice(0, 3).join('; '));
  if (crashFailed.length) notes.push('crash data missing for ' + crashFailed.length + ': ' + crashFailed.slice(0, 2).join('; '));
  return { records: records, note: notes.join('. ') };
}

/**
 * Crash numbers by app version, from the app_exception events that Firebase Crashlytics logs to Analytics.
 * crash[date|gameKey][version] = [version, activeUsers, crashAffectedUsers, crashEvents]
 */
function importCrashes_(reg, propertyId, start, end, crash) {
  const url = 'https://analyticsdata.googleapis.com/v1beta/properties/' + propertyId + ':runReport';
  const dims = [{ name: 'date' }, { name: 'streamId' }, { name: 'appVersion' }];
  const slot = function (r) {
    const d = r.dimensionValues || [], raw = String((d[0] || {}).value || ''), g = reg.byStream[String((d[1] || {}).value || '')];
    if (!g) return null;
    const id = raw.slice(0, 4) + '-' + raw.slice(4, 6) + '-' + raw.slice(6, 8) + '|' + g.gameKey;
    const v = String((d[2] || {}).value || '(not set)'), byV = crash[id] || (crash[id] = {});
    return byV[v] || (byV[v] = [v, 0, 0, 0]);
  };
  const users = googleFetch_(url, 'post', { dateRanges: [{ startDate: start, endDate: end }], dimensions: dims, metrics: [{ name: 'activeUsers' }, { name: 'crashAffectedUsers' }], limit: '100000' });
  (users.rows || []).forEach(function (r) { const o = slot(r); if (!o) return; o[1] += Number(r.metricValues[0].value) || 0; o[2] += Number(r.metricValues[1].value) || 0; });
  const events = googleFetch_(url, 'post', { dateRanges: [{ startDate: start, endDate: end }], dimensions: dims, metrics: [{ name: 'eventCount' }], limit: '100000',
    dimensionFilter: { filter: { fieldName: 'eventName', stringFilter: { matchType: 'EXACT', value: 'app_exception' } } } });
  (events.rows || []).forEach(function (r) { const o = slot(r); if (!o) return; o[3] += Number(r.metricValues[0].value) || 0; });
}

/* ---------- Engagement (Firebase / Google Analytics) ---------- */
const RETENTION_DAYS_ = [1, 3, 7, 14, 30];
function ymdCompact_(iso) { return iso.replace(/-/g, ''); }
function isoFromCompact_(raw) { raw = String(raw || ''); return raw.slice(0, 4) + '-' + raw.slice(4, 6) + '-' + raw.slice(6, 8); }
/** Every row of a runReport, following the 100,000-row pages. */
function ga4Rows_(propertyId, body) {
  const url = 'https://analyticsdata.googleapis.com/v1beta/properties/' + propertyId + ':runReport', out = [], limit = 100000;
  for (let offset = 0; ; offset += limit) {
    const res = googleFetch_(url, 'post', Object.assign({}, body, { limit: String(limit), offset: String(offset) }));
    (res.rows || []).forEach(function (r) { out.push(r); });
    if (!res.rows || res.rows.length < limit) break;
  }
  return out;
}
/**
 * Daily engagement and install-cohort retention by game, app version and country.
 *   eng            on the activity day:  [version, country, activeUsers, newUsers, sessions, engagementSeconds, engagedSessions]
 *   r1 r3 r7 r14 r30 on the install day: [version, country, usersActiveOnDayN]
 * Retention for install day I and day N is r<N> / newUsers of day I.
 */
function importEngagement_(reg, start, end) {
  const eng = {}, ret = {}, failed = []; let props = ga4Properties_(), records = 0;
  const gameOf = function (streamId) { return reg.byStream[String(streamId || '')]; };
  const add = function (bucket, id, key, row, sumFrom) {
    const doc = bucket[id] || (bucket[id] = {}), cur = doc[key];
    if (!cur) { doc[key] = row; return; }
    for (let i = sumFrom; i < row.length; i++) cur[i] += row[i];
  };
  props.forEach(function (prop) {
    try {
      ga4Rows_(prop.id, {
        dateRanges: [{ startDate: start, endDate: end }],
        dimensions: [{ name: 'date' }, { name: 'streamId' }, { name: 'appVersion' }, { name: 'countryId' }],
        metrics: [{ name: 'activeUsers' }, { name: 'newUsers' }, { name: 'sessions' }, { name: 'userEngagementDuration' }, { name: 'engagedSessions' }]
      }).forEach(function (r) {
        const d = r.dimensionValues, m = r.metricValues.map(function (x) { return Number(x.value) || 0; }), g = gameOf(d[1].value);
        if (!g) return;
        const v = d[2].value || '(not set)', c = /^[A-Z]{2}$/.test(d[3].value) ? d[3].value : 'ZZ';
        add(eng, isoFromCompact_(d[0].value) + '|' + g.gameKey, v + '|' + c, [v, c, m[0], m[1], m[2], Math.round(m[3]), m[4]], 2);
      });
      // retention: for each activity day D, users whose first session was D-N
      eachDay_(start, end).forEach(function (day) {
        const installs = RETENTION_DAYS_.map(function (n) { return ymdCompact_(addDays_(day, -n)); });
        ga4Rows_(prop.id, {
          dateRanges: [{ startDate: day, endDate: day }],
          dimensions: [{ name: 'firstSessionDate' }, { name: 'streamId' }, { name: 'appVersion' }, { name: 'countryId' }],
          metrics: [{ name: 'activeUsers' }],
          dimensionFilter: { filter: { fieldName: 'firstSessionDate', inListFilter: { values: installs } } }
        }).forEach(function (r) {
          const d = r.dimensionValues, g = gameOf(d[1].value); if (!g) return;
          const install = isoFromCompact_(d[0].value), n = Math.round((new Date(day + 'T00:00:00Z') - new Date(install + 'T00:00:00Z')) / 86400000);
          if (RETENTION_DAYS_.indexOf(n) < 0) return;
          const v = d[2].value || '(not set)', c = /^[A-Z]{2}$/.test(d[3].value) ? d[3].value : 'ZZ';
          add(ret, install + '|' + g.gameKey + '|r' + n, v + '|' + c, [v, c, Number(r.metricValues[0].value) || 0], 2);
        });
      });
    } catch (e) { failed.push(prop.id + ' (' + String(e.message || e).slice(0, 90) + ')'); }
  });
  if (props.length && failed.length === props.length) throw new Error('No Analytics property could be read. First error: ' + failed[0]);
  const now = new Date().toISOString(), writes = [];
  Object.keys(eng).forEach(function (id) {
    const p = id.split('|'), rows = Object.keys(eng[id]).map(function (k) { return eng[id][k]; }); records += rows.length;
    writes.push(fsWrite_('daily/' + p[0] + '_' + p[1], { date: p[0], gameKey: p[1], updatedAt: now, eng: packRows_(rows, 1, 2, 2) }, true));
  });
  Object.keys(ret).forEach(function (id) {
    const p = id.split('|'), rows = Object.keys(ret[id]).map(function (k) { return ret[id][k]; }), data = { date: p[0], gameKey: p[1] };
    data[p[2]] = packRows_(rows, 1, 2, 2); records += rows.length;
    writes.push(fsWrite_('daily/' + p[0] + '_' + p[1], data, true));
  });
  fsCommit_(writes);
  return { records: records, note: props.length + ' Analytics properties read' + (failed.length ? '. ' + failed.length + ' could not be read: ' + failed.slice(0, 2).join('; ') : '') };
}
