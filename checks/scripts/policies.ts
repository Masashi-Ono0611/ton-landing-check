// Makes src/policies.json from the three tables that were read by hand and machine from official pages.
// Usage: node scripts/policies.ts <fares.json> <carriers.json> <returns.json>. A row without a page or a date is not taken.
import { readFileSync, writeFileSync } from 'node:fs';
const [fares, carriers, returns] = process.argv.slice(2).map((f) => JSON.parse(readFileSync(f, 'utf8')));
const has = (x: { url?: string; read?: string }) => /^https?:\/\//.test(x.url ?? '') && /^\d{4}-\d\d-\d\d$/.test(x.read ?? '');
const slim = (x: Record<string, unknown>) => Object.fromEntries(Object.entries(x).filter(([k, v]) => v !== null && v !== '' && !['seen', 'cabin', 'id', 'upgrades'].includes(k) && !(Array.isArray(v) && !v.length)));
// A second reading of the pages found these faults: a rule of one brand given for the whole shop, a rule of the Education Store, and an
// extension without the group that gets it. The page of Zalando could not be read a second time.
type Shop = { id: string; name: string; receipt?: unknown; opened?: unknown; excluded?: unknown; holiday?: unknown; categories?: { what: string; note?: string }[] };
const shops = (returns as Shop[]).filter((x) => x.name !== 'Zalando').map((x) => x.id === 'apple-us' ? { ...x, receipt: null, opened: null, holiday: 'Items received from November 6 to December 25, 2026 can go back through January 8, 2027' }
  : x.name === 'Nordstrom' ? { ...x, excluded: null, opened: 'The page names no time limit for returns, and each return is judged on its own' } : x.name === 'GameStop' ? { ...x, categories: x.categories?.map((c) => (/who/.test(c.note ?? '') ? { ...c, note: 'Listed under the benefits of Pro members' } : c)) } : x);
const out = {
  // The page of Malaysia Airlines was from April 2025, and two pages of Delta do not agree on Main Basic.
  fares: fares.fares.filter((x: { airline: string; fare: string }) => has(x as never) && x.airline !== 'Malaysia Airlines' && !(x.airline === 'Delta Air Lines' && x.fare === 'Main Basic')).map(slim),
  laws: fares.rules.filter(has).map(({ id, text, url, read }: Record<string, string>) => ({ id, text, url, read })), carriers: carriers.filter(has).map(slim), returns: (shops as never[]).filter(has).map(slim),
};
if (out.fares.length < 20 || out.carriers.length < 20 || out.returns.length < 10) throw new Error('a table is too short');
writeFileSync(new URL('../src/policies.json', import.meta.url), `{\n${Object.entries(out).map(([k, v]) => `"${k}": [\n${v.map((x: unknown) => JSON.stringify(x)).join(',\n')}\n]`).join(',\n')}\n}\n`);
console.log(Object.entries(out).map(([k, v]) => `${k} ${v.length}`).join(', '));
