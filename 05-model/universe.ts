// Which no-token protocols are "tracked" (ranked) and which are set aside, by rule.
import { readFileSync } from 'node:fs';
const s = JSON.parse(readFileSync('input/snapshot.json', 'utf8'));
const v28 = new Set(JSON.parse(readFileSync('_vendor/token-radar-v28/board.json', 'utf8')).rows.map((r: any) => r.slug));
const watch = new Set<string>(s.watchlist);
const INFRA = new Set(['CEX', 'Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC']);
const slugs = new Set(s.protocols.map((p: any) => p.slug));
const bySlug = new Map(s.protocols.map((p: any) => [p.slug, p]));

const verOf = (slug: string): string | null => {
  const m = /^(.*?)-v(\d+)$/.exec(slug);
  return m ? m[1] : null;
};
const baseHasToken = (slug: string): boolean => {
  const b = verOf(slug);
  return b !== null && bySlug.has(b) && (bySlug.get(b) as any).symbol !== null;
};

const notok = s.protocols.filter((p: any) => p.symbol === null);
const rules: Record<string, (p: any) => boolean> = {
  'infra only': (p) => !INFRA.has(p.category),
  'infra + version dup': (p) => !INFRA.has(p.category) && !(baseHasToken(p.slug) || (verOf(p.slug) !== null && slugs.has(verOf(p.slug)!))),
  'infra + vdup + staking wrapper': (p) => !INFRA.has(p.category) && !(verOf(p.slug) !== null && slugs.has(verOf(p.slug)!)) && !(/staking/.test(p.slug) && bySlug.has(p.slug.replace(/-?staking.*$/, ''))),
};
for (const [label, f] of Object.entries(rules)) {
  const ranked = notok.filter((p) => watch.has(p.slug) || f(p));
  const miss = ranked.filter((p) => !v28.has(p.slug)).map((p) => p.slug);
  const lack = [...v28].filter((x) => !ranked.some((p: any) => p.slug === x));
  console.log(label.padEnd(34), 'ranked', String(ranked.length).padStart(4), 'extra', miss.length, 'missing', lack.length);
  if (miss.length) console.log('   extra:', miss.slice(0, 12).join(', '));
  if (lack.length) console.log('   missing:', lack.slice(0, 12).join(', '));
}
// what does the infra-only rule leave out of the 144?
const ranked = new Set(notok.filter((p: any) => watch.has(p.slug) || !INFRA.has(p.category)).map((p: any) => p.slug));
const aside = notok.filter((p: any) => !ranked.has(p.slug));
console.log('\naside', aside.length, '=', Object.entries(aside.reduce((a: any, p: any) => { a[p.category] = (a[p.category] || 0) + 1; return a; }, {})));
