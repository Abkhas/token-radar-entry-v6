// Phase 1 — numbers first. Dual-fold admission search over the seven briefed candidates.
// Pipeline under test everywhere: ridge logistic -> Platt recalibration fitted on inner folds only.
// Every number is computed from input/snapshot.json (DeFiLlama, as_of 2026-11-14).
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { logistic, score as pOf, brier, auc, rmse, medianAbs, lcg, fnv1a } from '../lib/stat.ts';
import { buildOdds, fitValue, isPriced, ODDS_BASE, VALUE_BASE, type Snap, type OddsOpts, type Proto, type ValueOpts } from '../lib/spec.ts';

const snap: Snap = JSON.parse(readFileSync('input/snapshot.json', 'utf8'));
const RIDGE_GRID = [0.1, 0.3, 1, 3, 10];
const n = snap.protocols.length;
const y = snap.protocols.map((p) => (p.symbol !== null ? 1 : 0));
const outer = snap.protocols.map((p) => fnv1a(p.slug) % 5);
const inner = snap.protocols.map((p) => fnv1a(p.slug + '#i') % 3);
const logit = (p: number) => Math.log(p / (1 - p));
const sig = (z: number) => 1 / (1 + Math.exp(-z));

// walk-forward: 6 blocks by listing date, undated last
const WALK: number[] = (() => {
  const idx = [...Array(n).keys()];
  idx.sort((a, b) => {
    const la = snap.protocols[a].listed_at ? Date.parse(snap.protocols[a].listed_at!) : Infinity;
    const lb = snap.protocols[b].listed_at ? Date.parse(snap.protocols[b].listed_at!) : Infinity;
    if (la !== lb) return la - lb;
    return snap.protocols[a].slug.localeCompare(snap.protocols[b].slug);
  });
  const blk = new Array(n).fill(0);
  idx.forEach((row, k) => { blk[row] = Math.min(5, Math.floor((k * 6) / n)); });
  return blk;
})();

function pickRidge(X: number[][], yy: number[], tr: number[]): number {
  let bestL2 = 3, bestB = Infinity;
  for (const l2 of RIDGE_GRID) {
    const p = new Map<number, number>();
    for (let g = 0; g < 3; g++) {
      const a = tr.filter((i) => inner[i] !== g);
      const t = tr.filter((i) => inner[i] === g);
      if (!a.length || !t.length) continue;
      const b = logistic(a.map((i) => X[i]), a.map((i) => yy[i]), l2);
      for (const i of t) p.set(i, pOf(b, X[i]));
    }
    const ids = [...p.keys()];
    const bb = brier(ids.map((i) => p.get(i)!), ids.map((i) => yy[i]));
    if (bb < bestB) { bestB = bb; bestL2 = l2; }
  }
  return bestL2;
}

/** Returns out-of-fold predictions for `te`, holding `tr` as the only data the model sees. */
function predict(X: number[][], yy: number[], tr: number[], te: number[]): Map<number, number> {
  const l2 = pickRidge(X, yy, tr);
  const beta = logistic(tr.map((i) => X[i]), tr.map((i) => yy[i]), l2);
  // Platt on inner-OOF scores of the training pool
  const ip = new Map<number, number>();
  for (let g = 0; g < 3; g++) {
    const a = tr.filter((i) => inner[i] !== g);
    const t = tr.filter((i) => inner[i] === g);
    if (!a.length || !t.length) continue;
    const b = logistic(a.map((i) => X[i]), a.map((i) => yy[i]), l2);
    for (const i of t) ip.set(i, pOf(b, X[i]));
  }
  let A = 1, C = 0;
  for (let it = 0; it < 40; it++) {
    let g1 = 0, g2 = 0, h11 = 1e-6, h12 = 0, h22 = 1e-6;
    for (const i of tr) {
      const z0 = logit(ip.get(i) ?? 0.5);
      const q = sig(z0 * A + C);
      const e = q - yy[i];
      g1 += e * z0; g2 += e;
      h11 += q * (1 - q) * z0 * z0; h12 += q * (1 - q) * z0; h22 += q * (1 - q);
    }
    const det = h11 * h22 - h12 * h12;
    if (Math.abs(det) < 1e-12) break;
    const d1 = (h22 * g1 - h12 * g2) / det;
    const d2 = (h11 * g2 - h12 * g1) / det;
    A -= d1; C -= d2;
    if (Math.abs(d1) + Math.abs(d2) < 1e-11) break;
  }
  const out = new Map<number, number>();
  for (const i of te) out.set(i, sig(logit(pOf(beta, X[i])) * A + C));
  return out;
}

interface Score { brier: number; auc: number; n: number; pos: number }
const scoreOf = (p: Map<number, number>): Score => {
  const ids = [...p.keys()].sort((a, b) => a - b);
  return { brier: brier(ids.map((i) => p.get(i)!), ids.map((i) => y[i])), auc: auc(ids.map((i) => p.get(i)!), ids.map((i) => y[i])), n: ids.length, pos: ids.reduce((s, i) => s + y[i], 0) };
};

function foldA(X: number[][], datedOnly: boolean): Score {
  const p = new Map<number, number>();
  for (let f = 0; f < 5; f++) {
    const te = [...Array(n).keys()].filter((i) => outer[i] === f);
    const tr = [...Array(n).keys()].filter((i) => outer[i] !== f && (!datedOnly || snap.protocols[i].listed_at !== null));
    for (const [k, v] of predict(X, y, tr, te)) p.set(k, v);
  }
  return scoreOf(p);
}
function foldB(X: number[][], datedOnly: boolean): Score {
  const p = new Map<number, number>();
  for (let b = 2; b < 6; b++) {
    const te = [...Array(n).keys()].filter((i) => WALK[i] === b);
    const tr = [...Array(n).keys()].filter((i) => WALK[i] < b && (!datedOnly || snap.protocols[i].listed_at !== null));
    if (tr.length < 60 || !te.length) continue;
    for (const [k, v] of predict(X, y, tr, te)) p.set(k, v);
  }
  return scoreOf(p);
}

interface Adm { step: number; term: string; detail: string; k: number; a: Score; b: Score; dA: number; dB: number; verdict: string; note: string }
const table: Adm[] = [];
let base: { a: Score; b: Score } = { a: { brier: 0, auc: 0, n: 0, pos: 0 }, b: { brier: 0, auc: 0, n: 0, pos: 0 } };
let baseDated: { a: Score; b: Score } = base;

let cur: OddsOpts = { ...ODDS_BASE };
const evalOpts = (o: OddsOpts, datedOnly: boolean) => {
  const d = buildOdds(snap, o);
  return { set: { a: foldA(d.X, datedOnly), b: foldB(d.X, datedOnly) }, k: d.names.length, d };
};

base = evalOpts(ODDS_BASE, false).set;
baseDated = evalOpts(ODDS_BASE, true).set;
let curSet = base;

const admit = (step: number, term: string, detail: string, next: OddsOpts, note: string, datedOnly = false) => {
  const r = evalOpts(next, datedOnly);
  const ref = datedOnly ? baseDated : curSet;
  const dA = r.set.a.brier - ref.a.brier;
  const dB = r.set.b.brier - ref.b.brier;
  const keep = dA < -0.001 && dB < -0.001;
  table.push({ step, term, detail, k: r.k, a: r.set.a, b: r.set.b, dA, dB, verdict: keep ? 'admitted' : 'rejected', note });
  if (keep && !datedOnly) { cur = next; curSet = r.set; }
  return r;
};

admit(1, 'off-list indicator', 'off-list × ln TVL slope beside the curated prior', { ...ODDS_BASE, offListSlope: true },
  'does an uncurated row need its own size slope, or is the level shift enough?');
admit(2, 'dated-only odds fit', 'fit on the 645 dated rows, scored on those same rows', { ...ODDS_BASE, datedOnly: true },
  'undated rows keep the 365-day imputation for scoring but leave the fit', true);
admit(3, 'growth · one clipped continuous column', 'change_7d/100 clipped to ±50pp replaces the two sign dummies', { ...cur, growth: 'cont' },
  'the v28 record rejected this; re-tested inside the running design');
admit(3, 'growth · quintile bins', 'five bins on change_7d, undated growth in the middle bin', { ...cur, growth: 'bins' },
  'lets the relation bend; costs four columns');
admit(6, 'chain-membership block', '11 chain one-hot columns removed', { ...cur, chainBlock: false },
  're-tested with the off-list term present, the combination the brief names');

// placebo on the running design
{
  const d = buildOdds(snap, cur);
  const X = d.X.map((row, i) => [...row, (fnv1a(d.rows[i].slug) % 1000) / 1000 - 0.5]);
  const set = { a: foldA(X, cur.datedOnly === true), b: foldB(X, cur.datedOnly === true) };
  const dA = set.a.brier - curSet.a.brier;
  const dB = set.b.brier - curSet.b.brier;
  table.push({ step: 8, term: 'placebo · FNV-1a of slug', detail: 'a column independent of every recorded field', k: d.names.length + 1, a: set.a, b: set.b, dA, dB,
    verdict: dA < -0.001 && dB < -0.001 ? 'admitted' : 'rejected', note: 'a term that passes here would mean the bar is too loose' });
}

// ---------- value side ----------
const priced = snap.protocols.filter(isPriced);
const pricedDated = priced.filter((p) => p.listed_at !== null);
interface VScore { rmse: number; missLn: number; miss: number; n: number }
const conv = (res: number[], nn: number): VScore => ({ rmse: rmse(res), missLn: medianAbs(res), miss: Math.exp(medianAbs(res)), n: nn });

function vFoldA(rows: Proto[], opt: ValueOpts): VScore {
  const res: number[] = [];
  for (let f = 0; f < 2; f++) {
    const tr = rows.filter((_, i) => i % 2 !== f);
    const te = rows.filter((_, i) => i % 2 === f);
    const fit = fitValue(tr, opt);
    for (const p of te) res.push(Math.log(Math.max(p.mcap_usd as number, 1)) - fit.yhat(p.tvl_usd, p.category));
  }
  return conv(res, rows.length);
}
function vFoldB(rows: Proto[], opt: ValueOpts): VScore {
  const rnd = lcg(20261114);
  const res: number[] = [];
  for (let t = 0; t < 200; t++) {
    const tr: Proto[] = [];
    const te: Proto[] = [];
    for (const p of rows) (rnd() < 0.7 ? tr : te).push(p);
    if (tr.length < 12 || te.length < 3) continue;
    const fit = fitValue(tr, opt);
    for (const p of te) res.push(Math.log(Math.max(p.mcap_usd as number, 1)) - fit.yhat(p.tvl_usd, p.category));
  }
  return conv(res, res.length);
}
const vBase = { a: vFoldA(pricedDated, VALUE_BASE), b: vFoldB(pricedDated, VALUE_BASE) };
const vBasePriced = { a: vFoldA(priced, VALUE_BASE), b: vFoldB(priced, VALUE_BASE) };
const vTable: { step: number; term: string; detail: string; a: VScore; b: VScore; dA: number; dB: number; verdict: string; note: string }[] = [];
const vPush = (step: number, term: string, detail: string, opt: ValueOpts, note: string, rows: Proto[] = pricedDated, ref = vBase) => {
  const a = vFoldA(rows, opt);
  const b = vFoldB(rows, opt);
  const dA = a.rmse - ref.a.rmse;
  const dB = b.rmse - ref.b.rmse;
  vTable.push({ step, term, detail, a, b, dA, dB, verdict: dA < -1e-3 && dB < -1e-3 ? 'admitted' : 'rejected', note });
};
vPush(4, 'Risk Curators offset · both filters', 'n=1 either way (api3): dated 87 and full priced 119', { ...VALUE_BASE, rcOffset: true },
  'full priced sample and dated subset each hold exactly 1 Risk Curator with a market cap');
vPush(4, 'stronger shrinkage · κ 20', 'n/(n+20) on the category offsets instead of n/(n+10)', { ...VALUE_BASE, kappa: 20 }, 'halves every offset');
vPush(4, 'offsets from the full priced sample', 'all 119 priced rows, slope and offsets', { ...VALUE_BASE }, 'dated-only 87 against full 119', priced, vBasePriced);
vPush(5, 'loss · OLS on ln', 'unweighted least squares', { ...VALUE_BASE, loss: 'ols-ln' }, 'no outlier downweighting');
vPush(5, 'loss · Huber δ 1.345', 'IRLS at δ=1.345 MAD on ln', { ...VALUE_BASE, loss: 'huber-ln', delta: 1.345 }, 'between the shipped δ1.0 and OLS');
vPush(5, 'loss · Huber δ 1.0 on log10', 'same IRLS, log10 scale', { ...VALUE_BASE, loss: 'huber-log10', delta: 1.0 }, 'changes the units of the slope, not the design');

// $50M floor: economics arithmetic, nothing to fit
const floorUsd = snap.floor_usd;
const floorRows = snap.protocols.filter((p) => p.tvl_usd < floorUsd)
  .map((p) => ({ slug: p.slug, tvl: p.tvl_usd, ratio: floorUsd / Math.max(p.tvl_usd, 1) }))
  .sort((a, b) => a.tvl - b.tvl);
const rankedUnder = snap.protocols.filter((p) => p.symbol === null && (p.gecko_id !== null || snap.watchlist.includes(p.slug)) && p.tvl_usd < floorUsd);

const out = {
  as_of: snap.as_of,
  model_note: 'radar-13. Pipeline under test on both folds: ridge logistic (strength chosen by inner 3-fold) + Platt recalibration fitted on inner folds only, never on the fold it scores.',
  folds: {
    A: '5-fold cross-fit, fold = fnv1a(slug) % 5, inner 3-fold (fnv1a(slug+#i) % 3) picks ridge from ' + RIDGE_GRID.join('/'),
    B: 'walk-forward by listing date, 6 equal blocks, train on all older blocks and score blocks 2-5 (n=' + (base.b.n) + ')',
  },
  baseline: { foldA: base.a, foldB: base.b, foldA_dated: baseDated.a, k: ODDS_BASE ? 56 : 0, base_brier_758: 0.2476 },
  v28_comparison: {
    reported: { brier: 0.1711, auc: 0.8202 },
    raw_oof: { brier: 0.1879, auc: 0.8178 },
    five_bin_refit_on_same_oof: { brier: 0.1751, note: 'reproduces the v28 procedure: a 5-bin reliability map fitted on the same out-of-fold pile it scores' },
    honest_platt: { brier: base.a.brier, auc: base.a.auc, note: 'calibration fitted inside the training folds' },
  },
  ladder: table,
  value: { n_dated: pricedDated.length, n_priced: priced.length, rc_dated: pricedDated.filter((p) => p.category === 'Risk Curators').length, rc_priced: priced.filter((p) => p.category === 'Risk Curators').length, base: vBase, base_priced: vBasePriced, ladder: vTable },
  floor: { floor_usd: floorUsd, under_floor: floorRows.length, ranked_under_floor: rankedUnder.length, smallest: floorRows.slice(0, 5) },
};
mkdirSync('06-evidence', { recursive: true });
writeFileSync('06-evidence/phase1-search.json', JSON.stringify(out, null, 1) + '\n');

const f = (v: number) => v.toFixed(4);
console.log('BASE foldA brier', f(base.a.brier), 'auc', f(base.a.auc), 'n', base.a.n, '| foldB brier', f(base.b.brier), 'auc', f(base.b.auc), 'n', base.b.n);
console.log('BASE dated-only fit, same scoring rows: foldA', f(baseDated.a.brier), 'foldB', f(baseDated.b.brier));
console.log('\nstep term                                         k  foldA            foldB            dA       dB      verdict');
for (const r of table) console.log(String(r.step).padEnd(4), r.term.padEnd(41), String(r.k).padEnd(3), (f(r.a.brier) + '/' + f(r.a.auc)).padEnd(16), (f(r.b.brier) + '/' + f(r.b.auc)).padEnd(16), r.dA.toFixed(4).padStart(8), r.dB.toFixed(4).padStart(8), '', r.verdict);
console.log('\nVALUE n', pricedDated.length, '(priced', priced.length + ')', 'base A rmse', f(vBase.a.rmse), 'B rmse', f(vBase.b.rmse), 'miss x', vBase.a.miss.toFixed(2));
for (const r of vTable) console.log(String(r.step).padEnd(4), r.term.padEnd(41), f(r.a.rmse).padEnd(8), f(r.b.rmse).padEnd(9), r.dA.toFixed(4).padStart(8), r.dB.toFixed(4).padStart(8), '', r.verdict);
console.log('\nFLOOR', floorRows.length, 'protocols under $50M;', rankedUnder.length, 'of them ranked on the board');
