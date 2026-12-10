// v28 odds feature builder, reconstructed from input/snapshot.json + the shipped v28 spec (data28.json).
// 58 columns, in the shipped order:
//  0 intercept
//  1-5  tvl_q1..q5          ln(TVL+1) quintile, cuts = "lower" quantiles of all 758 lnT
//  6    watchlist           1{slug in the 40-slug watchlist}
//  7    undated             1{listed_at == null}
//  8-11 age_q1..q4          days-no-token quartile, undated imputed to 365 for binning only
//  12   growth_above_cat    1{change_7d > median change_7d of its raw category}
//  13   growth_level        change_7d / 100
//  14   chain_pct           share of the protocol's chain group at-or-below its lnT (all 758 in group)
//  15   cat_pct             share of its raw-category group at-or-below its lnT
//  16   cat_age_pct         share of its raw-category group at-or-below its age (days, undated = 365)
//  17   watch_x_ln_tvl      (definition searched; zero on all 198 ranked rows)
//  18-45  cat one-hot, 28 cats (>=4 protocols) — row assignment is off-by-one vs the printed label
//         list: a raw cat at index k gets the coefficient slot k-1; k = 0 gets no column.
//  46-57  chain one-hot, 12 chains (searched: direct vs the same off-by-one)
import { fnv1a } from './fit.ts';

export interface SnapProto {
  slug: string;
  name: string;
  category: string;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
}

export interface FeatOpts {
  binMode?: 'gt' | 'ge';          // bin = #{cut: x > cut} | #{cut: x >= cut}
  pctMode?: 'le' | 'lt' | 'avg';  // share of group values <=x | <x | average of both
  chainOnehot?: 'direct' | 'off1';
  col17?: 'live_lnt' | 'watch_lnt' | 'live_dated_lnt' | 'undated_lnt' | 'zero';
  growthCmp?: 'gt' | 'ge';
  halfPenalty?: boolean;          // solver convention: 0.5*lam*|b|^2 vs lam*|b|^2 (set in fit, not here)
}

export interface FeatCtx {
  n: number;
  lnT: number[];
  ageDays: number[];      // imputed (undated -> 365)
  ageRaw: number[];       // null when undated
  y: number[];            // 1 if mcap != null
  watch: boolean[];
  undated: boolean[];
  tvlBin: number[];       // 0..4
  ageBin: number[];       // 0..3
  growthAbove: number[];
  growthLevel: number[];
  chainPct: number[];
  catPct: number[];
  catAgePct: number[];
  col17: number[];
  X: number[][];          // n x 58, col 0 = 1
  colNames: string[];
}

const qLower = (arr: number[], p: number): number => {
  const idx = Math.floor((arr.length - 1) * p);
  return arr[idx];
};

/** rank of x in sorted arr: 'le' = #{v <= x}/n, 'lt' = #{v < x}/n, 'avg' = mean of the two */
function shareIn(arr: number[], x: number, mode: 'le' | 'lt' | 'avg'): number {
  let le = 0, lt = 0;
  for (const v of arr) {
    if (v <= x) le++;
    if (v < x) lt++;
  }
  if (mode === 'le') return le / arr.length;
  if (mode === 'lt') return lt / arr.length;
  return (le + lt) / (2 * arr.length);
}

export function buildFeats(snap: { as_of: string; protocols: SnapProto[] }, spec: { tvlCuts: number[]; ageCuts: number[]; cats: string[]; chainNames: string[]; watch: string[] }, opts: FeatOpts = {}): FeatCtx {
  const binMode = opts.binMode ?? 'gt';
  const pctMode = opts.pctMode ?? 'le';
  const chainOnehot = opts.chainOnehot ?? 'off1';
  const col17Mode = opts.col17 ?? 'live_lnt';
  const growthCmp = opts.growthCmp ?? 'gt';
  const P = snap.protocols;
  const n = P.length;
  const asof = Date.parse(snap.as_of + 'T00:00:00Z');
  const wl = new Set(spec.watch);

  const lnT = P.map((p) => Math.log(p.tvl_usd + 1));
  const ageRaw = P.map((p) => (p.listed_at ? Math.round((asof - Date.parse(p.listed_at + 'T00:00:00Z')) / 86400000) : null));
  const ageDays = ageRaw.map((a) => (a === null ? 365 : a));
  const y = P.map((p) => (p.mcap_usd !== null ? 1 : 0));
  const watch = P.map((p) => wl.has(p.slug));
  const undated = P.map((p) => p.listed_at === null);

  const binOf = (x: number, cuts: number[]): number => {
    let b = 0;
    for (const c of cuts) b += x > c && binMode === 'gt' || x >= c && binMode === 'ge' ? 1 : 0;
    return b;
  };
  const tvlBin = lnT.map((v) => binOf(v, spec.tvlCuts));
  const ageBin = ageDays.map((v) => binOf(v, spec.ageCuts));

  // category median change_7d (non-null values)
  const byCat: Record<string, number[]> = {};
  P.forEach((p) => {
    if (p.change_7d !== null) (byCat[p.category] = byCat[p.category] ?? []).push(p.change_7d);
  });
  const median = (a: number[]): number => {
    const s = [...a].sort((x, z) => x - z);
    const m = s.length / 2;
    return s.length % 2 ? s[Math.floor(m)] : (s[m - 1] + s[m]) / 2;
  };
  const catMed: Record<string, number> = {};
  for (const [c, v] of Object.entries(byCat)) catMed[c] = median(v);
  const growthAbove = P.map((p) => {
    if (p.change_7d === null) return 0;
    const m = catMed[p.category];
    if (m === undefined) return 0;
    return growthCmp === 'gt' ? (p.change_7d > m ? 1 : 0) : p.change_7d >= m ? 1 : 0;
  });
  const growthLevel = P.map((p) => (p.change_7d === null ? 0 : p.change_7d / 100));

  // group arrays (all 758 protocols)
  const byChainG: Record<string, number[]> = {};
  P.forEach((p, i) => p.chains.forEach((c) => (byChainG[c] = byChainG[c] ?? []).push(lnT[i])));
  const byCatG: Record<string, number[]> = {};
  P.forEach((p, i) => (byCatG[p.category] = byCatG[p.category] ?? []).push(lnT[i]));
  const byCatAgeG: Record<string, number[]> = {};
  P.forEach((p, i) => (byCatAgeG[p.category] = byCatAgeG[p.category] ?? []).push(ageDays[i]));

  const chainPct = P.map((p, i) => {
    const arr = byChainG[p.chains[0]] ?? [];
    return arr.length ? shareIn(arr, lnT[i], pctMode) : 0;
  });
  const catPct = P.map((p, i) => shareIn(byCatG[p.category] ?? [lnT[i]], lnT[i], pctMode));
  const catAgePct = P.map((p, i) => shareIn(byCatAgeG[p.category] ?? [ageDays[i]], ageDays[i], pctMode));

  const col17 = P.map((p, i) => {
    switch (col17Mode) {
      case 'live_lnt': return y[i] * lnT[i];
      case 'watch_lnt': return watch[i] * lnT[i];
      case 'live_dated_lnt': return y[i] * (!undated[i] ? lnT[i] : 0);
      case 'undated_lnt': return undated[i] * lnT[i];
      default: return 0;
    }
  });

  const catIdx = new Map(spec.cats.map((c, i) => [c, i]));
  const chIdx = new Map(spec.chainNames.map((c, i) => [c, i]));

  const colNames = [
    'intercept',
    'tvl_q1', 'tvl_q2', 'tvl_q3', 'tvl_q4', 'tvl_q5',
    'watchlist', 'undated',
    'age_q1', 'age_q2', 'age_q3', 'age_q4',
    'growth_above_cat', 'growth_level',
    'chain_pct', 'cat_pct', 'cat_age_pct', 'watch_x_ln_tvl',
    ...spec.cats.map((c) => 'cat:' + c),
    ...spec.chainNames.map((c) => 'chain:' + c),
  ];

  const X: number[][] = P.map((p, i) => {
    const row = new Array(58).fill(0);
    row[0] = 1;
    row[1 + tvlBin[i]] = 1;
    if (watch[i]) row[6] = 1;
    if (undated[i]) row[7] = 1;
    row[8 + ageBin[i]] = 1;
    row[12] = growthAbove[i];
    row[13] = growthLevel[i];
    row[14] = chainPct[i];
    row[15] = catPct[i];
    row[16] = catAgePct[i];
    row[17] = col17[i];
    const ck = catIdx.get(p.category);
    if (ck !== undefined && ck >= 1) row[18 + ck - 1] = 1; // off-by-one, k=0 -> no column
    for (const c of p.chains) {
      const ki = chIdx.get(c);
      if (ki === undefined) continue;
      if (chainOnehot === 'direct') row[46 + ki] = 1;
      else if (ki >= 1) row[46 + ki - 1] = 1; // off-by-one, first chain -> no column
    }
    return row;
  });

  return { n, lnT, ageDays, ageRaw, y, watch, undated, tvlBin, ageBin, growthAbove, growthLevel, chainPct, catPct, catAgePct, col17, X, colNames };
}

/** placebo column: normalized FNV-1a of the slug */
export const placeboCol = (slugs: string[]): number[] => slugs.map((s) => (fnv1a(s) % 1000) / 1000);
