/* Glitch Marketing Intelligence — pages, management screens and start-up. */
'use strict';

/* ---------- shared pieces ---------- */
const dimCol = d => ({ key: d, label: DIMS[d].label, type: 'text', sortKey: '_' + d, wrap: d === 'campaign' });
const metricCol = (m, label) => ({ key: m, label: label || METRICS[m].label, type: METRICS[m].type });
const metricAllowed = (mode, m) => mode === 'combined' ? true : mode === 'rev' ? !SPEND_METRICS.includes(m) : !REV_ONLY_METRICS.includes(m);
const monthLabel = ym => new Date(ym + '-01T00:00:00Z').toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' });
const axisNumber = (peak, prefix = '') => v => {
  const a = Math.abs(v), sign = v < 0 ? '-' : '';
  if (peak < 10000) return sign + prefix + fmtInt(a);
  return sign + prefix + (a >= 1e6 ? +(a / 1e6).toFixed(1) + 'M' : +(a / 1e3).toFixed(1) + 'K');
};
const cardMoney = v => fmtMoney(v, Math.abs(v) >= 10000 ? 0 : 2);
const hasPrev = () => { const ps = prevRange()[0]; return CFG.compareToPreviousPeriod && D.loaded.start && D.loaded.start <= ps; };
function deltaHtml(cur, prev, opt = {}) {
  if (prev == null) return '';
  let change, text;
  if (opt.points) { change = cur - prev; text = Math.abs(change).toFixed(1) + ' pts'; }
  else { if (!prev) return '<span class="delta flat">no earlier data</span>'; change = (cur - prev) / Math.abs(prev) * 100; text = Math.abs(change).toFixed(1) + '%'; }
  const up = change > 0.05, down = change < -0.05;
  const tone = opt.neutral || (!up && !down) ? 'flat' : (up === (opt.goodUp !== false) ? 'good' : 'bad');
  return `<span class="delta ${tone}">${up ? '▲' : down ? '▼' : '•'} ${text}</span>`;
}
function card(label, value, delta, sub) {
  return `<div class="card"><span class="card-label">${esc(label)}</span><span class="card-value">${esc(value)}</span>${delta || ''}${sub ? `<span class="card-sub">${esc(sub)}</span>` : ''}</div>`;
}
function kpiCards(keys) {
  const k = kpis(), p = hasPrev() ? kpis(...prevRange()) : null, n = daysBetween(state.dateStart, state.dateEnd) + 1;
  const sub = p ? 'vs previous ' + (n === 1 ? 'day' : n + ' days') : '';
  const defs = {
    revenue: () => card(campaignScoped() ? 'Attributed revenue' : 'Revenue', cardMoney(k.revenue), p && deltaHtml(k.revenue, p.revenue), sub),
    spend: () => card('Spend', cardMoney(k.spend), p && deltaHtml(k.spend, p.spend, { neutral: true }), sub),
    profit: () => card('Profit', cardMoney(k.profit), p && deltaHtml(k.profit, p.profit), sub),
    roas: () => card('ROAS', k.spend ? fmtPct(k.roas) : 'no spend', p && k.spend && p.spend ? deltaHtml(k.roas, p.roas, { points: true }) : '', sub),
    installs: () => card('Installs', fmtInt(k.installs), p && deltaHtml(k.installs, p.installs), sub),
    cpi: () => card('Cost per install', k.installs ? fmtMoney(k.cpi) : 'no installs', p && k.installs && p.installs ? deltaHtml(k.cpi, p.cpi, { goodUp: false }) : '', sub),
    clicks: () => card('Clicks', fmtInt(k.clicks), p && deltaHtml(k.clicks, p.clicks, { neutral: true }), sub),
    impressions: () => card('Ad impressions', fmtInt(k.impressions), p && deltaHtml(k.impressions, p.impressions), sub),
    ecpm: () => card('eCPM', fmtMoney(k.ecpm), p && p.impressions ? deltaHtml(k.ecpm, p.ecpm) : '', sub)
  };
  return '<div class="cards">' + keys.map(x => defs[x]()).join('') + '</div>';
}
const scopedNote = () => campaignScoped() ? '<div class="notice">A campaign or UA network filter is on, so revenue, profit and ROAS show the revenue attributed to that spend: each day, a game’s revenue in a country is shared between the campaigns spending there, in proportion to spend.</div>' : '';
function panel(title, sub, body, right) {
  return `<div class="panel"><div class="panel-head"><h3>${esc(title)}</h3>${sub ? `<span class="sub">${esc(sub)}</span>` : ''}${right ? `<div class="right">${right}</div>` : ''}</div>${body}</div>`;
}
const seg = (act, items, cur) => '<div class="seg">' + items.map(([v, l]) => `<button class="${cur === v ? 'active' : ''}" data-act="${act}" data-v="${esc(v)}"${cur === v ? ' aria-pressed="true"' : ''}>${esc(l)}</button>`).join('') + '</div>';
/* Bars that can go below zero (profit): blue to the right of zero, red to the left. */
function signedBarsHtml(rows, labelKey, valueKey, fmt, max = 8) {
  const sorted = [...rows].filter(r => r[valueKey]).sort((a, b) => b[valueKey] - a[valueKey]), half = Math.floor(max / 2);
  const top = sorted.length > max ? sorted.slice(0, half).concat(sorted.slice(-half)) : sorted;   // best and worst when there are many
  if (!top.length) return '<p class="empty">No data for this selection.</p>';
  const pos = Math.max(0, ...top.map(r => r[valueKey])), neg = Math.max(0, ...top.map(r => -r[valueKey])), span = (pos + neg) || 1, zero = neg / span * 100;
  return '<div class="bars">' + top.map(r => {
    const v = r[valueKey], w = Math.abs(v) / span * 100;
    return `<div class="bar-row" data-tip="${esc(r[labelKey] + ': ' + fmt(v))}"><span class="bar-label">${esc(r[labelKey])}</span><div class="bar-track" style="position:relative"><div class="bar-fill" style="position:absolute;top:0;left:${(v >= 0 ? zero : zero - w).toFixed(1)}%;width:${w.toFixed(1)}%;${v < 0 ? 'background:var(--bad);border-radius:4px 0 0 4px' : ''}"></div></div><span class="bar-val">${esc(fmt(v))}</span></div>`;
  }).join('') + '</div>';
}

/* ---------- dashboard ---------- */
function performancePanel() {
  const c = state.chart, dim = { day: 'date', week: 'week', month: 'month' }[c.gran];
  let rows = aggregate([dim]).sort((a, b) => a['_' + dim] < b['_' + dim] ? -1 : 1);
  if (dim === 'date' && rows.length > 1) {                       // fill gaps so the line does not skip days
    const by = new Map(rows.map(r => [r._date, r])), filled = [];
    for (let d = rows[0]._date; d <= rows[rows.length - 1]._date; d = addDays(d, 1)) filled.push(by.get(d) || derive({ _date: d, date: d, revenue: 0, spend: 0, installs: 0, clicks: 0, impressions: 0 }));
    rows = filled;
  }
  const labels = rows.map(r => dim === 'month' ? monthLabel(r._month) : niceDate(r['_' + dim]));
  const tipLabels = rows.map(r => dim === 'date' ? r._date : dim === 'week' ? 'Week of ' + r._week : monthLabel(r._month));
  const unit = { day: 'Daily', week: 'Weekly', month: 'Monthly' }[c.gran];
  let series, fmt, axisFmt, title, legend = '';
  if (c.view === 'money') {
    series = [['revenue', 'Revenue', 'var(--s1)'], ['spend', 'Spend', 'var(--s2)'], ['profit', 'Profit', 'var(--s3)']].map(([k, n, col]) => ({ key: k, name: n, color: col, values: rows.map(r => r[k]), off: !!c.off[k] }));
    const peak = Math.max(1, ...series.filter(s => !s.off).flatMap(s => s.values.map(Math.abs)));
    fmt = v => fmtMoney(v); axisFmt = axisNumber(peak, '$'); title = unit + ' revenue, spend and profit';
    legend = '<div class="legend">' + series.map(s => `<button class="${s.off ? 'off' : ''}" data-act="series" data-v="${s.key}" aria-pressed="${!s.off}"><i class="key" style="--k:${s.color}"></i>${esc(s.name)}</button>`).join('') + '</div>';
  } else if (c.view === 'roas') {
    series = [{ name: 'ROAS', color: 'var(--s1)', values: rows.map(r => r.roas) }]; fmt = v => fmtPct(v); axisFmt = v => fmtInt(v) + '%'; title = unit + ' return on ad spend';
  } else {
    series = [{ name: 'Installs', color: 'var(--s1)', values: rows.map(r => r.installs) }];
    fmt = v => fmtInt(v); axisFmt = axisNumber(Math.max(1, ...series[0].values)); title = unit + ' installs';
  }
  const controls = seg('chartView', [['money', 'Revenue, spend, profit'], ['roas', 'ROAS'], ['installs', 'Installs']], c.view) + seg('chartGran', [['day', 'Day'], ['week', 'Week'], ['month', 'Month']], c.gran);
  return panel(title, '', legend + chartHtml('performance', { labels, tipLabels, series, fmt, axisFmt, aria: title }), controls);
}
PAGES.dashboard = {
  title: 'Dashboard', sub: 'How your games and campaigns are performing',
  render() {
    const byGame = aggregate(['game']), byCountry = aggregate(['country']), byCampaign = aggregate(['campaign']), byNetwork = aggregate(['adNetwork']);
    const dim = { day: 'date', week: 'week', month: 'month' }[state.chart.gran];
    return scopedNote() + kpiCards(['revenue', 'spend', 'profit', 'roas', 'installs', 'cpi']) + performancePanel() +
      '<div class="grid2">' + panel('Profit by game', 'revenue minus spend, best and worst', signedBarsHtml(byGame, 'game', 'profit', v => fmtMoney(v, 0))) + panel('Revenue by country', 'top 8', barsHtml(byCountry, 'country', 'revenue', v => fmtMoney(v, 0))) + '</div>' +
      '<div class="grid2">' + panel('Spend by campaign', 'top 8', barsHtml(byCampaign, 'campaign', 'spend', v => fmtMoney(v, 0))) + panel('Revenue by ad network', 'all revenue, top 8', barsHtml(byNetwork, 'adNetwork', 'revenue', v => fmtMoney(v, 0))) + '</div>' +
      panel('Game performance', '', tableHtml('games-perf', [dimCol('game'), metricCol('revenue'), metricCol('spend'), metricCol('profit'), metricCol('roas'), metricCol('installs'), metricCol('cpi')], byGame, { sort: { key: 'profit', dir: 'desc' } })) +
      panel('Trend table', 'the chart above as numbers', tableHtml('trend-' + dim, [dimCol(dim), metricCol('revenue'), metricCol('spend'), metricCol('profit'), metricCol('roas'), metricCol('installs')], aggregate([dim]), { sort: { key: dim, dir: 'desc' } }));
  }
};

/* ---------- breakdown pages (revenue, spend, profit, installs) ---------- */
function breakdownPage(id, cfg) {
  PAGES[id] = {
    title: cfg.title, sub: cfg.sub,
    render() {
      const dim = cfg.dims.includes(state.breakdown[id]) ? state.breakdown[id] : cfg.dims[0];
      const rows = aggregate([dim]), mode = reportMode([dim]), timeDim = dim === 'date';
      const cols = [dimCol(dim)].concat(cfg.metrics.filter(m => metricAllowed(mode, m)).map(m => metricCol(m, m === 'revenue' && mode === 'spend' ? 'Attributed revenue' : null)));
      const picker = `<div class="seg">${cfg.dims.map(d => `<button class="${d === dim ? 'active' : ''}" data-act="breakdown" data-page="${id}" data-v="${d}"${d === dim ? ' aria-pressed="true"' : ''}>${esc(DIMS[d].label)}</button>`).join('')}</div>`;
      const m = METRICS[cfg.bar], fmtBar = v => m.type === 'money' ? fmtMoney(v, 0) : fmtInt(v);
      let visual;
      if (timeDim) {
        const sorted = [...rows].sort((a, b) => a._date < b._date ? -1 : 1), peak = Math.max(1, ...sorted.map(r => Math.abs(r[cfg.bar])));
        visual = chartHtml(id + '-line', { labels: sorted.map(r => niceDate(r._date)), tipLabels: sorted.map(r => r._date), series: [{ name: m.label, color: 'var(--s1)', values: sorted.map(r => r[cfg.bar]) }], fmt: v => m.type === 'money' ? fmtMoney(v) : fmtInt(v), axisFmt: axisNumber(peak, m.type === 'money' ? '$' : ''), aria: m.label + ' by day' });
      } else visual = cfg.bar === 'profit' ? signedBarsHtml(rows, dim, 'profit', fmtBar, 10) : barsHtml(rows, dim, cfg.bar, fmtBar, 10);
      return scopedNote() + kpiCards(cfg.cards) +
        panel(m.label + ' by ' + DIMS[dim].label.toLowerCase(), timeDim ? '' : 'top 10', visual, picker) +
        panel('Detail', DIMS[dim].label.toLowerCase() + ' breakdown', tableHtml(id + '-' + dim, cols, rows, { sort: timeDim ? { key: dim, dir: 'desc' } : { key: cfg.bar, dir: 'desc' } }));
    }
  };
}
breakdownPage('revenue', { title: 'Revenue', sub: 'Ad revenue from AdMob and AppLovin MAX', dims: ['game', 'country', 'source', 'adNetwork', 'date'], metrics: ['revenue', 'impressions', 'ecpm'], cards: ['revenue', 'impressions', 'ecpm'], bar: 'revenue' });
breakdownPage('spend', { title: 'Spend', sub: 'User acquisition spend by campaign, game and country', dims: ['campaign', 'game', 'country', 'uaNetwork', 'date'], metrics: ['spend', 'installs', 'cpi', 'clicks'], cards: ['spend', 'installs', 'cpi', 'clicks'], bar: 'spend' });
breakdownPage('profit', { title: 'Profit & ROAS', sub: 'Revenue against spend', dims: ['game', 'country', 'platform', 'team', 'date'], metrics: ['revenue', 'spend', 'profit', 'roas'], cards: ['revenue', 'spend', 'profit', 'roas'], bar: 'profit' });
breakdownPage('installs', { title: 'Installs', sub: 'Paid installs and what they cost', dims: ['game', 'campaign', 'country', 'date'], metrics: ['installs', 'spend', 'cpi'], cards: ['installs', 'cpi', 'spend'], bar: 'installs' });

/* ---------- campaigns ---------- */
PAGES.campaigns = {
  title: 'Campaigns', sub: 'Each campaign against the game it promotes',
  render() {
    const rows = aggregate(['campaign', 'game', 'uaNetwork']);
    const attributed = rows.reduce((a, r) => a + r.revenue, 0), spend = rows.reduce((a, r) => a + r.spend, 0), installs = rows.reduce((a, r) => a + r.installs, 0);
    const total = revRows().reduce((a, r) => a + r.revenue, 0);
    const cards = '<div class="cards">' + card('Campaigns with spend', fmtInt(rows.filter(r => r.spend > 0).length)) + card('Spend', cardMoney(spend)) + card('Attributed revenue', cardMoney(attributed)) + card('ROAS on attributed revenue', spend ? fmtPct(attributed / spend * 100) : 'no spend') + card('Installs', fmtInt(installs)) + card('Revenue with no campaign', cardMoney(Math.max(0, total - attributed)), '', 'organic, or no spend that day') + '</div>';
    return cards + '<div class="notice">Attributed revenue is an estimate. Each day, a game’s revenue in a country is shared between the campaigns that spent on that game in that country, in proportion to their spend.</div>' +
      '<div class="grid2">' + panel('Spend by campaign', 'top 8', barsHtml(rows, 'campaign', 'spend', v => fmtMoney(v, 0))) + panel('Profit by campaign', 'best and worst, attributed revenue minus spend', signedBarsHtml(rows, 'campaign', 'profit', v => fmtMoney(v, 0))) + '</div>' +
      panel('All campaigns', '', tableHtml('campaigns', [dimCol('campaign'), dimCol('game'), dimCol('uaNetwork'), metricCol('spend'), metricCol('installs'), metricCol('cpi'), metricCol('revenue', 'Attributed revenue'), metricCol('profit'), metricCol('roas')], rows, { sort: { key: 'spend', dir: 'desc' } }));
  }
};

/* ---------- networks ---------- */
PAGES.networks = {
  title: 'Networks', sub: 'Where revenue comes from and where spend goes',
  render() {
    const revNet = aggregate(['source', 'adNetwork']), total = revNet.reduce((a, r) => a + r.revenue, 0) || 1;
    revNet.forEach(r => { r.share = r.revenue / total * 100; r.label = r.source + ' · ' + r.adNetwork; });
    const ua = aggregate(['uaNetwork']), bySource = aggregate(['source']);
    return '<div class="grid2">' + panel('Revenue by source', 'mediation platform', barsHtml(bySource, 'source', 'revenue', v => fmtMoney(v, 0))) + panel('Revenue by ad network', 'top 8', barsHtml(revNet, 'label', 'revenue', v => fmtMoney(v, 0))) + '</div>' +
      panel('Revenue networks', '', tableHtml('rev-networks', [dimCol('source'), dimCol('adNetwork'), metricCol('revenue'), { key: 'share', label: 'Share of revenue', type: 'pct', noTotal: true }, metricCol('impressions'), metricCol('ecpm')], revNet, { sort: { key: 'revenue', dir: 'desc' } })) +
      panel('UA networks', 'revenue here is attributed revenue', tableHtml('ua-networks', [dimCol('uaNetwork'), metricCol('spend'), metricCol('installs'), metricCol('cpi'), metricCol('revenue', 'Attributed revenue'), metricCol('profit'), metricCol('roas')], ua, { sort: { key: 'spend', dir: 'desc' } }));
  }
};

/* ---------- Crashlytics ---------- */
/* Version strings like 1.10.2 sort after 1.9.9; anything non-numeric sorts as text. */
function compareVersions(a, b) {
  const pa = String(a).split(/[.\-+ ]/), pb = String(b).split(/[.\-+ ]/);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] ?? '', y = pb[i] ?? '', nx = /^\d+$/.test(x), ny = /^\d+$/.test(y);
    if (nx && ny && Number(x) !== Number(y)) return Number(x) - Number(y);
    if (nx !== ny) return nx ? 1 : -1;
    if (!nx && x !== y) return x < y ? -1 : 1;
  }
  return 0;
}
const crashFree = (users, crashUsers) => users ? Math.max(0, (users - crashUsers) / users * 100) : null;
function crashTone(v) { return v == null ? '' : v >= 99.5 ? 'good' : v >= 98 ? 'warn' : 'bad'; }
function crashFreeCell(r) {
  const v = r.crashFree; if (v == null) return '<span class="faint">no users</span>';
  const t = crashTone(v); return `<span class="tone ${t}">${t === 'good' ? '✓' : t === 'warn' ? '!' : '✕'} ${v.toFixed(2)}%</span>`;
}
function crashRows(start = state.dateStart, end = state.dateEnd) {
  return memo('crash|' + start + '|' + end, () => { const gs = selectedGameSet(); return D.crash.filter(r => r.date >= start && r.date <= end && gs.has(r.gameKey)); });
}
function crashByVersion(rows) {
  const m = new Map();
  rows.forEach(r => {
    const k = r.gameKey + '\u0001' + r.version; let o = m.get(k);
    if (!o) m.set(k, o = { gameKey: r.gameKey, game: gameLabel(r.gameKey), platform: (gameMap.get(r.gameKey) || {}).platform || '', version: r.version, users: 0, crashUsers: 0, crashes: 0, first: r.date, last: r.date });
    o.users += r.users; o.crashUsers += r.crashUsers; o.crashes += r.crashes;
    if (r.date < o.first) o.first = r.date; if (r.date > o.last) o.last = r.date;
  });
  return [...m.values()].map(o => Object.assign(o, { crashFree: crashFree(o.users, o.crashUsers), per1k: o.users ? o.crashes / o.users * 1000 : 0 }));
}
PAGES.crashlytics = {
  title: 'Crashlytics', sub: 'Crashes and crash-free users by app version, from Firebase', filters: ['team', 'game', 'platform'],
  render() {
    const rows = crashRows();
    if (!D.crash.length) return '<div class="notice">No crash data yet. The importer collects it from each game\'s Firebase Analytics on its next run; to fill past days too, run backfill in the importer script.</div>';
    if (!rows.length) return '<div class="notice">No crash data for these games and dates.</div>';
    const sum = (list, k) => list.reduce((a, r) => a + r[k], 0);
    const users = sum(rows, 'users'), crashUsers = sum(rows, 'crashUsers'), crashes = sum(rows, 'crashes');
    const p = hasPrev() ? crashRows(...prevRange()) : null, pUsers = p ? sum(p, 'users') : 0;
    const cf = crashFree(users, crashUsers), pcf = p && pUsers ? crashFree(pUsers, sum(p, 'crashUsers')) : null;
    const versions = crashByVersion(rows);
    const n = daysBetween(state.dateStart, state.dateEnd) + 1, sub = p ? 'vs previous ' + (n === 1 ? 'day' : n + ' days') : '';
    const cards = '<div class="cards">' +
      card('Crash-free users', cf == null ? 'no users' : cf.toFixed(2) + '%', pcf != null && cf != null ? deltaHtml(cf, pcf, { points: true }) : '', sub || 'averaged over the days') +
      card('Crash events', fmtInt(crashes), p ? deltaHtml(crashes, sum(p, 'crashes'), { goodUp: false }) : '', sub) +
      card('Crash-affected users', fmtInt(crashUsers), p ? deltaHtml(crashUsers, sum(p, 'crashUsers'), { goodUp: false }) : '', 'added up day by day') +
      card('Crashes per 1,000 users', users ? (crashes / users * 1000).toFixed(2) : '0', '', 'per daily active user') +
      card('Versions with crashes', fmtInt(versions.filter(v => v.crashes > 0).length) + ' of ' + fmtInt(versions.length)) + '</div>';
    // daily crash-free line
    const byDay = new Map(); rows.forEach(r => { const o = byDay.get(r.date) || { u: 0, c: 0 }; o.u += r.users; o.c += r.crashUsers; byDay.set(r.date, o); });
    const days = [...byDay.keys()].sort(), vals = days.map(d => crashFree(byDay.get(d).u, byDay.get(d).c) ?? 100);
    const lo = Math.min(...vals);
    const chart = panel('Crash-free users by day', 'share of each day\'s users with no crash', chartHtml('crash-line', { labels: days.map(niceDate), tipLabels: days, series: [{ name: 'Crash-free users', color: 'var(--s1)', values: vals }], fmt: v => v.toFixed(2) + '%', axisFmt: v => (lo > 90 ? v.toFixed(1) : fmtInt(v)) + '%', fitY: true, maxY: 100, aria: 'Crash-free users by day' }));
    // newest version per game against the one before it
    const perGame = new Map(); versions.filter(v => v.users > 0).forEach(v => { (perGame.get(v.gameKey) || perGame.set(v.gameKey, []).get(v.gameKey)).push(v); });
    const latest = [...perGame.values()].map(list => {
      list.sort((a, b) => compareVersions(b.version, a.version)); const a = list[0], b = list[1];
      return { game: a.game, version: a.version, crashFree: a.crashFree, users: a.users, crashes: a.crashes, prevVersion: b ? b.version : '', prevCrashFree: b ? b.crashFree : null, change: b && a.crashFree != null && b.crashFree != null ? a.crashFree - b.crashFree : null };
    });
    const changeCell = r => r.change == null ? '<span class="faint">no earlier version</span>' : `<span class="tone ${Math.abs(r.change) < 0.05 ? '' : r.change > 0 ? 'good' : 'bad'}">${r.change > 0 ? '▲' : r.change < 0 ? '▼' : '•'} ${Math.abs(r.change).toFixed(2)} pts</span>`;
    const latestTable = panel('Newest version of each game', 'compared with the version before it', tableHtml('crash-latest', [
      { key: 'game', label: 'Game', type: 'text' }, { key: 'version', label: 'Newest version', type: 'text' },
      { key: 'crashFree', label: 'Crash-free users', type: 'num', render: crashFreeCell, noTotal: true, csv: r => r.crashFree },
      { key: 'crashes', label: 'Crash events', type: 'int', noTotal: true }, { key: 'prevVersion', label: 'Previous version', type: 'text' },
      { key: 'prevCrashFree', label: 'Previous crash-free', type: 'num', render: r => crashFreeCell({ crashFree: r.prevCrashFree }), noTotal: true, csv: r => r.prevCrashFree },
      { key: 'change', label: 'Change', type: 'num', render: changeCell, noTotal: true, csv: r => r.change }
    ], latest, { totals: false, sort: { key: 'crashFree', dir: 'asc' } }));
    const versionTable = panel('All versions', 'one row per game and version', tableHtml('crash-versions', [
      { key: 'game', label: 'Game', type: 'text' }, { key: 'version', label: 'Version', type: 'text' },
      { key: 'users', label: 'Active users (daily total)', type: 'int', total: r => r.reduce((a, x) => a + x.users, 0) },
      { key: 'crashUsers', label: 'Crash-affected users', type: 'int', total: r => r.reduce((a, x) => a + x.crashUsers, 0) },
      { key: 'crashFree', label: 'Crash-free users', type: 'num', render: crashFreeCell, noTotal: true, csv: r => r.crashFree },
      { key: 'crashes', label: 'Crash events', type: 'int', total: r => r.reduce((a, x) => a + x.crashes, 0) },
      { key: 'per1k', label: 'Crashes per 1,000 users', type: 'num', render: r => r.per1k.toFixed(2), noTotal: true },
      { key: 'first', label: 'First seen', type: 'text' }, { key: 'last', label: 'Last seen', type: 'text' }
    ], versions, { sort: { key: 'crashes', dir: 'desc' } }));
    return cards + chart + latestTable + versionTable +
      '<div class="notice">These numbers come from the crash events (app_exception) that Firebase Crashlytics sends to Google Analytics, so they count crashed users and crash events by version. Crash stack traces and issue titles stay in the Firebase console, under Crashlytics.</div>';
  }
};

/* ---------- Engagement ---------- */
const ENG_BREAKDOWNS = [['version', 'Version'], ['country', 'Country'], ['region', 'Region'], ['tier', 'Market tier'], ['game', 'Game'], ['platform', 'Platform']];
function engMatch(r, gs) {
  const f = state.filters;
  return gs.has(r.gameKey) && (!f.version || f.version.includes(r.version)) && (!f.country || f.country.includes(r.country)) &&
    (!f.region || f.region.includes(regionOf(r.country))) && (!f.tier || f.tier.includes(tierOf(r.country)));
}
function engRows(start = state.dateStart, end = state.dateEnd) {
  return memo('eng|' + start + '|' + end, () => { const gs = selectedGameSet(); return D.eng.filter(r => r.date >= start && r.date <= end && engMatch(r, gs)); });
}
function retRows(start = state.dateStart, end = state.dateEnd) {
  return memo('ret|' + start + '|' + end, () => { const gs = selectedGameSet(); return D.ret.filter(r => r.date >= start && r.date <= end && engMatch(r, gs)); });
}
const engLastDay = () => memoData('engLast', () => D.eng.reduce((a, r) => r.date > a ? r.date : a, ''));
const engKey = {
  version: r => r.version, country: r => r.country, region: r => regionOf(r.country), tier: r => tierOf(r.country),
  game: r => r.gameKey, platform: r => (gameMap.get(r.gameKey) || {}).platform || 'Unknown'
};
const engLabel = { country: countryName, game: gameLabel };
/* Totals for a set of engagement rows, with retention from the matching install-day rows.
   Day-N retention only counts install days that are at least N days old. */
function engSummary(eng, ret) {
  const last = engLastDay(), o = { users: 0, newUsers: 0, sessions: 0, engSec: 0, engaged: 0, days: new Set(), ret: {} };
  const installsByDay = new Map();
  eng.forEach(r => { o.users += r.users; o.newUsers += r.newUsers; o.sessions += r.sessions; o.engSec += r.engSec; o.engaged += r.engaged; o.days.add(r.date); installsByDay.set(r.date, (installsByDay.get(r.date) || 0) + r.newUsers); });
  RETENTION_DAYS.forEach(n => {
    let cohort = 0, back = 0;
    installsByDay.forEach((v, d) => { if (addDays(d, n) <= last) cohort += v; });
    ret.forEach(r => { if (r.n === n && addDays(r.date, n) <= last) back += r.users; });
    o.ret[n] = cohort ? back / cohort * 100 : null;
  });
  o.dau = o.days.size ? o.users / o.days.size : 0;
  o.sessPerUser = o.users ? o.sessions / o.users : 0;
  o.sessLen = o.sessions ? o.engSec / o.sessions : 0;
  o.playPerUser = o.users ? o.engSec / o.users : 0;
  o.engagedRate = o.sessions ? o.engaged / o.sessions * 100 : 0;
  return o;
}
const fmtDur = sec => { sec = Math.round(num(sec)); const m = Math.floor(sec / 60), s = sec % 60; return m >= 60 ? Math.floor(m / 60) + 'h ' + (m % 60) + 'm' : m + 'm ' + String(s).padStart(2, '0') + 's'; };
const fmtRet = v => v == null ? '—' : v.toFixed(1) + '%';
function retCell(v, maxV) {
  if (v == null) return '<span class="faint" data-tip="Not enough days have passed since these installs">—</span>';
  const a = Math.max(6, Math.min(60, v / (maxV || 50) * 60));
  return `<span class="heat" style="background:color-mix(in srgb, var(--s1) ${a.toFixed(0)}%, transparent)">${v.toFixed(1)}%</span>`;
}
PAGES.engagement = {
  title: 'Engagement', sub: 'Players, sessions and retention by version, country and market, from Firebase Analytics', filters: ['team', 'game', 'platform', 'version', 'region', 'tier', 'country'],
  render() {
    if (!D.eng.length) return '<div class="notice">No engagement data yet. The importer collects it from each game\'s Firebase Analytics on its next run; to fill past days too, run backfill in the importer script.</div>';
    const eng = engRows(), ret = retRows();
    if (!eng.length) return '<div class="notice">No players match these filters and dates.</div>';
    const s = engSummary(eng, ret), p = hasPrev() ? engSummary(engRows(...prevRange()), retRows(...prevRange())) : null;
    const n = daysBetween(state.dateStart, state.dateEnd) + 1, sub = p ? 'vs previous ' + (n === 1 ? 'day' : n + ' days') : '';
    const pd = (a, b, opt) => p && b != null && a != null ? deltaHtml(a, b, opt) : '';
    const cards = '<div class="cards">' +
      card('Installs (new players)', fmtInt(s.newUsers), pd(s.newUsers, p && p.newUsers), sub) +
      card('Daily active users', fmtInt(s.dau), pd(s.dau, p && p.dau), 'average per day') +
      card('Day 1 retention', fmtRet(s.ret[1]), pd(s.ret[1], p && p.ret[1], { points: true }), 'installs at least 1 day old') +
      card('Day 7 retention', fmtRet(s.ret[7]), pd(s.ret[7], p && p.ret[7], { points: true }), s.ret[7] == null ? 'needs installs 7+ days old' : 'installs at least 7 days old') +
      card('Day 30 retention', fmtRet(s.ret[30]), pd(s.ret[30], p && p.ret[30], { points: true }), s.ret[30] == null ? 'needs installs 30+ days old: start the range earlier' : 'installs at least 30 days old') +
      card('Sessions per player', s.sessPerUser.toFixed(2), pd(s.sessPerUser, p && p.sessPerUser), 'per active day') +
      card('Average session length', fmtDur(s.sessLen), pd(s.sessLen, p && p.sessLen), 'time in the game') +
      card('Play time per player', fmtDur(s.playPerUser), pd(s.playPerUser, p && p.playPerUser), 'per active day') + '</div>';

    // retention curve: overall, or one line per version (up to 3)
    const byVersion = new Map(); eng.forEach(r => byVersion.set(r.version, (byVersion.get(r.version) || 0) + r.newUsers));
    const picked = state.filters.version ? state.filters.version.slice() : [];
    const top = (picked.length ? picked : [...byVersion.keys()]).filter(v => byVersion.get(v)).sort((a, b) => byVersion.get(b) - byVersion.get(a)).slice(0, 3);
    const colors = ['var(--s1)', 'var(--s2)', 'var(--s3)'];
    const curveFor = (e, r) => { const x = engSummary(e, r); return [100].concat(RETENTION_DAYS.map(d => x.ret[d])); };
    let series;
    if (top.length > 1) series = top.map((v, i) => ({ name: 'Version ' + v, color: colors[i], values: curveFor(eng.filter(r => r.version === v), ret.filter(r => r.version === v)) }));
    else series = [{ name: top.length ? 'Version ' + top[0] : 'All players', color: colors[0], values: curveFor(eng, ret) }];
    const usable = series.map(x => ({ name: x.name, color: x.color, values: x.values.map(v => v == null ? NaN : v) }));
    const cutoff = Math.max(...usable.map(x => x.values.reduce((a, v, i) => Number.isFinite(v) ? i + 1 : a, 1)));
    usable.forEach(x => { x.values = x.values.slice(0, cutoff); });
    const legend = usable.length > 1 ? '<div class="legend">' + usable.map(x => `<span style="display:inline-flex;gap:6px;align-items:center"><i class="key" style="--k:${x.color}"></i>${esc(x.name)}</span>`).join('') + '</div>' : '';
    const curve = panel('Retention curve', top.length > 1 ? 'largest versions in this selection; pick versions in the filter to compare others' : 'share of installs still playing N days later',
      legend + chartHtml('ret-curve', { labels: ['Day 0', 'Day 1', 'Day 3', 'Day 7', 'Day 14', 'Day 30'].slice(0, cutoff), series: usable, fmt: v => v.toFixed(1) + '%', axisFmt: v => fmtInt(v) + '%', aria: 'Retention curve' }));

    // daily players and installs
    const byDay = new Map(); eng.forEach(r => { const o = byDay.get(r.date) || { u: 0, i: 0 }; o.u += r.users; o.i += r.newUsers; byDay.set(r.date, o); });
    const days = [...byDay.keys()].sort(), peak = Math.max(1, ...days.map(d => byDay.get(d).u));
    const daily = panel('Daily players and installs', '', '<div class="legend"><span style="display:inline-flex;gap:6px;align-items:center"><i class="key" style="--k:var(--s1)"></i>Daily active users</span><span style="display:inline-flex;gap:6px;align-items:center"><i class="key" style="--k:var(--s2)"></i>Installs</span></div>' +
      chartHtml('eng-daily', { labels: days.map(niceDate), tipLabels: days, series: [{ name: 'Daily active users', color: 'var(--s1)', values: days.map(d => byDay.get(d).u) }, { name: 'Installs', color: 'var(--s2)', values: days.map(d => byDay.get(d).i) }], fmt: v => fmtInt(v), axisFmt: axisNumber(peak), aria: 'Daily active users and installs' }));

    // cohort table by install day
    const cohorts = days.map(d => { const e = eng.filter(r => r.date === d), x = engSummary(e, ret.filter(r => r.date === d)); return Object.assign({ date: d, installs: x.newUsers }, ...RETENTION_DAYS.map(k => ({ ['d' + k]: x.ret[k] }))); }).filter(r => r.installs > 0);
    const maxD1 = Math.max(1, ...cohorts.map(r => r.d1 || 0));
    const retCol = k => ({ key: 'd' + k, label: 'Day ' + k, type: 'num', render: r => retCell(r['d' + k], maxD1), noTotal: true, totalRender: () => fmtRet(s.ret[k]), csv: r => r['d' + k] });
    const cohortTable = panel('Retention by install day', 'each row is the players who installed that day', tableHtml('eng-cohorts', [{ key: 'date', label: 'Install day', type: 'text' }, { key: 'installs', label: 'Installs', type: 'int' }].concat(RETENTION_DAYS.map(retCol)), cohorts, { sort: { key: 'date', dir: 'desc' }, pageSize: 31 }));

    // breakdown
    const dim = ENG_BREAKDOWNS.some(b => b[0] === state.engBreakdown) ? state.engBreakdown : 'version', keyFn = engKey[dim];
    const groups = new Map(); eng.forEach(r => { const k = keyFn(r); (groups.get(k) || groups.set(k, { e: [], r: [] }).get(k)).e.push(r); });
    ret.forEach(r => { const g = groups.get(keyFn(r)); if (g) g.r.push(r); });
    const minInstalls = state.engMin || 0;
    const brows = [...groups].map(([k, g]) => { const x = engSummary(g.e, g.r); return { key: k, label: engLabel[dim] ? engLabel[dim](k) : k, installs: x.newUsers, dau: x.dau, sessPerUser: x.sessPerUser, sessLen: x.sessLen, playPerUser: x.playPerUser, d1: x.ret[1], d3: x.ret[3], d7: x.ret[7], d14: x.ret[14], d30: x.ret[30] }; }).filter(r => r.installs >= minInstalls);
    const maxB = Math.max(1, ...brows.map(r => r.d1 || 0));
    const bCols = [{ key: 'label', label: ENG_BREAKDOWNS.find(b => b[0] === dim)[1], type: 'text', sortKey: dim === 'version' ? 'key' : 'label' },
      { key: 'installs', label: 'Installs', type: 'int', total: () => s.newUsers }, { key: 'dau', label: 'Avg daily users', type: 'int', total: () => s.dau },
      { key: 'sessPerUser', label: 'Sessions / player', type: 'num', render: r => r.sessPerUser.toFixed(2), noTotal: true },
      { key: 'sessLen', label: 'Session length', type: 'num', render: r => fmtDur(r.sessLen), noTotal: true },
      { key: 'playPerUser', label: 'Play time / player', type: 'num', render: r => fmtDur(r.playPerUser), noTotal: true }]
      .concat(RETENTION_DAYS.map(k => ({ key: 'd' + k, label: 'D' + k, type: 'num', render: r => retCell(r['d' + k], maxB), noTotal: true, csv: r => r['d' + k] })));
    const controls = `<div class="seg">${ENG_BREAKDOWNS.map(([v, l]) => `<button class="${v === dim ? 'active' : ''}" data-act="engBreakdown" data-v="${v}"${v === dim ? ' aria-pressed="true"' : ''}>${esc(l)}</button>`).join('')}</div>` +
      `<label class="muted" style="display:inline-flex;gap:6px;align-items:center;font-size:12.5px" for="eng-min">Min. installs <input id="eng-min" type="number" min="0" step="10" value="${minInstalls}" data-change="engMin" style="width:80px;border:1px solid var(--line-strong);border-radius:8px;padding:4px 8px;background:var(--surface)"></label>`;
    const breakdown = panel('Breakdown', 'compare versions, countries and markets', tableHtml('eng-by-' + dim, bCols, brows, { sort: { key: 'installs', dir: 'desc' } }), controls);

    return cards + '<div class="grid2">' + curve + daily + '</div>' + breakdown + cohortTable +
      '<div class="notice">From each game\'s Firebase Analytics. Version is the app version a player was on that day, so players who update move to the new version. Day-N retention is the share of a day\'s installs who opened the game again exactly N days later; days in Firebase are in each property\'s own timezone. GameAnalytics needs its paid Pro plan for API access, so it isn\'t used.</div>';
  }
};

/* ---------- reports ---------- */
const REPORT_DIMS = ['date', 'week', 'month', 'game', 'platform', 'team', 'country', 'source', 'adNetwork', 'uaNetwork', 'campaign'];
PAGES.reports = {
  title: 'Reports', sub: 'Build your own table and export it',
  render() {
    const r = state.report, mode = reportMode(r.dims);
    const blocked = d => { const k = DIMS[d].kind; return !r.dims.includes(d) && ((k === 'rev' && r.dims.some(x => DIMS[x].kind === 'spend')) || (k === 'spend' && r.dims.some(x => DIMS[x].kind === 'rev'))); };
    const dimBoxes = REPORT_DIMS.map(d => `<label class="${blocked(d) ? 'disabled' : ''}"><input type="checkbox" data-change="reportDim" value="${d}"${r.dims.includes(d) ? ' checked' : ''}${blocked(d) ? ' disabled' : ''}>${esc(DIMS[d].label)}</label>`).join('');
    const metBoxes = Object.keys(METRICS).map(m => { const ok = mode && metricAllowed(mode, m); return `<label class="${ok ? '' : 'disabled'}"><input type="checkbox" data-change="reportMetric" value="${m}"${r.metrics.includes(m) ? ' checked' : ''}${ok ? '' : ' disabled'}>${esc(METRICS[m].label)}</label>`; }).join('');
    const metrics = r.metrics.filter(m => mode && metricAllowed(mode, m));
    const cols = r.dims.map(dimCol).concat(metrics.map(m => metricCol(m, m === 'revenue' && mode === 'spend' ? 'Attributed revenue' : null)));
    const rows = r.dims.length && metrics.length ? aggregate(r.dims) : [];
    const first = r.dims[0], sort = first && ['date', 'week', 'month'].includes(first) ? { key: first, dir: 'desc' } : metrics[0] ? { key: metrics[0], dir: 'desc' } : null;
    const views = D.views.length ? D.views.map(v => `<span class="seg"><button data-act="loadView" data-id="${esc(v.id)}">${esc(v.name)}</button><button data-act="deleteView" data-id="${esc(v.id)}" aria-label="Delete saved view ${esc(v.name)}">Delete</button></span>`).join(' ') : '<span class="muted">No saved views yet.</span>';
    const hint = mode === 'rev' ? 'Revenue source and ad network only exist for revenue, so spend metrics are off.' : mode === 'spend' ? 'With a campaign or UA network in play, revenue is attributed revenue.' : '';
    return panel('Report builder', '', `<div class="field"><span>Break down by</span><div class="checks">${dimBoxes}</div></div><div class="field" style="margin-top:12px"><span>Metrics</span><div class="checks">${metBoxes}</div></div>${hint ? `<p class="muted" style="margin:10px 0 0">${hint}</p>` : ''}`, '<button class="btn primary" data-act="saveView">Save this view</button>') +
      panel('Saved views', '', '<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">' + views + '</div>') +
      panel('Result', fmtInt(rows.length) + ' rows', tableHtml('report-' + r.dims.join('-'), cols, rows, { sort, pageSize: 50, empty: 'Pick at least one breakdown and one metric.' }));
  }
};

/* ---------- Firebase check ---------- */
function varianceCell(r) {
  if (!r.dash && !r.fbAd) return '<span class="faint">no data</span>';
  if (!r.fbAd) return '<span class="tone warn">• No Firebase data</span>';
  const a = Math.abs(r.variance), tone = a < 10 ? 'good' : a < 25 ? 'warn' : 'bad', word = a < 10 ? 'Match' : a < 25 ? 'Check' : 'Mismatch';
  return `<span class="tone ${tone}">${word} · ${r.variance > 0 ? '+' : ''}${r.variance.toFixed(1)}%</span>`;
}
PAGES.validator = {
  title: 'Firebase check', sub: 'Ad revenue from AdMob and MAX against what Firebase / Google Analytics recorded', filters: ['team', 'game', 'platform'],
  render() {
    const gs = selectedGameSet(), byGame = state.validatorView === 'game', keyOf = r => byGame ? r.gameKey : r.date, m = new Map();
    const slot = r => { const k = keyOf(r); let o = m.get(k); if (!o) m.set(k, o = { key: k, label: byGame ? gameLabel(k) : k, dash: 0, fbAd: 0, iap: 0, users: 0, newUsers: 0, days: new Set() }); return o; };
    D.rev.forEach(r => { if (r.date >= state.dateStart && r.date <= state.dateEnd && gs.has(r.gameKey)) slot(r).dash += r.revenue; });
    D.fb.forEach(r => { if (r.date >= state.dateStart && r.date <= state.dateEnd && gs.has(r.gameKey)) { const o = slot(r); o.fbAd += r.adRevenue; o.iap += r.iapRevenue; o.users += r.activeUsers; o.newUsers += r.newUsers; o.days.add(r.date); } });
    const rows = [...m.values()].map(o => Object.assign(o, { diff: o.fbAd - o.dash, variance: o.dash ? (o.fbAd - o.dash) / o.dash * 100 : 0, dau: o.days.size ? o.users / o.days.size : 0 }));
    const sum = k => rows.reduce((a, r) => a + r[k], 0), dash = sum('dash'), fbAd = sum('fbAd');
    const tot = { dash, fbAd, variance: dash ? (fbAd - dash) / dash * 100 : 0 };
    const cols = [{ key: 'label', label: byGame ? 'Game' : 'Date', type: 'text', sortKey: 'key' }, { key: 'dash', label: 'AdMob + MAX revenue', type: 'money', total: r => r.reduce((a, x) => a + x.dash, 0) }, { key: 'fbAd', label: 'Firebase ad revenue', type: 'money', total: r => r.reduce((a, x) => a + x.fbAd, 0) }, { key: 'diff', label: 'Difference', type: 'money', total: r => r.reduce((a, x) => a + x.diff, 0) }, { key: 'variance', label: 'Variance', type: 'num', render: varianceCell, noTotal: true, csv: r => r.variance }, { key: 'iap', label: 'In-app purchases', type: 'money', total: r => r.reduce((a, x) => a + x.iap, 0) }, { key: 'dau', label: 'Avg daily users', type: 'int', noTotal: true }, { key: 'newUsers', label: 'New users', type: 'int', total: r => r.reduce((a, x) => a + x.newUsers, 0) }];
    return '<div class="cards">' + card('AdMob + MAX revenue', cardMoney(dash)) + card('Firebase ad revenue', cardMoney(fbAd)) + card('Variance', dash && fbAd ? (tot.variance > 0 ? '+' : '') + tot.variance.toFixed(1) + '%' : 'no data', '', 'Firebase against AdMob + MAX') + card('In-app purchases', cardMoney(sum('iap')), '', 'from Firebase') + card('New users', fmtInt(sum('newUsers')), '', 'from Firebase') + '</div>' +
      '<div class="notice">Firebase counts ad revenue from ad impression events sent by the app, so a few percent of difference is normal. A large gap usually means a missing ad revenue event, an app version without the SDK, or a game mapped to the wrong data stream.</div>' +
      panel('Comparison', 'under 10% is a match, 10–25% needs a check', tableHtml('validator-' + state.validatorView, cols, rows, { sort: byGame ? { key: 'dash', dir: 'desc' } : { key: 'label', dir: 'desc' } }), seg('validatorView', [['game', 'By game'], ['date', 'By day']], state.validatorView));
  }
};

/* ---------- connectors ---------- */
const CONNECTORS = [['googleAds', 'Google Ads', 'Spend, campaigns and installs'], ['adMob', 'AdMob', 'Ad revenue by app, country and ad source'], ['max', 'AppLovin MAX', 'Mediation revenue, Google networks excluded'], ['firebase', 'Firebase / Google Analytics', 'Ad revenue cross-check, purchases, users and crashes'], ['engagement', 'Engagement (Firebase Analytics)', 'Players, sessions, play time and retention by version and country']];
PAGES.connectors = {
  title: 'Connectors', sub: 'Where the numbers come from and when they last arrived', filters: false,
  render() {
    const cards = CONNECTORS.map(([key, name, scope]) => {
      const s = D.sync[key] || {}, st = s.status === 'ok' ? 'ok' : s.status === 'error' ? 'error' : s.status === 'skipped' ? 'skipped' : 'none';
      const label = { ok: '✓ Connected', error: '✕ Last import failed', skipped: '• Not set up', none: '• No import yet' }[st];
      return `<div class="panel conn"><h3>${esc(name)}</h3><p>${esc(scope)}</p><dl><dt>Status</dt><dd><span class="status ${st}">${label}</span></dd><dt>Rows in last import</dt><dd class="num">${fmtInt(s.records || 0)}</dd><dt>Last import</dt><dd>${s.lastSync ? esc(new Date(s.lastSync).toLocaleString('en-GB', { timeZone: state.timezone, dateStyle: 'medium', timeStyle: 'short' })) : 'Never'}</dd><dt>Days covered</dt><dd>${s.rangeStart ? esc(s.rangeStart + ' to ' + s.rangeEnd) : 'None'}</dd>${s.message ? `<dt>Note</dt><dd>${esc(s.message)}</dd>` : ''}</dl></div>`;
    }).join('');
    return '<div class="conn-grid">' + cards + '</div>' + panel('How imports run', '', `<p class="muted" style="margin:0;max-width:70ch">The Glitch importer is a Google Apps Script that runs every six hours under your Google account. It pulls the last few days from each source, so late corrections from the ad networks are picked up, and writes one record per game per day into Firestore. This site only reads those records. To pull the newest numbers into this page, use Reload data.</p>${canRefresh() ? '<p style="margin:12px 0 0"><button class="btn" data-act="reload">Reload data</button></p>' : ''}`);
  }
};

/* ---------- management ---------- */
const gameKeyFor = (platform, storeId) => (platform === 'iOS' ? 'ios' : 'android') + '_' + String(storeId).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
const statusCell = x => isActive(x) ? '<span class="status ok">✓ Active</span>' : '<span class="status none">• Archived</span>';
const actionsCell = (kind, id, x) => `<button class="btn small" data-act="editEntity" data-kind="${kind}" data-id="${esc(id)}">Edit</button> <button class="btn small" data-act="archiveEntity" data-kind="${kind}" data-id="${esc(id)}">${isActive(x) ? 'Archive' : 'Restore'}</button>`;
const checklist = (name, items, selected) => '<div class="checklist">' + (items.length ? items.map(([v, l]) => `<label><input type="checkbox" name="${name}" value="${esc(v)}"${selected.includes(v) ? ' checked' : ''}>${esc(l)}</label>`).join('') : '<span class="muted">Nothing to pick yet.</span>') + '</div>';
const field = (label, html, hint) => `<label class="field"><span>${esc(label)}</span>${html}${hint ? `<small>${esc(hint)}</small>` : ''}</label>`;
const input = (id, value, extra = '') => `<input id="${id}" value="${esc(value ?? '')}" ${extra}>`;
const select = (id, options, value) => `<select id="${id}">${options.map(([v, l]) => `<option value="${esc(v)}"${v === value ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
const val = id => { const el = $('#' + id); return el ? el.value.trim() : ''; };
const checked = name => $$(`#modal-root input[name="${name}"]:checked`).map(x => x.value);

const ENTITY = {
  games: {
    title: 'Games', sub: 'The games in this dashboard and how each source identifies them', single: 'game', list: () => D.games, id: g => g.key,
    cols: () => [{ key: 'name', label: 'Game', type: 'text' }, { key: 'platform', label: 'Platform', type: 'text' }, { key: 'storeId', label: 'Store ID', type: 'text' }, { key: 'teamName', label: 'Team', type: 'text' }, { key: 'admobAppId', label: 'AdMob app ID', type: 'text' }, { key: 'ga4StreamId', label: 'Analytics stream', type: 'text' }, { key: 'status', label: 'Status', type: 'text', render: statusCell }, { key: 'key', label: 'Actions', type: 'text', render: g => actionsCell('games', g.key, g), csv: () => '' }],
    rows: () => D.games.map(g => Object.assign({}, g, { teamName: teamOfGame(g.key) })),
    form: g => '<div class="form-grid">' + field('Game name', input('f-name', g.name)) + field('Platform', select('f-platform', [['Android', 'Android'], ['iOS', 'iOS']], g.platform || 'Android')) + field('Store ID', input('f-store', g.storeId, g.key ? 'disabled' : ''), 'Android package name, or the numeric App Store ID on iOS') + field('iOS bundle ID', input('f-bundle', g.bundleId), 'iOS only') + field('AdMob app ID', input('f-admob', g.admobAppId), 'ca-app-pub-…~…') + field('Analytics property ID', input('f-prop', g.ga4PropertyId)) + field('Analytics stream ID', input('f-stream', g.ga4StreamId)) + field('Team', select('f-team', [['', 'No team']].concat(D.teams.filter(isActive).map(t => [t.id, t.name])), g.teamId || '')) + '</div>',
    read(g) {
      const name = val('f-name'), platform = val('f-platform'), storeId = g.key ? g.storeId : val('f-store');
      if (!name) throw new Error('Give the game a name.');
      if (!g.key && !storeId) throw new Error('Add the store ID, so the importer can match this game.');
      const key = g.key || gameKeyFor(platform, storeId);
      if (!g.key && D.games.some(x => x.key === key)) throw new Error('A game with that store ID already exists.');
      return { key, gameKey: key, name, platform, storeId: storeId || '', bundleId: val('f-bundle'), admobAppId: val('f-admob'), ga4PropertyId: val('f-prop'), ga4StreamId: val('f-stream'), teamId: val('f-team'), status: g.status || 'active' };
    },
    strip: g => { const o = Object.assign({}, g); delete o.key; delete o.id; return o; }
  },
  teams: {
    title: 'Teams', sub: 'Group games so people can filter by team', single: 'team', list: () => D.teams, id: t => t.id,
    cols: () => [{ key: 'name', label: 'Team', type: 'text' }, { key: 'gameNames', label: 'Games', type: 'text', wrap: true }, { key: 'status', label: 'Status', type: 'text', render: statusCell }, { key: 'id', label: 'Actions', type: 'text', render: t => actionsCell('teams', t.id, t), csv: () => '' }],
    rows: () => D.teams.map(t => Object.assign({}, t, { gameNames: (t.gameKeys || []).map(gameLabel).join(', ') || 'No games' })),
    form: t => field('Team name', input('f-name', t.name)) + '<div class="field"><span>Games</span>' + checklist('f-games', D.games.filter(isActive).map(g => [g.key, gameLabel(g.key)]), t.gameKeys || []) + '</div>',
    read(t) { const name = val('f-name'); if (!name) throw new Error('Give the team a name.'); return { id: t.id || 'TEAM-' + Date.now(), name, gameKeys: checked('f-games'), status: t.status || 'active' }; },
    strip: t => t
  },
  users: {
    title: 'Users', sub: 'Who can sign in and what they can see', single: 'user', list: () => D.users, id: u => u.email,
    cols: () => [{ key: 'name', label: 'Name', type: 'text' }, { key: 'email', label: 'Email', type: 'text' }, { key: 'role', label: 'Role', type: 'text' }, { key: 'access', label: 'Sees', type: 'text', wrap: true }, { key: 'status', label: 'Status', type: 'text', render: statusCell }, { key: 'id', label: 'Actions', type: 'text', render: u => actionsCell('users', u.email, u), csv: () => '' }],
    rows: () => D.users.map(u => Object.assign({}, u, { access: u.allGames || roleRank(u.role) >= 2 ? 'All games' : ((u.teamIds || []).map(id => (D.teams.find(t => t.id === id) || {}).name || id).concat((u.gameKeys || []).map(gameLabel)).join(', ') || 'Nothing yet') })),
    form: u => '<div class="form-grid">' + field('Google account email', input('f-email', u.email, (u.email ? 'disabled ' : '') + 'type="email"'), 'They sign in with this Google account') + field('Name', input('f-name', u.name)) + field('Role', select('f-role', ROLES.filter(r => me.role === 'Super Admin' || roleRank(r) < 2 || r === u.role).map(r => [r, r]), u.role || 'Viewer')) + field('Access', select('f-all', [['no', 'Only the teams and games below'], ['yes', 'All games']], u.allGames ? 'yes' : 'no')) + '</div><div class="form-grid"><div class="field"><span>Teams</span>' + checklist('f-teams', D.teams.filter(isActive).map(t => [t.id, t.name]), u.teamIds || []) + '</div><div class="field"><span>Individual games</span>' + checklist('f-games', D.games.filter(isActive).map(g => [g.key, gameLabel(g.key)]), u.gameKeys || []) + '</div></div>',
    read(u) {
      const email = (u.email || val('f-email')).toLowerCase();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('Enter a valid email address.');
      if (!u.email && D.users.some(x => x.email === email)) throw new Error('That person is already on the list.');
      return { email, name: val('f-name') || email, role: val('f-role') || 'Viewer', allGames: val('f-all') === 'yes', teamIds: checked('f-teams'), gameKeys: checked('f-games'), status: u.status || 'active' };
    },
    strip: u => u
  }
};
Object.keys(ENTITY).forEach(kind => {
  const e = ENTITY[kind];
  PAGES[kind] = { title: e.title, sub: e.sub, filters: false, render: () => panel(e.title, fmtInt(e.list().filter(isActive).length) + ' active', tableHtml('manage-' + kind, e.cols(), e.rows(), { totals: false }), `<button class="btn primary" data-act="editEntity" data-kind="${kind}" data-id="">Add ${e.single}</button>`) };
});
let editing = null;
const guardSuper = u => !(u && roleRank(u.role) >= 2 && me.role !== 'Super Admin');   // mirrors firestore.rules
Object.assign(ACTIONS, {
  editEntity(el) {
    const e = ENTITY[el.dataset.kind], item = e.list().find(x => e.id(x) === el.dataset.id) || {};
    if (el.dataset.kind === 'users' && !guardSuper(item)) { toast('Only a Super Admin can change an Admin or a Super Admin.', 'error'); return; }
    editing = { kind: el.dataset.kind, item };
    openModal((el.dataset.id ? 'Edit ' : 'Add ') + e.single, e.form(item), '<button class="btn" data-act="closeModal">Cancel</button><button class="btn primary" data-act="saveEntity">Save</button>');
  },
  async saveEntity() {
    const e = ENTITY[editing.kind]; let next;
    try { next = e.read(editing.item); } catch (err) { toast(err.message, 'error'); return; }
    try { await saveDoc(editing.kind, e.id(next), e.strip(next)); } catch (err) { toast('Could not save: ' + (err.message || err), 'error'); return; }
    const list = e.list(), i = list.findIndex(x => e.id(x) === e.id(next));
    if (i >= 0) list[i] = Object.assign({}, list[i], next); else list.push(next);
    closeModal(); dataChanged(); render(); toast('Saved.' + (DEMO ? ' Sample mode keeps changes only until you reload the page.' : ''));
  },
  archiveEntity(el) {
    const kind = el.dataset.kind, e = ENTITY[kind], item = e.list().find(x => e.id(x) === el.dataset.id); if (!item) return;
    if (kind === 'users' && item.email === me.email) { toast('You cannot archive your own account.', 'error'); return; }
    if (kind === 'users' && !guardSuper(item)) { toast('Only a Super Admin can change an Admin or a Super Admin.', 'error'); return; }
    const restoring = !isActive(item);
    const go = async () => {
      const status = restoring ? 'active' : 'archived';
      try { await saveDoc(kind, e.id(item), { status }); } catch (err) { toast('Could not save: ' + (err.message || err), 'error'); return; }
      item.status = status; dataChanged(); render(); toast(restoring ? 'Restored.' : 'Archived. Its history is kept.');
    };
    if (restoring) go(); else confirmDialog('Archive this ' + e.single + '?', kind === 'users' ? 'They will no longer be able to sign in. You can restore them later.' : 'It will be hidden from the dashboard and filters. Its data is kept and you can restore it later.', 'Archive', go);
  },
  chartView(el) { state.chart.view = el.dataset.v; render(); },
  chartGran(el) { state.chart.gran = el.dataset.v; render(); },
  series(el) { const off = state.chart.off, k = el.dataset.v; if (!off[k] && ['revenue', 'spend', 'profit'].filter(x => !off[x]).length === 1) return; off[k] = !off[k]; render(); },
  breakdown(el) { state.breakdown[el.dataset.page] = el.dataset.v; render(); },
  validatorView(el) { state.validatorView = el.dataset.v; render(); },
  engBreakdown(el) { state.engBreakdown = el.dataset.v; render(); },
  saveView() { openModal('Save this view', field('Name', input('f-view', '')), '<button class="btn" data-act="closeModal">Cancel</button><button class="btn primary" data-act="saveViewOk">Save</button>'); },
  async saveViewOk() {
    const name = val('f-view'); if (!name) { toast('Give the view a name.', 'error'); return; }
    const v = { id: 'VIEW-' + Date.now(), name, dims: [...state.report.dims], metrics: [...state.report.metrics], owner: me.email, createdAt: new Date().toISOString() };
    try { await saveDoc('report_views', v.id, v); } catch (err) { toast('Could not save: ' + (err.message || err), 'error'); return; }
    D.views.push(v); if (DEMO) store.set('views', D.views); closeModal(); render(); toast('View saved.');
  },
  loadView(el) { const v = D.views.find(x => x.id === el.dataset.id); if (!v) return; state.report = { dims: v.dims.filter(d => DIMS[d]), metrics: v.metrics.filter(m => METRICS[m]) }; render(); },
  deleteView(el) {
    const v = D.views.find(x => x.id === el.dataset.id); if (!v) return;
    confirmDialog('Delete this saved view?', '“' + v.name + '” will be removed for everyone.', 'Delete', async () => {
      try { await deleteDoc('report_views', v.id); } catch (err) { toast('Could not delete: ' + (err.message || err), 'error'); return; }
      D.views = D.views.filter(x => x.id !== v.id); if (DEMO) store.set('views', D.views); render();
    });
  },
  signIn() {
    const provider = new window.firebase.auth.GoogleAuthProvider();
    fb.auth.signInWithPopup(provider).catch(err => { if (err && err.code === 'auth/popup-blocked') return fb.auth.signInWithRedirect(provider); renderLogin(err.message || String(err)); });
  }
});
Object.assign(CHANGES, {
  reportDim(el) { const r = state.report; r.dims = el.checked ? REPORT_DIMS.filter(d => r.dims.includes(d) || d === el.value) : r.dims.filter(d => d !== el.value); render(); },
  reportMetric(el) { const r = state.report; r.metrics = el.checked ? Object.keys(METRICS).filter(m => r.metrics.includes(m) || m === el.value) : r.metrics.filter(m => m !== el.value); render(); },
  engMin(el) { state.engMin = Math.max(0, Number(el.value) || 0); render(); },
  timezone(el) { let ok = true; try { new Intl.DateTimeFormat('en', { timeZone: el.value }); } catch (_) { ok = false; } if (!ok || !el.value) { toast('That is not a timezone name. Try something like Asia/Karachi.', 'error'); return; } state.timezone = el.value; store.set('timezone', el.value); if (state.preset !== 'custom') setPreset(state.preset); render(); ensureRange(); }
});

/* ---------- settings ---------- */
PAGES.settings = {
  title: 'Settings', sub: 'Preferences for this browser and how permissions work', filters: false,
  render() {
    let zones = ['UTC', 'Asia/Karachi']; try { zones = Intl.supportedValuesOf('timeZone'); } catch (_) { /* older browsers */ }
    return '<div class="grid2">' +
      panel('Reporting timezone', '', `<label class="field" for="tz"><span>Used for Today, Yesterday and the other date presets</span><input id="tz" list="tz-list" value="${esc(state.timezone)}" data-change="timezone"><datalist id="tz-list">${zones.map(z => `<option value="${esc(z)}"></option>`).join('')}</datalist><small>Each source reports days in its own account timezone. AppLovin MAX always reports in UTC.</small></label>`) +
      panel('Appearance', '', `<p class="muted" style="margin:0 0 10px">Currently ${isDark() ? 'dark' : 'light'}.</p><button class="btn" data-act="theme">Switch to ${isDark() ? 'light' : 'dark'} mode</button>`) +
      panel('Roles', '', '<div class="conn"><dl><dt>Super Admin</dt><dd>Everything, including other admins</dd><dt>Admin</dt><dd>Games, teams and users</dd><dt>Manager</dt><dd>All analytics, can reload data</dd><dt>Viewer</dt><dd>Analytics for their teams and games</dd></dl></div>' + (canManage() ? '<p style="margin:12px 0 0"><button class="btn primary" data-act="nav" data-page="users">Manage users</button></p>' : '')) +
      panel('About', '', `<div class="conn"><dl><dt>Version</dt><dd>${esc(CFG.shortName)} v${esc(CFG.version)}</dd><dt>Data</dt><dd>${DEMO ? 'Built-in sample data' : 'Firestore project ' + esc(CFG.firebase.projectId)}</dd><dt>Signed in as</dt><dd>${esc(me.email)}</dd><dt>Days in memory</dt><dd>${D.loaded.start ? esc(D.loaded.start + ' to ' + D.loaded.end) : 'None yet'}</dd></dl></div>`) + '</div>';
  }
};

/* ---------- sign-in screens and start-up ---------- */
function loginCard(inner) { $('#app').innerHTML = `<div class="login"><div class="login-card"><img src="${ASSETS.mark}" alt="Glitch"><h1>${esc(CFG.appName)}</h1>${inner}</div></div>`; }
function renderLogin(error) { loginCard(`<p>Sign in with your Google account to see the dashboard.</p><button class="btn primary" data-act="signIn">Sign in with Google</button>${error ? `<p class="bad">${esc(error)}</p>` : ''}`); }
function renderDenied() { loginCard(`<p><strong>${esc(me.email)}</strong> is not on the access list yet.</p><p>Ask a Glitch admin to add this address under Users, then sign in again.</p><button class="btn" data-act="signOut">Use a different account</button>`); }

async function boot() {
  applyTheme();
  const saved = store.get('page', 'dashboard'); state.page = PAGES[saved] ? saved : 'dashboard';
  setPreset(PRESETS.some(p => p[0] === CFG.defaultRange) ? CFG.defaultRange : 'last30');
  if (DEMO) {
    const s = window.GLITCH_SAMPLE(todayIn(state.timezone), addDays);
    D.games = s.games.map(normalizeGame); D.teams = s.teams; D.users = s.users.map(normalizeUser); D.rev = s.rev; D.spend = s.spend; D.fb = s.fb; D.crash = s.crash || []; D.eng = s.eng || []; D.ret = s.ret || []; D.sync = s.sync;
    D.views = store.get('views', []); D.loaded = { start: s.start, end: s.end };
    me.email = D.users[0].email; me.name = D.users[0].name; me.role = 'Super Admin'; me.profile = D.users[0];
    dataChanged(); render(); return;
  }
  try { await initFirebase(); } catch (e) { renderLogin('Firebase could not start: ' + (e.message || e)); return; }
  fb.auth.onAuthStateChanged(async user => {
    if (!user) { renderLogin(); return; }
    loginCard('<p>Loading your dashboard…</p>');
    try {
      if (!(await loadProfile(user))) { renderDenied(); return; }
      await loadMeta(); render(); await ensureRange();
    } catch (e) { renderLogin('Could not load your account: ' + (e.message || e)); }
  });
}
boot();
