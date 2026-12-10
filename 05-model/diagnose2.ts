// Diagnostic 2: how much of the 0.1711 vs 0.186 gap is the fold assignment?
import { readFileSync } from 'node:fs';
import { logistic, score as pOf, brier, auc, fnv1a, lcg } from '../lib/stat.ts';
import { buildOdds, ODDS_BASE, type Snap } from '../lib/spec.ts';

const snap: Snap = JSON.parse(readFileSync('input/snapshot.json', 'utf8'));
const d = buildOdds(snap, ODDS_BASE);
const n = d.rows.length;
const y = d.y;

function cvPooled(foldOf: number[], l2: number) {
  const p = new Array(n).fill(0);
  const seen = new Array(n).fill(false);
  for (let f = 0; f < 5; f++) {
    const tr = [...Array(n).keys()].filter((i) => foldOf[i] !== f);
    const te = [...Array(n).keys()].filter((i) => foldOf[i] === f);
    const b = logistic(tr.map((i) => d.X[i]), tr.map((i) => y[i]), l2);
    for (const i of te) { p[i] = pOf(b, d.X[i]); seen[i] = true; }
  }
  const idx = [...Array(n).keys()].filter((i) => seen[i]);
  return { brier: brier(idx.map((i) => p[i]), idx.map((i) => y[i])), auc: auc(idx.map((i) => p[i]), idx.map((i) => y[i])), p };
}

// reference: hash folds
const hashFold = snap.protocols.map((p) => fnv1a(p.slug) % 5);
const h = cvPooled(hashFold, 1);
console.log('hash folds l2=1  brier', h.brier.toFixed(4), 'auc', h.auc.toFixed(4), 'pos per fold',
  [0, 1, 2, 3, 4].map((f) => y.filter((_, i) => hashFold[i] === f).reduce((s, v) => s + v, 0)).join('/'));

// stratified folds, 10 seeds
const res: number[] = [];
for (let s = 1; s <= 10; s++) {
  const rnd = lcg(s * 7919);
  const pos = [...Array(n).keys()].filter((i) => y[i] === 1);
  const neg = [...Array(n).keys()].filter((i) => y[i] === 0);
  const foldOf = new Array(n).fill(0);
  for (const group of [pos, neg]) {
    const order = [...group].sort((a, b) => rnd() - 0.5);
    order.forEach((i, k) => { foldOf[i] = k % 5; });
  }
  const r = cvPooled(foldOf, 1);
  res.push(r.brier);
  if (s <= 3) console.log('strat seed', s, 'brier', r.brier.toFixed(4), 'auc', r.auc.toFixed(4), 'pos per fold',
    [0, 1, 2, 3, 4].map((f) => y.filter((_, i) => foldOf[i] === f).reduce((q, v) => q + v, 0)).join('/'));
}
const m = res.reduce((a, b) => a + b, 0) / res.length;
const sd = Math.sqrt(res.reduce((a, b) => a + (b - m) ** 2, 0) / res.length);
console.log('stratified 10 seeds: mean', m.toFixed(4), 'sd', sd.toFixed(4), 'min', Math.min(...res).toFixed(4), 'max', Math.max(...res).toFixed(4));

// pooled 5-repeat estimate (all fold-predictions pooled) for stratified and hash, l2 grid
console.log('\n--- 5-repeat pooled brier (mean over repeats of pooled out-of-fold)');
for (const l2 of [0.1, 0.3, 1, 3]) {
  const vals: number[] = [];
  for (let s = 1; s <= 5; s++) {
    const rnd = lcg(s * 104729);
    const pos = [...Array(n).keys()].filter((i) => y[i] === 1);
    const neg = [...Array(n).keys()].filter((i) => y[i] === 0);
    const foldOf = new Array(n).fill(0);
    for (const group of [pos, neg]) {
      const order = [...group].sort((a, b) => rnd() - 0.5);
      order.forEach((i, k) => { foldOf[i] = k % 5; });
    }
    vals.push(cvPooled(foldOf, l2).brier);
  }
  console.log('l2', String(l2).padEnd(4), 'mean', (vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(4), 'spread', Math.min(...vals).toFixed(4), '-', Math.max(...vals).toFixed(4));
}

// in-sample on the 198 ranked rows only (v28 inBrier may have been measured on those)
const ranked = snap.protocols.map((p, i) => ({ p, i })).filter(({ p }) => p.symbol === null && (p.gecko_id !== null || snap.watchlist.includes(p.slug)));
const b1 = logistic(d.X, y, 1);
const pAll = d.X.map((x) => pOf(b1, x));
console.log('\nin-sample all 758 brier', brier(pAll, y).toFixed(4));
console.log('in-sample 198 board rows   brier', brier(ranked.map(({ i }) => pAll[i]), ranked.map(({ i }) => y[i])).toFixed(4));
