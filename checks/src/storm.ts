import { clean } from './errors.ts';
import { grabWiki, plain } from './get.ts';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'], M = MONTHS.join('|');
export type Storm = { name: string; year: number; month: string; date: number; place: string };
/** "Did Hurricane Katrina make landfall in Louisiana on 29 August 2005?" */
export function stormAsked(text: string): Storm | null {
  if (/\b(?:not|never|before|after|until|first|only)\b|n't\b/i.test(text)) return null;
  const s = /^\W*[Dd]id\s+((?:[Hh]urricane|[Tt]yphoon|[Cc]yclone|[Tt]ropical [Ss]torm)\s+\p{Lu}[\p{L}-]+)\s+(?:make|hit)\s+(?:landfall\s+)?(?:(?:in|on|near|at)\s+)?(?:the\s+)?(\p{Lu}[\p{L}'-]+(?:\s\p{Lu}[\p{L}'-]+)*)\s+on\s+([^?]+?)\s*\?*\s*$/u.exec(text); if (!s) return null;
  const d = new RegExp(String.raw`^(?:(\d{1,2})(?:st|nd|rd|th)?\s+(${M}),?\s+(\d{4})|(${M})\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4}))$`).exec(s[3]!); if (!d) return null;
  return { name: clean(s[1]!, 60), place: clean(s[2]!, 60), month: d[2] ?? d[4]!, date: Number(d[1] ?? d[5]), year: Number(d[3] ?? d[6]) };
}
/** The sentence of the page that puts a landfall at this place on this day. `false` stands for a landfall there with another day, which leaves the question open: a storm can land twice. */
export function landfall(intro: string, q: Storm): { line: string; yes: boolean } | null {
  if (!new RegExp(String.raw`\b${q.year}\b`).test(intro.slice(0, 600))) return null;
  const has = (s: string) => ` ${plain(s)} `.includes(` ${plain(q.place)} `), day = new RegExp(String.raw`\b(?:${q.month} ${q.date}|${q.date} ${q.month})\b`), any = new RegExp(String.raw`\b(?:(?:${M}) \d{1,2}|\d{1,2} (?:${M}))\b`, 'g');
  // The place must follow the landfall in the same clause: "after crossing Cuba, Ian made landfall in Florida" is no landfall in Cuba.
  const near = (s: string) => [...s.matchAll(/\b(?:landfalls?|struck|made land)\b/gi)].some((m) => has(s.slice(m.index! + m[0].length).split(/\b(?:after|before|while|when|then|having|crossing|crossed|passing|passed|moving|moved|heading|weakening|killing|causing|from)\b|;/i)[0]!));
  const all = intro.split(/(?<=[.!?])\s+(?=\p{Lu})/u).filter((s) => near(s) && s.match(any)), hit = all.find((s) => day.test(s) && s.match(any)!.length === 1);
  return hit ? { line: hit, yes: true } : all.length ? { line: all[0]!, yes: false } : null;
}
export async function storm(text: string): Promise<{ yes: boolean; day: string; url: string; answer: string } | null> {
  const q = stormAsked(text); if (!q) return null;
  const p = (await grabWiki<{ query?: { pages?: { title: string; extract?: string }[] } }>(`https://en.wikipedia.org/w/api.php?format=json&formatversion=2&${new URLSearchParams({ action: 'query', titles: q.name, redirects: '1', prop: 'extracts', exintro: '1', explaintext: '1' })}`, 6))?.query?.pages?.[0], l = p?.extract ? landfall(p.extract, q) : null; if (!p || !l) return null;
  const day = `${q.year}-${String(MONTHS.indexOf(q.month) + 1).padStart(2, '0')}-${String(q.date).padStart(2, '0')}`;
  return { yes: l.yes, day, url: `https://en.wikipedia.org/wiki/${encodeURIComponent(p.title.replace(/ /g, '_'))}`, answer: l.yes ? `${p.title} made landfall in ${q.place} on ${day}. The Wikipedia page says: "${clean(l.line, 400)}" It is one source.` : `The Wikipedia page of ${p.title} gives another day for ${q.place}: "${clean(l.line, 400)}" A storm can land more than once, so we did not turn this into a NO.` };
}
