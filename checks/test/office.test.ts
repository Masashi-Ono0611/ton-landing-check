import { afterEach, expect, it, vi } from 'vitest';
import { officeIn } from '../src/office.ts';
import { search } from '../src/search.ts';
import { liveness } from '../src/liveness.ts';
import { asksAboutVectors } from '../src/plain.ts';
import { game } from '../src/game.ts';
afterEach(() => vi.unstubAllGlobals());
const day = (t: string) => [{ datavalue: { value: { time: `+${t}T00:00:00Z`, precision: 11 } } }], c = (id: string, rank = 'normal', from = '', to = '') => ({ rank, mainsnak: { datavalue: { value: { id } } }, qualifiers: { ...(from ? { P580: day(from) } : {}), ...(to ? { P582: day(to) } : {}) } });
const wikidata = (all: Record<string, unknown[]>, labels: Record<string, string>) => vi.stubGlobal('fetch', async (u: string | URL | Request) => {
  const p = new URL(u instanceof Request ? u.url : String(u)).searchParams, a = p.get('action');
  if (a === 'wbsearchentities') return Response.json({ search: [{ id: 'Q1', label: 'Freedonia', match: { text: 'Freedonia' } }] });
  if (a === 'wbgetclaims') return Response.json({ claims: { [p.get('property')!]: all[p.get('property')!] ?? [] } });
  return Response.json({ entities: Object.fromEntries(p.get('ids')!.split('|').map((i) => [i, { labels: { en: { value: labels[i] } } }])) });
});
const L = { Q2: 'Ada New', Q3: 'Bob Old', Q4: 'President of Freedonia', Q5: 'Cleo Gov', Q6: 'Prime Minister of Freedonia' };
const ask = (query: string) => search({ query }, Date.parse('2026-12-31T00:00:00Z'), async () => []);
it('names the holder of an office from the record without a last day', async () => {
  wikidata({ P35: [c('Q2', 'preferred', '2024-05-01'), c('Q3', 'normal', '2019-01-01', '2024-05-01')], P1906: [c('Q4')], P6: [c('Q5')], P1313: [c('Q6')] }, L);
  expect((await ask('current president of Freedonia')).answer).toMatch(/^Ada New is the President of Freedonia, in office since 2024-05-01\./);
  expect((await ask('Who is the prime minister of Freedonia right now?')).answer).toMatch(/^Cleo Gov is the Prime Minister of Freedonia\. /);
  expect((await ask('Who is the mayor of Freedonia?')).status).toBe('none_found');
});
it('does not name a successor who has not started, and keeps the holder until the last day', async () => {
  wikidata({ P35: [c('Q2', 'normal', '2027-01-20'), c('Q3', 'normal', '2023-01-20', '2027-01-20')], P1906: [c('Q4')] }, L); expect((await ask('president of Freedonia')).answer).toMatch(/^Bob Old is the President/);
});
it('names nobody when two records are open', async () => { wikidata({ P35: [c('Q2'), c('Q3')], P1906: [c('Q4')] }, L); expect((await ask('president of Freedonia')).status).toBe('none_found'); });
it('takes only a question for the holder of today', () => {
  expect(officeIn('Who is the president of the US?')).toEqual({ post: 'president', place: 'United States' });
  for (const s of ['Who was the president of France in 2010?', 'vice president of France', 'first president of France', 'president of France salary 2026', 'history of the president of France']) expect(officeIn(s), s).toBeNull();
});
it('says that it holds no test report before it explains the standard', () => {
  expect(liveness({ question: 'Does iProov pass ISO 30107-3 level 2?' }).answer).toMatch(/^We cannot confirm this for iProov: .*sets no levels.*The standard for tests/);
  for (const q of ['What does ISO 30107-3 certify?', 'Is APCER a certified metric?', 'What is iBeta level 2?', 'What is Presentation Attack Detection Level 2?']) expect(liveness({ question: q }).answer, q).not.toContain('We cannot confirm');
});
it('does not make a vector of a question about a model', () => { expect(asksAboutVectors('What is the max input of voyage-3-large?')).toBe(true); expect(asksAboutVectors('How do I bake bread?')).toBe(false); expect(asksAboutVectors('What is the embedding for hello using text-embedding-3-small?')).toBe(false); });
it('reads the page of a final when both teams are named', async () => {
  const box = '{{Infobox football match\n| event = x\n| team1 = [[Paris Saint-Germain FC|Paris Saint-Germain]]\n| team1score = 5\n| team2 = [[Inter Milan]]\n| team2score = 0\n| date = {{Start date|2025|5|31|df=y}}\n}}', asked: string[] = [];
  vi.stubGlobal('fetch', async (u: string | URL | Request) => { const t = new URL(u instanceof Request ? u.url : String(u)).searchParams.get('titles') ?? ''; asked.push(t); return Response.json({ query: { pages: t.includes(' final') ? [{ title: t, revisions: [{ slots: { main: { content: `\n${box}` } } }] }] : [] } }); });
  for (const s of ['PSG vs Inter Champions League final 2025', 'Inter Milan against Paris Saint-Germain, 2024-25 Champions League final', 'PSG v Inter 2025-05-31 Champions League final']) expect(await game({ game: s }, Date.parse('2026-12-31T00:00:00Z')), s).toMatchObject({ status: 'final', winner: 'Paris Saint-Germain', home_score: 5, date: '2025-05-31' });
  expect(asked).toEqual(Array(3).fill('2025 UEFA Champions League final'));
  expect((await game({ game: 'PSG vs Arsenal Champions League final 2025' }, Date.parse('2026-12-31T00:00:00Z'))).status).not.toBe('final');
});
