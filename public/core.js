/* Glitch Marketing Intelligence — core: config, helpers, state, data access, calculations. */
'use strict';

const CFG = Object.assign({ appName: 'Glitch Marketing Intelligence', shortName: 'GMI', version: '1.0.0', firebase: null, defaultRange: 'last30', defaultTimezone: 'UTC', compareToPreviousPeriod: true }, window.GLITCH_CONFIG || {});
const ASSETS = Object.assign({ mark: 'assets/logo-mark.png', full: 'assets/logo-full.png' }, window.GLITCH_ASSETS || {});
const DEMO = !(CFG.firebase && CFG.firebase.apiKey && CFG.firebase.projectId);
const FIREBASE_SDK = 'https://www.gstatic.com/firebasejs/10.12.5/';

/* ---------- helpers ---------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = v => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const fmtInt = n => new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(num(n));
const fmtMoney = (n, digits = 2) => { n = num(n); return (n < 0 ? '-$' : '$') + new Intl.NumberFormat('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(Math.abs(n)); };
const fmtPct = n => num(n).toFixed(1) + '%';
const fmtCompact = n => { n = num(n); const a = Math.abs(n); return a >= 1e6 ? (n / 1e6).toFixed(a >= 1e7 ? 0 : 1) + 'M' : a >= 1e4 ? (n / 1e3).toFixed(0) + 'K' : a >= 1e3 ? (n / 1e3).toFixed(1) + 'K' : String(Math.round(n)); };
const store = {
  get(k, f) { try { const v = localStorage.getItem('glitch.' + k); return v == null ? f : JSON.parse(v); } catch (_) { return f; } },
  set(k, v) { try { localStorage.setItem('glitch.' + k, JSON.stringify(v)); } catch (_) { /* storage unavailable */ } }
};

/* dates are ISO strings (YYYY-MM-DD) everywhere */
const isoOf = d => d.toISOString().slice(0, 10);
const addDays = (iso, n) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return isoOf(d); };
const daysBetween = (a, b) => Math.round((new Date(b + 'T00:00:00Z') - new Date(a + 'T00:00:00Z')) / 86400000);
const weekStart = iso => { const d = new Date(iso + 'T00:00:00Z'); return addDays(iso, -((d.getUTCDay() + 6) % 7)); };
function todayIn(zone) {
  try { return new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()); }
  catch (_) { return isoOf(new Date()); }
}
const niceDate = iso => { const d = new Date(iso + 'T00:00:00Z'); return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }); };
let regionNames = null;
try { regionNames = new Intl.DisplayNames(['en'], { type: 'region' }); } catch (_) { regionNames = null; }
function countryName(code) {
  if (!code || code === 'ZZ') return 'Other / unknown';
  if (code === 'ALL') return 'All countries (no breakdown)';
  try { return (regionNames && /^[A-Z]{2}$/.test(code) && regionNames.of(code)) || code; } catch (_) { return code; }
}

/* ---------- country groupings ---------- */
const REGION_OF = (() => {
  const groups = {
    'North America': 'US CA MX',
    'Latin America': 'AR BO BR CL CO CR CU DO EC GT HN JM NI PA PE PR PY SV TT UY VE BZ GY SR HT BS BB',
    'Western Europe': 'AT BE CH DE DK ES FI FR GB GR IE IS IT LU MT NL NO PT SE CY MC LI AD SM',
    'Eastern Europe': 'AL BA BG BY CZ EE HR HU LT LV MD ME MK PL RO RS RU SI SK UA XK',
    'Middle East & North Africa': 'AE BH DZ EG IL IQ IR JO KW LB LY MA OM PS QA SA SY TN TR YE',
    'Sub-Saharan Africa': 'AO BF BJ BW CD CG CI CM ET GA GH GM GN KE LR MG ML MW MZ NA NE NG RW SD SN SL SO SS TG TZ UG ZA ZM ZW',
    'South Asia': 'AF BD BT IN LK MV NP PK',
    'East Asia': 'CN HK JP KR MN MO TW',
    'Southeast Asia': 'BN ID KH LA MM MY PH SG TH TL VN',
    'Oceania': 'AU NZ FJ PG',
    'Central Asia & Caucasus': 'AM AZ GE KG KZ TJ TM UZ'
  };
  const m = {}; Object.keys(groups).forEach(r => groups[r].split(' ').forEach(c => { m[c] = r; })); return m;
})();
const TIER1 = new Set('US CA GB AU NZ DE FR NL SE NO DK FI CH AT BE IE LU IS JP KR'.split(' '));
const TIER2 = new Set('ES IT PT GR CY MT SI CZ EE PL SK HU LT LV HR IL AE SA QA KW BH OM SG HK TW CN MY TH CL UY PR'.split(' '));
const regionOf = c => REGION_OF[c] || 'Other / unknown';
const tierOf = c => TIER1.has(c) ? 'Tier 1' : TIER2.has(c) ? 'Tier 2' : (c && c !== 'ZZ' && c !== 'ALL') ? 'Tier 3' : 'Unknown';

/* ---------- state ---------- */
const PRESETS = [['today', 'Today'], ['yesterday', 'Yesterday'], ['last7', 'Last 7 days'], ['last14', 'Last 14 days'], ['last30', 'Last 30 days'], ['last90', 'Last 90 days'], ['thisMonth', 'This month'], ['lastMonth', 'Last month']];
const FILTER_KEYS = ['team', 'game', 'platform', 'version', 'region', 'tier', 'country', 'revNetwork', 'uaNetwork', 'campaign'];
const state = {
  page: 'dashboard',
  theme: store.get('theme', null),
  timezone: store.get('timezone', CFG.defaultTimezone),
  preset: CFG.defaultRange, dateStart: '', dateEnd: '',
  filters: { team: null, game: null, platform: null, version: null, region: null, tier: null, country: null, revNetwork: null, uaNetwork: null, campaign: null }, // null = all
  openMenu: null, menuSearch: '',
  chart: { view: 'money', gran: 'day', off: {} },
  breakdown: {},          // page id -> selected dimension
  validatorView: 'game',
  report: { dims: ['date', 'game'], metrics: ['revenue', 'spend', 'profit', 'roas', 'installs'] },
  navOpen: false
};
function presetRange(id) {
  const t = todayIn(state.timezone), y = addDays(t, -1), first = t.slice(0, 8) + '01';
  switch (id) {
    case 'today': return [t, t];
    case 'yesterday': return [y, y];
    case 'last7': return [addDays(y, -6), y];
    case 'last14': return [addDays(y, -13), y];
    case 'last90': return [addDays(y, -89), y];
    case 'thisMonth': return [first, t];
    case 'lastMonth': { const lastPrev = addDays(first, -1); return [lastPrev.slice(0, 8) + '01', lastPrev]; }
    default: return [addDays(y, -29), y];
  }
}
function setPreset(id) { const [a, b] = presetRange(id); state.preset = id; state.dateStart = a; state.dateEnd = b; }
function prevRange() { const len = daysBetween(state.dateStart, state.dateEnd) + 1; const end = addDays(state.dateStart, -1); return [addDays(end, -(len - 1)), end]; }
const rangeText = () => state.dateStart === state.dateEnd ? niceDate(state.dateStart) + ' ' + state.dateStart.slice(0, 4) : niceDate(state.dateStart) + ' – ' + niceDate(state.dateEnd) + ' ' + state.dateEnd.slice(0, 4);
const rangeLabel = () => (PRESETS.find(p => p[0] === state.preset) || [0, 'Custom range'])[1];

/* ---------- data ---------- */
const D = { games: [], teams: [], users: [], views: [], rev: [], spend: [], fb: [], crash: [], eng: [], ret: [], sync: {}, loaded: { start: null, end: null }, loading: false, error: '' };
const me = { email: '', name: '', role: 'Viewer', profile: null };
const ROLES = ['Viewer', 'Manager', 'Admin', 'Super Admin'];
const roleRank = r => Math.max(0, ROLES.indexOf(r));
const canManage = () => roleRank(me.role) >= 2;
const canRefresh = () => roleRank(me.role) >= 1;
const isActive = x => x && x.status !== 'archived';

let gameMap = new Map();
const renderMemo = new Map(), dataMemo = new Map();
const memo = (k, fn) => { if (!renderMemo.has(k)) renderMemo.set(k, fn()); return renderMemo.get(k); };
const memoData = (k, fn) => { if (!dataMemo.has(k)) dataMemo.set(k, fn()); return dataMemo.get(k); };
function dataChanged() { gameMap = new Map(D.games.map(g => [g.key, g])); dataMemo.clear(); renderMemo.clear(); }

const gameLabel = key => { const g = gameMap.get(key); return g ? g.name + ' (' + g.platform + ')' : key; };
function teamOfGame(key) {
  const g = gameMap.get(key);
  const t = D.teams.find(x => isActive(x) && ((x.gameKeys || []).includes(key) || (g && g.teamId === x.id)));
  return t ? t.name : 'No team';
}
/* Games the signed-in person may see. Admins and people with "all games" see everything. */
function visibleGames() {
  return memo('visibleGames', () => {
    const all = D.games.filter(isActive), p = me.profile;
    if (canManage() || !p || p.allGames) return all;
    const keys = new Set(p.gameKeys || []);
    D.teams.filter(t => isActive(t) && (p.teamIds || []).includes(t.id)).forEach(t => (t.gameKeys || []).forEach(k => keys.add(k)));
    return all.filter(g => keys.has(g.key) || (p.teamIds || []).includes(g.teamId));
  });
}
function selectedGameSet() {
  return memo('gameSet', () => {
    const f = state.filters; let list = visibleGames();
    if (f.team) {
      const keys = new Set();
      D.teams.filter(t => f.team.includes(t.id)).forEach(t => (t.gameKeys || []).forEach(k => keys.add(k)));
      list = list.filter(g => keys.has(g.key) || f.team.includes(g.teamId));
    }
    if (f.game) list = list.filter(g => f.game.includes(g.key));
    if (f.platform) list = list.filter(g => f.platform.includes(g.platform));
    return new Set(list.map(g => g.key));
  });
}
/* Country, region and market-tier filters together. */
function inPlace(c) { const f = state.filters; return (!f.country || f.country.includes(c)) && (!f.region || f.region.includes(regionOf(c))) && (!f.tier || f.tier.includes(tierOf(c))); }
const campaignScoped = () => !!(state.filters.campaign || state.filters.uaNetwork);

/* Filtered rows. `country:false` skips the country filter (used while attributing revenue). */
function revRows(start = state.dateStart, end = state.dateEnd, country = true) {
  return memo('rev|' + start + '|' + end + '|' + country, () => {
    const gs = selectedGameSet(), f = state.filters;
    return D.rev.filter(r => r.date >= start && r.date <= end && gs.has(r.gameKey) && (!country || inPlace(r.country)) && (!f.revNetwork || f.revNetwork.includes(r.source)));
  });
}
function spendRows(start = state.dateStart, end = state.dateEnd, scoped = true) {
  return memo('spend|' + start + '|' + end + '|' + scoped, () => {
    const gs = selectedGameSet(), f = state.filters;
    return D.spend.filter(r => r.date >= start && r.date <= end && gs.has(r.gameKey) && (!scoped || (inPlace(r.country) && (!f.uaNetwork || f.uaNetwork.includes(r.network)) && (!f.campaign || f.campaign.includes(r.campaignId)))));
  });
}
/* Revenue attributed to spend, in proportion to spend for the same date, game and country.
 * Spend that has no country breakdown ("ALL") is first spread across countries by revenue share.
 * Revenue in a date/game/country with no spend stays unattributed (organic). */
function attributedRows(start = state.dateStart, end = state.dateEnd) {
  const all = memo('attrAll|' + start + '|' + end, () => {
    const rev = revRows(start, end, false), sp = spendRows(start, end, false);
    const revByKey = new Map(), revByDG = new Map();
    rev.forEach(r => {
      const k = r.date + '|' + r.gameKey + '|' + r.country; revByKey.set(k, (revByKey.get(k) || 0) + r.revenue);
      const dg = r.date + '|' + r.gameKey; let mm = revByDG.get(dg); if (!mm) revByDG.set(dg, mm = new Map());
      mm.set(r.country, (mm.get(r.country) || 0) + r.revenue);
    });
    const expanded = [];
    sp.forEach(s => {
      if (s.country !== 'ALL') { expanded.push(s); return; }
      const mm = revByDG.get(s.date + '|' + s.gameKey); let tot = 0; if (mm) mm.forEach(v => { tot += v; });
      if (!mm || !tot) { expanded.push(s); return; }
      mm.forEach((v, c) => { const share = v / tot; expanded.push(Object.assign({}, s, { country: c, spend: s.spend * share, installs: s.installs * share, clicks: s.clicks * share, impressions: s.impressions * share })); });
    });
    const spendByKey = new Map(), countByKey = new Map();
    expanded.forEach(s => { const k = s.date + '|' + s.gameKey + '|' + s.country; spendByKey.set(k, (spendByKey.get(k) || 0) + s.spend); countByKey.set(k, (countByKey.get(k) || 0) + 1); });
    return expanded.map(s => {
      const k = s.date + '|' + s.gameKey + '|' + s.country, r = revByKey.get(k) || 0, tot = spendByKey.get(k) || 0;
      return Object.assign({}, s, { attr: tot ? r * s.spend / tot : r / (countByKey.get(k) || 1) });
    });
  });
  return memo('attr|' + start + '|' + end, () => {
    const f = state.filters;
    return all.filter(s => inPlace(s.country) && (!f.uaNetwork || f.uaNetwork.includes(s.network)) && (!f.campaign || f.campaign.includes(s.campaignId)));
  });
}
function derive(o) {
  o.profit = o.revenue - o.spend;
  o.roas = o.spend ? o.revenue / o.spend * 100 : 0;
  o.cpi = o.installs ? o.spend / o.installs : 0;
  o.ecpm = o.impressions ? o.revenue / o.impressions * 1000 : 0;
  return o;
}
/* Headline totals. With a campaign or UA-network filter, revenue is the revenue attributed to that spend. */
function kpis(start = state.dateStart, end = state.dateEnd) {
  const o = { revenue: 0, spend: 0, installs: 0, clicks: 0, impressions: 0 };
  if (campaignScoped()) attributedRows(start, end).forEach(r => { o.revenue += r.attr; o.spend += r.spend; o.installs += r.installs; o.clicks += r.clicks; });
  else {
    revRows(start, end).forEach(r => { o.revenue += r.revenue; o.impressions += r.impressions; });
    spendRows(start, end).forEach(r => { o.spend += r.spend; o.installs += r.installs; o.clicks += r.clicks; });
  }
  return derive(o);
}

const DIMS = {
  date: { label: 'Date', kind: 'both', val: r => r.date },
  week: { label: 'Week', kind: 'both', val: r => weekStart(r.date), text: v => 'Week of ' + v },
  month: { label: 'Month', kind: 'both', val: r => r.date.slice(0, 7) },
  game: { label: 'Game', kind: 'both', val: r => r.gameKey, text: v => gameLabel(v) },
  platform: { label: 'Platform', kind: 'both', val: r => (gameMap.get(r.gameKey) || {}).platform || 'Unknown' },
  team: { label: 'Team', kind: 'both', val: r => teamOfGame(r.gameKey) },
  country: { label: 'Country', kind: 'both', val: r => r.country, text: v => countryName(v) },
  source: { label: 'Revenue source', kind: 'rev', val: r => r.source },
  adNetwork: { label: 'Ad network', kind: 'rev', val: r => r.network },
  uaNetwork: { label: 'UA network', kind: 'spend', val: r => r.network },
  campaign: { label: 'Campaign', kind: 'spend', val: r => r.campaignId, text: (v, r) => r.campaign || v }
};
const METRICS = {
  revenue: { label: 'Revenue', type: 'money' }, spend: { label: 'Spend', type: 'money' }, profit: { label: 'Profit', type: 'money' },
  roas: { label: 'ROAS', type: 'roas' }, installs: { label: 'Installs', type: 'int' }, cpi: { label: 'CPI', type: 'money' },
  clicks: { label: 'Clicks', type: 'int' }, impressions: { label: 'Ad impressions', type: 'int' }, ecpm: { label: 'eCPM', type: 'money' }
};
const SPEND_METRICS = ['spend', 'profit', 'roas', 'installs', 'cpi', 'clicks'];
const REV_ONLY_METRICS = ['impressions', 'ecpm'];
/* What a set of dimensions can show: 'combined' (revenue + spend), 'rev' (revenue only) or 'spend'
 * (spend with attributed revenue). Returns null when the dimensions cannot be combined. */
function reportMode(dims) {
  const kinds = dims.map(d => DIMS[d].kind), hasRev = kinds.includes('rev'), hasSpend = kinds.includes('spend');
  if (hasRev && hasSpend) return null;
  return hasRev ? 'rev' : (hasSpend || campaignScoped()) ? 'spend' : 'combined';
}
/* Group the filtered data by one or more dimensions. */
function aggregate(dims, start = state.dateStart, end = state.dateEnd) {
  const mode = reportMode(dims); if (!mode) return [];
  const m = new Map();
  const slot = r => {
    const vals = dims.map(d => DIMS[d].val(r)), id = vals.join('\u0001'); let o = m.get(id);
    if (!o) { o = { revenue: 0, spend: 0, installs: 0, clicks: 0, impressions: 0 }; dims.forEach((d, i) => { o[d] = DIMS[d].text ? DIMS[d].text(vals[i], r) : vals[i]; o['_' + d] = vals[i]; }); m.set(id, o); }
    return o;
  };
  if (mode === 'spend') attributedRows(start, end).forEach(r => { const o = slot(r); o.spend += r.spend; o.installs += r.installs; o.clicks += r.clicks; o.revenue += r.attr; });
  else {
    revRows(start, end).forEach(r => { const o = slot(r); o.revenue += r.revenue; o.impressions += r.impressions; });
    if (mode === 'combined') spendRows(start, end).forEach(r => { const o = slot(r); o.spend += r.spend; o.installs += r.installs; o.clicks += r.clicks; });
  }
  return [...m.values()].map(derive);
}
/* Option lists for the filter menus, taken from the loaded data. */
function dataOptions() {
  return memoData('options', () => {
    const countries = new Set(), sources = new Set(), ua = new Set(), campaigns = new Map();
    D.rev.forEach(r => { countries.add(r.country); sources.add(r.source); });
    D.eng.forEach(r => countries.add(r.country));
    D.spend.forEach(r => { countries.add(r.country); ua.add(r.network); if (!campaigns.has(r.campaignId)) campaigns.set(r.campaignId, { name: r.campaign, gameKey: r.gameKey }); });
    return { countries: [...countries].sort((a, b) => countryName(a).localeCompare(countryName(b))), sources: [...sources].sort(), ua: [...ua].sort(), campaigns };
  });
}

/* ---------- Firebase (live mode) ---------- */
const fb = { auth: null, db: null };
function loadScript(src) {
  return new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('Could not load ' + src)); document.head.appendChild(s); });
}
async function initFirebase() {
  await loadScript(FIREBASE_SDK + 'firebase-app-compat.js');
  await Promise.all([loadScript(FIREBASE_SDK + 'firebase-auth-compat.js'), loadScript(FIREBASE_SDK + 'firebase-firestore-compat.js')]);
  window.firebase.initializeApp(CFG.firebase);
  fb.auth = window.firebase.auth(); fb.db = window.firebase.firestore();
}
async function getCol(name) { const snap = await fb.db.collection(name).get(); return snap.docs.map(d => Object.assign({ id: d.id }, d.data())); }
function normalizeGame(g) { return Object.assign({ status: 'active', platform: 'Android', name: g.gameKey || g.id }, g, { key: g.gameKey || g.key || g.id }); }
function normalizeUser(u) { return { email: String(u.email || u.id || '').toLowerCase(), name: u.name || u.email || u.id, role: ROLES.includes(u.role) ? u.role : 'Viewer', teamIds: u.teamIds || [], gameKeys: u.gameKeys || [], allGames: !!u.allGames, status: u.status || 'active' }; }
async function loadProfile(user) {
  me.email = String(user.email || '').toLowerCase(); me.name = user.displayName || me.email; me.profile = null; me.role = 'Viewer';
  const d = await fb.db.collection('users').doc(me.email).get();
  if (d.exists && d.data().status !== 'archived') { me.profile = normalizeUser(Object.assign({ id: d.id }, d.data())); me.role = me.profile.role; }
  return !!me.profile;
}
async function loadMeta() {
  const [games, teams, sync, views] = await Promise.all([getCol('games'), getCol('teams'), getCol('sync'), getCol('report_views').catch(() => [])]);
  D.games = games.map(normalizeGame);
  D.teams = teams.map(t => ({ id: t.id, name: t.name || 'Unnamed team', gameKeys: t.gameKeys || [], status: t.status || 'active' }));
  D.sync = {}; sync.forEach(s => { D.sync[s.id] = s; });
  D.views = views;
  D.users = canManage() ? (await getCol('users')).map(normalizeUser) : [];
  dataChanged();
}
const RETENTION_DAYS = [1, 3, 7, 14, 30];
const parseRows = v => { if (!v) return []; if (Array.isArray(v)) return v; try { const a = JSON.parse(v); return Array.isArray(a) ? a : []; } catch (_) { return []; } };
/* One Firestore document per game per day; each source owns one field of packed rows.
 * admob / max: [country, network, revenue, impressions]
 * ads:         [country, campaignId, campaignName, spend, installs, clicks, impressions, network]
 * crash:       [appVersion, activeUsers, crashAffectedUsers, crashEvents]
 * eng:         [appVersion, country, activeUsers, newUsers, sessions, engagementSeconds, engagedSessions]
 * r1…r30:      [appVersion, country, users active N days after installing on this day] */
function ingestDaily(doc) {
  const date = doc.date, gameKey = doc.gameKey; if (!date || !gameKey) return;
  parseRows(doc.admob).forEach(a => D.rev.push({ date, gameKey, country: a[0] || 'ZZ', source: 'AdMob', network: a[1] || 'AdMob Network', revenue: num(a[2]), impressions: num(a[3]) }));
  parseRows(doc.max).forEach(a => D.rev.push({ date, gameKey, country: a[0] || 'ZZ', source: 'MAX', network: a[1] || 'MAX', revenue: num(a[2]), impressions: num(a[3]) }));
  parseRows(doc.ads).forEach(a => D.spend.push({ date, gameKey, country: a[0] || 'ALL', campaignId: String(a[1] || ''), campaign: a[2] || String(a[1] || ''), spend: num(a[3]), installs: num(a[4]), clicks: num(a[5]), impressions: num(a[6]), network: a[7] || 'Google Ads' }));
  parseRows(doc.eng).forEach(a => D.eng.push({ date, gameKey, version: String(a[0] || '(not set)'), country: a[1] || 'ZZ', users: num(a[2]), newUsers: num(a[3]), sessions: num(a[4]), engSec: num(a[5]), engaged: num(a[6]) }));
  RETENTION_DAYS.forEach(n => parseRows(doc['r' + n]).forEach(a => D.ret.push({ date, gameKey, n, version: String(a[0] || '(not set)'), country: a[1] || 'ZZ', users: num(a[2]) })));
  parseRows(doc.crash).forEach(a => D.crash.push({ date, gameKey, version: String(a[0] || '(not set)'), users: num(a[1]), crashUsers: num(a[2]), crashes: num(a[3]) }));
  if (doc.fb) D.fb.push({ date, gameKey, adRevenue: num(doc.fb.adRevenue), iapRevenue: num(doc.fb.iapRevenue), totalRevenue: num(doc.fb.totalRevenue), activeUsers: num(doc.fb.activeUsers), newUsers: num(doc.fb.newUsers) });
}
/* Load any days of the selected range (and its comparison period) that are not in memory yet. */
async function ensureRange() {
  if (DEMO) return;
  const from = CFG.compareToPreviousPeriod ? prevRange()[0] : state.dateStart, to = state.dateEnd, L = D.loaded, spans = [];
  // retention rows sit on the install day, so the selected range already holds them
  if (!L.start) spans.push([from, to]);
  else { if (from < L.start) spans.push([from, addDays(L.start, -1)]); if (to > L.end) spans.push([addDays(L.end, 1), to]); }
  if (!spans.length) return;
  D.loading = true; D.error = ''; render();
  try {
    for (const [a, b] of spans) {
      const snap = await fb.db.collection('daily').where('date', '>=', a).where('date', '<=', b).get();
      snap.forEach(d => ingestDaily(d.data()));
    }
    D.loaded = { start: L.start && L.start < from ? L.start : from, end: L.end && L.end > to ? L.end : to };
    dataChanged();
  } catch (e) { D.error = 'Could not load data: ' + (e.message || e); }
  D.loading = false; render();
}
async function reloadData() {
  if (DEMO) { toast('Sample data is built in, so there is nothing to reload.'); return; }
  D.rev.length = 0; D.spend.length = 0; D.fb.length = 0; D.crash.length = 0; D.eng.length = 0; D.ret.length = 0; D.loaded = { start: null, end: null };
  try { await loadMeta(); } catch (e) { D.error = 'Could not load settings: ' + (e.message || e); }
  await ensureRange();
  toast('Data reloaded from Firestore.');
}
async function saveDoc(col, id, data) { if (!DEMO) await fb.db.collection(col).doc(id).set(data, { merge: true }); }
async function deleteDoc(col, id) { if (!DEMO) await fb.db.collection(col).doc(id).delete(); }
