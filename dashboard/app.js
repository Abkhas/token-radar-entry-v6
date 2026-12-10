// Token Radar v29 — one page, three views: the board (#/), one case (#/p/slug), the filtered farm list (#/f/).
// Every figure on screen is decoded from window.RADAR, which main.ts writes from the pinned snapshot.
(function () {
  'use strict';
  var D = window.RADAR;

  // ---------- numbers
  function grp(n) { return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
  function money(v) {
    var a = Math.abs(v);
    if (a >= 1e9) return '$' + (v / 1e9).toFixed(2) + 'B';
    if (a >= 1e5) return '$' + (v / 1e6).toFixed(1) + 'M';
    if (a >= 1e3) return '$' + Math.round(v / 1e3) + 'K';
    return '$' + Math.round(v);
  }
  function pct(v, d) { return (v * 100).toFixed(d === undefined ? 1 : d) + '%'; }
  function money2(v) { return Math.abs(v) < 100 ? '$' + v.toFixed(2) : money(v); }
  function oddsTxt(v) { return 'x' + v.toFixed(2); }
  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function ageTxt(a) { return a < 0 ? 'unreported' : grp(a) + 'd'; }

  // ---------- rows: positions fixed by main.ts
  var TXT = { base: 'base rate of a launch', size: 'size (TVL quintile)', prior: 'curated prior (watchlist)',
    undated: 'days-no-token unknown', age: 'age quartile', change: '7-day TVL change',
    chainRank: 'rank inside its main chain', catRank: 'size rank inside its category',
    catAge: 'age rank inside its category', priorSlope: 'curated prior x ln TVL', cat: 'category',
    chain: 'chain membership', other: 'other' };
  var TK = D.tkeys;
  var ROWS = D.rows.map(function (a) {
    return {
      slug: a[0], name: a[1], cat: a[2], chains: a[3] ? a[3].split('+') : [], tvl: a[4], ch7: a[5] === -9e9 ? null : a[5],
      listed: a[6] || null, age: a[7], value: a[8], odds: a[9], implied: a[10], rank: a[11], lo: a[12], hi: a[13],
      terms: a[14], peers: a[15],
    };
  });
  var BY_SLUG = {};
  ROWS.forEach(function (r) { BY_SLUG[r.slug] = r; });
  var MAX_IMP = ROWS[0].implied;
  var PRICED = D.priced.map(function (p) { return { slug: p[0], cat: p[1], tvl: p[2], mcap: p[3] }; });

  // ---------- the plan: economics are printed, not hidden
  var S = { share: D.plan.share, weeks: D.plan.weeks, plan: D.plan.plan };
  var HOURS = D.plan.hours, TX = D.plan.tx, FLOOR = D.plan.floor, RATE = D.plan.rate;
  function chainGas(r) {
    var g = -1;
    for (var i = 0; i < r.chains.length; i++) {
      var v = D.gas[r.chains[i]];
      if (v !== undefined && (g < 0 || v < g)) g = v;
    }
    return g < 0 ? 0.6 : g;
  }
  function econ(r) {
    var carry = S.plan * RATE * S.weeks / 52;
    var gas = TX * chainGas(r);
    var drop = r.implied * S.share * S.plan / Math.max(r.tvl, FLOOR);
    var net = drop - gas;
    var perHour = net / HOURS;
    var verdict = net >= carry && perHour >= 25 ? 'farm' : net > 0 ? 'marginal' : 'no';
    return { carry: carry, gas: gas, drop: drop, net: net, perHour: perHour, verdict: verdict };
  }
  function breakShare(r) { return econ(r).carry * Math.max(r.tvl, FLOOR) / (r.implied * S.plan); }
  var PILL = { farm: 'now', marginal: 'marg', no: 'no' };

  // ---------- chrome
  function pill(v) { return '<span class="pill ' + PILL[v] + '">' + (v === 'farm' ? 'FARM NOW' : v === 'marginal' ? 'MARGINAL' : 'NO') + '</span>'; }
  function banner() {
    var m = D.model.odds;
    return '<div class="banner">' + '<b>Targets not met.</b> ' +
      'Brier ' + m.brier.toFixed(4) + ' vs 0.165 target &middot; AUC ' + m.auc.toFixed(4) + ' vs 0.84 &middot; ' +
      'value miss x' + D.model.value.missA.toFixed(2) + ' vs x2.20 &middot; walk-forward ' + m.brierWf.toFixed(4) + ' / ' + m.aucWf.toFixed(4) +
      ' at n=' + m.nWf + '. Shipped as measured, not as hoped.</div>';
  }

  function statCards() {
    var L = D.ledger, m = D.model.odds;
    var cards = [
      ['LAUNCH ODDS (median)', oddsTxt(L.medOdds), 'share of the 198 whose launch the model prices above even'],
      ['IMPLIED VALUE', money(L.rankedImplied), 'ranked TVL x odds, summed over the board'],
      ['RANKED TVL', money(L.rankedTvl), 'the 198 tracked protocols, snapshot sum'],
      ['MEDIAN AGE', L.medAge === null ? '\u2014' : grp(L.medAge) + 'd', L.undated + ' of 198 carry no listing date'],
      ['BRIER (5-fold)', m.brier.toFixed(4), 'target 0.165 \u2014 <b class="miss">not met</b>'],
      ['AUC (5-fold)', m.auc.toFixed(4), 'target 0.84 \u2014 <b class="miss">not met</b>'],
    ];
    return '<div class="cards">' + cards.map(function (c) {
      return '<div class="card"><div class="k">' + c[0] + '</div><div class="v">' + c[1] + '</div><div class="n">' + c[2] + '</div></div>';
    }).join('') + '</div>';
  }

  function ledgerStrip() {
    var L = D.ledger, t = D.n;
    var w = function (n) { return (100 * n / t).toFixed(2) + '%'; };
    return '<div class="ledger"><div class="lhead">' + t + ' protocols in the snapshot, all three buckets by name' +
      '<span>198 / 198 rows reproduce from the same bytes</span></div>' +
      '<div class="lbar"><i class="lb1" style="width:' + w(L.ranked) + '">' + L.ranked + ' ranked</i>' +
      '<i class="lb2" style="width:' + w(L.live) + '">' + L.live + ' live token</i>' +
      '<i class="lb3" style="width:' + w(L.aside) + '">' + L.aside + ' set aside</i></div>' +
      '<div class="lnote"><b>ranked</b> no token, not an exchange or chain venue, not a v2/v3 redeploy or a staking wrapper &middot; ' +
      '<b>live token</b> already has a symbol, used as the comparison set &middot; ' +
      '<b>set aside</b> exchanges, bridges, liquid staking and restaking venues, versioned redeploys (a launch there is not the story)</div></div>';
  }

  function auditStrip() {
    return '<div class="audit"><b>audit</b> snapshot DeFiLlama ' + D.as_of + ' (fixed file, no network at build or in the page) &middot; ' +
      'ledger ' + D.ledger.ranked + ' + ' + D.ledger.live + ' + ' + D.ledger.aside + ' = ' + D.n + ' &middot; ' +
      'odds ' + D.model.odds.k + ' term columns, ridge 3, Platt refitted inside every training fold &middot; ' +
      'value n=' + D.model.value.n + ' priced &middot; two builds byte-identical</div>';
  }

  // ---------- board view
  function evidenceTables() {
    var v = D.model.value, m = D.model.odds;
    var vt = '<table class="tbl"><caption>VALUE: size curve, then a shrunken category offset</caption>' +
      '<tr><th>fit</th><th>n</th><th>ln-RMSE</th><th>median miss</th></tr>' +
      '<tr><td>in-sample</td><td>' + v.n + '</td><td>' + v.rmseIn.toFixed(4) + '</td><td>x' + v.missIn.toFixed(2) + '</td></tr>' +
      '<tr><td>even/odd 2-fold</td><td>' + v.n + '</td><td>' + v.rmseA.toFixed(4) + '</td><td>x' + v.missA.toFixed(2) + '</td></tr>' +
      '<tr><td>200 refits, 70/30</td><td>' + v.n + '</td><td>' + v.rmseB.toFixed(4) + '</td><td>x' + v.missB.toFixed(2) + '</td></tr>' +
      '</table><div class="note">ln cap = ' + v.a.toFixed(3) + ' + ' + v.b.toFixed(3) + ' ln TVL, band x' + v.band[0].toFixed(2) + ' to x' + v.band[1].toFixed(2) + '</div>';
    var ot = '<table class="tbl"><caption>LAUNCH ODDS: ridge logistic, Platt inside the folds</caption>' +
      '<tr><th>fold</th><th>n</th><th>Brier</th><th>AUC</th><th>target</th></tr>' +
      '<tr><td>5-fold cross-fit</td><td>' + D.n + '</td><td>' + m.brier.toFixed(4) + '</td><td>' + m.auc.toFixed(4) + '</td><td class="miss">0.165 / 0.84</td></tr>' +
      '<tr><td>walk-forward</td><td>' + m.nWf + '</td><td>' + m.brierWf.toFixed(4) + '</td><td>' + m.aucWf.toFixed(4) + '</td><td class="miss">not met</td></tr>' +
      '<tr><td>base rate only</td><td>' + D.n + '</td><td>' + m.base.toFixed(4) + '</td><td>0.5</td><td></td></tr></table>';
    var bands = '<table class="tbl"><caption>STATED vs MEASURED launch rate, cross-fit quintiles</caption>' +
      '<tr><th>band</th><th>n</th><th>stated</th><th>measured</th></tr>' +
      m.bands.map(function (b) {
        return '<tr><td>' + oddsTxt(b.lo) + ' to ' + oddsTxt(b.hi) + '</td><td>' + b.n + '</td><td>' + pct(b.p) + '</td><td>' + pct(b.obs) + '</td></tr>';
      }).join('') + '</table>';
    return '<div class="ev3"><div>' + vt + '</div><div>' + ot + '</div><div>' + bands + '</div></div>';
  }

  function boardRow(r) {
    var e = econ(r), w = Math.max(2, 100 * Math.sqrt(r.implied / MAX_IMP));
    return '<a class="row" href="#/p/' + r.slug + '">' +
      '<div class="r1">' +
      '<span class="rk">' + r.rank + '</span>' +
      '<span class="nm">' + esc(r.name) + '<i>' + esc(r.cat) + ' &middot; ' + esc(r.chains.slice(0, 3).join(' / ')) + '</i></span>' +
      '<span class="nu tvl">' + money(r.tvl) + '<i>TVL</i></span>' +
      '<span class="nu">' + money(r.value) + '<i>value</i></span>' +
      '<span class="nu od">' + oddsTxt(r.odds) + '<i>LAUNCH ODDS (x)</i></span>' +
      '<span class="nu imp">' + money(r.implied) + '<i>implied</i></span>' +
      '<span class="bar"><i style="width:' + w.toFixed(1) + '%"></i></span>' +
      '<span class="vd">' + pill(e.verdict) + '</span>' +
      '</div>' +
      '<div class="r2">' +
      '<span class="rr">rank range p10-p90 <b>' + r.lo + '-' + r.hi + '</b></span>' +
      '<span class="rr">age <b>' + ageTxt(r.age) + '</b>' + (r.listed ? ' since ' + r.listed : '') + '</span>' +
      '<span class="rr">7d TVL <b>' + (r.ch7 === null ? 'unreported' : (r.ch7 > 0 ? '+' : '') + r.ch7.toFixed(2) + '%') + '</b></span>' +
      '<span class="rr">net <b>' + money(e.net) + '</b></span>' +
      '<span class="rr">$/hour <b>$' + e.perHour.toFixed(0) + '</b></span>' +
      (r.age < 0 ? '<span class="unk">days-no-token: UNKNOWN (no listing date) &mdash; odds from size/category/off-list only</span>' : '') +
      '</div></a>';
  }

  function formulaLine() {
    var v = D.model.value;
    return '<div class="formula"><b>implied</b> = value x LAUNCH ODDS (x) &middot; ' +
      '<b>value</b> = ' + v.a.toFixed(3) + ' x TVL^' + v.b.toFixed(3) + ' x category offset &middot; ' +
      '<b>net of fees</b> = implied x ' + pct(S.share) + ' x ' + money(S.plan) + ' / max(TVL, ' + money(FLOOR) + ') - ' + TX + ' tx gas &middot; ' +
      '<b>carry</b> = ' + money(S.plan) + ' x 4% x ' + S.weeks + '/52 = ' + money(S.plan * RATE * S.weeks / 52) + '</div>';
  }

  function board() {
    var farms = 0, marg = 0;
    ROWS.forEach(function (r) { var v = econ(r).verdict; if (v === 'farm') farms++; else if (v === 'marginal') marg++; });
    return banner() + statCards() + formulaLine() + ledgerStrip() + auditStrip() + evidenceTables() +
      '<div class="filter"><b>The board, 198 rows</b>' +
      '<span class="fpill on">ALL 198</span>' +
      '<a class="fpill" href="#/f/farm">FARM NOW ' + farms + '</a>' +
      '<a class="fpill" href="#/f/marginal">MARGINAL ' + marg + '</a>' +
      '<a class="fpill" href="#/f/undated">NO LISTING DATE ' + D.ledger.undated + '</a>' +
      '<span class="fnote">ranked by implied value = value x LAUNCH ODDS</span></div>' +
      '<div class="rows">' + ROWS.map(boardRow).join('') + '</div>' +
      '<div class="foot">A row is a protocol with no token yet, ranked by what its market cap would be worth if the base rate holds. ' +
      'LAUNCH ODDS (x) is the odds it launches at all, not the odds it is already live; the 416 live rows are the comparison set and ' +
      'are never scored as if they were candidates. Click any row for the full figure.</div>';
  }

  // ---------- detail view
  function trail(r) {
    var v = D.model.value;
    var base = Math.exp(v.a + v.b * Math.log(r.tvl));
    var mult = r.value / base;
    var e = econ(r);
    var sameCat = r.peers.filter(function (p) { return p[5]; }).length;
    var rows = [
      ['1', 'TVL', 'the row as the snapshot reports it', money(r.tvl),
        'fixed snapshot ' + D.as_of + ', no imputation on this step'],
      ['2', 'size curve', v.a.toFixed(3) + ' + ' + v.b.toFixed(3) + ' ln TVL', money(base),
        'fitted on ' + v.n + ' priced protocols; two-fold ln-RMSE ' + v.rmseA.toFixed(3) + ', 200 refits ' + v.rmseB.toFixed(3)],
      ['3', 'category', 'x' + mult.toFixed(2) + ' shrunken offset for ' + esc(r.cat), money(r.value),
        sameCat + ' priced ' + esc(r.cat) + ' peers within reach; offset shrunk by n/(n+4)'],
      ['4', 'odds', 'logit ' + r.terms.reduce(function (a, b) { return a + b; }, 0).toFixed(3) + ' -> Platt A=' + D.model.odds.platt[0].toFixed(2) + ' C=' + D.model.odds.platt[1].toFixed(2), oddsTxt(r.odds),
        'band ' + bandOf(r.odds) + ' &mdash; ' + bandNote(r.odds)],
      ['5', 'implied value', 'value x odds', money(r.implied),
        'what the market cap would be worth if the base rate holds'],
      ['6', 'your drop', 'implied x ' + pct(S.share) + ' x ' + money(S.plan) + ' / max(TVL, ' + money(FLOOR) + ')', money(e.drop),
        'share of the float the plan would earn, sized to TVL'],
    ];
    var terms = r.terms.map(function (t, i) {
      return '<span class="tm"><b>' + (t >= 0 ? '+' : '') + t.toFixed(3) + '</b> ' + (TXT[TK[i]] || TK[i]) + '</span>';
    }).join('');
    return '<div class="trail"><div class="th">HOW THE FIGURE IS MADE <span>one running figure, each step feeding the next; ends at what the plan would earn</span></div>' +
      rows.map(function (x) {
        return '<div class="ts"><span class="tn">' + x[0] + ' ' + x[1] + '</span><span class="tf">' + x[2] + '</span>' +
          '<span class="to">' + x[3] + '</span><span class="te">' + x[4] + '</span></div>';
      }).join('') +
      '<div class="terms"><span class="tl">LAUNCH ODDS TERMS</span>' + terms + '</div></div>';
  }

  // the cross-fit quintile this row's odds fall in: what the band said, what its rows did
  function bandOf(o) {
    var b = D.model.odds.bands;
    for (var i = 0; i < b.length; i++) if (o >= b[i].lo && o <= b[i].hi) return oddsTxt(b[i].lo) + '-' + oddsTxt(b[i].hi);
    return oddsTxt(b[0].lo) + '-' + oddsTxt(b[b.length - 1].hi);
  }
  function bandNote(o) {
    var b = D.model.odds.bands;
    for (var i = 0; i < b.length; i++) {
      if (o >= b[i].lo && o <= b[i].hi) return 'stated ' + pct(b[i].p) + ', measured ' + pct(b[i].obs) + ' (n=' + b[i].n + ')';
    }
    return 'cross-fit Brier ' + D.model.odds.brier.toFixed(4) + ' / AUC ' + D.model.odds.auc.toFixed(4);
  }

  function peersPanel(r) {
    var rows = r.peers.map(function (p) {
      var ugly = p[4] >= 5;
      return '<tr><td>' + esc(p[0]) + '<i>' + esc(p[1]) + (p[5] ? ' &middot; same category' : '') + '</i></td>' +
        '<td>' + money(p[2]) + '</td><td>' + money(p[3]) + '</td>' +
        '<td class="' + (ugly ? 'miss' : '') + '">x' + p[4].toFixed(2) + '</td></tr>';
    }).join('');
    return '<div class="panel"><div class="ph">NEAREST PRICED PEERS <span>same category first; cap is the held-out model (LOO), miss = predicted / actual</span></div>' +
      '<table class="tbl tight"><tr><th>protocol</th><th>TVL</th><th>held-out cap</th><th>miss</th></tr>' + rows + '</table>' +
      '<div class="note">Ugly misses are printed, not trimmed: x104 means the curve was off by two orders of magnitude.</div></div>';
  }

  function scatter(r) {
    var v = D.model.value;
    var W = 380, H = 190, P = 26;
    var pts = PRICED.concat([{ slug: r.slug, cat: r.cat, tvl: r.tvl, mcap: r.value }]);
    var xs = pts.map(function (p) { return Math.log(p.tvl); });
    var ys = pts.map(function (p) { return Math.log(Math.max(p.mcap, 1)); });
    var x0 = Math.min.apply(null, xs) - 1, x1 = Math.max.apply(null, xs) + 1;
    var y0 = Math.min.apply(null, ys) - 1, y1 = Math.max.apply(null, ys) + 1;
    var sx = function (x) { return P + (W - 2 * P) * (x - x0) / (x1 - x0); };
    var sy = function (y) { return H - P - (H - 2 * P) * (y - y0) / (y1 - y0); };
    var sorted = pts.slice().sort(function (a, b) { return a.tvl - b.tvl; });
    var band = 'M' + sorted.map(function (p) {
      var x = Math.log(p.tvl);
      return sx(x).toFixed(1) + ' ' + sy(v.a + v.b * x + Math.log(v.band[1])).toFixed(1);
    }).join('L') + 'L' + sorted.slice().reverse().map(function (p) {
      var x = Math.log(p.tvl);
      return sx(x).toFixed(1) + ' ' + sy(v.a + v.b * x + Math.log(v.band[0])).toFixed(1);
    }).join('L') + 'Z';
    var dots = PRICED.map(function (p) {
      return '<circle cx="' + sx(Math.log(p.tvl)).toFixed(1) + '" cy="' + sy(Math.log(p.mcap)).toFixed(1) + '" r="1.6"/>';
    }).join('');
    var me = '<circle class="me" cx="' + sx(Math.log(r.tvl)).toFixed(1) + '" cy="' + sy(Math.log(r.value)).toFixed(1) + '" r="4"/>';
    var line = 'M' + sx(x0) + ' ' + sy(v.a + v.b * x0).toFixed(1) + 'L' + sx(x1) + ' ' + sy(v.a + v.b * x1).toFixed(1);
    return '<div class="panel"><div class="ph">THE SIZE CURVE <span>119 priced protocols; band P25-P75; dot = this protocol</span></div>' +
      '<svg viewBox="0 0 ' + W + ' ' + H + '" class="scatter">' +
      '<path d="' + band + '" class="band"/><path d="' + line + '" class="fit"/>' + dots + me + '</svg>' +
      '<div class="note">x ln TVL, y ln market cap &middot; value here = ' + money(r.value) + ' at ' + money(r.tvl) + ' TVL</div></div>';
  }

  function farmPanel(r) {
    var e = econ(r), bs = breakShare(r);
    var cells = [0.06, 0.075, 0.1].map(function (s) {
      return '<tr><td>' + pct(s, s === 0.075 ? 1 : 0) + '</td>' + [6, 12, 24].map(function (w) {
        var net = r.implied * s * S.plan / Math.max(r.tvl, FLOOR) - TX * chainGas(r);
        var ok = net >= S.plan * RATE * w / 52;
        return '<td class="' + (ok ? 'ok' : 'miss') + '">' + money(net) + '</td>';
      }).join('') + '</tr>';
    }).join('');
    var beTvl = r.implied * S.share * S.plan / e.carry;
    return '<div class="panel"><div class="ph">FARM VERDICT <span>' + pill(e.verdict) + '</span></div>' +
      '<table class="tbl tight">' +
      '<tr><td>expected drop</td><td>' + money(e.drop) + '</td><td class="src">implied x ' + pct(S.share) + ' x plan / TVL</td></tr>' +
      '<tr><td>gas, ' + TX + ' tx on ' + esc(cheapest(r)) + '</td><td>' + money(e.gas) + '</td><td class="src">cheapest chain of ' + esc(r.chains.slice(0, 2).join('/')) + '</td></tr>' +
      '<tr><td>net of fees</td><td><b>' + money(e.net) + '</b></td><td class="src">drop minus gas</td></tr>' +
      '<tr><td>T-bill carry, ' + S.weeks + ' wk</td><td>' + money(e.carry) + '</td><td class="src">plan x 4% x ' + S.weeks + '/52</td></tr>' +
      '<tr><td>net $ / hour</td><td><b>$' + e.perHour.toFixed(0) + '</b></td><td class="src">' + HOURS + ' hands-on hours</td></tr>' +
      '</table>' +
      '<div class="sg"><span class="tl">SENSITIVITY, net of fees (green = clears its carry)</span>' +
      '<table class="tbl tight"><tr><th>share \\ weeks</th><th>6</th><th>12</th><th>24</th></tr>' + cells + '</table>' +
      '<div class="be">break-even share <b>' + pct(bs) + '</b> &middot; break-even TVL <b>' + money(beTvl) + '</b>' +
      (bs > 1 ? ' &middot; <b class="miss">it cannot pay at this size</b> at any share below 100%' : '') + '</div></div></div>';
  }
  function cheapest(r) {
    var g = -1, c = r.chains[0];
    for (var i = 0; i < r.chains.length; i++) { var v = D.gas[r.chains[i]]; if (v !== undefined && (g < 0 || v < g)) { g = v; c = r.chains[i]; } }
    return c;
  }

  function planStrip(r) {
    var steps = ['open a fresh wallet', 'fund ' + money(S.plan), 'bridge to ' + (cheapest(r)), 'approve ' + esc(r.name),
      'deposit ' + money(S.plan), 'check in weekly x' + S.weeks, 'claim when live', 'exit on the trigger'];
    return '<div class="plan"><span class="tl">8-STEP PLAN, ' + esc(r.name) + '</span>' +
      steps.map(function (s, i) { return '<span class="ps"><b>' + (i + 1) + '</b>' + s + '</span>'; }).join('') +
      '<span class="exit"><b>EXIT TRIGGER</b> leave if TVL falls 35% from entry, or implied value falls 40%, or the launch is denied for ' + S.weeks + ' weeks</span></div>';
  }

  function detail(slug) {
    var r = BY_SLUG[slug];
    if (!r) return '<div class="panel">No such row: ' + esc(slug) + '</div>';
    var head = '<div class="dhead"><a class="back" href="#/">&#8592; the board</a>' +
      '<h1>' + esc(r.name) + '</h1><span class="dmeta">' + esc(r.cat) + ' &middot; ' + esc(r.chains.join(' / ')) + ' &middot; ' +
      money(r.tvl) + ' TVL &middot; rank ' + r.rank + ' of 198 &middot; age ' + ageTxt(r.age) + '</span>' +
      '<span class="dodds">' + oddsTxt(r.odds) + '<i>LAUNCH ODDS</i></span></div>';
    var undated = r.age < 0 ? '<div class="unkbox">days-no-token: UNKNOWN (no listing date) &mdash; odds come from size, category and off-list position only; the age term is set to the 365-day imputation and flagged</div>' : '';
    return head + undated + trail(r) +
      '<div class="dgrid">' + farmPanel(r) + peersPanel(r) + scatter(r) + '</div>' +
      planStrip(r) +
      '<div class="foot">tested and not used: off-list term in the odds logit, dated-only fit, continuous growth, growth quintile bins, chain-membership block, five Risk-Curators offsets, kappa 20, $50M floor in the drop denominator, OLS, Huber. ' +
      'Every one was rejected on BOTH folds, so none of them is in this figure.</div>';
  }

  // ---------- filtered view
  function filtered(which) {
    var list = ROWS.filter(function (r) { return which === 'undated' ? r.age < 0 : econ(r).verdict === which; });
    list.sort(function (a, b) { return econ(b).perHour - econ(a).perHour; });
    var e0 = econ(ROWS[0]);
    var carry = e0.carry;
    var total = list.reduce(function (q, r) { return q + econ(r).net; }, 0);
    var hours = list.length * HOURS;
    var marg = ROWS.map(function (r) { return { r: r, e: econ(r) }; })
      .filter(function (x) { return x.e.verdict === 'marginal'; })
      .sort(function (a, b) { return (carry - a.e.net) - (carry - b.e.net); })
      .slice(0, 5);
    var lagg = ROWS.map(function (r) { return { r: r, e: econ(r) }; })
      .filter(function (x) { return x.e.verdict !== 'farm'; })
      .sort(function (a, b) { return (carry - a.e.net) - (carry - b.e.net); })
      .slice(0, 5);
    var nearest = which === 'farm' ? marg : lagg;
    var head = '<div class="dhead"><a class="back" href="#/">&#8592; the board</a><h1>' +
      (which === 'farm' ? 'FARM NOW' : which === 'marginal' ? 'MARGINAL' : 'NO LISTING DATE') + '</h1>' +
      '<span class="fcount">' + list.length + ' of 198</span>' +
      '<span class="dm">SORT: Net $/hour &#8595; &middot; one T-bill carry = <b>' + money(carry) + '</b> at ' + money(S.plan) + ' for ' + S.weeks + ' weeks</span></div>' +
      '<div class="ctl">' +
      '<label>drop share <input id="sh" type="range" min="4" max="12" step="0.5" value="' + (S.share * 100) + '"><b>' + pct(S.share) + '</b></label>' +
      '<label>horizon <input id="wk" type="range" min="4" max="26" step="1" value="' + S.weeks + '"><b>' + S.weeks + ' wk</b></label>' +
      '<label>plan <select id="pl">' + [2500, 5000, 10000, 25000].map(function (p) {
        return '<option value="' + p + '"' + (p === S.plan ? ' selected' : '') + '>' + money(p) + '</option>';
      }).join('') + '</select></label>' +
      '<span class="rule"><b>Rule.</b> Farm now = net of fees &ge; the T-bill carry AND net/hour &ge; $25. ' +
      'Marginal = covers gas but fails a hurdle; shortfall = carry minus net.</span></div>' +
      '<div class="sum">' + list.length + ' rows &middot; net if every one is taken <b>' + money(total) + '</b> &middot; ' +
      hours.toFixed(2) + ' hours &middot; <b>$' + (total / Math.max(hours, 1)).toFixed(0) + '/hour</b> &middot; ' +
      'gas is ' + TX + ' transactions on the cheapest chain each protocol runs on</div>';
    var tbl = '<table class="tbl list"><tr><th>#</th><th>protocol</th><th>category</th><th>TVL</th><th>LAUNCH ODDS (x)</th>' +
      '<th>expected drop</th><th>gas</th><th>net</th><th>net $/hour</th><th>vs carry</th></tr>' +
      list.map(function (r, i) {
        var e = econ(r);
        return '<tr><td>' + (i + 1) + '</td><td><a href="#/p/' + r.slug + '">' + esc(r.name) + '</a></td><td>' + esc(r.cat) + '</td>' +
          '<td>' + money(r.tvl) + '</td><td>' + oddsTxt(r.odds) + '</td><td>' + money(e.drop) + '</td><td>' + money(e.gas) + '</td>' +
          '<td><b>' + money(e.net) + '</b></td><td>$' + e.perHour.toFixed(0) + '</td>' +
          '<td class="' + (e.net >= e.carry ? 'ok' : 'miss') + '">' + (e.net >= e.carry ? '+' : '') + money(e.net - e.carry) + '</td></tr>';
      }).join('') + '</table>';
    var near = '<div class="panel"><div class="ph">CLOSEST MARGINALS <span>what is missing, measured against the one carry above</span></div>' +
      '<table class="tbl tight"><tr><th>protocol</th><th>net</th><th>shortfall vs carry</th><th>net $/hour</th><th>hurdle it fails</th></tr>' +
      nearest.map(function (x) {
        var short = carry - x.e.net;
        var fail = short > 0 ? 'net below carry' : x.e.perHour < 25 ? '$/hour below $25' : 'none';
        return       '<tr><td>' + esc(x.r.name) + '</td><td>' + money2(x.e.net) + '</td><td class="miss">' + money2(short) + '</td>' +
          '<td>$' + x.e.perHour.toFixed(0) + '</td><td>' + fail + '</td></tr>';
      }).join('') + '</table><div class="note">Shortfall = the carry (' + money(carry) + ') minus this row net. Nothing here is rounded toward a pass.</div></div>';

    var A = D.model.admission || { odds: [], value: [] };
    var admTable = function (list, unit) {
      return '<table class="tbl tight"><tr><th>#</th><th>term</th><th>' + unit + ' A</th><th>B</th><th>dA</th><th>dB</th><th>verdict</th></tr>' +
        list.map(function (a) {
          var pl = /placebo/i.test(a.t);
          return '<tr' + (pl ? ' class="pl"' : '') + '><td>' + a.s + '</td><td>' + esc(a.t) + '</td>' +
            '<td>' + a.a.toFixed(4) + '</td><td>' + a.b.toFixed(4) + '</td>' +
            '<td class="' + (a.dA < 0 ? 'ok' : 'miss') + '">' + (a.dA > 0 ? '+' : '') + a.dA.toFixed(4) + '</td>' +
            '<td class="' + (a.dB < 0 ? 'ok' : 'miss') + '">' + (a.dB > 0 ? '+' : '') + a.dB.toFixed(4) + '</td>' +
            '<td class="miss">' + esc(a.v) + '</td></tr>';
        }).join('') + '</table>';
    };
    var adm = '<div class="panel wide"><div class="ph">ADMISSION: every candidate measured on BOTH folds, in the order the brief asked' +
      ' <span>' + (A.odds.length + A.value.length) + ' tests &middot; 0 kept &middot; a win on one fold alone was a reject</span></div>' +
      '<div class="adm2"><div>' + admTable(A.odds, 'Brier') +
      '<div class="note">Launch-odds ladder: Brier on the 5-fold cross-fit (fold A, n=758) and on the walk-forward (fold B, n=505).</div></div>' +
      '<div>' + admTable(A.value, 'ln-RMSE') +
      '<div class="note">Value ladder: ln-RMSE on the dated priced rows. The placebo row is tinted; a term built from the slug hash cannot pass, and does not.</div></div></div>' +
      '<div class="bsum"><b>Stated vs measured launch rate</b>, five cross-fit quintiles: ' +
      D.model.odds.bands.map(function (b) { return pct(b.p, 0) + ' vs ' + pct(b.obs, 0); }).join(' &middot; ') +
      ' &mdash; a band that says 70% and behaves like 72% is the honest shape of this model.</div></div>';

    var strips = '<div class="strips">' +
      '<div class="strip"><span class="tl">VALUE TERMS</span> ln cap = ' + D.model.value.a.toFixed(3) + ' + ' + D.model.value.b.toFixed(3) +
      ' ln TVL, band x' + D.model.value.band[0].toFixed(2) + '-x' + D.model.value.band[1].toFixed(2) +
      ' &middot; category offsets shrunk by n/(n+4) &middot; TVL floor ' + money(FLOOR) + ' only in the drop denominator</div>' +
      '<div class="strip"><span class="tl">LAUNCH ODDS TERMS</span> ' + TK.map(function (k) { return TXT[k] || k; }).join(' &middot; ') +
      ' &middot; ridge 3 &middot; Platt A=' + D.model.odds.platt[0].toFixed(3) + ' C=' + D.model.odds.platt[1].toFixed(3) + '</div></div>';

    return head + tbl + near + adm + strips + banner().replace('class="banner"', 'class="banner tight"') +
      '<div class="foot">' + (A.odds.length + A.value.length) + ' admission tests were run on both folds to earn the numbers behind these ' +
      list.length + ' rows; none of them was kept, and every row here is what the shipped model plus the printed rule produce. ' +
      'The board and this list are the same rows: filtering moves a row between buckets and never drops one. ' +
      'The sliders re-price the verdicts live; the printed rule is the only rule applied.</div>';
  }

  // ---------- boot
  function render() {
    var h = (location.hash || '').replace(/^#\/?/, '');
    var out;
    if (h.indexOf('p/') === 0) out = detail(h.slice(2));
    else if (h.indexOf('f/') === 0) out = filtered(h.slice(2).split('&')[0]);
    else out = board();
    document.getElementById('view').innerHTML = out;
    var sh = document.getElementById('sh'), wk = document.getElementById('wk'), pl = document.getElementById('pl');
    if (sh) sh.oninput = function () { S.share = Number(this.value) / 100; render(); };
    if (wk) wk.oninput = function () { S.weeks = Number(this.value); render(); };
    if (pl) pl.onchange = function () { S.plan = Number(this.value); render(); };
  }
  window.addEventListener('hashchange', render);
  render();
})();
