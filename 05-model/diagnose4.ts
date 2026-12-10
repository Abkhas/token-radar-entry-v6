// Diagnostic 4: does a 5-bin recalibration of the out-of-fold scores explain 0.1711?
import { readFileSync } from 'node:fs';
import { logistic, score as pOf, brier, auc, fnv1a, lcg } from '../lib/stat.ts';
import { buildOdds, ODDS_BASE, type Snap } from '../lib/spec.ts';

const snap: Snap = JSON.parse(readFileSync('input/snapshot.json', 'utf8'));
const d = buildOdds(snap, ODDS_BASE);
const n = d.rows.length;
const y = d.y;

const foldOf = snap.protocols.map((p) => fnv1a(p.slug) % 5);
const p = new Array(n).fill(0);
for (let f = 0; f < 5; f++) {
  const tr = [...Array(n).keys()].filter((i) => foldOf[i] !== f);
  const te = [...Array(n).keys()].filter((i) => foldOf[i] === f);
  const b = logistic(tr.map((i) => d.X[i]), tr.map((i) => y[i]), 3);
  for (const i of te) p[i] = pOf(b, d.X[i]);
}
console.log('raw OOF  brier', brier(p, y).toFixed(4), 'auc', auc(p, y).toFixed(4));

// 5 equal-count bins on the OOF score, replace with the bin's observed rate
const order = [...Array(n).keys()].sort((a, b) => p[a] - p[b]);
const cal = new Array(n).fill(0);
for (let b = 0; b < 5; b++) {
  const lo = Math.floor((b * n) / 5);
  const hi = Math.floor(((b + 1) * n) / 5);
  const seg = order.slice(lo, hi);
  const rate = seg.reduce((s, i) => s + y[i], 0) / seg.length;
  for (const i of seg) cal[i] = rate;
  console.log('  bin', b, 'n', seg.length, 'p range', p[seg[0]].toFixed(3), '-', p[seg[seg.length - 1]].toFixed(3), 'obs rate', rate.toFixed(3));
}
console.log('recalibrated (in-sample on OOF) brier', brier(cal, y).toFixed(4));

// honest version: calibration fit on the other 4 folds, applied to the held-out fold
const p2 = new Array(n).fill(0);
for (let f = 0; f < 5; f++) {
  const tr = [...Array(n).keys()].filter((i) => foldOf[i] !== f);
  const te = [...Array(n).keys()].filter((i) => foldOf[i] === f);
  const b = logistic(tr.map((i) => d.X[i]), tr.map((i) => y[i]), 3);
  const trP = tr.map((i) => pOf(b, d.X[i]));
  const ord = tr.map((_, k) => k).sort((a, c) => trP[a] - trP[c]);
  const edges: number[] = [];
  const rates: number[] = [];
  const nb = 5;
  for (let k = 0; k < nb; k++) {
    const seg = ord.slice(Math.floor((k * tr.length) / nb), Math.floor(((k + 1) * tr.length) / nb));
    edges.push(seg.reduce((s, q) => s + trP[q], 0) / seg.length);
    rates.push(seg.reduce((s, q) => s + y[tr[q]], 0) / seg.length);
  }
  for (const i of te) {
    let v = pOf(b, d.X[i]);
    let k = 0;
    while (k < nb - 1 && v > edges[k + 1]) k++;
    p2[i] = rates[k];
  }
}
console.log('nested recalibration brier', brier(p2, y).toFixed(4), 'auc', auc(p2, y).toFixed(4));

// and with the sharper l2=0.3 shipped-style fit
const p3 = new Array(n).fill(0);
for (let f = 0; f < 5; f++) {
  const tr = [...Array(n).keys()].filter((i) => foldOf[i] !== f);
  const te = [...Array(n).keys()].filter((i) => foldOf[i] === f);
  const b = logistic(tr.map((i) => d.X[i]), tr.map((i) => y[i]), 0.3);
  for (const i of te) p3[i] = pOf(b, d.X[i]);
}
const ord3 = [...Array(n).keys()].sort((a, c) => p3[a] - p3[c]);
const cal3 = new Array(n).fill(0);
for (let b = 0; b < 5; b++) {
  const seg = ord3.slice(Math.floor((b * n) / 5), Math.floor(((b + 1) * n) / 5));
  const rate = seg.reduce((s, i) => s + y[i], 0) / seg.length;
  for (const i of seg) cal3[i] = rate;
}
console.log('l2=0.3 raw', brier(p3, y).toFixed(4), '| 5-bin recal', brier(cal3, y).toFixed(4), 'auc', auc(p3, y).toFixed(4));
