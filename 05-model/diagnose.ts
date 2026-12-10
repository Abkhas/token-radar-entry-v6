// Diagnostic: does the reconstructed design reproduce the v28 headline, and where does the gap come from?
import { readFileSync } from 'node:fs';
import { logistic, score as pOf, brier, auc, fnv1a } from '../lib/stat.ts';
import { buildOdds, ODDS_BASE, type Snap } from '../lib/spec.ts';

const snap: Snap = JSON.parse(readFileSync('input/snapshot.json', 'utf8'));
const d = buildOdds(snap, ODDS_BASE);
const n = d.rows.length;
const y = d.y;
const base = y.reduce((s, v) => s + v, 0) / n;
console.log('n', n, 'base rate', base.toFixed(4), 'base brier', (base * (1 - base)).toFixed(4));
console.log('k', d.names.length, '| cat cols', d.names.filter((x) => x.startsWith('cat:')).length, '| chain cols', d.names.filter((x) => x.startsWith('chain:')).length);

// in-sample at several ridge strengths (v28 shipped l2=3, inBrier 0.1509)
for (const l2 of [0, 0.03, 0.1, 0.3, 1, 3, 10, 30]) {
  const b = logistic(d.X, y, l2);
  const p = d.X.map((x) => pOf(b, x));
  console.log('l2', String(l2).padEnd(5), 'in-sample brier', brier(p, y).toFixed(4), 'auc', auc(p, y).toFixed(4));
}

// 5-fold CV across ridge grid
const f5 = snap.protocols.map((p) => fnv1a(p.slug) % 5);
console.log('\n--- 5-fold CV (fold = fnv1a % 5), per ridge');
for (const l2 of [0.03, 0.1, 0.3, 1, 3, 10]) {
  const p = new Array(n).fill(0);
  for (let f = 0; f < 5; f++) {
    const tr = [...Array(n).keys()].filter((i) => f5[i] !== f);
    const te = [...Array(n).keys()].filter((i) => f5[i] === f);
    const b = logistic(tr.map((i) => d.X[i]), tr.map((i) => y[i]), l2);
    for (const i of te) p[i] = pOf(b, d.X[i]);
  }
  console.log('l2', String(l2).padEnd(5), 'cv brier', brier(p, y).toFixed(4), 'auc', auc(p, y).toFixed(4));
}

// feature ablation: which blocks carry the signal?
const blocks: [string, (nm: string) => boolean][] = [
  ['tvl quintiles', (nm) => /^tvl_q/.test(nm)],
  ['watchlist', (nm) => nm === 'watchlist' || nm === 'watch_x_ln_tvl'],
  ['undated', (nm) => nm === 'undated'],
  ['age quartiles', (nm) => /^age_q/.test(nm)],
  ['growth', (nm) => /^growth/.test(nm)],
  ['pct triplet', (nm) => /_pct$/.test(nm)],
  ['categories', (nm) => nm.startsWith('cat:')],
  ['chains', (nm) => nm.startsWith('chain:')],
];
console.log('\n--- ablation (5-fold CV, l2=3): drop one block');
const keepAll = d.names.map((_, i) => i);
const run = (cols: number[], l2 = 3) => {
  const X = d.X.map((row) => cols.map((c) => row[c]));
  const p = new Array(n).fill(0);
  for (let f = 0; f < 5; f++) {
    const tr = [...Array(n).keys()].filter((i) => f5[i] !== f);
    const te = [...Array(n).keys()].filter((i) => f5[i] === f);
    const b = logistic(tr.map((i) => X[i]), tr.map((i) => y[i]), l2);
    for (const i of te) p[i] = pOf(b, X[i]);
  }
  return { b: brier(p, y), a: auc(p, y) };
};
const all = run(keepAll);
console.log('all blocks', all.b.toFixed(4), all.a.toFixed(4));
for (const [label, drop] of blocks) {
  const cols = d.names.map((nm, i) => (drop(nm) ? -1 : i)).filter((i) => i >= 0);
  const r = run(cols);
  console.log('drop', label.padEnd(16), r.b.toFixed(4), r.a.toFixed(4), 'delta', (r.b - all.b).toFixed(4));
}
