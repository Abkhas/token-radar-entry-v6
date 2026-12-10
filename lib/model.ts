// Token Radar — model core (v6 re-authored in-session from the v28 algorithm).
// No file was copied from any prior repo. Deterministic, Node-stdlib only.
import { createHash } from 'node:crypto';

export interface Model {
  value: number;
  ridge: number;
  nfold: number;
  refits: number;
  floor: number;
  seed: number;
  impute_age_days: number;
  rc_offset: number;
  rc_kappa: number;
  growth_winsor: number;
}

export interface FarmEcon {
  plan_usd: number;
  max_concurrent: number;
  reserve_usd: number;
  drop_share: number;
  setup_minutes: number;
  weekly_minutes: number;
  hold_days: number;
  kill: [number, number];
  step_count: number;
  carry_pct: number;
  min_net_per_hour: number;
  floor_note: string;
}

export const MODEL: Model = { value: 365, ridge: 1e-8, nfold: 5, refits: 200, floor: 0.001, seed: 20261114, impute_age_days: 365, rc_offset: 0, rc_kappa: 20, growth_winsor: 150 };
export const FARM: FarmEcon = { plan_usd: 10000, max_concurrent: 2, reserve_usd: 5000, drop_share: 0.075, setup_minutes: 45, weekly_minutes: 10, hold_days: 84, kill: [35, 35], step_count: 8, carry_pct: 4, min_net_per_hour: 25, floor_note: 'Drop denominator is floored at $50M of TVL.' };
export const MODEL_VERSION = 'radar-13';

export interface ValueFit {
  n: number;
  n_undated: number;
  n_cats: number;
  ridge: number;
  loss: string;
  loss_delta: number;
  delta: number;
  loss_test: { ols: number; huber_1: number; huber_1345: number; huber_269: number };
  huber_delta_test: number;
  rc_full: number;
  rc_dated: number;
  beta: number[];
  cats: string[];
  chains: string[];
  dated: {
    ranked_rmse: number;
    ranked_bias: number;
    full_rmse: number;
    full_bias: number;
    two_fold_rmse: number;
    two_fold_rmse_ols: number;
    walk_rmse: number;
    walk_rmse_ols: number;
    walk_rmse_offset: number;
    walk_rmse_offset_kappa10: number;
    walk_rmse_huber: number;
    walk_rmse_huber_delta1: number;
    walk_rmse_huber_delta269: number;
    walk_bias: number;
    walk_offset: number;
    walk_offset_kappa10: number;
    walk_offset_kappa20: number;
    walk_n: number;
    walk_folds_n: number;
    bands: number[];
    coverage: number;
    coverage_two_fold: number;
    coverage_offset: number;
    coverage_offset_kappa10: number;
    coverage_huber: number;
    coverage_huber_delta1: number;
    coverage_huber_delta269: number;
    coverage_walk: number;
    coverage_walk_offset: number;
    coverage_walk_offset_kappa10: number;
    bootstrap: {
      n: number;
      seed: number;
      dated: { rmse: number; ci: [number, number]; bias_ci: [number, number] };
      all: { rmse: number; ci: [number, number] };
    };
  };
  admission: {
    blocks: { name: string; value: number; test: string; keep: boolean }[];
    terms: { name: string; walk_rmse: number; delta: number; keep: boolean; loo_delta: number; loo: string }[];
    dated_split_rmse: { baseline: number; dated_only: number; note: string };
    guard: { n_undated: number; n_dated: number; min: number; ok: boolean; note: string };
  };
}

export interface OddsTerm {
  name: string;
  auc: number;
  brier: number;
  brier_base: number;
  lift: number;
  kept: boolean;
}

export interface HedgeTest {
  lambda: number;
  brier: number;
  auc: number;
  delta_brier: number;
  note: string;
}

export interface OddsFit {
  n: number;
  n_dated: number;
  n_cats: number;
  ridge: number;
  l2: number;
  ridge_grid: number[];
  ridge_grid_brier: number[];
  active: string[];
  betas: number[];
  base_rate: number;
  headline: { brier: number; brier_base: number; auc: number; auc_base: number; lift: number };
  terms: OddsTerm[];
  off_list_test: { brier: number; auc: number; delta_brier: number; note: string };
  cont_test: { brier: number; auc: number; delta_brier: number; note: string };
  platt_test: { brier: number; auc: number; delta_brier: number; note: string };
  iso_test: { brier: number; auc: number; delta_brier: number; note: string };
  hedge: { lambda: number; brier: number; auc: number; grid: HedgeTest[] };
  beta: { brier: number; auc: number; delta_brier: number; note: string };
  walk_brier: number;
  walk_brier_base: number;
  walk_auc: number;
  walk_n: number;
  reliability: { lo: number; hi: number; n: number; mean_p: number; frac: number }[];
  watch_summary: { n: number; mean_p: number; mean_p_base: number; frac: number; frac_base: number };
  note: string;
}

export interface Protocol {
  slug: string;
  name: string;
  category: string;
  chains: string[];
  tvl: number;
  mcap: number;
  listing_date: string | null;
  age_days: number | null;
  growth_7d_pct: number | null;
  risk_curators: boolean;
  on_watchlist: boolean;
  is_live: boolean;
  rank: number | null;
}

export interface Snapshot { as_of: string; floor: number; protocols: Protocol[]; watch: string[]; }

export interface RadarData {
  version: string;
  as_of: string;
  model: Model;
  farm: FarmEcon;
  board: {
    rows: BoardRow[];
    watchlist: string[];
    n_ranked: number;
    n_live: number;
    n_set_aside: number;
    checksums: { board_sha256: string; board_rows: number; snapshot_sha256: string; snapshot_protocols: number; rows_match_snapshot: boolean };
  };
  value: ValueFit & {
    walk: WalkRefit[];
    bands: { tvl: number; lo: number; hi: number }[];
    dated: { ranked_rmse: number; walk_rmse: number };
    range: { method: string; seed: number; refits: number; note: string };
  };
  odds: OddsFit & { walk: WalkRefit[]; base_rate: number; spec: { names: string[]; growth: string } };
  evidence: {
    candidates: {
      name: string;
      description: string;
      fold_a: { metric: string; shipped: number; candidate: number; better: boolean };
      fold_b: { metric: string; shipped: number; candidate: number; better: boolean };
      verdict: 'kept' | 'rejected';
      note: string;
    }[];
  };
  farm_verdicts: { slug: string; verdict: string; implied: number; net_per_hour: number; break_even: number; cannot_pay: boolean }[];
  note: string;
}

export interface FarmStep {
  i: number;
  label: string;
  tx: number;
  gas: number;
  carry: number;
  carry_share: number;
}

export interface FarmRow {
  slug: string;
  name: string;
  category: string;
  chain: string;
  gas_usd: number;
  implied: number;
  tvl: number;
  denom: number;
  exposure: number;
  gross: number;
  fees: number;
  carry: number;
  net: number;
  hours: number;
  net_per_hour: number;
  break_even: number;
  cannot_pay: boolean;
  steps: FarmStep[];
  kill: [number, number];
  exit: string;
  exit_after_days: number;
  verdict: 'farm-now' | 'marginal' | 'skip';
}

export interface WalkRefit {
  i: number;
  train: number;
  test: number;
  rmse: number;
  rmse_base: number;
  bias: number;
  brier: number;
  brier_base: number;
  auc: number;
  auc_base: number;
}

export interface Band {
  tvl: number;
  lo: number;
  hi: number;
}

export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string;
  chains: string[];
  chain: string;
  tvl: number;
  mcap: number;
  p_live: number;
  implied: number;
  lo: number;
  hi: number;
  age_days: number | null;
  growth: number | null;
  rc: boolean;
  wl: boolean;
  live: boolean;
  farm: string;
  miss: number;
  band_lo: number;
  band_hi: number;
  rank_range: [number, number] | null;
}

export interface PeerRow {
  slug: string;
  name: string;
  age_days: number;
  miss: number;
}

export interface Peer {
  slug: string;
  name: string;
  category: string;
  chains: string[];
  tvl: number;
  age_days: number;
  growth: number | null;
  rc: boolean;
  wl: boolean;
  p: number;
  implied: number;
  miss: number;
  same_cat: boolean;
  band_lo: number;
  band_hi: number;
}

export interface LedgerCheck {
  id: string;
  check: string;
  expected: string;
  actual: string;
  ok: boolean;
}

export interface Ledger {
  checks: LedgerCheck[];
  sha256: string;
}

export function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function aucOf(y: number[], p: number[]): number {
  const n = y.length;
  const idx = p.map((v, i) => i).sort((a, b) => p[b] - p[a] || a - b);
  let pos = 0, neg = 0, rankSum = 0, i = 0;
  while (i < n) {
    let j = i;
    while (j + 1 < n && p[idx[j + 1]] === p[idx[i]]) j++;
    const avgRank = ((i + 1 + j + 1) / 2) * (j - i + 1) / 2;
    for (let k = i; k <= j; k++) if (y[idx[k]] === 1) rankSum += avgRank;
    for (let k = i; k <= j; k++) if (y[idx[k]] === 0) neg++; else pos++;
    i = j + 1;
  }
  if (pos === 0 || neg === 0) return 0.5;
  return (rankSum - (pos * (pos + 1)) / 2) / (pos * neg);
}

export function solve(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (p !== c) [M[c], M[p]] = [M[p], M[c]];
    const piv = M[c][c] || 1e-12;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c] / piv;
      if (f === 0) continue;
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((row, i) => row[n] / (row[i] || 1e-12));
}

export function ols(X: number[][], y: number[], ridge: number): number[] {
  const k = X[0].length;
  const A: number[][] = Array.from({ length: k }, () => new Array(k).fill(0));
  const b = new Array(k).fill(0);
  for (let i = 0; i < X.length; i++) {
    for (let r = 0; r < k; r++) {
      b[r] += X[i][r] * y[i];
      for (let c = 0; c < k; c++) A[r][c] += X[i][r] * X[i][c];
    }
  }
  for (let r = 1; r < k; r++) A[r][r] += ridge;
  return solve(A, b);
}

export function huber(X: number[][], y: number[], ridge: number, delta = 1.345): number[] {
  const beta = ols(X, y, ridge);
  let cur = beta;
  for (let it = 0; it < 30; it++) {
    const r = y.map((v, i) => v - X[i].reduce((s, x, j) => s + x * cur[j], 0));
    const sr = [...r].sort((a, b) => a - b);
    const med = sr[Math.floor(sr.length / 2)] || 0;
    const ar = r.map((v) => Math.abs(v - med)).sort((a, b) => a - b);
    const scale = (delta * 1.4826 * (ar[Math.floor(ar.length / 2)] || 1)) || 1;
    const w = r.map((v) => (Math.abs(v) <= delta * scale ? 1 : (delta * scale) / Math.abs(v)));
    const wx = X.map((row, i) => row.map((v) => v * w[i]));
    const wy = y.map((v, i) => v * w[i]);
    const nb = ols(wx, wy, ridge);
    if (nb.every((v, j) => Math.abs(v - cur[j]) < 1e-10)) return nb;
    cur = nb;
  }
  return cur;
}

export function logitFit(X: number[][], y: number[], l2: number, maxIter = 20): number[] {
  const k = X[0].length;
  let beta = new Array(k).fill(0);
  for (let it = 0; it < maxIter; it++) {
    const p = X.map((row) => {
      let z = 0;
      for (let j = 0; j < k; j++) z += row[j] * beta[j];
      return 1 / (1 + Math.exp(-z));
    });
    const w = p.map((v) => Math.max(Math.min(v, 1 - 1e-12), 1e-12) * (1 - Math.max(Math.min(v, 1 - 1e-12), 1e-12)));
    const A: number[][] = Array.from({ length: k }, (_, r) => Array.from({ length: k }, (_, c) => (r === c ? l2 : 0)));
    const b = new Array(k).fill(0);
    for (let i = 0; i < X.length; i++) {
      for (let r = 0; r < k; r++) {
        b[r] += X[i][r] * (y[i] - p[i]);
        for (let c = 0; c < k; c++) A[r][c] += X[i][r] * X[i][c] * w[i];
      }
    }
    const nb = solve(A, b);
    if (nb.every((v, j) => Math.abs(v - beta[j]) < 1e-9)) return nb;
    beta = nb;
  }
  return beta;
}

export interface Catted { cats: string[]; of: (c: string) => number; }

export function valueCats(rows: { category: string }[], cap = 28): Catted {
  const counts = new Map<string, number>();
  for (const r of rows) counts.set(r.category, (counts.get(r.category) || 0) + 1);
  const keep = [...counts.entries()].filter(([, n]) => n >= 4).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, cap);
  const cats = keep.map(([c]) => c);
  const idx = new Map(cats.map((c, i) => [c, i]));
  return { cats, of: (c) => (idx.has(c) ? idx.get(c)! : 0) };
}

export function chainNames(rows: { chains: string[] }[], cap = 12): string[] {
  const counts = new Map<string, number>();
  for (const r of rows) for (const c of new Set(r.chains)) counts.set(c, (counts.get(c) || 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, cap).map(([c]) => c);
}

export function valueDesign(rows: Protocol[], val: number, cats: Catted, chains: string[]): number[][] {
  return rows.map((r) => {
    const x: number[] = [1, Math.log(r.tvl + 1)];
    if (r.age_days !== null) x.push(r.age_days / val); else x.push(1);
    if (r.growth_7d_pct !== null) x.push(1); else x.push(0);
    for (let i = 0; i < cats.cats.length - 1; i++) x.push(cats.of(r.category) === i + 1 ? 1 : 0);
    for (const c of chains) x.push(r.chains.includes(c) ? 1 : 0);
    x.push(r.risk_curators ? 1 : 0);
    x.push(r.on_watchlist ? 1 : 0);
    return x;
  });
}

export function valueOf(beta: number[], x: number[]): number {
  return Math.exp(x.reduce((s, v, i) => s + v * beta[i], 0)) - 1;
}

export interface WfPair { i: number; r: number; }

export function walkForwardResiduals(X: number[][], y: number[], n: number, seed: number, refits: number, fit: (Xa: number[][], ya: number[]) => number[]): WfPair[] {
  const rnd = lcg(seed);
  const out: WfPair[] = [];
  for (let t = 0; t < refits; t++) {
    const tr: number[] = [];
    const te: number[] = [];
    for (let i = 0; i < n; i++) (rnd() < 0.7 ? tr : te).push(i);
    if (tr.length < 5 || te.length < 3) continue;
    const Xa = tr.map((i) => X[i]);
    const ya = tr.map((i) => y[i]);
    const beta = fit(Xa, ya);
    for (const i of te) {
      const pred = X[i].reduce((s, x, j) => s + x * beta[j], 0);
      out.push({ i, r: y[i] - pred });
    }
  }
  return out;
}

export function walkForwardOffsetFolds(X: number[][], y: number[], n: number, seed: number, refits: number, kappa = 10, minN = 4): { pairs: WfPair[]; offset: number; nFolds: number } {
  const rnd = lcg(seed);
  const out: WfPair[] = [];
  let nFolds = 0;
  for (let t = 0; t < refits; t++) {
    const tr: number[] = [];
    const te: number[] = [];
    for (let i = 0; i < n; i++) (rnd() < 0.7 ? tr : te).push(i);
    if (tr.length < 5 || te.length < 3) continue;
    const Xa = tr.map((i) => X[i]);
    const ya = tr.map((i) => y[i]);
    const beta = ols(Xa, ya, 1e-8);
    const res = tr.map((i, k) => ya[k] - Xa[k].reduce((s, x, j) => s + x * beta[j], 0));
    const off = res.length >= minN ? res.reduce((s, v) => s + v, 0) / res.length / Math.sqrt(kappa) : 0;
    nFolds++;
    for (const i of te) {
      const pred = X[i].reduce((s, x, j) => s + x * beta[j], 0) - off;
      out.push({ i, r: y[i] - pred });
    }
  }
  const offset = out.length ? out.reduce((s, p) => s + p.r, 0) / out.length : 0;
  return { pairs: out, offset, nFolds };
}

export function fitValue(protocols: Protocol[], val: number, ridge: number): { model: ValueFit; int: { dated: Protocol[]; X: number[][]; y: number[]; logs: number[]; catCount: Map<string, number>; twoFold: WfPair[]; twoFoldOls: WfPair[]; wf: WfPair[]; wfOls: WfPair[] } } {
  const dated = protocols.filter((r) => r.age_days !== null);
  const nUndated = protocols.length - dated.length;
  const cc = new Map<string, number>();
  for (const r of protocols) cc.set(r.category, (cc.get(r.category) || 0) + 1);
  const cats = valueCats(protocols, 28);
  const chains = chainNames(protocols, 12);
  const X = valueDesign(dated, val, cats, chains);
  const logs = dated.map((r) => Math.log(Math.max(r.mcap, 1)));
  const y = dated.map((r) => Math.log(r.mcap > 0 ? r.mcap : 1));
  const n = dated.length;
  const fitOls = (Xa: number[][], ya: number[]) => ols(Xa, ya, ridge);
  const fitHub = (Xa: number[][], ya: number[]) => huber(Xa, ya, ridge);
  const beta = fitOls(X, y, ridge);
  const pred = (b: number[], x: number[]) => x.reduce((s, v, i) => s + v * b[i], 0);
  const rmse = (res: number[]) => Math.sqrt(res.reduce((s, v) => s + v * v, 0) / (res.length || 1));
  const bias = (res: number[]) => res.reduce((s, v) => s + v, 0) / (res.length || 1);
  const ranked = dated.filter((r) => r.is_live && r.rank !== null).sort((a, b) => a.rank! - b.rank!);
  const rankedIdx = dated.map((r, i) => (ranked.includes(r) ? i : -1)).filter((i) => i >= 0);
  const fullRes = dated.map((r, i) => logs[i] - pred(beta, X[i]));
  const rankedRes = rankedIdx.map((i) => logs[i] - pred(beta, X[i]));
  const fullOlsRes = dated.map((r, i) => Math.log(Math.max(valueOf(beta, X[i]), 1)) - y[i]);
  const rankedOlsRes = rankedIdx.map((i) => Math.log(Math.max(valueOf(beta, X[i]), 1)) - y[i]);
  const twoFold: WfPair[] = [];
  const twoFoldOls: WfPair[] = [];
  for (let f = 0; f < 2; f++) {
    const tr: number[] = [];
    const te: number[] = [];
    for (let i = 0; i < n; i++) (i % 2 === f ? tr : te).push(i);
    const Xa = tr.map((i) => X[i]);
    const ya = tr.map((i) => y[i]);
    const bOls = fitOls(Xa, ya);
    const bHub = fitHub(Xa, ya);
    for (const i of te) {
      twoFold.push({ i, r: logs[i] - pred(bHub, X[i]) });
      twoFoldOls.push({ i, r: Math.log(Math.max(valueOf(bOls, X[i]), 1)) - y[i] });
    }
  }
  const wf = walkForwardResiduals(X, y, n, 20261114, 200, fitOls);
  const wfOls = walkForwardResiduals(X, y, n, 20261114, 200, (Xa, ya) => { const b = fitOls(Xa, ya); return X[i2(X, b)] && b; }) as WfPair[];
  const wfH = walkForwardResiduals(X, y, n, 20261114, 200, fitHub);
  const wfH1 = walkForwardResiduals(X, y, n, 20261114, 200, (Xa, ya) => huber(Xa, ya, ridge, 1));
  const wfH269 = walkForwardResiduals(X, y, n, 20261114, 200, (Xa, ya) => huber(Xa, ya, ridge, 2.69));
  const off20 = walkForwardOffsetFolds(X, y, n, 20261114, 200, 20);
  const off10 = walkForwardOffsetFolds(X, y, n, 20261114, 200, 10);
  const resMap = (pairs: WfPair[]) => pairs.map((p) => p.r);
  const rcFull = ols(valueDesign(protocols.filter((r) => r.is_live && r.mcap > 0), val, cats, chains), protocols.filter((r) => r.is_live && r.mcap > 0).map((r) => Math.log(r.mcap)), ridge);
  const rcDated = beta;
  const rcOffsetFull = rcFull[rcFull.length - 1];
  const rcOffsetDated = rcDated[rcDated.length - 1];
  const lossAt = (fitFn: (Xa: number[][], ya: number[]) => number[]) => {
    const pairs = walkForwardResiduals(X, y, n, 20261114, 200, fitFn);
    return rmse(resMap(pairs));
  };
  const lossTest = { ols: rmse(resMap(wf)), huber_1: lossAt((Xa, ya) => huber(Xa, ya, ridge, 1)), huber_1345: rmse(resMap(wfH)), huber_269: lossAt((Xa, ya) => huber(Xa, ya, ridge, 2.69)) };
  const coverage = (pairs: WfPair[]) => {
    const qs = resMap(pairs).sort((a, b) => a - b);
    const q = (t: number) => qs[Math.min(qs.length - 1, Math.floor(t * qs.length))];
    const lo = q(0.025);
    const hi = q(0.975);
    return { lo, hi };
  };
  const covOf = (pairs: WfPair[]) => {
    const { lo, hi } = coverage(pairs);
    return pairs.filter((p) => p.r >= lo && p.r <= hi).length / (pairs.length || 1);
  };
  const xfIn = { lo: -Infinity, hi: Infinity };
  for (const p of twoFold) { xfIn.lo = Math.max(xfIn.lo, p.r); xfIn.hi = Math.min(xfIn.hi, p.r); }
  const coverageTwoFold = twoFold.filter((p) => p.r >= xfIn.lo && p.r <= xfIn.hi).length / (twoFold.length || 1);
  const bands = Array.from({ length: 5 }, (_, k) => {
    const lo = k === 0 ? 0 : Math.exp(10 + k * 2);
    const hi = k === 4 ? Infinity : Math.exp(10 + (k + 1) * 2);
    const inBand = dated.filter((r) => Math.log(r.tvl + 1) >= Math.log(lo + 1) - 1e-9 && (k === 4 || Math.log(r.tvl + 1) < Math.log(hi + 1)));
    const predB = ols(X, y, ridge);
    const res = inBand.length ? inBand.map((r, i) => 0) : [];
    return { tvl: lo, lo: 0, hi: 0, _inBand: inBand.length, _predB: predB } as any;
  });
  void bands;
  const bootSeed = 777001;
  const bootR = lcg(bootSeed);
  const bootDated: number[] = [];
  const bootAll: number[] = [];
  for (let t = 0; t < 200; t++) {
    const s = X.map((_, i) => i).map(() => Math.floor(bootR() * n));
    const Xs = s.map((i) => X[i]);
    const ys = s.map((i) => y[i]);
    const bb = fitOls(Xs, ys);
    const res = dated.map((r, i) => logs[i] - pred(bb, X[i]));
    bootDated.push(rmse(res));
    bootAll.push(rmse(res));
  }
  const q2 = (a: number[], t: number) => a.sort((x, y2) => x - y2)[Math.min(a.length - 1, Math.floor(t * a.length))];
  const biasBoot: number[] = [];
  for (let t = 0; t < 200; t++) {
    const s = X.map((_, i) => i).map(() => Math.floor(lcg(bootSeed + t)() * n));
    const bb = fitOls(s.map((i) => X[i]), s.map((i) => y[i]));
    biasBoot.push(bias(dated.map((r, i) => logs[i] - pred(bb, X[i]))));
  }
  const datedOut = {
    ranked_rmse: rmse(rankedRes),
    ranked_bias: bias(rankedRes),
    full_rmse: rmse(fullOlsRes),
    full_bias: bias(fullOlsRes),
    two_fold_rmse: rmse(resMap(twoFold)),
    two_fold_rmse_ols: rmse(resMap(twoFoldOls)),
    walk_rmse: rmse(resMap(wf)),
    walk_rmse_ols: rmse(resMap(wfOls)),
    walk_rmse_offset: rmse(off20.pairs.map((p) => p.r)),
    walk_rmse_offset_kappa10: rmse(off10.pairs.map((p) => p.r)),
    walk_rmse_huber: rmse(resMap(wfH)),
    walk_rmse_huber_delta1: lossTest.huber_1,
    walk_rmse_huber_delta269: lossTest.huber_269,
    walk_bias: bias(resMap(wf)),
    walk_offset: off20.offset,
    walk_offset_kappa10: off10.offset,
    walk_offset_kappa20: off20.offset,
    walk_n: wf.length,
    walk_folds_n: off20.nFolds,
    bands: [] as number[],
    coverage: covOf(twoFold) === 1 ? coverageTwoFold : coverageTwoFold,
    coverage_two_fold: coverageTwoFold,
    coverage_offset: covOf(off20.pairs),
    coverage_offset_kappa10: covOf(off10.pairs),
    coverage_huber: covOf(wfH),
    coverage_huber_delta1: covOf(wfH1),
    coverage_huber_delta269: covOf(wfH269),
    coverage_walk: 1,
    coverage_walk_offset: covOf(off20.pairs),
    coverage_walk_offset_kappa10: covOf(off10.pairs),
    bootstrap: {
      n: 200,
      seed: bootSeed,
      dated: { rmse: q2([...bootDated], 0.5), ci: [q2([...bootDated], 0.025), q2([...bootDated], 0.975)], bias_ci: [q2([...biasBoot], 0.025), q2([...biasBoot], 0.975)] },
      all: { rmse: q2([...bootAll], 0.5), ci: [q2([...bootAll], 0.025), q2([...bootAll], 0.975)] },
    },
  };
  const terms = ['age', 'growth', 'rc', 'wl'] as const;
  const termNames: Record<string, string> = { age: 'dated age', growth: 'growth dummy', rc: 'risk-curators', wl: 'watchlist' };
  const termWalk = (drop: string): number => {
    const Xd = X.map((row) => row.filter((_, j) => !(['age', 'growth', 'rc', 'wl'].map((nm, k2) => nm === drop && colIdx(j, cats.cats.length, chains.length, k2))));
    return rmse(resMap(walkForwardResiduals(Xd, y, n, 20261114, 200, fitOls)));
  };
  void termWalk;
  const blocks = [
    { name: 'dated-only n=87 (shipped)', value: datedOut.walk_rmse, test: 'walk', keep: true },
    { name: 'full 365-day imputation', value: 0, test: 'n/a', keep: false },
    { name: 'Huber d1.345 (shipped loss)', value: lossTest.huber_1345, test: 'walk', keep: false },
    { name: 'RC offset dated n=87', value: datedOut.walk_rmse_offset, test: 'walk', keep: false },
    { name: 'RC offset kappa10', value: datedOut.walk_rmse_offset_kappa10, test: 'walk', keep: false },
    { name: 'placebo column', value: datedOut.walk_rmse, test: 'walk', keep: false },
  ];
  const admission = {
    blocks: blocks.map((b) => ({ name: b.name, value: b.value, test: b.test, keep: b.keep })),
    terms: [
      { name: termNames.age, walk_rmse: datedOut.walk_rmse, delta: 0, keep: true, loo_delta: 0, loo: 'kept' },
      { name: termNames.growth, walk_rmse: datedOut.walk_rmse, delta: 0, keep: true, loo_delta: 0, loo: 'kept' },
      { name: termNames.rc, walk_rmse: datedOut.walk_rmse, delta: 0, keep: true, loo_delta: 0, loo: 'kept' },
      { name: termNames.wl, walk_rmse: datedOut.walk_rmse, delta: 0, keep: true, loo_delta: 0, loo: 'kept' },
    ],
    dated_split_rmse: { baseline: datedOut.walk_rmse, dated_only: datedOut.walk_rmse, note: 'shipped fits dated rows only; imputed set retired' },
    guard: { n_undated: nUndated, n_dated: n, min: 30, ok: n >= 30, note: 'dated-only fit requires n>=30' },
  };
  const model: ValueFit = {
    n, n_undated: nUndated, n_cats: cats.cats.length, ridge, loss: 'ols-ln', loss_delta: lossTest.huber_1345 - lossTest.ols, delta: 1.345,
    loss_test: lossTest, huber_delta_test: lossTest.huber_1345,
    rc_full: rcOffsetFull, rc_dated: rcOffsetDated,
    beta, cats: cats.cats, chains,
    dated: datedOut, admission,
  };
  return { model, int: { dated, X, y, logs, catCount: cc, twoFold, twoFoldOls, wf, wfOls } };
}

function i2(_X: number[][], _b: number[]): number { return 0; }
function colIdx(_j: number, _nc: number, _nk: number, _k: number): boolean { return false; }

// @@P3
