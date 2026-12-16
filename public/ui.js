/* Glitch Marketing Intelligence — UI building blocks: shell, filters, charts, tables, dialogs. */
'use strict';

const NAV = [
  { label: 'Analytics', items: [['dashboard', 'Dashboard'], ['revenue', 'Revenue'], ['spend', 'Spend'], ['profit', 'Profit & ROAS'], ['installs', 'Installs'], ['campaigns', 'Campaigns'], ['networks', 'Networks'], ['engagement', 'Engagement'], ['crashlytics', 'Crashlytics'], ['reports', 'Reports']] },
  { label: 'Data', items: [['validator', 'Firebase check'], ['connectors', 'Connectors']] },
  { label: 'Management', items: [['games', 'Games', true], ['teams', 'Teams', true], ['users', 'Users', true], ['settings', 'Settings']] }
];
const ADMIN_PAGES = ['games', 'teams', 'users'];
const PAGES = {};   // filled in pages.js
let tableSpecs = {}, chartSpecs = {};
const tableState = {};

const isDark = () => state.theme ? state.theme === 'dark' : !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
function applyTheme() { if (state.theme) document.documentElement.dataset.theme = state.theme; }

/* ---------- page shell ---------- */
function render() {
  renderMemo.clear(); tableSpecs = {}; chartSpecs = {};
  if (ADMIN_PAGES.includes(state.page) && !canManage()) state.page = 'dashboard';
  const page = PAGES[state.page] || PAGES.dashboard;
  const body = page.render(), list = $('#pop-list'), listScroll = list ? list.scrollTop : 0;
  $('#app').innerHTML = shellHtml(page, body);
  mountTables(); mountCharts(); restoreMenuFocus();
  if (listScroll && $('#pop-list')) $('#pop-list').scrollTop = listScroll;
}
function shellHtml(page, body) {
  const nav = NAV.map(g => {
    const items = g.items.filter(i => !i[2] || canManage());
    return '<div class="nav-label">' + esc(g.label) + '</div>' + items.map(([id, label]) => `<button class="${state.page === id ? 'active' : ''}" data-act="nav" data-page="${id}"${state.page === id ? ' aria-current="page"' : ''}>${esc(label)}</button>`).join('');
  }).join('');
  const notices = (D.loading ? '<div class="notice">Loading data…</div>' : '') + (D.error ? '<div class="notice error">' + esc(D.error) + '</div>' : '');
  return `<div class="app${state.navOpen ? ' nav-open' : ''}">
  <aside class="side">
    <div class="brand"><img src="${ASSETS.mark}" alt=""><div><strong>Glitch</strong><span>Marketing Intelligence</span></div></div>
    <nav class="nav" aria-label="Sections">${nav}</nav>
    <div class="side-foot">${esc(CFG.shortName)} v${esc(CFG.version)}${DEMO ? ' · sample data' : ''}</div>
  </aside>
  <div class="main">
    <header class="top">
      <button class="pill menu-btn" data-act="toggleNav">Menu</button>
      <div><h2>${esc(page.title)}</h2><p>${esc(page.sub)}</p></div>
      <div class="top-actions">
        ${DEMO ? '<span class="badge" data-tip="Made-up games and numbers. Add your Firebase config to config.js to see live data.">Sample data</span>' : ''}
        <span class="who">${esc(me.email)} · ${esc(me.role)}</span>
        ${canRefresh() ? '<button class="pill" data-act="reload">Reload data</button>' : ''}
        <button class="pill" data-act="theme">${isDark() ? 'Light' : 'Dark'} mode</button>
        ${DEMO ? '' : '<button class="pill" data-act="signOut">Sign out</button>'}
      </div>
    </header>
    ${page.filters === false ? '' : filtersHtml(page.filters)}
    <section class="content">${notices}${body}</section>
  </div>
</div>`;
}

/* ---------- filters ---------- */
function filterDefs() {
  return memo('filterDefs', () => {
    const o = dataOptions(), f = state.filters;
    let teamGames = visibleGames();
    if (f.team) { const keys = new Set(); D.teams.filter(t => f.team.includes(t.id)).forEach(t => (t.gameKeys || []).forEach(k => keys.add(k))); teamGames = teamGames.filter(g => keys.has(g.key) || f.team.includes(g.teamId)); }
    const gs = selectedGameSet();
    return {
      team: { label: 'Team', all: 'All teams', options: D.teams.filter(isActive).map(t => ({ v: t.id, l: t.name })) },
      game: { label: 'Game', all: 'All games', options: teamGames.map(g => ({ v: g.key, l: gameLabel(g.key) })) },
      platform: { label: 'Platform', all: 'All platforms', options: [{ v: 'Android', l: 'Android' }, { v: 'iOS', l: 'iOS' }] },
      version: { label: 'App version', all: 'All versions', options: versionOptions(gs) },
      region: { label: 'Region', all: 'All regions', options: [...new Set(Object.values(REGION_OF))].sort().concat('Other / unknown').map(r => ({ v: r, l: r })) },
      tier: { label: 'Market tier', all: 'All tiers', options: ['Tier 1', 'Tier 2', 'Tier 3', 'Unknown'].map(t => ({ v: t, l: t + (t === 'Tier 1' ? ' (US, UK, W. Europe, JP, KR…)' : t === 'Tier 2' ? ' (S./E. Europe, Gulf, E. Asia…)' : t === 'Tier 3' ? ' (rest of world)' : '') })) },
      country: { label: 'Country', all: 'All countries', options: o.countries.map(c => ({ v: c, l: countryName(c) })) },
      revNetwork: { label: 'Revenue source', all: 'All sources', options: o.sources.map(s => ({ v: s, l: s })) },
      uaNetwork: { label: 'UA network', all: 'All UA networks', options: o.ua.map(s => ({ v: s, l: s })) },
      campaign: { label: 'Campaign', all: 'All campaigns', options: [...o.campaigns].filter(([, c]) => gs.has(c.gameKey)).map(([id, c]) => ({ v: id, l: c.name })).sort((a, b) => a.l.localeCompare(b.l)) }
    };
  });
}
function filterValueText(def, sel) {
  if (sel === null) return def.all;
  if (!sel.length) return 'None selected';
  if (sel.length === 1) { const o = def.options.find(x => x.v === sel[0]); return o ? o.l : sel[0]; }
  return sel.length + ' selected';
}
function optionListHtml(key) {
  const def = filterDefs()[key], sel = state.filters[key], q = state.menuSearch.trim().toLowerCase();
  const opts = def.options.filter(o => !q || o.l.toLowerCase().includes(q));
  if (!opts.length) return '<p class="empty">Nothing matches.</p>';
  return opts.map(o => `<label><input type="checkbox" data-change="opt" data-key="${key}" value="${esc(o.v)}"${sel === null || sel.includes(o.v) ? ' checked' : ''}><span>${esc(o.l)}</span></label>`).join('');
}
function filtersHtml(only) {
  const defs = filterDefs(), keys = FILTER_KEYS.filter(k => only ? only.includes(k) : k !== 'version');   // app version only applies to engagement data
  const open = state.openMenu;
  const dateBox = `<div class="filter${open === 'date' ? ' open' : ''}">
    <button class="filter-btn" data-act="menu" data-key="date" aria-expanded="${open === 'date'}"><span class="filter-label">Date range · ${esc(state.timezone)}</span><span class="filter-value">${esc(rangeLabel())} · ${esc(rangeText())}</span></button>
    ${open === 'date' ? `<div class="pop" style="width:300px">
      <div class="presets">${PRESETS.map(([id, label]) => `<button class="${state.preset === id ? 'active' : ''}" data-act="preset" data-id="${id}">${esc(label)}</button>`).join('')}</div>
      <div class="range-row"><label for="range-from">From<input type="date" id="range-from" value="${esc(state.dateStart)}"></label><label for="range-to">To<input type="date" id="range-to" value="${esc(state.dateEnd)}"></label></div>
      <button class="btn primary" data-act="applyRange" style="width:100%">Apply custom range</button>
    </div>` : ''}
  </div>`;
  const boxes = keys.map(k => {
    const def = defs[k], sel = state.filters[k];
    return `<div class="filter${open === k ? ' open' : ''}${sel !== null ? ' on' : ''}">
    <button class="filter-btn" data-act="menu" data-key="${k}" aria-expanded="${open === k}"><span class="filter-label">${esc(def.label)}</span><span class="filter-value">${esc(filterValueText(def, sel))}</span></button>
    ${open === k ? `<div class="pop">
      ${def.options.length > 8 ? `<input type="search" id="menu-search" placeholder="Search ${esc(def.label.toLowerCase())}" value="${esc(state.menuSearch)}" data-input="menuSearch" data-key="${k}">` : ''}
      <div class="pop-actions"><button class="btn small" data-act="optAll" data-key="${k}">Select all</button><button class="btn small" data-act="optNone" data-key="${k}">Clear</button></div>
      <div class="pop-list" id="pop-list">${optionListHtml(k)}</div>
    </div>` : ''}
  </div>`;
  }).join('');
  const anyOn = keys.some(k => state.filters[k] !== null);
  return `<div class="filters">${dateBox}${boxes}${anyOn ? '<button class="pill" data-act="resetFilters" style="align-self:center">Reset filters</button>' : ''}</div>`;
}
function restoreMenuFocus() { const s = $('#menu-search'); if (s && state.menuSearch) { s.focus(); s.setSelectionRange(s.value.length, s.value.length); } }
function afterFilterChange(key) {
  renderMemo.clear();
  const prune = k => { const sel = state.filters[k]; if (!sel) return; const ok = new Set(filterDefs()[k].options.map(o => o.v)); const next = sel.filter(v => ok.has(v)); state.filters[k] = next.length ? next : null; };
  if (key === 'team') { prune('game'); renderMemo.clear(); }
  if (['team', 'game', 'platform'].includes(key)) { prune('campaign'); prune('version'); }
  render();
}
async function rangeChanged() { state.openMenu = null; render(); await ensureRange(); }

/* Versions seen for the selected games, newest first. */
function versionOptions(gs) {
  const seen = new Map();
  D.eng.forEach(r => { if (gs.has(r.gameKey)) seen.set(r.version, (seen.get(r.version) || 0) + r.newUsers); });
  D.crash.forEach(r => { if (gs.has(r.gameKey) && !seen.has(r.version)) seen.set(r.version, 0); });
  return [...seen.keys()].sort((a, b) => compareVersions(b, a)).map(v => ({ v, l: v }));
}

/* ---------- charts ---------- */
function niceTicks(min, max, n = 4) {
  const span = (max - min) || 1, raw = span / n, mag = Math.pow(10, Math.floor(Math.log10(raw))), norm = raw / mag;
  const step = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10) * mag;
  const lo = Math.floor(min / step) * step, hi = Math.ceil(max / step) * step, out = [];
  for (let v = lo; v <= hi + step / 2; v += step) out.push(+v.toFixed(8));
  return out;
}
function chartHtml(id, spec) { chartSpecs[id] = spec; return `<div class="chart" data-chart="${id}" tabindex="0" role="img" aria-label="${esc(spec.aria || 'Line chart')}"></div>`; }
function mountCharts() { $$('[data-chart]').forEach(el => drawLine(el, chartSpecs[el.dataset.chart])); }
/* Line chart: one y-axis, hairline grid, 2px lines, end dots, crosshair tooltip listing every series. */
function drawLine(el, spec) {
  if (!spec) return;
  const series = spec.series.filter(s => !s.off), n = spec.labels.length;
  if (!n || !series.length) { el.innerHTML = '<p class="empty">No data for this selection.</p>'; return; }
  const W = Math.max(280, el.clientWidth || 720), H = el.clientHeight || 300, m = { l: 56, r: 16, t: 12, b: 28 };
  const pw = W - m.l - m.r, ph = H - m.t - m.b;
  let lo = spec.fitY ? Infinity : 0, hi = spec.fitY ? -Infinity : 0; series.forEach(s => s.values.forEach(v => { if (!Number.isFinite(v)) return; if (v < lo) lo = v; if (v > hi) hi = v; }));
  if (spec.fitY) { const pad = Math.max((hi - lo) * 0.15, 0.05); lo -= pad; hi = spec.maxY != null ? Math.min(spec.maxY, hi + pad) : hi + pad; }
  if (hi === lo) hi = lo + 1;
  let ticks = niceTicks(lo, hi); if (spec.maxY != null) ticks = ticks.filter(t => t <= spec.maxY); const y0 = ticks[0], y1 = ticks[ticks.length - 1];
  const x = i => m.l + (n === 1 ? pw / 2 : i * pw / (n - 1)), y = v => m.t + ph - (v - y0) / (y1 - y0) * ph;
  const every = n <= 8 ? 1 : Math.max(1, Math.ceil(n / Math.max(2, Math.floor(pw / 78))));
  let svg = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">`;
  ticks.forEach(t => { svg += `<line class="${t === 0 ? 'zero' : 'grid'}" x1="${m.l}" x2="${W - m.r}" y1="${y(t)}" y2="${y(t)}"/><text class="axis-text" x="${m.l - 8}" y="${y(t) + 4}" text-anchor="end">${esc(spec.axisFmt(t))}</text>`; });
  for (let i = 0; i < n; i += every) svg += `<text class="axis-text" x="${x(i)}" y="${H - 8}" text-anchor="${i === 0 ? 'start' : i >= n - every && i === n - 1 ? 'end' : 'middle'}">${esc(spec.labels[i])}</text>`;
  series.forEach(s => {
    let d = '', pen = false, lastI = -1;
    s.values.forEach((v, i) => { if (!Number.isFinite(v)) { pen = false; return; } d += (pen ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(v).toFixed(1); pen = true; lastI = i; });
    if (n > 1 && d) svg += `<path class="line" style="stroke:${s.color}" d="${d}"/>`;
    if (lastI >= 0) svg += `<circle class="dot" style="fill:${s.color}" cx="${x(lastI)}" cy="${y(s.values[lastI])}" r="4"/>`;
  });
  svg += `<g class="hover" style="display:none"><line class="cross" y1="${m.t}" y2="${m.t + ph}"/>${series.map(s => `<circle class="dot" style="fill:${s.color}" r="4.5"/>`).join('')}</g></svg><div class="chart-tip" style="display:none"></div>`;
  el.innerHTML = svg;
  const hover = $('.hover', el), tip = $('.chart-tip', el), dots = $$('.hover circle', el), cross = $('.cross', el);
  let cur = -1;
  const show = i => {
    cur = Math.max(0, Math.min(n - 1, i));
    hover.style.display = ''; cross.setAttribute('x1', x(cur)); cross.setAttribute('x2', x(cur));
    dots.forEach((d, k) => { const v = series[k].values[cur]; d.style.display = Number.isFinite(v) ? '' : 'none'; if (Number.isFinite(v)) { d.setAttribute('cx', x(cur)); d.setAttribute('cy', y(v)); } });
    tip.textContent = '';
    const head = document.createElement('b'); head.textContent = (spec.tipLabels || spec.labels)[cur]; tip.appendChild(head);
    series.forEach(s => {
      const row = document.createElement('div'), name = document.createElement('span'), key = document.createElement('i'), val = document.createElement('strong');
      key.className = 'key'; key.style.setProperty('--k', s.color); name.appendChild(key); name.appendChild(document.createTextNode(s.name));
      val.textContent = Number.isFinite(s.values[cur]) ? spec.fmt(s.values[cur]) : 'not enough days yet'; row.appendChild(name); row.appendChild(val); tip.appendChild(row);
    });
    tip.style.display = '';
    const left = x(cur) / W * el.clientWidth, tw = tip.offsetWidth;
    tip.style.left = Math.max(0, Math.min(el.clientWidth - tw, left > el.clientWidth / 2 ? left - tw - 12 : left + 12)) + 'px'; tip.style.top = '8px';
  };
  const hide = () => { hover.style.display = 'none'; tip.style.display = 'none'; cur = -1; };
  el.onpointermove = e => { const r = el.getBoundingClientRect(), px = (e.clientX - r.left) / r.width * W; show(n === 1 ? 0 : Math.round((px - m.l) / pw * (n - 1))); };
  el.onpointerleave = hide; el.onblur = hide;
  el.onfocus = () => show(n - 1);
  el.onkeydown = e => { if (e.key === 'ArrowLeft') { show((cur < 0 ? n : cur) - 1); e.preventDefault(); } else if (e.key === 'ArrowRight') { show(cur + 1); e.preventDefault(); } };
}
/* Horizontal bars for a ranked breakdown: one hue, value at the tip, the long tail folded into "Other". */
function barsHtml(rows, labelKey, valueKey, fmt, max = 8) {
  const sorted = rows.filter(r => r[valueKey] > 0).sort((a, b) => b[valueKey] - a[valueKey]);
  if (!sorted.length) return '<p class="empty">No data for this selection.</p>';
  const top = sorted.slice(0, max), rest = sorted.slice(max);
  const peak = Math.max(...top.map(r => r[valueKey]));          // the scale follows the named rows, not the folded tail
  if (rest.length) top.push({ [labelKey]: 'All other (' + rest.length + ')', [valueKey]: rest.reduce((a, r) => a + r[valueKey], 0), _other: true });
  return '<div class="bars">' + top.map(r => `<div class="bar-row" data-tip="${esc(r[labelKey] + ': ' + fmt(r[valueKey]))}"><span class="bar-label">${esc(r[labelKey])}</span><div class="bar-track">${r._other ? '' : `<div class="bar-fill" style="width:${(r[valueKey] / peak * 100).toFixed(1)}%"></div>`}</div><span class="bar-val">${esc(fmt(r[valueKey]))}</span></div>`).join('') + '</div>';
}

/* ---------- tables ---------- */
const NUMERIC = ['money', 'int', 'pct', 'roas', 'num'];
const SUMMABLE = ['revenue', 'spend', 'installs', 'clicks', 'impressions'];
function roasTone(v) { return v >= 100 ? 'good' : v >= 70 ? 'warn' : 'bad'; }
function cellHtml(col, row) {
  if (col.render) return col.render(row);
  const v = row[col.key];
  switch (col.type) {
    case 'money': return esc(fmtMoney(v));
    case 'int': return esc(fmtInt(v));
    case 'pct': return esc(fmtPct(v));
    case 'roas': return row.spend ? `<span class="tone ${roasTone(v)}">${v >= 100 ? '▲' : '▼'} ${esc(fmtPct(v))}</span>` : '<span class="faint">no spend</span>';
    default: return esc(v ?? '');
  }
}
function tableHtml(id, cols, rows, opts = {}) { tableSpecs[id] = { cols, rows, opts }; return `<div class="tbl" data-table="${id}"></div>`; }
function mountTables() { $$('[data-table]').forEach(el => drawTable(el.dataset.table)); }
function tableView(id) {
  const spec = tableSpecs[id], st = tableState[id] || (tableState[id] = { sort: spec.opts.sort || null, q: '', page: 0, hidden: {}, menu: false });
  const cols = spec.cols.filter(c => !st.hidden[c.key]);
  let rows = spec.rows;
  if (st.q) { const q = st.q.toLowerCase(); rows = rows.filter(r => spec.cols.some(c => !NUMERIC.includes(c.type) && String(r[c.key] ?? '').toLowerCase().includes(q))); }
  if (st.sort) {
    const col = spec.cols.find(c => c.key === st.sort.key), k = (col && col.sortKey) || st.sort.key, dir = st.sort.dir === 'asc' ? 1 : -1;
    rows = [...rows].sort((a, b) => { const x = a[k], y = b[k]; return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x ?? '').localeCompare(String(y ?? ''), 'en', { numeric: true })) * dir; });
  }
  return { spec, st, cols, rows };
}
function drawTable(id) {
  const el = $(`[data-table="${id}"]`); if (!el) return;
  const { spec, st } = tableView(id);
  el.innerHTML = `<div class="tbl-tools">
    <input type="search" id="search-${id}" placeholder="Search this table" value="${esc(st.q)}" data-input="tableSearch" data-id="${id}" aria-label="Search this table">
    <div class="right"><button class="btn small" data-act="colMenu" data-id="${id}">Columns</button><button class="btn small" data-act="exportCsv" data-id="${id}">${inFrame() ? 'Copy CSV' : 'Export CSV'}</button>
    ${st.menu ? `<div class="col-menu">${spec.cols.map(c => `<label><input type="checkbox" data-change="colToggle" data-id="${id}" value="${esc(c.key)}"${st.hidden[c.key] ? '' : ' checked'}>${esc(c.label)}</label>`).join('')}</div>` : ''}</div>
  </div><div class="tbl-body"></div>`;
  drawTableBody(id);
}
function tableTotals(spec, cols, rows) {
  const t = {}; SUMMABLE.forEach(k => { t[k] = 0; });
  rows.forEach(r => SUMMABLE.forEach(k => { t[k] += num(r[k]); }));
  derive(t);
  cols.forEach(c => { if (c.total) t[c.key] = c.total(rows); });
  return t;
}
function drawTableBody(id) {
  const body = $(`[data-table="${id}"] .tbl-body`); if (!body) return;
  const { spec, st, cols, rows } = tableView(id), size = spec.opts.pageSize || 25;
  const pages = Math.max(1, Math.ceil(rows.length / size)); if (st.page >= pages) st.page = pages - 1;
  const slice = rows.slice(st.page * size, st.page * size + size);
  const head = cols.map(c => { const num_ = NUMERIC.includes(c.type), s = st.sort && st.sort.key === c.key ? (st.sort.dir === 'asc' ? ' ↑' : ' ↓') : ''; return `<th class="${num_ ? 'r' : ''}"${s ? ` aria-sort="${st.sort.dir === 'asc' ? 'ascending' : 'descending'}"` : ''}><button data-act="sort" data-id="${id}" data-key="${esc(c.key)}">${esc(c.label)}${s}</button></th>`; }).join('');
  const tr = r => '<tr>' + cols.map(c => `<td class="${NUMERIC.includes(c.type) ? 'r' : ''}${c.wrap ? ' wrap' : ''}">${cellHtml(c, r)}</td>`).join('') + '</tr>';
  let foot = '';
  if (spec.opts.totals !== false && rows.length > 1) {
    const t = tableTotals(spec, cols, rows); let first = true;
    foot = '<tfoot><tr>' + cols.map(c => { if (!NUMERIC.includes(c.type)) { const s = first ? 'Total · ' + fmtInt(rows.length) + ' rows' : ''; first = false; return '<td>' + s + '</td>'; } return `<td class="r">${c.noTotal ? '' : cellHtml(Object.assign({}, c, { render: c.totalRender }), t)}</td>`; }).join('') + '</tr></tfoot>';
  }
  body.innerHTML = rows.length ? `<div class="tbl-scroll"><table class="data"><thead><tr>${head}</tr></thead><tbody>${slice.map(tr).join('')}</tbody>${foot}</table></div>
    ${pages > 1 ? `<div class="pager"><span>${fmtInt(st.page * size + 1)}–${fmtInt(Math.min(rows.length, (st.page + 1) * size))} of ${fmtInt(rows.length)}</span><button class="btn small" data-act="page" data-id="${id}" data-dir="-1"${st.page === 0 ? ' disabled' : ''}>Previous</button><button class="btn small" data-act="page" data-id="${id}" data-dir="1"${st.page >= pages - 1 ? ' disabled' : ''}>Next</button></div>` : ''}`
    : '<p class="empty">' + esc(spec.opts.empty || 'No rows for this selection.') + '</p>';
}
function tableCsv(id) {
  const { cols, rows } = tableView(id);
  const cell = v => { if (typeof v === 'number') v = Math.round(v * 10000) / 10000; v = String(v ?? ''); if (/^[=+\-@]/.test(v) && isNaN(Number(v))) v = "'" + v; return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
  return [cols.map(c => cell(c.label)).join(',')].concat(rows.map(r => cols.map(c => cell(c.csv ? c.csv(r) : r[c.key])).join(','))).join('\n');
}
const inFrame = () => { try { return window.self !== window.top; } catch (_) { return true; } };
function exportCsv(id) {
  const csv = tableCsv(id);
  if (inFrame()) { navigator.clipboard.writeText(csv).then(() => toast('CSV copied to the clipboard.'), () => toast('Could not copy. Your browser blocked clipboard access.', 'error')); return; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  a.download = 'glitch-' + id + '-' + state.dateStart + '_' + state.dateEnd + '.csv'; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/* ---------- dialogs ---------- */
let confirmAction = null;
function openModal(title, bodyHtml, actionsHtml) {
  $('#modal-root').innerHTML = `<div class="modal-back" data-act="modalBack"><div class="modal" role="dialog" aria-modal="true" aria-label="${esc(title)}"><h3>${esc(title)}</h3>${bodyHtml}<div class="modal-actions">${actionsHtml}</div></div></div>`;
  const first = $('#modal-root input, #modal-root select'); if (first) first.focus();
}
function closeModal() { $('#modal-root').innerHTML = ''; confirmAction = null; }
function confirmDialog(title, message, label, fn) {
  confirmAction = fn;
  openModal(title, '<p class="muted" style="margin:0">' + esc(message) + '</p>', `<button class="btn" data-act="closeModal">Cancel</button><button class="btn danger" data-act="confirmYes">${esc(label)}</button>`);
}
function toast(message, tone) {
  const t = document.createElement('div'); t.className = 'toast' + (tone ? ' ' + tone : ''); t.textContent = message;
  $('#toast-root').appendChild(t); setTimeout(() => t.remove(), 4200);
}

/* ---------- events ---------- */
const ACTIONS = {
  nav(el) { state.page = el.dataset.page; state.navOpen = false; state.openMenu = null; store.set('page', state.page); render(); window.scrollTo(0, 0); },
  toggleNav() { state.navOpen = !state.navOpen; render(); },
  theme() { state.theme = isDark() ? 'light' : 'dark'; store.set('theme', state.theme); applyTheme(); render(); },
  reload() { reloadData(); },
  signOut() { if (fb.auth) fb.auth.signOut(); },
  menu(el) { state.openMenu = state.openMenu === el.dataset.key ? null : el.dataset.key; state.menuSearch = ''; render(); },
  preset(el) { setPreset(el.dataset.id); rangeChanged(); },
  applyRange() {
    const a = $('#range-from').value, b = $('#range-to').value;
    if (!a || !b) { toast('Pick both a start and an end date.', 'error'); return; }
    state.preset = 'custom'; state.dateStart = a <= b ? a : b; state.dateEnd = a <= b ? b : a; rangeChanged();
  },
  optAll(el) { state.filters[el.dataset.key] = null; afterFilterChange(el.dataset.key); },
  optNone(el) { state.filters[el.dataset.key] = []; afterFilterChange(el.dataset.key); },
  resetFilters() { FILTER_KEYS.forEach(k => { state.filters[k] = null; }); state.openMenu = null; render(); },
  sort(el) { const st = tableState[el.dataset.id], k = el.dataset.key; st.sort = st.sort && st.sort.key === k ? { key: k, dir: st.sort.dir === 'desc' ? 'asc' : 'desc' } : { key: k, dir: 'desc' }; st.page = 0; drawTableBody(el.dataset.id); },
  page(el) { tableState[el.dataset.id].page += Number(el.dataset.dir); drawTableBody(el.dataset.id); },
  colMenu(el) { const st = tableState[el.dataset.id]; st.menu = !st.menu; drawTable(el.dataset.id); },
  exportCsv(el) { exportCsv(el.dataset.id); },
  modalBack(el, e) { if (e.target === el) closeModal(); },
  closeModal() { closeModal(); },
  confirmYes() { const fn = confirmAction; closeModal(); if (fn) fn(); }
};
const CHANGES = {
  opt(el) {
    const key = el.dataset.key, all = filterDefs()[key].options.map(o => o.v); let cur = state.filters[key];
    if (cur === null) { if (el.checked) return; cur = all.filter(v => v !== el.value); }
    else cur = el.checked ? [...new Set(cur.concat(el.value))] : cur.filter(v => v !== el.value);
    state.filters[key] = all.length && all.every(v => cur.includes(v)) ? null : cur;
    afterFilterChange(key);
  },
  colToggle(el) { const st = tableState[el.dataset.id]; if (el.checked) delete st.hidden[el.value]; else st.hidden[el.value] = true; drawTable(el.dataset.id); }
};
const INPUTS = {
  menuSearch(el) { state.menuSearch = el.value; const list = $('#pop-list'); if (list) list.innerHTML = optionListHtml(el.dataset.key); },
  tableSearch(el) { const st = tableState[el.dataset.id]; st.q = el.value; st.page = 0; drawTableBody(el.dataset.id); }
};
document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]');
  const closeMenu = state.openMenu && !e.target.closest('.filter');
  if (closeMenu) state.openMenu = null;
  if (!e.target.closest('.tbl-tools .right')) Object.keys(tableState).forEach(id => { if (tableState[id].menu) { tableState[id].menu = false; if (!closeMenu) drawTable(id); } });
  if (el && ACTIONS[el.dataset.act]) ACTIONS[el.dataset.act](el, e);
  if (closeMenu && $('.filter .pop')) render();
});
document.addEventListener('change', e => { const el = e.target.closest('[data-change]'); if (el && CHANGES[el.dataset.change]) CHANGES[el.dataset.change](el, e); });
document.addEventListener('input', e => { const el = e.target.closest('[data-input]'); if (el && INPUTS[el.dataset.input]) INPUTS[el.dataset.input](el, e); });
document.addEventListener('keydown', e => { if (e.key !== 'Escape') return; if ($('#modal-root').innerHTML) closeModal(); else if (state.openMenu) { state.openMenu = null; render(); } });
document.addEventListener('pointermove', e => {
  const tip = $('#tip'), el = e.target.closest ? e.target.closest('[data-tip]') : null;
  if (!el) { tip.style.display = 'none'; return; }
  tip.textContent = el.dataset.tip; tip.style.display = 'block';
  tip.style.left = Math.min(window.innerWidth - tip.offsetWidth - 8, e.clientX + 12) + 'px'; tip.style.top = (e.clientY + 14) + 'px';
});
let resizeTimer = null;
window.addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(mountCharts, 150); });
