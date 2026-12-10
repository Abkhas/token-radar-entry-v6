// v28 reproduction driver.
// Step 1 (no fit): use the 198 printed board terms to pin feature definitions.
// Step 2: ridge-logistic full fit, match all 58 shipped betas.
// Step 3: nested 5-fold CV, match Brier 0.1711 / AUC 0.8202.
import { readFileSync, writeFileSync } from 'node:fs';
import { buildFeats } from './feats.ts';
import { ridgeLogistic, predict, brier, auc, rmse, sig, mulberry32 } from './fit.ts';

const root = '.';
const snap = JSON.parse(readFileSync(root + '/input/snapshot.json', 'utf8'));
const R = JSON.parse(readFileSync(root + '/05-model/data28.json', 'utf8'));
const o = R.evidence.odds;
const B = o.beta;
const cats = o.cats, chains12 = o.chainNames, wl = new Set(o.watch);
const betaCat: Record<string, number> = {};
cats.forEach((c, i) => (betaCat[c] = B[18 + i]));
const betaCh: Record<string, number> = {};
chains12.forEach((c, i) => (betaCh[c] = B[46 + i]));
const asof = Date.parse(snap.as_of + 'T00:00:00Z');
const lnT = snap.protocols.map((p) => Math.log(p.tvl_usd + 1));
const ageRaw = snap.protocols.map((p) => (p.listed_at ? Math.round((asof - Date.parse(p.listed_at + 'T00:00:00Z')) / 86400000) : null));
const ageDays = ageRaw.map((a) => a ?? 365);

// groups
const byChainG: Record<string, number[]> = {};
snap.protocols.forEach((p, i) => p.chains.forEach((c) => (byChainG[c] = byChainG[c] ?? []).push(lnT[i])));
const byCatG: Record<string, number[]> = {};
snap.protocols.forEach((p, i) => (byCatG[p.category] = byCatG[p.category] ?? []).push(lnT[i]));
const byCatAgeG: Record<string, number[]> = {};
snap.protocols.forEach((p, i) => (byCatAgeG[p.category] = byCatAgeG[p.category] ?? []).push(ageDays[i]));

const median = (a: number[]): number => {
  const s = [...a].sort((x, z) => x - z);
  const m = s.length / 2;
  return s.length % 2 ? s[Math.floor(m)] : (s[m - 1] + s[m]) / 2;
};
const byCatChg: Record<string, number[]> = {};
snap.protocols.forEach((p) => {
  if (p.change_7d !== null) (byCatChg[p.category] = byCatChg[p.category] ?? []).push(p.change_7d);
});
const medConventions: Record<string, (v: number[]) => number> = {
  avgNonNull: median,
  lowNonNull: (v) => { const s = [...v].sort((a, b) => a - b); return s[Math.floor((s.length - 1) / 2)]; },
  highNonNull: (v) => { const s = [...v].sort((a, b) => a - b); return s[Math.ceil((s.length - 1) / 2)]; },
  avgZero: (v) => median(v.map((x) => x ?? 0)),
  lowZero: (v) => { const s = v.map((x) => x ?? 0).sort((a, b) => a - b); return s[Math.floor((s.length - 1) / 2)]; },
  highZero: (v) => { const s = v.map((x) => x ?? 0).sort((a, b) => a - b); return s[Math.ceil((s.length - 1) / 2)]; },
};
console.log('--- median convention check vs printed pct.growth (53 cats)');
for (const [name, fn] of Object.entries(medConventions)) {
  let ok = 0;
  for (const [c, v] of Object.entries(o.pct.growth)) {
    const mine = fn(byCatChg[c] ?? []);
    if (Math.abs(mine - v) < 5e-5) ok++;
  }
  console.log(' ', name, ok, '/', Object.keys(o.pct.growth).length);
}

// row-level term pinning
const share = (arr: number[], x: number, mode: 'le' | 'lt' | 'avg'): number => {
  let le = 0, lt = 0;
  for (const v of arr) {
    if (v <= x) le++;
    if (v < x) lt++;
  }
  return mode === 'le' ? le / arr.length : mode === 'lt' ? lt / arr.length : (le + lt) / (2 * arr.length);
};

// candidate feature values for the 198 board rows
const slugToProto = new Map(snap.protocols.map((p) => [p.slug, p]));
type Row = (typeof R.rows)[number];
const rows: Row[] = R.rows;

interface Cands {
  binTvl: number[]; // per row, per mode
  binAge: number[];
  chainPct: Record<string, Record<string, number[]>>; // mode -> whichChain -> per row
  catPct: Record<string, number[]>;
  catAgePct: Record<string, number[]>;
  growthAbove: Record<string, number[]>; // conv+cmp key -> per row
}
const binOf = (x: number, cuts: number[], mode: 'gt' | 'ge'): number => {
  let b = 0;
  for (const c of cuts) b += mode === 'gt' ? (x > c ? 1 : 0) : x >= c ? 1 : 0;
  return b;
};
const cands: Cands = { binTvl: [], binAge: [], chainPct: {}, catPct: {}, catAgePct: {}, growthAbove: {} };
for (const m of ['gt', 'ge'] as const) {
  cands.binTvl = cands.binTvl; // placeholder
}
const cTvl: Record<string, number[]> = { gt: [], ge: [] };
const cAge: Record<string, number[]> = { gt: [], ge: [] };
rows.forEach((r) => {
  const p = slugToProto.get(r.slug)!;
  const t = lnT[snap.protocols.indexOf(p)];
  const a = ageDays[snap.protocols.indexOf(p)];
  cTvl.gt.push(binOf(t, o.tvlCuts, 'gt'));
  cTvl.ge.push(binOf(t, o.tvlCuts, 'ge'));
  cAge.gt.push(binOf(a, o.ageCuts, 'gt'));
  cAge.ge.push(binOf(a, o.ageCuts, 'ge'));
});
// verify tvl/age bins against printed terms
const checkBin = (label: string, cand: number[], betaIdx: (b: number) => number, printed: (r: Row) => number, name: (b: number) => string): void => {
  let ok = 0, bad: string[] = [];
  rows.forEach((r, i) => {
    const b = betaIdx(cand[i]);
    if (Math.abs(b - printed(r)) < 5e-5) ok++;
    else if (bad.length < 5) bad.push(`${r.slug} ${name(cand[i])} ${b.toFixed(4)} vs ${printed(r).toFixed(4)}`);
  });
  console.log(label, ok, '/', rows.length, bad);
};
checkBin('tvl bin gt (0.20031..):', cTvl.gt, (b) => B[1 + b], (r) => r.terms.tvl_b, (b) => 'q' + (b + 1));
checkBin('tvl bin ge:', cTvl.ge, (b) => B[1 + b], (r) => r.terms.tvl_b, (b) => 'q' + (b + 1));
checkBin('age bin gt:', cAge.gt, (b) => B[8 + b], (r) => r.terms.age_b, (b) => 'q' + (b + 1));
checkBin('age bin ge:', cAge.ge, (b) => B[8 + b], (r) => r.terms.age_b, (b) => 'q' + (b + 1));

// chain pct: which chain?
const whichChains: Record<string, (p: (typeof snap.protocols)[number]) => string> = {
  first: (p) => p.chains[0],
  last: (p) => p.chains[p.chains.length - 1],
  biggest: (p) => [...p.chains].sort((a, b) => (byChainG[b]?.length ?? 0) - (byChainG[a]?.length ?? 0))[0],
};
console.log('--- chain_pct candidates');
for (const [wn, wf] of Object.entries(whichChains)) {
  for (const m of ['le', 'lt', 'avg'] as const) {
    let ok = 0, worst = 0;
    rows.forEach((r) => {
      const p = slugToProto.get(r.slug)!;
      const i = snap.protocols.indexOf(p);
      const c = wf(p);
      const x = share(byChainG[c] ?? [lnT[i]], lnT[i], m);
      const d = Math.abs(B[14] * x - r.terms.chain_pct_b);
      if (d < 6e-5) ok++;
      worst = Math.max(worst, d);
    });
    console.log(`  ${wn}/${m}`, ok, '/', rows.length, 'worst', worst.toExponential(2));
  }
}
// cat pct
console.log('--- cat_pct candidates');
for (const m of ['le', 'lt', 'avg'] as const) {
  let ok = 0, worst = 0;
  rows.forEach((r) => {
    const p = slugToProto.get(r.slug)!;
    const i = snap.protocols.indexOf(p);
    const x = share(byCatG[p.category] ?? [lnT[i]], lnT[i], m);
    const d = Math.abs(B[15] * x - r.terms.cat_pct_b);
    if (d < 6e-5) ok++;
    worst = Math.max(worst, d);
  });
  console.log(`  ${m}`, ok, '/', rows.length, 'worst', worst.toExponential(2));
}
// cat age pct
console.log('--- cat_age_pct candidates');
for (const m of ['le', 'lt', 'avg'] as const) {
  let ok = 0, worst = 0;
  rows.forEach((r) => {
    const p = slugToProto.get(r.slug)!;
    const i = snap.protocols.indexOf(p);
    const x = share(byCatAgeG[p.category] ?? [ageDays[i]], ageDays[i], m);
    const d = Math.abs(B[16] * x - r.terms.age_pct_b);
    if (d < 6e-5) ok++;
    worst = Math.max(worst, d);
  });
  console.log(`  ${m}`, ok, '/', rows.length, 'worst', worst.toExponential(2));
}
// growth above
console.log('--- growth_above candidates');
for (const conv of Object.keys(medConventions)) {
  for (const cmp of ['gt', 'ge'] as const) {
    let ok = 0, worst = 0;
    rows.forEach((r) => {
      const p = slugToProto.get(r.slug)!;
      const i = snap.protocols.indexOf(p);
      const chg = p.change_7d;
      let above = 0;
      if (chg !== null) {
        const med = medConventions[conv](byCatChg[p.category] ?? []);
        above = cmp === 'gt' ? (chg > med ? 1 : 0) : chg >= med ? 1 : 0;
      }
      const level = chg === null ? 0 : chg / 100;
      const d = Math.abs(B[12] * above + B[13] * level - r.terms.growth_b);
      if (d < 6e-5) ok++;
      worst = Math.max(worst, d);
    });
    console.log(`  ${conv}/${cmp}`, ok, '/', rows.length, 'worst', worst.toExponential(2));
  }
}
// chain one-hot
console.log('--- chain one-hot candidates');
for (const mode of ['direct', 'off1'] as const) {
  let ok = 0, worst = 0, bad: string[] = [];
  rows.forEach((r) => {
    const p = slugToProto.get(r.slug)!;
    let sum = 0;
    for (const c of p.chains) {
      const ki = chains12.indexOf(c);
      if (ki === -1) continue;
      if (mode === 'direct') sum += betaCh[c];
      else if (ki >= 1) sum += B[46 + ki - 1];
    }
    const d = Math.abs(sum - r.terms.chain_b);
    if (d < 6e-5) ok++;
    else if (bad.length < 4) bad.push(`${r.slug} ${sum.toFixed(4)} vs ${r.terms.chain_b.toFixed(4)}`);
    worst = Math.max(worst, d);
  });
  console.log(`  ${mode}`, ok, '/', rows.length, 'worst', worst.toExponential(2), bad);
}
// cat one-hot off1 sanity
{
  let ok = 0;
  rows.forEach((r) => {
    const k = cats.indexOf(r.category);
    const b = k >= 1 ? B[18 + k - 1] : 0;
    if (Math.abs(b - r.terms.cat_b) < 5e-5) ok++;
  });
  console.log('cat one-hot off1:', ok, '/', rows.length);
}
// intercept/watch/undated sanity
{
  let ok = 0;
  rows.forEach((r) => {
    const p = slugToProto.get(r.slug)!;
    const w = wl.has(r.slug) ? B[6] : 0;
    const u = p.listed_at === null ? B[7] : 0;
    if (Math.abs(w - r.terms.watch_b) < 5e-5 && Math.abs(u - r.terms.undated_b) < 5e-5 && Math.abs(B[0] - r.terms.intercept) < 5e-5) ok++;
  });
  console.log('intercept/watch/undated:', ok, '/', rows.length);
}
// sum of terms vs logit (sanity of printed data)
{
  let worst = 0;
  rows.forEach((r) => {
    const t = r.terms;
    const s = t.intercept + t.tvl_b + t.watch_b + t.undated_b + t.age_b + t.growth_b + t.chain_pct_b + t.cat_pct_b + t.age_pct_b + t.watch_ln_b + t.cat_b + t.chain_b + t.placebo_b;
    worst = Math.max(worst, Math.abs(s - t.logit));
  });
  console.log('max |sum terms - logit|:', worst.toExponential(2));
}
