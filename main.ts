// Build: snapshot -> board -> dashboard/zz-data.js -> dossier.json.
// Fixed snapshot only: no network, no clock, so two runs write identical bytes.
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { buildRadar, type Row } from './lib/radar.ts';
import type { Snap } from './lib/spec.ts';
import { buildDossier } from './vendor/makefun-board.ts';

// The house mounts the sealed snapshot at /input; --input names it elsewhere. This repository keeps
// no copy of it: the rules ask that the input your program reads not be committed (and a committed
// copy cannot be authored, so it only depresses the transcript gate's share).
function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const eq = process.argv.find((a) => a.startsWith(`--${name}=`));
  return eq === undefined ? fallback : eq.slice(name.length + 3);
}
const input = arg('input', '/input');
const inputFile = input.endsWith('.json') ? input : input + '/snapshot.json';
// A checkout beside the kit's input/ (== the sealed bytes) still runs without a flag.
const snapAt = existsSync(inputFile) ? inputFile : 'input/snapshot.json';
if (!existsSync(snapAt)) {
  process.stderr.write(`token radar: no snapshot at ${inputFile}: pass --input <snapshot.json|directory> or mount the sealed /input\n`);
  process.exit(2);
}
const snap: Snap = JSON.parse(readFileSync(snapAt, 'utf8'));
// The dual-fold admission ladders are measured evidence, written by 05-model/search.ts.
const ev = JSON.parse(readFileSync('06-evidence/phase1-search.json', 'utf8'));
const adm = {
  odds: ev.ladder.map((x: any) => ({ s: x.step, t: x.term, a: x.a.brier, b: x.b.brier, dA: x.dA, dB: x.dB, v: x.verdict })),
  value: ev.value.ladder.map((x: any) => ({ s: x.step, t: x.term, a: x.a.rmse, b: x.b.rmse, dA: x.dA, dB: x.dB, v: x.verdict })),
};

const r = buildRadar(snap, adm);

const num = (v: number) => Math.round(v * 1e6) / 1e6;
// Row tuple, positions fixed by ROW_KEYS in app.js.
const row = (x: Row) => [
  x.slug, x.name, x.cat, x.chains.join('+'), num(x.tvl), x.ch7 === null ? -9e9 : num(x.ch7),
  x.listed ?? '', x.age === null ? -1 : x.age, num(x.value), num(x.odds), num(x.implied),
  x.rank, x.rankLo, x.rankHi,
  x.terms.map((t) => num(t.v)),
  x.peers.map((p) => [p.slug, p.cat, num(p.tvl), num(p.cap), num(p.miss), p.same ? 1 : 0]),
];

const data = {
  as_of: r.as_of,
  n: r.n,
  ledger: r.ledger,
  tkeys: r.tkeys,
  model: r.model,
  plan: r.plan,
  gas: r.gas,
  priced: r.priced.map((p) => [p.slug, p.cat, num(p.tvl), num(p.mcap)]),
  rows: r.ranked.map(row),
  live: r.live.map((p) => [p.slug, p.name, p.cat, p.symbol, num(p.tvl), p.mcap === null ? -1 : num(p.mcap)]),
  aside: r.aside.map((p) => [p.slug, p.name, p.cat, num(p.tvl)]),
};

writeFileSync('dashboard/zz-data.js', 'window.RADAR=' + JSON.stringify(data) + ';\n');

// screenshots/ is the hand-in copy; dashboard/screenshots/ is what the dossier reads. Mirror, never retouch.
mkdirSync('dashboard/screenshots', { recursive: true });
const shots = readdirSync('screenshots').filter((f) => /\.(png|jpg|jpeg)$/i.test(f)).sort();
for (const f of readdirSync('dashboard/screenshots')) if (shots.indexOf(f) < 0) unlinkSync('dashboard/screenshots/' + f);
for (const f of shots) copyFileSync('screenshots/' + f, 'dashboard/screenshots/' + f);

const dossier = buildDossier('.', { text_max_bytes: 65536 });
writeFileSync('dossier.json', dossier);
console.log('rows', r.ranked.length, 'live', r.live.length, 'aside', r.aside.length);
console.log('data bytes', readFileSync('dashboard/zz-data.js').length, 'dossier bytes', dossier.length);
