/* Sample data for preview mode (used only while config.js has no Firebase config).
 * Everything here is made up: fictional games, campaigns and numbers. */
window.GLITCH_SAMPLE = function makeSample(today, addDays) {
  'use strict';
  let seed = 20261210;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const jitter = (spread) => 1 + (rnd() - 0.5) * 2 * spread;

  const teams = [
    { id: 'TEAM-RACING', name: 'Racing studio', gameKeys: ['android_com_glitch_neondrift', 'ios_6480000101'], status: 'active' },
    { id: 'TEAM-CASUAL', name: 'Casual studio', gameKeys: ['android_com_glitch_skyhopper', 'android_com_glitch_towertumble'], status: 'active' },
    { id: 'TEAM-PUZZLE', name: 'Puzzle studio', gameKeys: ['android_com_glitch_cubeclash', 'ios_6480000202'], status: 'active' }
  ];
  // size = daily revenue scale in USD, roas = target return on ad spend, med = mediation mix
  const games = [
    { key: 'android_com_glitch_neondrift', name: 'Neon Drift', platform: 'Android', storeId: 'com.glitch.neondrift', teamId: 'TEAM-RACING', size: 950, roas: 1.34, med: 'both', trend: 0.0020 },
    { key: 'ios_6480000101', name: 'Neon Drift', platform: 'iOS', storeId: '6480000101', bundleId: 'com.glitch.neondrift', teamId: 'TEAM-RACING', size: 520, roas: 1.12, med: 'max', trend: 0.0012 },
    { key: 'android_com_glitch_skyhopper', name: 'Sky Hopper', platform: 'Android', storeId: 'com.glitch.skyhopper', teamId: 'TEAM-CASUAL', size: 610, roas: 0.86, med: 'admob', trend: -0.0015 },
    { key: 'android_com_glitch_towertumble', name: 'Tower Tumble', platform: 'Android', storeId: 'com.glitch.towertumble', teamId: 'TEAM-CASUAL', size: 300, roas: 1.58, med: 'admob', trend: 0.0035 },
    { key: 'android_com_glitch_cubeclash', name: 'Cube Clash', platform: 'Android', storeId: 'com.glitch.cubeclash', teamId: 'TEAM-PUZZLE', size: 430, roas: 0.71, med: 'both', trend: 0.0004 },
    { key: 'ios_6480000202', name: 'Cube Clash', platform: 'iOS', storeId: '6480000202', bundleId: 'com.glitch.cubeclash', teamId: 'TEAM-PUZZLE', size: 240, roas: 0.97, med: 'max', trend: 0.0018 }
  ].map(g => Object.assign({ status: 'active', admobAppId: g.med === 'max' ? '' : 'ca-app-pub-0000000000000000~' + Math.floor(1e9 + rnd() * 9e9), ga4PropertyId: '400000000', ga4StreamId: String(Math.floor(1e9 + rnd() * 9e9)) }, g));

  const countries = [['US', .30, 1], ['GB', .08, 1], ['DE', .08, 1], ['CA', .05, 1], ['FR', .06, 1], ['JP', .07, 0], ['BR', .09, 2], ['MX', .06, 2], ['TR', .05, 2], ['IN', .08, 3], ['ID', .05, 3], ['PK', .03, 0]];
  const admobSources = [['AdMob Network', .58], ['Meta Audience Network', .24], ['Liftoff Monetize', .18]];
  const maxNetworks = [['AppLovin', .46], ['Unity Ads', .22], ['ironSource', .18], ['Pangle', .14]];
  const campaignPlans = [
    { suffix: 'Installs T1', tiers: [1], share: .45 },
    { suffix: 'tROAS Worldwide', tiers: [1, 2, 3], share: .35 },
    { suffix: 'Volume T2-T3', tiers: [2, 3], share: .20 }
  ];
  // tier 0 = no paid campaigns there, so that revenue stays organic
  const cpiByTier = { 1: 1.35, 2: 0.42, 3: 0.11 };

  const rev = [], spend = [], fb = [], crash = [], eng = [], ret = [];
  const DAYS = 150;
  const end = addDays(today, -1);
  let campaignSeq = 21000000000;
  const campaigns = {};
  games.forEach(g => {
    campaigns[g.key] = campaignPlans.slice(0, g.size > 400 ? 3 : 2).map(p => ({ id: String(campaignSeq += 137), name: g.name + ' ' + (g.platform === 'iOS' ? 'iOS' : 'AND') + ' | ' + p.suffix, plan: p }));
  });

  for (let d = DAYS - 1; d >= 0; d--) {
    const date = addDays(end, -d);
    const dow = new Date(date + 'T00:00:00Z').getUTCDay();
    const weekend = (dow === 0 || dow === 6) ? 1.16 : 1;
    games.forEach(g => {
      const growth = 1 + g.trend * (DAYS - d);
      const dayRevenue = g.size * growth * weekend * jitter(0.10);
      let total = 0;
      countries.forEach(([c, share]) => {
        const countryRevenue = dayRevenue * share * jitter(0.18);
        const split = g.med === 'admob' ? [[admobSources, 'AdMob', 1]] : g.med === 'max' ? [[maxNetworks, 'MAX', 1]] : [[admobSources, 'AdMob', .42], [maxNetworks, 'MAX', .58]];
        split.forEach(([list, source, part]) => list.forEach(([network, w]) => {
          const r = countryRevenue * part * w * jitter(0.12);
          total += r;
          rev.push({ date, gameKey: g.key, country: c, source, network, revenue: +r.toFixed(4), impressions: Math.round(r / (c === 'US' ? 0.011 : c === 'IN' || c === 'PK' || c === 'ID' ? 0.0011 : 0.0042) * jitter(0.08)) });
        }));
      });
      const daySpend = dayRevenue / g.roas * jitter(0.07);
      campaigns[g.key].forEach(cmp => {
        const targets = countries.filter(([, , tier]) => cmp.plan.tiers.includes(tier));
        const weightSum = targets.reduce((a, [, s]) => a + s, 0);
        targets.forEach(([c, share, tier]) => {
          const s = daySpend * cmp.plan.share / (campaigns[g.key].reduce((a, x) => a + x.plan.share, 0)) * (share / weightSum) * jitter(0.15);
          const installs = Math.max(0, Math.round(s / (cpiByTier[tier] * (g.platform === 'iOS' ? 1.7 : 1)) * jitter(0.12)));
          spend.push({ date, gameKey: g.key, country: c, network: 'Google Ads', campaignId: cmp.id, campaign: cmp.name, spend: +s.toFixed(4), installs, clicks: Math.round(installs * (3.2 + rnd() * 1.5)), impressions: Math.round(installs * (70 + rnd() * 40)) });
        });
      });
      const drift = g.key.includes('cubeclash') ? 0.78 : 0.96 + rnd() * 0.07;
      fb.push({ date, gameKey: g.key, adRevenue: +(total * drift).toFixed(2), iapRevenue: +(total * 0.06 * jitter(0.4)).toFixed(2), totalRevenue: 0, activeUsers: Math.round(total * (g.platform === 'iOS' ? 9 : 22) * jitter(0.05)), newUsers: Math.round(daySpend / 0.5 * jitter(0.15)) });
      const f = fb[fb.length - 1]; f.totalRevenue = +(f.adRevenue + f.iapRevenue).toFixed(2);
      // crash data by app version: a new release every ~5 weeks, adoption ramps over a week
      const age = DAYS - 1 - d, rel = Math.floor(age / 35), since = age - rel * 35, adopt = Math.min(1, since / 7);
      const base = g.key.includes('skyhopper') ? 0.012 : g.key.includes('cubeclash') ? 0.006 : 0.003;
      const vers = [['1.' + (rel + 2) + '.0', adopt, rel % 2 ? base * 2.4 : base * 0.7], ['1.' + (rel + 1) + '.' + (rel % 3), 1 - adopt, base]];
      vers.forEach(([version, share, rate]) => {
        if (share <= 0.001) return;
        const u = Math.round(f.activeUsers * share), cu = Math.round(u * rate * jitter(0.3));
        crash.push({ date, gameKey: g.key, version, users: u, crashUsers: cu, crashes: Math.round(cu * (1.3 + rnd() * 0.6)) });
        // engagement and retention by version and country
        const ret0 = { 1: 0.36, 3: 0.21, 7: 0.125, 14: 0.08, 30: 0.045 }, gameRet = g.key.includes('towertumble') ? 1.25 : g.key.includes('skyhopper') ? 0.8 : 1, verRet = rate > base ? 0.88 : 1.06;
        countries.forEach(([c, cs, tier]) => {
          const cu2 = Math.round(u * cs * jitter(0.15)), installs = Math.round(f.newUsers * share * cs * jitter(0.2));
          if (!cu2 && !installs) return;
          const sess = Math.round(cu2 * (1.6 + rnd() * 0.6)), tierRet = tier === 1 ? 1.12 : tier === 3 ? 0.85 : 1;
          eng.push({ date, gameKey: g.key, version, country: c, users: cu2, newUsers: installs, sessions: sess, engSec: Math.round(sess * (300 + rnd() * 240)), engaged: Math.round(sess * (0.62 + rnd() * 0.15)) });
          [1, 3, 7, 14, 30].forEach(n => { if (addDays(date, n) <= end) ret.push({ date, gameKey: g.key, n, version, country: c, users: Math.round(installs * ret0[n] * gameRet * verRet * tierRet * jitter(0.12)) }); });
        });
      });
    });
  }

  const stamp = new Date(Date.now() - 37 * 60000).toISOString();
  const sync = {
    googleAds: { status: 'ok', records: spend.length, lastSync: stamp, rangeStart: addDays(end, -2), rangeEnd: end, message: 'Sample data' },
    adMob: { status: 'ok', records: rev.filter(r => r.source === 'AdMob').length, lastSync: stamp, rangeStart: addDays(end, -2), rangeEnd: end, message: 'Sample data' },
    max: { status: 'ok', records: rev.filter(r => r.source === 'MAX').length, lastSync: stamp, rangeStart: addDays(end, -2), rangeEnd: end, message: 'Sample data' },
    firebase: { status: 'ok', records: fb.length, lastSync: stamp, rangeStart: addDays(end, -2), rangeEnd: end, message: 'Sample data' }
  };
  const users = [
    { email: 'owner@glitch.example', name: 'Studio owner', role: 'Super Admin', allGames: true, teamIds: [], gameKeys: [], status: 'active' },
    { email: 'ua.lead@glitch.example', name: 'UA lead', role: 'Admin', allGames: true, teamIds: [], gameKeys: [], status: 'active' },
    { email: 'racing.pm@glitch.example', name: 'Racing PM', role: 'Manager', allGames: false, teamIds: ['TEAM-RACING'], gameKeys: [], status: 'active' },
    { email: 'analyst@glitch.example', name: 'Analyst', role: 'Viewer', allGames: false, teamIds: ['TEAM-PUZZLE', 'TEAM-CASUAL'], gameKeys: [], status: 'active' }
  ];
  games.forEach(g => { delete g.size; delete g.roas; delete g.med; delete g.trend; });
  return { games, teams, users, rev, spend, fb, crash, eng, ret, sync, start: addDays(end, -(DAYS - 1)), end };
};
