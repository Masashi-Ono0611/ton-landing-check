import { grabJson, plain } from './get.ts';

/** Where a sight stands: a museum or a bridge is on no list of cities, and its city can be ten kilometres wide. */
export type Sight = { title: string; lat: number; lon: number; url: string };
/** "outside the British Museum in London, England", "at Plaza Mayor in Madrid": a name, "in", and the place. One word alone needs "the" before it. */
export const sightIn = (s: string): string | null => {
  const W = String.raw`\p{Lu}[\p{L}'’-]*\p{L}`, m = new RegExp(String.raw`\b(?:the\s+(${W}(?:\s+(?:(?:of|de|del|la|the)\s+)?${W}){0,4})|(${W}(?:\s+(?:(?:of|de|del|la|the)\s+)?${W}){1,4}))\s+in\s+(${W}(?:\s+${W}){0,2}(?:,\s+${W}(?:\s+${W}){0,2})?)`, 'u').exec(s), name = m?.[1] ?? m?.[2];
  return !name || /\b(?:January|February|March|April|May|June|July|August|September|October|November|December|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|Celsius|Fahrenheit|Centigrade|English|Weather|Service)\b/.test(`${name} ${m![3]}`) ? null : `${name}, ${m![3]}`;
};
type Found = { query?: { pages?: { index?: number; title: string; extract?: string; coordinates?: { lat?: number; lon?: number; dim?: string | number; type?: string; globe?: string }[] }[] } };
const words = (s: string) => plain(s.normalize('NFD').replace(/\p{M}/gu, '')).split(' ').filter((w) => w && !/^(?:the|of|de|del|la|in)$/.test(w));
/** The page must be about a point, and each word of its title must stand in the question. */
export async function sightAt(text: string, get: (url: string) => Promise<Found | null> = (url) => grabJson<Found>(url, {}, 6, 1)): Promise<Sight | null> {
  const r = await get(`https://en.wikipedia.org/w/api.php?${new URLSearchParams({ action: 'query', generator: 'search', gsrsearch: text.replace(/,/g, ' '), gsrlimit: '3', prop: 'coordinates|extracts', coprop: 'type|dim|globe', exintro: '1', explaintext: '1', exlimit: '3', format: 'json', formatversion: '2' })}`).catch(() => null);
  const said = new Set(words(text)), own = words(text.split(',')[0]!), town = words(text.split(',')[1] ?? '');
  // There is an Eiffel Tower in Las Vegas too: the start of the page must name the place of the question.
  // The page of the city often comes first. The page of the sight has all words of its name, and no word that the question does not have.
  // "Petronas Twin Towers" is the page "Petronas Towers": a word more in the question is right when the start of the page has it.
  const hit = (r?.query?.pages ?? []).sort((a, b) => (a.index ?? 9) - (b.index ?? 9)).flatMap((p) => { const c = p.coordinates?.[0], title = words(p.title), tells = new Set([...title, ...words(p.extract ?? '')]); return c && town.every((w) => tells.has(w)) && typeof c.lat === 'number' && typeof c.lon === 'number' && (!c.globe || c.globe === 'earth') && title.every((w) => said.has(w)) && (own.every((w) => title.includes(w)) || (title.length > 1 && title.every((w) => own.includes(w)) && own.every((w) => tells.has(w)))) && !(Number(c.dim ?? 1000) > 5000) && !/^(?:city|adm|country)/.test(c.type ?? '') ? [{ p, lat: c.lat, lon: c.lon }] : []; })[0]; if (!hit) return null;
  const { p, ...c } = hit;
  return { title: p.title, lat: Number(c.lat.toFixed(4)), lon: Number(c.lon.toFixed(4)), url: `https://en.wikipedia.org/wiki/${encodeURIComponent(p.title.replace(/ /g, '_'))}` };
}
