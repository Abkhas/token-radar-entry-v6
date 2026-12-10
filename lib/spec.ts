// Token Radar v29 — snapshot reader and design matrices.
// Re-authored in this session. Every convention below is stated in the code so the
// dashboard can print the same rule it computes with.

export interface Proto {
  slug: string;
  name: string;
  category: string;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snap {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: Proto[];
  watchlist: string[];
}

export const AGE_UNKNOWN = 365; // days imputed for a protocol with no listing date
export const MIN_CAT_N = 4; // a category gets its own column at 4+ protocols

export function ageDays(p: Proto, asOfMs: number): number | null {
  return p.listed_at ? Math.round((asOfMs - Date.parse(p.listed_at + 'T00:00:00Z')) / 86400000) : null;
}

/**
 * Categories where a token launch is not the story: an exchange lists other people's
 * tokens, a bridge and a liquid-staking venue are infrastructure for a token that
 * already exists (ETH, BTC, the L2's own asset). Their absence from the tracker is
 * not a missed signal, so they are set aside rather than ranked.
 */
export const INFRA = new Set([
  'CEX',
  'Bridge',
  'Canonical Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
]);

/** A v2/v3 deployment is the same case as the protocol, not a second launch bet. */
export const isVersionDeploy = (slug: string): boolean => /-v\d+$/.test(slug);

/** A staking wrapper is a venue for someone else's asset, not a candidate. */
export const isStakingWrapper = (slug: string): boolean => /(^|-)staking(-|$)/.test(slug);

/** Buckets of the 758: live token (symbol), board (pre-token), set aside (untrackable). */
export function buckets(s: Snap, watch: Set<string>) {
  const live = s.protocols.filter((p) => p.symbol !== null);
  const early = s.protocols.filter((p) => p.symbol === null);
  const keep = (p: Proto) =>
    watch.has(p.slug) || (!INFRA.has(p.category) && !isVersionDeploy(p.slug) && !isStakingWrapper(p.slug));
  const board = early.filter(keep);
  const aside = early.filter((p) => !keep(p));
  return { live, board, aside };
}

/** The priced comparison set for the size curve: a market cap, no exchange token. */
export const isPriced = (p: Proto): boolean => p.mcap_usd !== null && p.mcap_usd > 0 && p.category !== 'CEX';

export interface ValueOpts {
  kappa: number;      // category-offset shrinkage n/(n+kappa)
  minCat: number;     // categories smaller than this get no offset
  loss: 'ols-ln' | 'ols-log10' | 'huber-ln' | 'huber-log10';
  delta: number;      // Huber delta in MAD units
  ridge: number;      // ridge on the ln TVL slope
  rcOffset: boolean;  // give Risk Curators its own offset even under minCat
}

export const VALUE_BASE: ValueOpts = { kappa: 10, minCat: 4, loss: 'huber-ln', delta: 1.0, ridge: 1e-8, rcOffset: false };

export interface ValueFit {
  n: number;
  a: number;          // intercept
  b: number;          // ln TVL slope
  cats: { cat: string; n: number; mean: number; offset: number }[];
  offsets: Map<string, number>;
  yhat: (tvl: number, cat: string) => number; // ln market cap
  valueUsd: (tvl: number, cat: string) => number;
}

const median = (a: number[]): number => {
  const s = [...a].sort((x, z) => x - z);
  if (!s.length) return 0;
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/**
 * Size curve: ln(mcap) = a + b*ln(TVL) + offset(category).
 * Category offsets are the shrunken mean residual of the ln TVL fit, coefficient fixed at 1,
 * which is the v28 convention kept after the admission tests.
 */
export function fitValue(rows: Proto[], opt: ValueOpts): ValueFit {
  const lg = opt.loss.endsWith('log10') ? Math.log10 : Math.log;
  const tvl = (p: Proto) => lg(Math.max(p.tvl_usd, 1));
  const y = rows.map((p) => lg(Math.max(p.mcap_usd as number, 1)));
  const X = rows.map((p) => [1, tvl(p)]);

  const fitLin = (Xs: number[][], ys: number[]): number[] => {
    if (opt.loss.startsWith('huber')) {
      // local import-free Huber via lib/stat
      return huberLocal(Xs, ys, opt.ridge, opt.delta);
    }
    return olsLocal(Xs, ys, opt.ridge);
  };
  const base = fitLin(X, y);
  const res = rows.map((p, i) => y[i] - (base[0] + base[1] * tvl(p)));

  const byCat = new Map<string, number[]>();
  rows.forEach((p, i) => {
    const arr = byCat.get(p.category) ?? [];
    arr.push(res[i]);
    byCat.set(p.category, arr);
  });
  const cats: ValueFit['cats'] = [];
  for (const [cat, arr] of byCat) {
    const n = arr.length;
    const use = n >= opt.minCat || (opt.rcOffset && cat === 'Risk Curators' && n >= 1);
    const m = arr.reduce((s, v) => s + v, 0) / n;
    cats.push({ cat, n, mean: m, offset: use ? (m * n) / (n + opt.kappa) : 0 });
  }
  cats.sort((a, b) => b.n - a.n || a.cat.localeCompare(b.cat));
  const offsets = new Map(cats.map((c) => [c.cat, c.offset]));

  // refit the slope on the offset-corrected target
  const yo = rows.map((p, i) => y[i] - (offsets.get(p.category) ?? 0));
  const tuned = fitLin(X, yo);
  const fit: ValueFit = {
    n: rows.length,
    a: tuned[0],
    b: tuned[1],
    cats,
    offsets,
    yhat: (t, c) => tuned[0] + tuned[1] * lg(Math.max(t, 1)) + (offsets.get(c) ?? 0),
    valueUsd: (t, c) => Math.exp(tuned[0] + tuned[1] * Math.log(Math.max(t, 1)) + (offsets.get(c) ?? 0)) - 1,
  };
  return fit;
}

function olsLocal(X: number[][], y: number[], ridge: number): number[] {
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
  return solveLocal(A, b);
}

function huberLocal(X: number[][], y: number[], ridge: number, delta: number): number[] {
  let beta = olsLocal(X, y, ridge);
  for (let it = 0; it < 40; it++) {
    const res = X.map((xi, i) => y[i] - xi.reduce((s, v, j) => s + v * beta[j], 0));
    const c = median(res);
    const scale = Math.max(1.4826 * median(res.map((v) => Math.abs(v - c))), 1e-6);
    const cut = delta * scale;
    const w = res.map((v) => (Math.abs(v) <= cut ? 1 : cut / Math.abs(v)));
    const Xw = X.map((xi, i) => xi.map((v) => v * Math.sqrt(w[i])));
    const yw = y.map((v, i) => v * Math.sqrt(w[i]));
    beta = olsLocal(Xw, yw, ridge);
  }
  return beta;
}

function solveLocal(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (p !== c) { const t = M[c]; M[c] = M[p]; M[p] = t; }
    if (Math.abs(M[c][c]) < 1e-14) M[c][c] += 1e-10;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c] / M[c][c];
      if (f === 0) continue;
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((row, i) => row[n] / row[i]);
}

export interface OddsOpts {
  chainBlock: boolean;   // chain-membership one-hot
  growth: 'sign' | 'cont' | 'bins';
  watchSlope: boolean;   // watchlist x ln TVL
  offListSlope: boolean; // off-list x ln TVL (the candidate-1 term)
  datedOnly: boolean;    // fit on dated rows only
  arithTrail: boolean;   // category-relative size share, already in the baseline
}

export const ODDS_BASE: OddsOpts = { chainBlock: true, growth: 'sign', watchSlope: true, offListSlope: false, datedOnly: false, arithTrail: true };

export interface OddsDesign {
  rows: Proto[];
  X: number[][];
  y: number[];
  names: string[];
  dated: boolean[];
}

export function buildOdds(s: Snap, o: OddsOpts): OddsDesign {
  const P = s.protocols;
  const asOf = Date.parse(s.as_of + 'T00:00:00Z');
  const watch = new Set(s.watchlist);
  const lnT = P.map((p) => Math.log(p.tvl_usd + 1));
  const age = P.map((p) => ageDays(p, asOf));
  const ageImp = age.map((a) => (a === null ? AGE_UNKNOWN : a));
  const y = P.map((p) => (p.symbol !== null ? 1 : 0));

  const sorted = [...lnT].sort((a, b) => a - b);
  const cut = (t: number) => sorted[Math.floor((sorted.length - 1) * t)];
  const tvlCuts = [cut(0.2), cut(0.4), cut(0.6), cut(0.8)];
  const ageSorted = [...ageImp].sort((a, b) => a - b);
  const acut = (t: number) => ageSorted[Math.floor((ageSorted.length - 1) * t)];
  const ageCuts = [acut(0.25), acut(0.5), acut(0.75)];

  const binOf = (v: number, cuts: number[]) => cuts.reduce((b, c) => b + (v > c ? 1 : 0), 0);

  const share = (arr: number[], x: number) => {
    let le = 0;
    for (const v of arr) if (v <= x) le++;
    return arr.length ? le / arr.length : 0;
  };
  const byChain = new Map<string, number[]>();
  const byCat = new Map<string, number[]>();
  const byCatAge = new Map<string, number[]>();
  const byCatChg = new Map<string, number[]>();
  P.forEach((p, i) => {
    for (const c of p.chains) {
      const a = byChain.get(c) ?? [];
      a.push(lnT[i]);
      byChain.set(c, a);
    }
    (byCat.get(p.category) ?? byCat.set(p.category, []).get(p.category)!).push(lnT[i]);
    (byCatAge.get(p.category) ?? byCatAge.set(p.category, []).get(p.category)!).push(ageImp[i]);
    if (p.change_7d !== null) (byCatChg.get(p.category) ?? byCatChg.set(p.category, []).get(p.category)!).push(p.change_7d);
  });

  const catCount = new Map<string, number>();
  for (const p of P) catCount.set(p.category, (catCount.get(p.category) ?? 0) + 1);
  const cats = [...catCount.entries()].filter(([, n]) => n >= MIN_CAT_N).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([c]) => c);
  const chCount = new Map<string, number>();
  for (const p of P) for (const c of new Set(p.chains)) chCount.set(c, (chCount.get(c) ?? 0) + 1);
  const chains = [...chCount.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 12).map(([c]) => c);

  const names: string[] = ['intercept', 'tvl_q1', 'tvl_q2', 'tvl_q3', 'tvl_q4', 'tvl_q5', 'watchlist', 'undated', 'age_q1', 'age_q2', 'age_q3', 'age_q4'];
  if (o.growth === 'sign') names.push('growth_above_cat', 'growth_level');
  else if (o.growth === 'cont') names.push('growth_cont');
  else names.push('growth_q1', 'growth_q2', 'growth_q3', 'growth_q4', 'growth_q5');
  names.push('chain_pct', 'cat_pct', 'cat_age_pct');
  if (o.watchSlope) names.push('watch_x_ln_tvl');
  if (o.offListSlope) names.push('offlist_x_ln_tvl');
  for (let i = 1; i < cats.length; i++) names.push('cat:' + cats[i]);
  if (o.chainBlock) for (let i = 1; i < chains.length; i++) names.push('chain:' + chains[i]);

  const chgNon = P.filter((p) => p.change_7d !== null).map((p) => p.change_7d as number);
  const chgSorted = [...chgNon].sort((a, b) => a - b);
  const gcut = (t: number) => chgSorted[Math.floor((chgSorted.length - 1) * t)];
  const growthCuts = [gcut(0.2), gcut(0.4), gcut(0.6), gcut(0.8)];

  const X: number[][] = P.map((p, i) => {
    const row: number[] = [1];
    const tb = binOf(lnT[i], tvlCuts);
    for (let b = 0; b < 5; b++) row.push(b === tb ? 1 : 0);
    row.push(watch.has(p.slug) ? 1 : 0);
    row.push(p.listed_at === null ? 1 : 0);
    const ab = binOf(ageImp[i], ageCuts);
    for (let b = 0; b < 4; b++) row.push(b === ab ? 1 : 0);
    if (o.growth === 'sign') {
      const med = median(byCatChg.get(p.category) ?? []);
      row.push(p.change_7d !== null && p.change_7d > med ? 1 : 0);
      row.push(p.change_7d === null ? 0 : p.change_7d / 100);
    } else if (o.growth === 'cont') {
      const g = p.change_7d === null ? 0 : Math.max(-50, Math.min(50, p.change_7d)) / 100;
      row.push(g);
    } else {
      const gb = p.change_7d === null ? 2 : binOf(p.change_7d, growthCuts);
      for (let b = 0; b < 5; b++) row.push(b === gb ? 1 : 0);
    }
    row.push(share(byChain.get(p.chains[0]) ?? [lnT[i]], lnT[i]));
    row.push(share(byCat.get(p.category) ?? [lnT[i]], lnT[i]));
    row.push(share(byCatAge.get(p.category) ?? [ageImp[i]], ageImp[i]));
    if (o.watchSlope) row.push(watch.has(p.slug) ? lnT[i] : 0);
    if (o.offListSlope) row.push(watch.has(p.slug) ? 0 : lnT[i]);
    const ci = cats.indexOf(p.category);
    for (let c = 1; c < cats.length; c++) row.push(ci === c ? 1 : 0);
    if (o.chainBlock) {
      for (let c = 1; c < chains.length; c++) row.push(p.chains.includes(chains[c]) ? 1 : 0);
    }
    return row;
  });

  return { rows: P, X, y, names, dated: P.map((p) => p.listed_at !== null) };
}
