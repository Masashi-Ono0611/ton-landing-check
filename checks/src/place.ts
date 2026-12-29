import { InputError, clean } from './errors.ts';
import { plain } from './get.ts';
import { esc } from './price.ts';

/** name, latitude, longitude, country, first-level region, thousands of people, index into `zones` */
export type Row = [string, number, number, string, string, number, number];
export type Cities = { zones: string[]; rows: Row[] };
export type Place = { name: string; lat: number; lon: number; country: string; region: string; zone: string | null; also: string | null };

const STATES: Record<string, string> = Object.fromEntries('AL Alabama,AK Alaska,AZ Arizona,AR Arkansas,CA California,CO Colorado,CT Connecticut,DE Delaware,DC District of Columbia,FL Florida,GA Georgia,HI Hawaii,ID Idaho,IL Illinois,IN Indiana,IA Iowa,KS Kansas,KY Kentucky,LA Louisiana,ME Maine,MD Maryland,MA Massachusetts,MI Michigan,MN Minnesota,MS Mississippi,MO Missouri,MT Montana,NE Nebraska,NV Nevada,NH New Hampshire,NJ New Jersey,NM New Mexico,NY New York,NC North Carolina,ND North Dakota,OH Ohio,OK Oklahoma,OR Oregon,PA Pennsylvania,RI Rhode Island,SC South Carolina,SD South Dakota,TN Tennessee,TX Texas,UT Utah,VT Vermont,VA Virginia,WA Washington,WV West Virginia,WI Wisconsin,WY Wyoming'.split(',').map((s) => [plain(s.slice(3)), s.slice(0, 2)]));
const CODES = new Set(Object.values(STATES));
const COUNTRY: Record<string, string> = { uk: 'GB', 'great britain': 'GB', usa: 'US', 'u s': 'US', 'u s a': 'US', america: 'US', uae: 'AE', turkey: 'TR', 'czech republic': 'CZ', holland: 'NL', 'the netherlands': 'NL', korea: 'KR', 'hong kong': 'HK', macau: 'MO', burma: 'MM', myanmar: 'MM', 'democratic republic of the congo': 'CD', 'republic of the congo': 'CG', palestine: 'PS', macao: 'MO', 'cape verde': 'CV', 'ivory coast': 'CI' };
const NATION: Record<string, string> = { england: 'ENG', scotland: 'SCT', wales: 'WLS', 'northern ireland': 'NIR' };
const ALIAS: Record<string, string> = { 'new york': 'new york city', nyc: 'new york city', la: 'los angeles', sf: 'san francisco', bombay: 'mumbai', calcutta: 'kolkata', madras: 'chennai', bangalore: 'bengaluru', saigon: 'ho chi minh city', 'quebec city': 'quebec', kiev: 'kyiv', peking: 'beijing', delhi: 'delhi', 'mexico': 'mexico city', cologne: 'koln' };

let codes: Map<string, string> | null = null;
/** ISO code of a country named in words or by its code. */
export function countryOf(text: string): string | null {
  if (!codes) {
    const names = new Intl.DisplayNames(['en'], { type: 'region' });
    codes = new Map(Object.entries(COUNTRY));
    for (let a = 65; a < 91; a++) for (let b = 65; b < 91; b++) {
      const cc = String.fromCharCode(a, b);
      if (new Intl.Locale(`und-${cc}`).region !== cc) continue; // an old code: DD is also called Germany
      const name = names.of(cc);
      if (name && name !== cc && !codes.has(plain(name)) && !['EU', 'UN', 'EZ', 'XA', 'XB', 'QO', 'ZZ', 'UK'].includes(cc)) codes.set(plain(name), cc);
    }
  }
  const t = plain(text);
  return codes.get(t) ?? (/^[a-z]{2}$/.test(t) && [...codes.values()].includes(t.toUpperCase()) ? t.toUpperCase() : null);
}
export const stateOf = (text: string) => STATES[plain(text)] ?? (CODES.has(text.trim().toUpperCase()) ? text.trim().toUpperCase() : null);

const books = new WeakMap<Cities, Map<string, Row[]>>();
function book(c: Cities) {
  let b = books.get(c);
  if (!b) {
    b = new Map();
    for (const r of c.rows) { const k = plain(r[0]); const at = b.get(k); if (at) at.push(r); else b.set(k, [r]); }
    books.set(c, b);
  }
  return b;
}

/** The time zone of the nearest city, if one is near. */
function nearZone(lat: number, lon: number, c: Cities): string | null {
  let best = 3, zone: string | null = null;
  for (const r of c.rows) { const d = Math.hypot(r[1] - lat, (r[2] - lon) * Math.cos(lat * Math.PI / 180)); if (d < best) { best = d; zone = c.zones[r[6]] ?? null; } }
  return zone;
}

/** Finds a city, "city, country", "city, state" or "latitude, longitude". A word that it does not know stops it, so no other place is taken in silence. */
export function resolve(text: string, cities: Cities): Place {
  const t = clean(text, 300).replace(/\bwashington,? d\.? ?c\b\.?/i, 'Washington, DC');
  if (!t) throw new InputError('Give "location", for example Tokyo or Austin, Texas.');
  const at = /^\(?\s*(-?\d{1,2}(?:\.\d+)?)\s*°?\s*([NS])?\s*[,\s]\s*(-?\d{1,3}(?:\.\d+)?)\s*°?\s*([EW])?\s*\)?$/i.exec(t);
  if (at) {
    if ((at[2] && at[1].startsWith('-')) || (at[4] && at[3].startsWith('-'))) throw new InputError('Give a minus sign or a letter such as S, not both.');
    const lat = Number(at[1]) * (/s/i.test(at[2] ?? '') ? -1 : 1), lon = Number(at[3]) * (/w/i.test(at[4] ?? '') ? -1 : 1);
    if (Math.abs(lat) > 90 || Math.abs(lon) > 180) throw new InputError('This is not a latitude and a longitude.');
    return { name: `${lat}, ${lon}`, lat, lon, country: '', region: '', zone: nearZone(lat, lon, cities), also: null };
  }
  const whole = [t];
  let asked = whole;
  // The network can put a whole question here.
  if (/\?|\b(what|will|is|are|how|give|did|was|forecast|weather|storm|temperature)\b/i.test(t)) {
    const m = [...t.matchAll(/\b(?:in|for|at|near|over|hit|affect|of)\s+(?:the\s+)?(\p{Lu}[\p{L}.'’-]*(?:[ ,]+(?:de|del|la|le|of|the|\p{Lu}[\p{L}.'’-]*))*)/gu)].map((x) => {
      const more = /^\s*,\s*(\p{L}+)(?: (\p{L}+))?/u.exec(t.slice(x.index + x[0].length));
      if (!more || /^(today|tonight|tomorrow|now|please|next|over|on|this|for|in|within|during|and|or|will|is|what|how|from|by)$/i.test(more[1])) return x[1];
      const two = `${more[1]} ${more[2] ?? ''}`.trim();
      return `${x[1]}, ${more[2] && (countryOf(two) || stateOf(two)) ? two : more[1]}`;
    }).filter((x) => !/^(january|february|march|april|may|june|july|august|september|october|november|december|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/i.test(x));
    if (!m.length) throw new InputError('No place was found in this text. Give only the place, for example "Austin, Texas".');
    // "Austin in Texas" is one place.
    asked = m.reduce<string[]>((a, x) => { if (a.length && !a.at(-1)!.includes(',') && (stateOf(x) || countryOf(x) || NATION[plain(x)])) a[a.length - 1] += `, ${x}`; else a.push(x); return a; }, []);
  }
  const b = book(cities);
  const find = (name: string, rest: string[]) => {
    const k = plain(name);
    let rows = b.get(ALIAS[k] ?? k) ?? b.get(k) ?? b.get(`${k} city`) ?? b.get(k.replace(/^st /, 'saint ')) ?? [];
    for (const word of rest) {
      const state = stateOf(word), country = countryOf(word), nation = NATION[plain(word)];
      if (nation) { rows = rows.filter((r) => r[3] === 'GB' && r[4] === nation); continue; }
      if (!state && !country) return null;
      // "CA" and "GA" are a state and a country, so either may fit.
      rows = rows.filter((r) => (country && r[3] === country) || (state && r[3] === 'US' && r[4] === state));
    }
    return rows.length ? rows : null;
  };
  const label = (r: Row) => `${r[0]}, ${r[3] === 'US' ? `${r[4]}, ` : ''}${r[3]}`;
  const all: Row[][] = [];
  for (const one of asked) {
    let rows: Row[] | null = null;
    const parts = one.split(',').map((s) => s.trim()).filter(Boolean);
    rows = parts.length ? find(parts[0], parts.slice(1)) : null;
    const w = one.split(/\s+/);
    if (parts.length === 1) for (let n = w.length - 1; n > 0 && !rows; n--) rows = find(w.slice(0, n).join(' '), [w.slice(n).join(' ')]);
    if (rows) all.push([...rows].sort((x, y) => y[5] - x[5]));
    // "Paris and London": the second name must not be lost.
    const also = rows && asked !== whole ? new RegExp(`${esc(one)}\\s*(?:and|or|&|vs\\.?|versus)\\s+(?:in |at )?(\\p{Lu}[\\p{L}'’-]*(?: \\p{Lu}[\\p{L}'’-]*)?)`, 'u').exec(t)?.[1] : null;
    const second = also ? find(also, []) ?? find(also.split(' ')[0], []) : null;
    if (second) all.push([...second].sort((x, y) => y[5] - x[5]));
  }
  if (new Set(all.map((r) => label(r[0]))).size > 1) throw new InputError(`More than one place was named: ${all.map((r) => label(r[0])).join(' and ')}. Ask for one at a time.`);
  if (!all.length) throw new InputError(`No place "${clean(t, 60)}" is in the list of cities with at least 15,000 people. Give a larger city nearby, or "latitude, longitude".`);
  const [top, next] = all[0];
  return { name: label(top), lat: top[1], lon: top[2], country: top[3], region: top[4], zone: cities.zones[top[6]] ?? null, also: next && next[5] * 20 > top[5] ? label(next) : null };
}
export const which = (p: Place) => p.also ? ` There is also ${p.also}; add the country or state if you meant that one.` : '';

/** The date in a time zone. */
export const localDay = (ms: number, zone: string | null) => new Intl.DateTimeFormat('en-CA', { timeZone: zone ?? 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' }).format(ms);
/** The moment of a local clock time. */
export function moment(day: string, clock: string, zone: string): number {
  const guess = Date.parse(`${day}T${clock}Z`);
  const off = (ms: number) => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }).formatToParts(ms).map((x) => [x.type, Number(x.value)])); return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - Math.floor(ms / 60000) * 60000; };
  return guess - off(guess - off(guess));
}
