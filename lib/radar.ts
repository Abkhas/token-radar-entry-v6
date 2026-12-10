// radar-13 board: one pass over the fixed snapshot that produces every number the dashboard prints.
// Nothing here reads the clock or the network; the same snapshot gives the same bytes.
import { logistic, score as pOf, brier, auc, fnv1a, lcg, quantile, medianAbs } from './stat.ts';
import { ageDays, buckets, buildOdds, fitValue, isPriced, ODDS_BASE, VALUE_BASE, AGE_UNKNOWN, type Snap, type Proto } from './spec.ts';

export const PLAN_USD = 10000;
export const SHARE = 0.075;
export const WEEKS = 12;
export const RATE = 0.04;
export const HANDS_HOURS = 2.75;
export const PLAN_TX = 17; // 1 wallet, 1 funding, 1 approval, 1 deposit, 12 weekly actions, 1 exit
export const FLOOR = 50000000;

export const GAS: Record<string, number> = {
  Solana: 0.01, Base: 0.02, Arbitrum: 0.05, Optimism: 0.05, Polygon: 0.03, Binance: 0.12,
  Avalanche: 0.04, Tron: 0.35, Monad: 0.02, 'Hyperliquid L1': 0.02, Bitcoin: 2.4, Ethereum: 1.85,
};
export const DEFAULT_GAS = 0.6;

export interface Term { name: string; v: number; note: string }
export interface Peer { slug: string; name: string; cat: string; tvl: number; cap: number; miss: number; same: boolean }
export interface Row {
  slug: string; name: string; cat: string; chains: string[]; tvl: number; ch7: number | null;
  listed: string | null; age: number | null; value: number; odds: number; implied: number;
  rank: number; rankLo: number; rankHi: number; terms: Term[]; logit: number; cal: [number, number];
  peers: Peer[]; looCap: number | null; looMiss: number | null; sens: { growth: [number, number]; tvl: [number, number]; age: [number, number] };
}

export interface Radar {
  as_of: string; n: number; ranked: Row[]; live: any[]; aside: any[];
  ledger: { ranked: number; live: number; aside: number; rankedTvl: number; rankedImplied: number; medOdds: number; medAge: number | null; undated: number };
  priced: { slug: string; cat: string; tvl: number; mcap: number }[];
  tkeys: string[];
  model: { value: { n: number; a: number; b: number; band: [number, number]; rmseIn: number; missIn: number; rmseA: number; missA: number; rmseB: number; missB: number }; odds: { k: number; brier: number; auc: number; nWf: number; brierWf: number; aucWf: number; platt: [number, number]; base: number; bands: { lo: number; hi: number; n: number; p: number; obs: number }[] }; admission: any[] };
  gas: Record<string, number>; plan: { plan: number; share: number; weeks: number; rate: number; tx: number; hours: number; floor: number };
}

const median = (a: number[]) => (a.length ? quantile(a, 0.5) : 0);

export function buildRadar(s: Snap, admission: any[]): Radar {
  const asOf = Date.parse(s.as_of + 'T00:00:00Z');
  const priced = s.protocols.filter(isPriced);
  const pricedDated = priced.filter((p) => p.listed_at !== null);

  // ---- value: size curve + shrunken category offsets, fitted on the 87 dated priced rows
  const vf = fitValue(pricedDated, VALUE_BASE);
  const vRes = pricedDated.map((p) => Math.log(p.mcap_usd as number) - vf.yhat(p.tvl_usd, p.category));
  const vRmse = Math.sqrt(vRes.reduce((q, r) => q + r * r, 0) / vRes.length);
  const vMiss = Math.exp(median(vRes.map(Math.abs)));
  const lnRes = (fit: ReturnType<typeof fitValue>, rows: Proto[]) =>
    rows.map((p) => Math.log(p.mcap_usd as number) - fit.yhat(p.tvl_usd, p.category));
  const rms = (r: number[]) => Math.sqrt(r.reduce((q, v) => q + v * v, 0) / Math.max(r.length, 1));
  // two-fold even/odd on the dated priced rows
  const twoFold: number[] = [];
  for (let f = 0; f < 2; f++) {
    const tr = pricedDated.filter((_, i) => i % 2 !== f);
    const te = pricedDated.filter((_, i) => i % 2 === f);
    twoFold.push(...lnRes(fitValue(tr, VALUE_BASE), te));
  }
  // 200 random 70/30 refits, pooled
  const split = lcg(20261114);
  const wfRes: number[] = [];
  for (let t = 0; t < 200; t++) {
    const tr: Proto[] = [];
    const te: Proto[] = [];
    for (const p of pricedDated) (split() < 0.7 ? tr : te).push(p);
    if (tr.length < 12 || te.length < 3) continue;
    wfRes.push(...lnRes(fitValue(tr, VALUE_BASE), te));
  }

  // ---- odds: ridge logistic on the 758 ledger, then a Platt map fitted on inner-3 OOF logits.
  // The map is fitted inside each training set only; nothing that scores a row ever saw it.
  const d = buildOdds(s, ODDS_BASE);
  const outer = s.protocols.map((p) => fnv1a(p.slug) % 5);
  const inner = s.protocols.map((p) => fnv1a(p.slug + '#i') % 3);
  const L2 = 3;
  const ALL = [...Array(s.protocols.length).keys()];
  const dot = (b: number[], x: number[]) => x.reduce((acc, v, j) => acc + b[j] * v, 0);
  const sig = (z: number) => 1 / (1 + Math.exp(-z));
  const plattFit = (scores: Map<number, number>) => {
    let A = 1, C = 0;
    for (let it = 0; it < 60; it++) {
      let g1 = 0, g2 = 0, h11 = 1e-6, h12 = 0, h22 = 1e-6;
      for (const [i, z0] of scores) {
        const q = sig(z0 * A + C);
        const e = q - d.y[i];
        g1 += e * z0; g2 += e;
        h11 += q * (1 - q) * z0 * z0; h12 += q * (1 - q) * z0; h22 += q * (1 - q);
      }
      const det = h11 * h22 - h12 * h12;
      if (Math.abs(det) < 1e-14) break;
      const d1 = (h22 * g1 - h12 * g2) / det;
      const d2 = (h11 * g2 - h12 * g1) / det;
      A -= d1; C -= d2;
      if (Math.abs(d1) + Math.abs(d2) < 1e-12) break;
    }
    return { A, C };
  };
  // fit on ids only: ridge strength chosen on 3 inner folds of those ids, then Platt on their OOF logits
  const RIDGE_GRID = [0.1, 0.3, 1, 3, 10];
  const foldSet = (ids: number[], g: number) => ids.filter((i) => inner[i] === g);
  const pickRidge = (ids: number[]): number => {
    let bestL2 = 3, bestB = Infinity;
    for (const l2 of RIDGE_GRID) {
      const p = new Map<number, number>();
      for (let g = 0; g < 3; g++) {
        const a = ids.filter((i) => inner[i] !== g);
        const t = foldSet(ids, g);
        if (!a.length || !t.length) continue;
        const bb = logistic(a.map((i) => d.X[i]), a.map((i) => d.y[i]), l2);
        for (const i of t) p.set(i, dot(bb, d.X[i]));
      }
      const ks = [...p.keys()];
      const s = brier(ks.map((i) => sig(p.get(i)!)), ks.map((i) => d.y[i]));
      if (s < bestB) { bestB = s; bestL2 = l2; }
    }
    return bestL2;
  };
  const rc = (ids: number[]) => {
    const l2 = pickRidge(ids);
    const b = logistic(ids.map((i) => d.X[i]), ids.map((i) => d.y[i]), l2);
    const m = new Map<number, number>();
    for (let g = 0; g < 3; g++) {
      const tr = ids.filter((i) => inner[i] !== g);
      const te = foldSet(ids, g);
      if (te.length === 0 || tr.length < 30) continue;
      const bb = logistic(tr.map((i) => d.X[i]), tr.map((i) => d.y[i]), l2);
      for (const i of te) m.set(i, dot(bb, d.X[i]));
    }
    const { A, C } = plattFit(m);
    return { b, A, C, l2, at: (i: number) => sig(dot(b, d.X[i]) * A + C) };
  };

  // the model on the face, and the calibration its term trail sums through
  const dep = rc(ALL);
  const beta = dep.b;
  const A = dep.A, C = dep.C;
  const oddsOf = (z: number) => sig(z * A + C);

  // cross-fit: 5-fold, same pipeline, calibration refitted inside every training set
  const cf = new Map<number, number>();
  for (let f = 0; f < 5; f++) {
    const tr = ALL.filter((i) => outer[i] !== f);
    const te = ALL.filter((i) => outer[i] === f);
    const m = rc(tr);
    for (const i of te) cf.set(i, m.at(i));
  }
  const cfIds = [...cf.keys()].sort((a, b) => a - b);
  const cvBrier = brier(cfIds.map((i) => cf.get(i)!), cfIds.map((i) => d.y[i]));
  const cvAuc = auc(cfIds.map((i) => cf.get(i)!), cfIds.map((i) => d.y[i]));
  // stated vs measured: quintiles of the cross-fit odds against the launch rate actually seen
  const bands: { lo: number; hi: number; n: number; p: number; obs: number }[] = [];
  {
    const order = [...cfIds].sort((a, b) => cf.get(a)! - cf.get(b)!);
    for (let k = 0; k < 5; k++) {
      const seg = order.slice(Math.floor((k * order.length) / 5), Math.floor(((k + 1) * order.length) / 5));
      if (!seg.length) continue;
      bands.push({
        lo: cf.get(seg[0])!, hi: cf.get(seg[seg.length - 1])!, n: seg.length,
        p: seg.reduce((q, i) => q + cf.get(i)!, 0) / seg.length,
        obs: seg.reduce((q, i) => q + d.y[i], 0) / seg.length,
      });
    }
  }
  // walk-forward: 6 blocks by listing date
  const WALK: number[] = ((): number[] => {
    const idx = [...ALL];
    idx.sort((a, b) => {
      const la = s.protocols[a].listed_at ? Date.parse(s.protocols[a].listed_at!) : Infinity;
      const lb = s.protocols[b].listed_at ? Date.parse(s.protocols[b].listed_at!) : Infinity;
      if (la !== lb) return la - lb;
      return s.protocols[a].slug.localeCompare(s.protocols[b].slug);
    });
    const blk = new Array(s.protocols.length).fill(0);
    idx.forEach((r, k) => { blk[r] = Math.min(5, Math.floor((k * 6) / s.protocols.length)); });
    return blk;
  })();
  const wf = new Map<number, number>();
  for (let b = 2; b < 6; b++) {
    const tr = ALL.filter((i) => WALK[i] < b);
    const te = ALL.filter((i) => WALK[i] === b);
    const m = rc(tr);
    for (const i of te) wf.set(i, m.at(i));
  }
  const wfIds = [...wf.keys()].sort((a, b) => a - b);

  // ---- terms: group the 56 columns into the named lines the trail prints
  const names = d.names;
  const groupOf = (nm: string): string => {
    if (nm === 'intercept') return 'base';
    if (nm.startsWith('tvl_q')) return 'size';
    if (nm === 'watchlist') return 'prior';
    if (nm === 'undated') return 'undated';
    if (nm.startsWith('age_q')) return 'age';
    if (nm.startsWith('growth')) return 'change';
    if (nm === 'chain_pct') return 'chainRank';
    if (nm === 'cat_pct') return 'catRank';
    if (nm === 'cat_age_pct') return 'catAge';
    if (nm === 'watch_x_ln_tvl') return 'priorSlope';
    if (nm.startsWith('cat:')) return 'cat';
    if (nm.startsWith('chain:')) return 'chain';
    return 'other';
  };
  const TITLE: Record<string, string> = {
    base: 'base rate of a launch', size: 'size (TVL quintile)', prior: 'curated prior (watchlist)',
    undated: 'days-no-token unknown', age: 'age quartile', change: '7-day TVL change',
    chainRank: 'rank inside its main chain', catRank: 'size rank inside its category',
    catAge: 'age rank inside its category', priorSlope: 'curated prior × ln TVL',
    cat: 'category', chain: 'chain membership', other: 'other',
  };

  // ---- board rows
  const { board, live, aside } = buckets(s, new Set(s.watchlist));
  const rows: Row[] = board.map((p) => {
    const i = s.protocols.indexOf(p);
    const x = d.X[i];
    const g = new Map<string, number>();
    for (let j = 0; j < x.length; j++) {
      const k = groupOf(names[j]);
      g.set(k, (g.get(k) ?? 0) + beta[j] * x[j]);
    }
    const z = x.reduce((acc, v, j) => acc + beta[j] * v, 0);
    const terms: Term[] = [...g.entries()].map(([k, v]) => ({ name: TITLE[k] ?? k, v, note: k }));
    const value = vf.valueUsd(p.tvl_usd, p.category);
    const odds = oddsOf(z);
    const age = ageDays(p, asOf);
    return {
      slug: p.slug, name: p.name, cat: p.category, chains: p.chains, tvl: p.tvl_usd,
      ch7: p.change_7d, listed: p.listed_at, age, value, odds, implied: value * odds,
      rank: 0, rankLo: 0, rankHi: 0, terms, logit: z, cal: [A, C],
      peers: [], looCap: null, looMiss: null,
      sens: { growth: [0, 0], tvl: [0, 0], age: [0, 0] },
    };
  });
  rows.sort((a, b) => b.implied - a.implied);
  rows.forEach((r, k) => { r.rank = k + 1; });

  // ---- LOO on the priced rows: refit with the row held out, then miss = predicted / actual
  for (const p of priced) {
    const rest = pricedDated.filter((q) => q.slug !== p.slug);
    const f = fitValue(rest, VALUE_BASE);
    const pred = Math.exp(f.yhat(p.tvl_usd, p.category));
    const miss = Math.max(pred / (p.mcap_usd as number), (p.mcap_usd as number) / pred);
    (p as any)._loo = { cap: pred, miss };
  }

  // ---- peers: 4 same-category nearest by ln TVL first, then nearest others
  const byCat = new Map<string, Proto[]>();
  for (const p of priced) {
    const arr = byCat.get(p.category) ?? [];
    arr.push(p);
    byCat.set(p.category, arr);
  }
  for (const r of rows) {
    const lnT = Math.log(r.tvl);
    const same = (byCat.get(r.cat) ?? []).filter((p) => p.slug !== r.slug)
      .sort((a, b) => Math.abs(Math.log(a.tvl_usd) - lnT) - Math.abs(Math.log(b.tvl_usd) - lnT));
    const others = priced.filter((p) => p.category !== r.cat)
      .sort((a, b) => Math.abs(Math.log(a.tvl_usd) - lnT) - Math.abs(Math.log(b.tvl_usd) - lnT));
    const pick: Peer[] = [];
    for (const p of same.slice(0, 4)) pick.push({ slug: p.slug, name: p.name, cat: p.category, tvl: p.tvl_usd, cap: (p as any)._loo.cap, miss: (p as any)._loo.miss, same: true });
    for (const p of others.slice(0, Math.max(0, 5 - pick.length))) pick.push({ slug: p.slug, name: p.name, cat: p.category, tvl: p.tvl_usd, cap: (p as any)._loo.cap, miss: (p as any)._loo.miss, same: false });
    r.peers = pick;
    const own = priced.find((p) => p.slug === r.slug);
    if (own) { r.looCap = (own as any)._loo.cap; r.looMiss = (own as any)._loo.miss; }
  }

  // ---- sensitivity: one-at-a-time moves on the terms that carry units
  const gIdx = names.indexOf('growth_level');
  const agePctIdx = names.indexOf('cat_age_pct');
  for (const r of rows) {
    const at = (z: number) => r.value * oddsOf(z);
    const chg = r.ch7 === null ? 0 : Math.min(Math.abs(r.ch7) / 100, 0.5);
    r.sens = {
      // the two growth columns move by one row's worth of 7-day change
      growth: [at(r.logit - 2 * beta[gIdx] * chg), at(r.logit + 2 * beta[gIdx] * chg)],
      // the size curve is a power law: TVL ±20% moves value by its slope
      tvl: [vf.valueUsd(r.tvl * 0.8, r.cat) * r.odds, vf.valueUsd(r.tvl * 1.2, r.cat) * r.odds],
      // six months either way moves the category age rank about a quarter
      age: [at(r.logit - 0.25 * beta[agePctIdx]), at(r.logit + 0.25 * beta[agePctIdx])],
    };
  }

  // ---- bootstrap rank range: 200 refits of the value model on resampled priced rows
  const rnd = lcg(20261114);
  const rankSamples = rows.map(() => [] as number[]);
  for (let t = 0; t < 200; t++) {
    const samp: Proto[] = [];
    for (let k = 0; k < pricedDated.length; k++) samp.push(pricedDated[Math.floor(rnd() * pricedDated.length)]);
    const f = fitValue(samp, VALUE_BASE);
    const imp = rows.map((r) => f.valueUsd(r.tvl, r.cat) * r.odds);
    const order = imp.map((v, i) => ({ v, i })).sort((a, b) => b.v - a.v);
    order.forEach((o, k) => rankSamples[o.i].push(k + 1));
  }
  rows.forEach((r, i) => {
    rankSamples[i].sort((a, b) => a - b);
    r.rankLo = Math.round(quantile(rankSamples[i], 0.1));
    r.rankHi = Math.round(quantile(rankSamples[i], 0.9));
  });

  const ages = rows.map((r) => r.age).filter((a): a is number => a !== null).sort((a, b) => a - b);
  const ledger = {
    ranked: rows.length, live: live.length, aside: aside.length,
    rankedTvl: rows.reduce((q, r) => q + r.tvl, 0),
    rankedImplied: rows.reduce((q, r) => q + r.implied, 0),
    medOdds: median(rows.map((r) => r.odds)),
    medAge: ages.length ? median(ages) : null,
    undated: rows.filter((r) => r.age === null).length,
  };

  return {
    as_of: s.as_of, n: s.protocols.length, ranked: rows,
    live: live.map((p) => ({ slug: p.slug, name: p.name, cat: p.category, tvl: p.tvl_usd, ch7: p.change_7d, mcap: p.mcap_usd, symbol: p.symbol, chains: p.chains })),
    aside: aside.map((p) => ({ slug: p.slug, name: p.name, cat: p.category, tvl: p.tvl_usd })),
    ledger,
    model: {
      value: {
        n: vf.n, a: vf.a, b: vf.b,
        band: [Math.exp(quantile(vRes, 0.25)), Math.exp(quantile(vRes, 0.75))],
        rmseIn: vRmse, missIn: vMiss,
        rmseA: rms(twoFold), missA: Math.exp(medianAbs(twoFold)),
        rmseB: rms(wfRes), missB: Math.exp(medianAbs(wfRes)),
      },
      odds: {
        k: names.length, brier: cvBrier, auc: cvAuc,
        nWf: wfIds.length, brierWf: brier(wfIds.map((i) => wf.get(i)!), wfIds.map((i) => d.y[i])),
        aucWf: auc(wfIds.map((i) => wf.get(i)!), wfIds.map((i) => d.y[i])),
        platt: [A, C], base: 0.2476, bands,
      },
      admission,
    },
    priced: priced.map((p) => ({ slug: p.slug, cat: p.category, tvl: p.tvl_usd, mcap: p.mcap_usd as number })),
    // the term groups in column order: the same keys for every row, so they travel once
    tkeys: rows[0].terms.map((t) => t.note),
    gas: GAS,
    plan: { plan: PLAN_USD, share: SHARE, weeks: WEEKS, rate: RATE, tx: PLAN_TX, hours: HANDS_HOURS, floor: FLOOR },
  };
}
