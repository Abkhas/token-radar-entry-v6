// Diagnostic 3: what is column 17 really? And does the answer close the CV gap?
import { readFileSync } from 'node:fs';
import { logistic, score as pOf, brier, auc, fnv1a, lcg } from '../lib/stat.ts';
import { buildOdds, ODDS_BASE, type Snap } from '../lib/spec.ts';

const snap: Snap = JSON.parse(readFileSync('input/snapshot.json', 'utf8'));
const R = JSON.parse(readFileSync('05-model/data28.json', 'utf8'));
const o = R.evidence.odds;
const B: number[] = o.beta;
const lnT = snap.protocols.map((p) => Math.log(p.tvl_usd + 1));
const meanLn = lnT.reduce((a, b) => a + b, 0) / lnT.length;
const watch = new Set(snap.watchlist);
const bySlug = new Map(snap.protocols.map((p, i) => [p.slug, { p, i }]));

const cands: [string, (i: number) => number][] = [
  ['watch*lnT', (i) => (watch.has(snap.protocols[i].slug) ? lnT[i] : 0)],
  ['offlist*lnT', (i) => (watch.has(snap.protocols[i].slug) ? 0 : lnT[i])],
  ['watch*(lnT-mean)', (i) => (watch.has(snap.protocols[i].slug) ? lnT[i] - meanLn : 0)],
  ['offlist*(lnT-mean)', (i) => (watch.has(snap.protocols[i].slug) ? 0 : lnT[i] - meanLn)],
  ['watch*(lnT/10)', (i) => (watch.has(snap.protocols[i].slug) ? lnT[i] / 10 : 0)],
  ['offlist*(lnT/10)', (i) => (watch.has(snap.protocols[i].slug) ? 0 : lnT[i] / 10)],
  ['watch*(lnT/100)', (i) => (watch.has(snap.protocols[i].slug) ? lnT[i] / 100 : 0)],
  ['offlist*(lnT/100)', (i) => (watch.has(snap.protocols[i].slug) ? 0 : lnT[i] / 100)],
];
console.log('col17 candidates vs the 198 printed rows:');
for (const [label, f] of cands) {
  let ok = 0, worst = 0;
  for (const r of R.rows) {
    const { i } = bySlug.get(r.slug)!;
    const d = Math.abs(B[17] * f(i) - r.terms.watch_ln_b);
    if (d < 6e-5) ok++;
    worst = Math.max(worst, d);
  }
  console.log(' ', label.padEnd(20), ok, '/', R.rows.length, 'worst', worst.toExponential(2));
}

// CV for each column-17 variant, holding everything else
const n = snap.protocols.length;
const d = buildOdds(snap, ODDS_BASE);
const y = d.y;
const col17 = d.names.indexOf('watch_x_ln_tvl');
console.log('\nCV (stratified, 3 seeds, l2 grid) per col17 variant:');
for (const [label, f] of cands) {
  const X = d.X.map((row, i) => row.map((v, j) => (j === col17 ? f(i) : v)));
  const vals: { b: number; a: number }[] = [];
  for (let s = 1; s <= 3; s++) {
    const rnd = lcg(s * 7919);
    const pos = [...Array(n).keys()].filter((i) => y[i] === 1);
    const neg = [...Array(n).keys()].filter((i) => y[i] === 0);
    const foldOf = new Array(n).fill(0);
    for (const g of [pos, neg]) {
      const order = [...g].sort((a, b) => rnd() - 0.5);
      order.forEach((i, k) => { foldOf[i] = k % 5; });
    }
    const p = new Array(n).fill(0);
    for (let fo = 0; fo < 5; fo++) {
      const tr = [...Array(n).keys()].filter((i) => foldOf[i] !== fo);
      const te = [...Array(n).keys()].filter((i) => foldOf[i] === fo);
      const beta = logistic(tr.map((i) => X[i]), tr.map((i) => y[i]), 1);
      for (const i of te) p[i] = pOf(beta, X[i]);
    }
    vals.push({ b: brier(p, y), a: auc(p, y) });
  }
  console.log(' ', label.padEnd(20), 'brier', (vals.reduce((s, v) => s + v.b, 0) / 3).toFixed(4), 'auc', (vals.reduce((s, v) => s + v.a, 0) / 3).toFixed(4));
}

// Regress: given v28's shipped betas, which col17 makes the printed logits reproduce?
console.log('\nrebuild logit for steakhouse / a non-watch row with each candidate:');
for (const slug of ['steakhouse-financial', 'polymarket-international', 'bitfi-basis', 'usdd']) {
  const r = R.rows.find((x: any) => x.slug === slug);
  const { i } = bySlug.get(slug)!;
  console.log(slug, 'printed watch_ln_b', r.terms.watch_ln_b, 'lnT', lnT[i].toFixed(3), 'watch', watch.has(slug));
}
