// Diagnostic 5: calibration fitted ONLY on inner-fold scores, applied to outer-fold scores.
import { readFileSync } from 'node:fs';
import { logistic, score as pOf, brier, auc, fnv1a } from '../lib/stat.ts';
import { buildOdds, ODDS_BASE, type Snap } from '../lib/spec.ts';

const snap: Snap = JSON.parse(readFileSync('input/snapshot.json', 'utf8'));
const d = buildOdds(snap, ODDS_BASE);
const n = d.rows.length;
const y = d.y;
const outer = snap.protocols.map((p) => fnv1a(p.slug) % 5);
const inner = snap.protocols.map((p) => fnv1a(p.slug + '#i') % 3);

const logit = (p: number) => Math.log(p / (1 - p));
const sig = (z: number) => 1 / (1 + Math.exp(-z));

const rawP = new Array(n).fill(0);
const platP = new Array(n).fill(0);
const bin5P = new Array(n).fill(0);

for (let f = 0; f < 5; f++) {
  const tr = [...Array(n).keys()].filter((i) => outer[i] !== f);
  const te = [...Array(n).keys()].filter((i) => outer[i] === f);
  const b = logistic(tr.map((i) => d.X[i]), tr.map((i) => y[i]), 3);
  const trP = new Map<number, number>();
  for (const i of tr) trP.set(i, pOf(b, d.X[i]));

  // inner-OOF scores on the training portion, for calibration fitting
  const innerP = new Map<number, number>();
  for (let g = 0; g < 3; g++) {
    const itr = tr.filter((i) => inner[i] !== g);
    const ite = tr.filter((i) => inner[i] === g);
    const ib = logistic(itr.map((i) => d.X[i]), itr.map((i) => y[i]), 3);
    for (const i of ite) innerP.set(i, pOf(ib, d.X[i]));
  }

  // Platt: fit a,b on inner scores
  let a = 1, c = 0;
  for (let it = 0; it < 40; it++) {
    let g1 = 0, g2 = 0, h11 = 0, h12 = 0, h22 = 0;
    for (const i of tr) {
      const z = logit(innerP.get(i)!) * a + c;
      const q = sig(z);
      const e = q - y[i];
      const dz = logit(innerP.get(i)!);
      g1 += e * dz; g2 += e;
      h11 += q * (1 - q) * dz * dz; h12 += q * (1 - q) * dz; h22 += q * (1 - q);
    }
    h11 += 1e-6; h12 += 1e-6; h22 += 1e-6;
    const det = h11 * h22 - h12 * h12;
    const d1 = (h22 * g1 - h12 * g2) / det;
    const d2 = (h11 * g2 - h12 * g1) / det;
    a -= d1; c -= d2;
    if (Math.abs(d1) + Math.abs(d2) < 1e-10) break;
  }

  // 5 equal-count bins on inner scores
  const ord = tr.map((i) => i).sort((x, z) => innerP.get(x)! - innerP.get(z)!);
  const edges: number[] = [];
  const rates: number[] = [];
  for (let k = 0; k < 5; k++) {
    const seg = ord.slice(Math.floor((k * ord.length) / 5), Math.floor(((k + 1) * ord.length) / 5));
    edges.push(seg.reduce((s, i) => s + innerP.get(i)!, 0) / seg.length);
    rates.push(seg.reduce((s, i) => s + y[i], 0) / seg.length);
  }

  for (const i of te) {
    const v = pOf(b, d.X[i]);
    rawP[i] = v;
    platP[i] = sig(logit(v) * a + c);
    let k = 0;
    while (k < 4 && v > edges[k + 1]) k++;
    bin5P[i] = rates[k];
  }
}

const show = (label: string, p: number[]) => console.log(label.padEnd(34), 'brier', brier(p, y).toFixed(4), 'auc', auc(p, y).toFixed(4));
show('raw OOF', rawP);
show('Platt fitted on inner folds', platP);
show('5-bin fitted on inner folds', bin5P);
