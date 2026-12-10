// Ridge logistic (L2) fit + scoring helpers. Erasable TS, Node stdlib only.
export type Mat = number[][];

/** sigmoid, stable */
export const sig = (z: number): number => (z >= 0 ? 1 / (1 + Math.exp(-z)) : Math.exp(z) / (1 + Math.exp(z)));

/** stable log(1+exp(z)) */
const lse = (z: number): number => Math.log1p(Math.exp(-Math.abs(z))) + (z < 0 ? z : 0);

/**
 * Fit ridge logistic regression by damped Newton.
 * Minimize  nll(theta) = -sum_i [ y_i log p_i + (1-y_i) log(1-p_i) ] + lam * sum_{j in pen} theta_j^2
 * X rows must start with the intercept column (index 0, unpenalized by default).
 */
export function ridgeLogistic(X: Mat, y: number[], lam: number, opts: { noPen?: number[]; tol?: number; maxIt?: number } = {}): { theta: number[]; iters: number; maxStep: number } {
  const n = X.length, p = X[0].length;
  const noPen = new Set(opts.noPen ?? [0]);
  const pen = (j: number): number => (noPen.has(j) ? 0 : lam);
  const nll = (t: number[]): number => {
    let s = 0;
    for (let i = 0; i < n; i++) {
      const xi = X[i];
      let z = 0;
      for (let j = 0; j < p; j++) z += xi[j] * t[j];
      s += y[i] === 1 ? z - lse(z) : -lse(z);
    }
    for (let j = 0; j < p; j++) if (!noPen.has(j)) s += 0.5 * lam * t[j] * t[j];
    return -s;
  };
  const theta = new Array(p).fill(0);
  let iters = 0, lastStep = Infinity;
  for (iters = 1; iters <= (opts.maxIt ?? 800); iters++) {
    const g = new Array(p).fill(0);
    const H = new Array(p * p).fill(0);
    for (let i = 0; i < n; i++) {
      const xi = X[i];
      let z = 0;
      for (let j = 0; j < p; j++) z += xi[j] * theta[j];
      const r = sig(z) - y[i];
      const w = sig(z) * (1 - sig(z));
      for (let j = 0; j < p; j++) {
        g[j] += xi[j] * r;
        const hbase = j * p;
        for (let k = j; k < p; k++) H[hbase + k] += xi[j] * xi[k] * w;
      }
    }
    for (let j = 0; j < p; j++) {
      g[j] += pen(j) * theta[j];
      H[j * p + j] += pen(j);
      for (let k = 0; k < j; k++) H[k * p + j] = H[j * p + k];
    }
    let d: number[] | null = null;
    for (let jit = 0; jit < 10 && d === null; jit++) {
      try {
        d = cholSolve(H, p, g.map((v) => -v), jit * 1e-9);
      } catch {
        d = null;
      }
    }
    if (d === null) break;
    let cur = nll(theta);
    let step = 1;
    let taken = false;
    for (let k = 0; k < 40 && !taken; k++) {
      const cand = theta.map((v, j) => v + step * d[j]);
      if (nll(cand) < cur) {
        theta.set(cand);
        taken = true;
      }
      step *= 0.5;
    }
    if (!taken) break;
    let ms = 0;
    for (let j = 0; j < p; j++) ms = Math.max(ms, Math.abs(d[j] * step));
    lastStep = ms;
    if (ms < (opts.tol ?? 1e-14)) break;
  }
  return { theta, iters, maxStep: lastStep };
}

/** Solve A x = b for symmetric positive-definite A (p x p, row-major) via Cholesky. */
export function cholSolve(A: number[], p: number, b: number[], jitter: number): number[] {
  const L: number[][] = [];
  for (let i = 0; i < p; i++) {
    L.push(new Array(p).fill(0));
    for (let j = 0; j <= i; j++) {
      let s = A[i * p + j] + (i === j ? jitter : 0);
      for (let k = 0; k < j; k++) s -= L[i][k] * L[j][k];
      if (i === j) {
        if (s <= 0) throw new Error('not PD');
        L[i][j] = Math.sqrt(s);
      } else L[i][j] = s / L[j][j];
    }
  }
  const yv = new Array(p).fill(0);
  for (let i = 0; i < p; i++) {
    let s = b[i];
    for (let k = 0; k < i; k++) s -= L[i][k] * yv[k];
    yv[i] = s / L[i][i];
  }
  const x = new Array(p).fill(0);
  for (let i = p - 1; i >= 0; i--) {
    let s = yv[i];
    for (let k = i + 1; k < p; k++) s -= L[k][i] * x[k];
    x[i] = s / L[i][i];
  }
  return x;
}

export function predict(X: Mat, theta: number[]): number[] {
  return X.map((r) => {
    let z = 0;
    for (let j = 0; j < r.length; j++) z += r[j] * theta[j];
    return z;
  });
}

export function brier(scores: number[], y: number[]): number {
  let s = 0;
  for (let i = 0; i < y.length; i++) s += (scores[i] - y[i]) * (scores[i] - y[i]);
  return s / y.length;
}

/** AUC via average-rank (Mann–Whitney), ties averaged. */
export function auc(scores: number[], y: number[]): number {
  const idx = scores.map((s, i) => [s, i] as [number, number]).sort((a, b) => a[0] - b[0]);
  let rankSum = 0;
  let i = 0;
  const n = idx.length;
  while (i < n) {
    let j = i;
    while (j + 1 < n && idx[j + 1][0] === idx[i][0]) j++;
    const avgRank = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) if (y[idx[k][1]] === 1) rankSum += avgRank;
    i = j + 1;
  }
  let pos = 0, neg = 0;
  for (const v of y) if (v === 1) pos++; else neg++;
  return (rankSum - (pos * (pos + 1)) / 2) / (pos * neg);
}

export function rmse(scores: number[], y: number[]): number {
  let s = 0;
  for (let i = 0; i < y.length; i++) s += (scores[i] - y[i]) * (scores[i] - y[i]);
  return Math.sqrt(s / y.length);
}

/** deterministic PRNG (mulberry32) */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** FNV-1a 32-bit, as unsigned int */
export function fnv1a(str: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}
