import { InputError, clean } from './errors.ts';
import { grabJson, plain, round } from './get.ts';
import { cached, esc, type Open } from './price.ts';

/** name, latitude, longitude, country, first-level region, thousands of people, index into `zones` */
export type Row = [string, number, number, string, string, number, number];
export type Cities = { zones: string[]; rows: Row[] };
export type Place = { name: string; lat: number; lon: number; country: string; region: string; zone: string | null; also: string | null; /** Set when a whole state or country was named, and this is only its largest city. */ area?: string; /** Said after the answer: where the place came from, and how large it is. */ note?: string };
/** A place that is not in our list of cities. A map can still know it. */
export class UnknownPlace extends InputError { asked: string; constructor(asked: string) { super(`No place "${clean(asked, 60)}" was found. Give a larger city nearby, or "latitude, longitude".`); this.asked = asked; } }

const STATES: Record<string, string> = Object.fromEntries('AL Alabama,AK Alaska,AZ Arizona,AR Arkansas,CA California,CO Colorado,CT Connecticut,DE Delaware,DC District of Columbia,FL Florida,GA Georgia,HI Hawaii,ID Idaho,IL Illinois,IN Indiana,IA Iowa,KS Kansas,KY Kentucky,LA Louisiana,ME Maine,MD Maryland,MA Massachusetts,MI Michigan,MN Minnesota,MS Mississippi,MO Missouri,MT Montana,NE Nebraska,NV Nevada,NH New Hampshire,NJ New Jersey,NM New Mexico,NY New York,NC North Carolina,ND North Dakota,OH Ohio,OK Oklahoma,OR Oregon,PA Pennsylvania,RI Rhode Island,SC South Carolina,SD South Dakota,TN Tennessee,TX Texas,UT Utah,VT Vermont,VA Virginia,WA Washington,WV West Virginia,WI Wisconsin,WY Wyoming'.split(',').map((s) => [plain(s.slice(3)), s.slice(0, 2)]));
const CODES = new Set(Object.values(STATES));
const COUNTRY: Record<string, string> = { uk: 'GB', 'great britain': 'GB', usa: 'US', 'u s': 'US', 'u s a': 'US', america: 'US', uae: 'AE', turkey: 'TR', 'czech republic': 'CZ', holland: 'NL', 'the netherlands': 'NL', korea: 'KR', 'republic of korea': 'KR', 'the republic of korea': 'KR', 'hong kong': 'HK', macau: 'MO', burma: 'MM', myanmar: 'MM', 'democratic republic of the congo': 'CD', 'republic of the congo': 'CG', palestine: 'PS', macao: 'MO', 'cape verde': 'CV', 'ivory coast': 'CI' };
const NATION: Record<string, string> = { england: 'ENG', scotland: 'SCT', wales: 'WLS', 'northern ireland': 'NIR' };
const ALIAS: Record<string, string> = { 'port elizabeth': 'gqeberha', 'new york': 'new york city', nyc: 'new york city', la: 'los angeles', sf: 'san francisco', bombay: 'mumbai', calcutta: 'kolkata', madras: 'chennai', bangalore: 'bengaluru', saigon: 'ho chi minh city', 'quebec city': 'quebec', kiev: 'kyiv', peking: 'beijing', delhi: 'delhi', 'mexico': 'mexico city', cologne: 'koln' };

/** Large regions, each with cities that stand for its parts. Without this, "US Midwest" is the small town of Midwest in Wyoming. */
export const REGIONS: Record<string, string[]> = Object.fromEntries(`midwest|midwestern:Chicago, Illinois;Minneapolis, Minnesota;Kansas City, Missouri;Columbus, Ohio
northeast|northeastern:New York City;Boston, Massachusetts;Philadelphia, Pennsylvania;Buffalo, New York
southeast|southeastern:Atlanta, Georgia;Miami, Florida;Charlotte, North Carolina;Nashville, Tennessee
southwest|southwestern:Phoenix, Arizona;Las Vegas, Nevada;Albuquerque, New Mexico;El Paso, Texas
pacific northwest|northwest:Seattle, Washington;Portland, Oregon;Spokane, Washington;Boise, Idaho
mid atlantic:Philadelphia, Pennsylvania;Washington, DC;Baltimore, Maryland;Richmond, Virginia
new england:Boston, Massachusetts;Hartford, Connecticut;Portland, Maine;Burlington, Vermont
great plains|central plains:Oklahoma City, Oklahoma;Omaha, Nebraska;Wichita, Kansas;Rapid City, South Dakota
tornado alley:Dallas, Texas;Oklahoma City, Oklahoma;Wichita, Kansas;Omaha, Nebraska
gulf coast:Houston, Texas;New Orleans, Louisiana;Mobile, Alabama;Tampa, Florida
east coast|eastern seaboard:New York City;Boston, Massachusetts;Norfolk, Virginia;Miami, Florida
west coast:Los Angeles, California;San Francisco, California;Portland, Oregon;Seattle, Washington
great lakes:Chicago, Illinois;Detroit, Michigan;Cleveland, Ohio;Buffalo, New York
northern california:San Francisco, California;Sacramento, California;Redding, California
southern california:Los Angeles, California;San Diego, California;Riverside, California
gulf coast of florida|florida gulf coast|west coast of florida:Tampa, Florida;Fort Myers, Florida;Pensacola, Florida
florida panhandle|panhandle of florida:Pensacola, Florida;Panama City, Florida;Tallahassee, Florida
south florida|southern florida:Miami, Florida;West Palm Beach, Florida;Key West, Florida
gulf coast of texas|texas gulf coast|texas coast:Houston, Texas;Corpus Christi, Texas;Galveston, Texas
caribbean:Santo Domingo, Dominican Republic;San Juan, Puerto Rico;Kingston, Jamaica;Port-au-Prince, Haiti`.split('\n').flatMap((l) => { const [names, list] = l.split(':'); return names.split('|').map((n) => [n, list.split(';')]); }));
const US = '(?:us|u s|usa|u s a|united states|american)';
/** The region that is named, with its cities. A longer name with other words in it, such as "Midwest City, Oklahoma", is not a region. */
export function regionIn(text: string): { name: string; cities: string[] } | null {
  const t = plain(text), any = Object.keys(REGIONS).sort((a, b) => b.length - a.length).join('|');
  const one = `(?:the )?(?:${US} )?(${any})(?: (?:region|area|states|coastline))?(?: (?:of|in) (?:the )?${US})?(?: ${US})?`;
  const m = new RegExp(`^${one}$`).exec(t) ?? new RegExp(`\\b(?:in|for|at|near|over|across|along|on|hit|hitting|affect|affecting|threaten|threatening) ${one}(?= (?:today|tonight|tomorrow|now|right now|next|(?:over|in|within|during|for) (?:the )?(?:next|coming)|this (?:week|weekend|morning|afternoon|evening))\\b|$)`).exec(t);
  return m ? { name: m[1].replace(/\b(?!of\b)[a-z]/g, (c) => c.toUpperCase()), cities: REGIONS[m[1]] } : null;
}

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
      if (name && name !== cc && !codes.has(plain(name)) && !['EU', 'UN', 'EZ', 'XA', 'XB', 'QO', 'ZZ', 'UK'].includes(cc)) { codes.set(plain(name), cc); const short = plain(name.replace(/\s*\(.*$/, '')); if (short && !codes.has(short)) codes.set(short, cc); } // "Falkland Islands (Islas Malvinas)"
    }
  }
  const t = plain(text);
  // The list says "Trinidad & Tobago", and people write "and".
  return codes.get(t) ?? codes.get(t.replace(/ and /g, ' ')) ?? (/^[a-z]{2}$/.test(t) && [...codes.values()].includes(t.toUpperCase()) ? t.toUpperCase() : null);
}
/** "Boise Mountains area of Idaho" is the area "boise mountains" in ID. Null when no state is named, or nothing else is. */
export function areaIn(text: string): { name: string; state: string } | null {
  const t = plain(text);
  if (STATES[t]) return null; // "West Virginia" is not the west of Virginia
  const long = Object.keys(STATES).sort((a, b) => b.length - a.length).find((s) => t.endsWith(` ${s}`)), code = (/[,\s]([A-Z]{2})\s*$/.exec(text) ?? /,\s*([a-z]{2})\s*$/.exec(text))?.[1].toUpperCase();
  const state = long ? STATES[long] : code && CODES.has(code) ? code : null;
  if (!state) return null;
  const name = t.slice(0, -(long ?? code!).length).trim().replace(/ (?:of|in)$/, '').replace(/ (?:area|region|zone)$/, '').replace(/^the /, '').replace(/^(?:area|region) of (?:the )?/, '').trim();
  return name ? { name, state } : null;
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
export function nearZone(lat: number, lon: number, c: Cities): string | null {
  let best = 3, zone: string | null = null;
  for (const r of c.rows) { const d = Math.hypot(r[1] - lat, (r[2] - lon) * Math.cos(lat * Math.PI / 180)); if (d < best) { best = d; zone = c.zones[r[6]] ?? null; } }
  return zone;
}

/** Finds a city, "city, country", "city, state" or "latitude, longitude". A word that it does not know stops it, so no other place is taken in silence. */
export function resolve(text: string, cities: Cities): Place {
  const t = clean(text, 300).replace(/\bwashington,? d\.? ?c\b\.?/i, 'Washington, DC');
  if (!t) throw new InputError('Give "location", for example Tokyo or Austin, Texas.');
  // With its label, a number can stand first or last.
  const axis = (names: string) => new RegExp(`\\b(?:${names})\\b\\s*[:=]?\\s*(-?\\d{1,3}(?:\\.\\d+)?\\s*°?\\s*[NSEW]?)(?![\\w.])`, 'i').exec(t)?.[1].trim();
  if ([/\blat(?:itude)?\b/gi, /\b(?:lon|lng|long|longitude)\b/gi].some((r) => (t.match(r) ?? []).length > 1 && /\d/.test(t))) throw new InputError('Give one latitude and one longitude.');
  const [la, lo] = [axis('lat|latitude'), axis('lon|lng|long|longitude')];
  const at = /^\(?\s*(-?\d{1,2}(?:\.\d+)?)\s*°?\s*([NS])?\s*[,\s]\s*(-?\d{1,3}(?:\.\d+)?)\s*°?\s*([EW])?\s*\)?$/i.exec(la && lo ? `${la}, ${lo}` : t.replace(/^\(?\s*lat(?:itude)?\s*[:=]?\s*(?=-?\d)/i, '').replace(/([,\s])\s*(?:lon|lng|long|longitude)\s*[:=]?\s*(?=-?\d)/i, '$1'));
  if (at) {
    if ((at[2] && at[1].startsWith('-')) || (at[4] && at[3].startsWith('-'))) throw new InputError('Give a minus sign or a letter such as S, not both.');
    const lat = Number(at[1]) * (/s/i.test(at[2] ?? '') ? -1 : 1), lon = Number(at[3]) * (/w/i.test(at[4] ?? '') ? -1 : 1);
    if (Math.abs(lat) > 90 || Math.abs(lon) > 180) throw new InputError('This is not a latitude and a longitude.');
    return { name: `${lat}, ${lon}`, lat, lon, country: '', region: '', zone: nearZone(lat, lon, cities), also: null };
  }
  // "40.9, -97.6 (fields near York, Nebraska)": an exact point is better than the words around it. Two points, or a box, are not one place.
  const points = [...t.matchAll(/(?<![\d.,-]\s?)(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)(?!\d|\s*°|\s*,\s*-?\d|\s*[NSEW]\b)/gi)], pairs = t.match(/(?<![\d.])-?\d{1,3}(?:\.\d+)?\s*,\s*-?\d{1,3}(?:\.\d+)?(?![\d.])/g) ?? [];
  if (points.length === 1 && pairs.length === 1 && Math.abs(Number(points[0]![1])) <= 90 && Math.abs(Number(points[0]![2])) <= 180) { const lat = Number(points[0]![1]), lon = Number(points[0]![2]); return { name: `${lat}, ${lon}`, lat, lon, country: '', region: '', zone: nearZone(lat, lon, cities), also: null }; }
  const wide = regionIn(t);
  if (wide) { const p = resolve(wide.cities[0], cities); return { ...p, also: null, note: `${wide.name} is a large region, and this is only for one city in it, ${p.name}. Other parts can be very different.` }; }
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
    let rows = b.get(ALIAS[k] ?? k) ?? b.get(k) ?? b.get(`${k} city`) ?? b.get(k.replace(/^st /, 'saint ')) ?? b.get(k.replace(/ city$/, '')) ?? [];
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
  /** A state or a country alone. "Florida" is also a small town in Uruguay, and nobody means that one. */
  const areaOf = (one: string): Row[] | null => {
    const k = plain(one), state = STATES[k], country = countryOf(one);
    if (['new york', 'washington', 'mexico'].includes(k)) return null;
    // "DE" is Delaware and Germany, so two letters count only when they are one thing.
    if (one.trim().length < 3) {
      if (country && CODES.has(one.trim().toUpperCase())) throw new InputError(`"${clean(one, 10)}" is a country and a US state. Write the name in full.`);
      if (!country || one.trim() !== one.trim().toUpperCase()) return null;
    }
    if (state && country) throw new InputError(`"${clean(one, 40)}" is a US state and a country. Name a city in the one that you mean.`);
    if (!state && !country) return null;
    if (country && (b.get(k) ?? []).some((r) => r[3] === country && r[5] >= 100)) return null; // Singapore is a city as well
    const inside = cities.rows.filter((r) => (state ? r[3] === 'US' && r[4] === state : r[3] === country));
    return inside.length ? [inside.reduce((x, y) => (y[5] > x[5] ? y : x))] : null;
  };
  const all: Row[][] = [];
  let area: string | undefined;
  for (const one of asked) {
    let rows: Row[] | null = null;
    // The port, the bay or the airport of a city has the weather of that city.
    const parts = one.replace(/^(?:the\s+)?(?:port of|city of|greater) (?=\p{Lu})/iu, (m) => (b.has(plain(one.split(',')[0])) ? m : '')).split(',').map((s) => s.trim()).filter(Boolean);
    if (parts.length && !b.has(plain(parts[0]))) parts[0] = parts[0].replace(/\s+(?:bay|harbou?r|(?:metro(?:politan)? )?area|(?:international )?airport)$/i, '');
    const whole_ = parts.length === 1 ? areaOf(parts[0]) : null;
    if (whole_) area = clean(parts[0], 40);
    rows = whole_ ?? (parts.length ? find(parts[0], parts.slice(1)) : null);
    const w = parts.join(', ').split(/\s+/);
    if (parts.length === 1) for (let n = w.length - 1; n > 0 && !rows; n--) rows = find(w.slice(0, n).join(' '), [w.slice(n).join(' ')]);
    if (rows) all.push([...rows].sort((x, y) => y[5] - x[5]));
    // "Paris and London": the second name must not be lost.
    const also = rows && asked !== whole ? new RegExp(`${esc(one)}\\s*(?:and|or|&|vs\\.?|versus)\\s+(?:in |at )?(\\p{Lu}[\\p{L}'’-]*(?: \\p{Lu}[\\p{L}'’-]*)?)`, 'u').exec(t)?.[1] : null;
    const second = also ? find(also, []) ?? find(also.split(' ')[0], []) : null;
    if (second) all.push([...second].sort((x, y) => y[5] - x[5]));
  }
  if (new Set(all.map((r) => label(r[0]))).size > 1) throw new InputError(`More than one place was named: ${all.map((r) => label(r[0])).join(' and ')}. Ask for one at a time.`);
  if (!all.length) throw new UnknownPlace(asked.length === 1 ? asked[0] : t);
  const [top, next] = all[0];
  return { name: label(top), lat: top[1], lon: top[2], country: top[3], region: top[4], zone: cities.zones[top[6]] ?? null, also: /^(washington|new york)$/i.test(asked[0].trim()) ? `the state of ${clean(asked[0].trim())}` : next && next[5] * 20 > top[5] ? label(next) : null, ...(area ? { area } : {}) };
}
export const which = (p: Place) => p.note ? ` ${p.note}` : p.area ? ` You asked about ${p.area}. It is too large for one answer, so this is only for its largest city, ${p.name}. Other parts can be very different.` : p.also ? ` There is also ${p.also}; add the country or state if you meant that one.` : '';

type Spot = { category: string; type: string; importance: number; lat: string; lon: string; display_name: string; boundingbox: string[]; address?: Record<string, string> };
/** "FARGO HECTOR INTL AP" and "Karachi Jinnah International Airport OPKC": the lists of weather stations shorten the name of an airport, and add its code. */
export function airportName(text: string): string {
  const t = clean(text, 120).replace(/\(\s*[A-Z]{4}\s*\)|(?<=\S\s+)\b[A-Z]{4}$/, (m, at) => (/\b(?:airport|intl|international|ap|arpt)\b/i.test(text) && !/^(?:INTL|ARPT|MUNI|RGNL)$/.test(m) && at > 0 ? '' : m)).trim();
  const full = t.replace(/\bintl?\b\.?/gi, 'International').replace(/\brgnl\b\.?/gi, 'Regional').replace(/\bmuni\b\.?/gi, 'Municipal').replace(/\b(?:ap|arpt)$/i, 'Airport');
  return /\bairport\b/i.test(full) ? full : /\b(?:International|Regional|Municipal)$/.test(full) ? `${full} Airport` : `${full} airport`;
}
/** Like `resolve`, and asks OpenStreetMap for a village, an island, a sea or an airport that is not in the list. */
export async function locate(text: string, cities: Cities, open: Open = new Map()): Promise<Place> {
  text = text.replace(/^\s*(?:central|downtown|inner)\s+(?=\p{Lu})/u, '');
  try { return resolve(text, cities); } catch (e) {
    if (!(e instanceof UnknownPlace)) throw e;
    // Five digits alone are a postal code of the United States.
    const q = /^\d{5}(?:-\d{4})?$/.test(e.asked.trim()) ? `${e.asked.trim().slice(0, 5)}, USA` : clean(e.asked, 120);
    const found = await cached(open, `osm ${q}`, 86_400, async () => (await grabJson<Spot[]>(`https://nominatim.openstreetmap.org/search?${new URLSearchParams({ q, format: 'jsonv2', limit: '3', addressdetails: '1', 'accept-language': 'en' })}`, {}, 12, 2, 1200, true)) ?? []);
    // A church or a shop can have the name of a region. Only a place on the map counts.
    // The map also returns names that only look alike: "Gaza City" gave a village in Tibet. Another name of a place counts only when the place is well known.
    const first = plain(q).split(' ').find((w) => w.length > 2 && !/^(?:the|mount|lake|river|saint|city|north|south|east|west|new)$/.test(w)) ?? plain(q);
    let s = found.find((x) => (['place', 'boundary', 'natural', 'aeroway'].includes(x.category) ? x.importance >= 0.1 : ['water', 'waterway', 'leisure', 'landuse'].includes(x.category) && x.importance >= 0.3) && (x.importance >= 0.3 || plain(x.display_name).includes(first)));
    // "Seattle-Tacoma" is no town on the map, but it is an airport.
    if (!s && !/^\d/.test(q) && !/\b(?:near|outside|close to|next to|around)\b/i.test(q)) {
      const port = airportName(q);
      s = (await cached(open, `osm ${port}`, 86_400, async () => (await grabJson<Spot[]>(`https://nominatim.openstreetmap.org/search?${new URLSearchParams({ q: port, format: 'jsonv2', limit: '3', addressdetails: '1', 'accept-language': 'en' })}`, {}, 12, 2, 1200, true)) ?? [])).find((x) => x.category === 'aeroway' && x.importance >= 0.1 && plain(x.display_name).includes(first));
    }
    if (!s) {
      const near = /\b(?:near|outside|close to|next to|around)\s+(?:the\s+)?(\S.*)$/i.exec(e.asked)?.[1]; if (!near) throw e;
      const p = await locate(near, cities, open); return { ...p, note: `We did not find "${clean(e.asked, 60)}" on the map, so this is for ${p.name}.${p.note ? ` ${p.note}` : ''}` };
    }
    const lat = round(Number(s.lat), 3), lon = round(Number(s.lon), 3), [south, north, west, east] = s.boundingbox.map(Number);
    if (![lat, lon].every(Number.isFinite)) throw e;
    const cc = (s.address?.country_code ?? '').toUpperCase(), name = clean(s.display_name.split(',')[0], 60);
    const large = north - south > 1.5 || east - west > 1.5;
    return {
      name: `${name}${cc ? `, ${cc}` : ''}`, lat, lon, country: cc, region: (s.address?.['ISO3166-2-lvl4'] ?? '').split('-')[1] ?? '', zone: nearZone(lat, lon, cities), also: null,
      note: `${large ? `${name} is large, and this is only for one point near its middle` : 'The point that we used is'} (${lat}, ${lon}${large ? '). Other parts can be very different.' : ').'} The map data is from OpenStreetMap contributors (ODbL).`,
    };
  }
}

/** The date in a time zone. */
export const localDay = (ms: number, zone: string | null) => new Intl.DateTimeFormat('en-CA', { timeZone: zone ?? 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' }).format(ms);
/** The moment of a local clock time. */
export function moment(day: string, clock: string, zone: string): number {
  const guess = Date.parse(`${day}T${clock}Z`);
  const off = (ms: number) => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }).formatToParts(ms).map((x) => [x.type, Number(x.value)])); return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - Math.floor(ms / 60000) * 60000; };
  return guess - off(guess - off(guess));
}

/** "Around the Suomenlinna sea fortress in Helsinki, Finland": the one town that stands with its country after "in", "near" or "at". Two such places, or a place left behind, give null. */
export function townAndLand(s: string): string | null {
  const W = String.raw`(?:St\.|\p{Lu}[\p{L}'’-]*)`, all = [...s.matchAll(new RegExp(String.raw`\b(?:in|near|at|around|outside|(?:cent(?:re|er)|heart|suburbs|streets|outskirts|harbou?r|old town) of)\s+(?:(?:central|downtown|northern|southern|eastern|western)\s+)?(${W}(?:\s+${W}){0,3}),\s+(${W}(?:\s+(?:${W}|of|and)){0,3})(?=\s|[?.,;!]|$)`, 'gu'))];
  // Another name after "in", "to" or "is" can be the place that is meant.
  if (all.length === 1 && /\b(?:in|to|for|is|at|near|around|outside|leaving)\s+(?!Celsius\b|Fahrenheit\b|[CF]\b)\p{Lu}\p{L}+/u.test(s.replace(all[0]![0], ' '))) return null;
  return all.length !== 1 || /\b(?:compared? (?:with|to)|versus|vs\.?|than in|from|not|instead of)\b\s+\p{Lu}/u.test(s) ? null : `${all[0]![1]}, ${all[0]![2]!.replace(/[.'’-]+$/, '')}`;
}
