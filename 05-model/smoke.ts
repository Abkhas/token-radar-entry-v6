// quick smoke test of the board builder before the dashboard exists
import { readFileSync } from 'node:fs';
import { buildRadar } from '../lib/radar.ts';
import type { Snap } from '../lib/spec.ts';

const s: Snap = JSON.parse(readFileSync('input/snapshot.json', 'utf8'));
const adm = JSON.parse(readFileSync('06-evidence/phase1-search.json', 'utf8')).ladder;
const r = buildRadar(s, adm);
console.log('rows', r.ranked.length, 'live', r.live.length, 'aside', r.aside.length);
console.log('ledger', r.ledger);
console.log('model', JSON.stringify(r.model, null, 1));
const top = r.ranked.slice(0, 3);
for (const t of top) console.log(t.rank, t.slug, 'tvl', t.tvl, 'value', Math.round(t.value), 'odds', t.odds.toFixed(4), 'implied', Math.round(t.implied), 'rank', t.rankLo + '-' + t.rankHi, 'age', t.age, 'peers', t.peers.length, 'sens', t.sens);
const t0 = top[0];
console.log('terms', t0.terms.map((x) => x.note + '=' + x.v.toFixed(3)).join(' '));
console.log('sum terms', t0.terms.reduce((a, b) => a + b.v, 0).toFixed(9), 'logit', t0.logit.toFixed(9));
console.log('bottom', r.ranked.slice(-2).map((x) => [x.rank, x.slug, x.odds.toFixed(3), Math.round(x.implied)]));
console.log('undated rows', r.ranked.filter((x) => x.age === null).length);
