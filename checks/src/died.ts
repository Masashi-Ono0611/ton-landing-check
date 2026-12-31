import { clean } from './errors.ts';
import { grabWiki, plain } from './get.ts';

const MONTHS = 'January|February|March|April|May|June|July|August|September|October|November|December', DAY = String.raw`\d{1,2} (?:${MONTHS}) \d{4}|(?:${MONTHS}) \d{1,2}, \d{4}`;
const iso = (s: string) => { const t = Date.parse(`${s.replace(/(\d)(?:st|nd|rd|th)\b/g, '$1')} UTC`); return Number.isFinite(t) ? new Date(t).toISOString().slice(0, 10) : null; };
/** "Elizabeth II (Elizabeth Alexandra Mary; 21 April 1926 – 8 September 2022) was Queen ...": the two days in the first brackets. */
export function life(intro: string): { born: string; died: string } | null {
  const m = new RegExp(String.raw`^[^\n]{0,300}?\([^)\n]{0,300}?(${DAY})\s*[–—-]\s*(${DAY})[^)\n]{0,80}\)`).exec(intro), born = m && iso(m[1]!), died = m && iso(m[2]!); return born && died && born < died ? { born, died } : null;
}
export function deathAsked(text: string, one = false): { name: string; day: string | null } | null {
  const m = new RegExp(String.raw`^\W*(?:[Dd]id|[Hh]as|[Ii]s it true that|[Ww]hen did)\s+((?:(?:Queen|King|President|Pope|Sir|Prince|Princess)\s+)?\p{Lu}[\p{L}.'’-]*(?:\s+(?:of|de|van|von|der|la|\p{Lu}[\p{L}.'’-]*)){${one ? 0 : 1},5})\s+(?:die|died|pass(?:ed)? away)\b([^?]*)\??\s*$`, 'u').exec(text.trim()); if (!m) return null;
  const rest = m[2]!.trim(), d = new RegExp(String.raw`^on (?:the )?((?:\d{1,2})(?:st|nd|rd|th)? (?:${MONTHS}),? \d{4}|(?:${MONTHS}) \d{1,2}(?:st|nd|rd|th)?,? \d{4}|\d{4}-\d\d-\d\d)$`).exec(rest)?.[1];
  // "die in Paris", "die before 1990" and the like ask for more than the day.
  if (!d) return rest ? null : { name: clean(m[1]!, 100), day: null };
  const day = /^\d{4}-/.test(d) ? d : iso(d.replace(/,/g, '')), n = Number(/^\d{4}-/.test(d) ? d.slice(8) : /\b\d{1,2}(?!\d)/.exec(d)?.[0]);
  // 32 September, or 31 September, which a date parser moves to October.
  return day && Number.isFinite(Date.parse(day)) && new Date(day).getUTCDate() === n ? { name: clean(m[1]!, 100), day } : null;
}
/** "Barack Hussein Obama II (born August 4, 1961)": a living person, or the first of the two days. */
export function bornOn(intro: string): string | null {
  const m = new RegExp(String.raw`^[^\n]{0,300}?\([^)\n]{0,300}?\bborn\s+(?:[^)\n\d]{0,60}?)(${DAY})`).exec(intro); return m ? iso(m[1]!) : life(intro)?.born ?? null;
}
export async function born(text: string): Promise<{ yes: boolean; day: string; url: string; answer: string } | null> {
  const m = /^\W*(?:Was|Is it true that)\s+(.+?)\s+(?:was\s+)?born\s+(on\s+[^?]+|in\s+\d{4})\??\s*$/i.exec(text.trim()), year = m && /^in\s+(\d{4})$/i.exec(m[2]!.trim())?.[1], q = m ? deathAsked(`Did ${m[1]} die${year ? '' : ` ${m[2]}`}?`, true) : null; if (!q || !q.day && !year) return null;
  const p = (await grabWiki<{ query?: { pages?: { title: string; missing?: boolean; extract?: string }[] } }>(`https://en.wikipedia.org/w/api.php?format=json&formatversion=2&${new URLSearchParams({ action: 'query', titles: q.name, redirects: '1', prop: 'extracts', exintro: '1', explaintext: '1' })}`, 6))?.query?.pages?.[0], day = p?.extract ? bornOn(p.extract) : null; if (!p || !day) return null;
  const own = plain(p.title).split(' '); if (!plain(q.name).split(' ').some((w) => w.length > 2 && own.includes(w))) return null;
  const yes = year ? day.startsWith(year) : day === q.day; return { yes, day, url: `https://en.wikipedia.org/wiki/${encodeURIComponent(p.title.replace(/ /g, '_'))}`, answer: `${p.title} was born on ${day}${yes ? '' : year ? `, and not in ${year}` : `, and not on ${q.day}`}. The first sentence of the Wikipedia page gives this day; it is one source.` };
}
export async function died(text: string): Promise<{ yes: boolean; day: string; url: string; answer: string } | null> {
  const q = deathAsked(text); if (!q) return null;
  const p = (await grabWiki<{ query?: { pages?: { title: string; missing?: boolean; extract?: string }[] } }>(`https://en.wikipedia.org/w/api.php?format=json&formatversion=2&${new URLSearchParams({ action: 'query', titles: q.name, redirects: '1', prop: 'extracts', exintro: '1', explaintext: '1' })}`, 6))?.query?.pages?.[0], l = p?.extract ? life(p.extract) : null; if (!p || !l) return null;
  // A redirect can lead to another person of the family.
  const own = plain(p.title).split(' '); if (!plain(q.name).split(' ').some((w) => w.length > 2 && own.includes(w))) return null;
  const yes = !q.day || q.day === l.died, url = `https://en.wikipedia.org/wiki/${encodeURIComponent(p.title.replace(/ /g, '_'))}`;
  return { yes, day: l.died, url, answer: `${p.title} died on ${l.died}${yes ? '' : `, and not on ${q.day}`}. The first sentence of the Wikipedia page gives this day; it is one source.` };
}
