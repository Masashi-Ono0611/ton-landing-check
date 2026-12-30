/**
 * Makes yaml/games: the results of the men's national football teams (martj42/international_results, CC0) and of the football clubs
 * that we know (openfootball/football.json, CC0). One file for each team, one line for each game. Run it before a deployment: node scripts/games.ts
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { CLUBS, isTeam } from '../src/game.ts';
import { keyOf } from '../src/matches.ts';

const NATIONS = 'ca84241bb3eed854a1956a2fab442fe4daad40dd', LEAGUES = 'd2e7f3a19cc33c927bc094a6206e6251475cfa20', RAW = 'https://raw.githubusercontent.com/';
const get = async (url: string) => { const r = await fetch(url); if (r.status === 404) return null; if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`); return r.text(); };
const cells = (l: string) => [...l.matchAll(/(?:^|,)(?:"((?:[^"]|"")*)"|([^,]*))/g)].map((m) => (m[1] ?? m[2] ?? '').replace(/""/g, '"').replace(/[\t\n]/g, ' ').trim());
const table = async (name: string) => { const t = await get(`${RAW}martj42/international_results/${NATIONS}/${name}.csv`); if (!t) throw new Error(`${name} is missing`); return t.trim().split('\n').slice(1).map(cells); };

const files = new Map<string, Set<string>>(), put = (k: string, row: string) => { const s = files.get(k) ?? new Set<string>(); s.add(row); files.set(k, s); };
const shots = new Map((await table('shootouts')).map((c) => [`${c[0]}|${c[1]}|${c[2]}`, c[3]!])), count = new Map<string, number>(), all = (await table('results')).filter((c) => /^\d{4}-\d\d-\d\d$/.test(c[0]!) && /^\d+$/.test(c[3]!) && /^\d+$/.test(c[4]!));
if (all.length < 49_000) throw new Error(`only ${all.length} games of national teams`);
for (const c of all) for (const n of [c[1]!, c[2]!]) count.set(n, (count.get(n) ?? 0) + 1);
const names = [...count].filter(([, n]) => n >= 60).map(([n]) => n).sort();
for (const c of all) { const row = [c[0], c[1], c[2], c[3], c[4], shots.get(`${c[0]}|${c[1]}|${c[2]}`) ?? '', c[5], `${c[6]}, ${c[7]}`, c[8] === 'TRUE' ? 'neutral' : ''].join('\t'); for (const n of [c[1]!, c[2]!]) if (names.includes(n)) put(`n-${keyOf(n)}`, row); }

type Match = { date?: string; team1: string | { name: string }; team2: string | { name: string }; score?: { ft?: number[]; et?: number[]; p?: number[] } };
const MORE: Record<string, string> = { 'Bor. Mönchengladbach': 'Borussia Mönchengladbach', '1. FC Heidenheim 1846': 'Heidenheim', 'Espanyol Barcelona': 'Espanyol', 'FC Internazionale Milano': 'Inter Milan', 'Lazio Roma': 'Lazio', 'Club Atlético de Madrid': 'Atlético Madrid', 'Real Sociedad de Fútbol': 'Real Sociedad', 'Real Betis Balompié': 'Real Betis', 'Rayo Vallecano de Madrid': 'Rayo Vallecano', 'CD Alavés': 'Alavés', 'VfL Bochum 1848': 'Bochum', 'Racing Club de Lens': 'RC Lens', 'Stade Rennais FC 1901': 'Rennes', 'US Palermo': 'Palermo', 'FC St. Pauli 1910': 'St. Pauli', 'Feyenoord Rotterdam': 'Feyenoord', 'RSC Anderlecht': 'Anderlecht', 'Sporting Braga': 'Braga', 'Sporting Clube de Braga': 'Braga', 'AC Pisa 1909': 'Pisa', 'Rangers FC': 'Rangers', 'Paris FC': 'Paris FC',  'Athletic Club': 'Athletic Bilbao', 'FC Bayern München': 'Bayern Munich', 'Bayern München': 'Bayern Munich', 'Sport Lisboa e Benfica': 'Benfica', 'SL Benfica': 'Benfica', 'SV 07 Elversberg': 'Elversberg', 'SV Elversberg': 'Elversberg', 'RCD Espanyol de Barcelona': 'Espanyol', 'RCD Espanyol': 'Espanyol', 'Real Racing Club de Santander': 'Racing Santander', 'PAE Olympiakos SFP': 'Olympiacos', 'Olympiakos Piraeus': 'Olympiacos', 'Olympiacos Piraeus': 'Olympiacos' };
const seen = new Map<string, Set<string>>();
/** Our name of a club, or the name of the file when we do not know it. */
const ours = (n: string) => { const x = n.trim(), c = MORE[x] ?? CLUBS.find((k) => isTeam(x, k))?.name; if (!c) return x; seen.set(c, (seen.get(c) ?? new Set()).add(x)); return c; };
let clubs = 0; const nameOf = (t: Match['team1']) => (typeof t === 'string' ? t : t.name);
for (let y = 2010; y <= 2026; y++) for (const f of ['en.1', 'en.2', 'de.1', 'de.2', 'es.1', 'fr.1', 'it.1', 'nl.1', 'pt.1', 'sco.1', 'tr.1', 'be.1', 'uefa.cl']) {
  const t = await get(`${RAW}openfootball/football.json/${LEAGUES}/${y}-${String(y + 1).slice(2)}/${f}.json`); if (!t) continue;
  const d = JSON.parse(t) as { name: string; matches: Match[] };
  for (const m of d.matches) {
    const s = m.score?.et ?? m.score?.ft; if (!m.date || s?.length !== 2) continue;
    const [a, b] = [nameOf(m.team1), nameOf(m.team2)].map((x) => ours(x.replace(/\s*\([A-Z]{3}\)$/, ''))) as [string, string], p = m.score?.p, row = [m.date, a, b, s[0], s[1], p?.length === 2 ? (p[0]! > p[1]! ? a : b) : '', d.name, '', ''].join('\t');
    if (a !== b) for (const x of [a, b]) if (CLUBS.some((c) => c.name === x)) { put(`c-${keyOf(x)}`, row); clubs++; }
  }
}
if (clubs < 30_000) throw new Error(`only ${clubs} rows of clubs`);
const dir = new URL('../yaml/games/', import.meta.url); rmSync(dir, { recursive: true, force: true }); mkdirSync(dir);
for (const [k, rows] of files) writeFileSync(new URL(`${k}.txt`, dir), [...rows].sort().join('\n'));
writeFileSync(new URL('../src/nations.json', import.meta.url), `${JSON.stringify(names)}\n`);
console.log(files.size, 'files', all.length, 'national', clubs, 'club rows', names.length, 'nations');
console.log('clubs without a file:', CLUBS.filter((c) => !files.has(`c-${keyOf(c.name)}`)).map((c) => c.name).join(', '));
for (const [k, v] of seen) console.log(k, '=', [...v].join(' | '));
