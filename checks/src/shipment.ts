import { shareTerms } from './terms.ts';
import { InputError, UpstreamError, clean, type Answer } from './errors.ts';
import { list, plain, round } from './get.ts';
import { load, type Item } from './news.ts';
import { countryOf, locate, type Cities, type Place } from './place.ts';
import type { Open } from './price.ts';
import { BASE, CARRIERS, CAUSES, GOODS, HOLIDAYS, MODES, SHORT_SEA, type Base, type Mode } from './shipment-data.ts';
import { storm } from './weather.ts';

/*
 * The chance that a shipment comes late. It starts from a published share of late arrivals for this kind of transport, and then each
 * factor moves it by a fixed step that the answer shows. The steps are our own choice, and the answer says so.
 */
type Factor = { name: string; step: number; why: string; short?: string; url?: string };
const DAY = 86_400_000, logit = (p: number) => Math.log(p / (1 - p)), back = (x: number) => 1 / (1 + Math.exp(-x));
/** A trip inside one town: no line, no port and no customs. */
const NEAR = /\b(?:nearby|around the corner|(?:same|across|in) (?:the )?(?:city|town)|local (?:shop|store|pharmacy|restaurant|delivery|courier|florist|bakery))\b/i;
export const modeOf = (t: string): Mode => { const m = MODES.find(([, re]) => re.test(t))?.[0] ?? 'unknown'; return (m === 'unknown' || m === 'parcel' || m === 'road') && NEAR.test(t) && !lane(t).length && !/\bfrom\b.+\bto\b/i.test(t) && !/\b(?:overseas|abroad|import\w*|international)\b/i.test(t) ? 'local' : m; };
const KIND = 'Container|Shipment|Vessel|Freight|Ocean|Air|Parcel|Package|Truckload|Truck|Pallets?|Cargo|Order|UPS|FedEx|DHL|USPS|Maersk|MSC|Express|Lane|Route|Is|Will|From|LTL|FTL|FCL|LCL|PO';
const SEAS = /\b(?:(?:North|South|Trans)[ -]?)?(?:Baltic|Atlantic|Pacific|Mediterranean|Adriatic|Caribbean|Black Sea|North Sea|Red Sea|Indian Ocean|Arctic)(?: (?:Sea|Ocean))?\b(?! (?:City|Beach|Palisades|Grove|Heights|Highlands))/g;
/** The ends of a lane: "from X to Y", "supplier in X, delivery to Y", "arriving Y", "at the port of Y". */
export function lane(text: string): string[] {
  // Port codes such as (NLRTM) stand between the two names, and a sea is not a town.
  const t = ` ${text.replace(/\s*\([A-Z]{2}\s?[A-Z]{3}\)/g, '').replace(SEAS, (x) => x.toLowerCase()).replace(/[?.!]+\s*$/, '')}`, stop = '(?=\\s*(?:$|[;:?!()|]|\\.(?:\\s|$)|,|\\s\\p{Ll}|\\s-|\\s\\d))', name = `((?:[Tt]he\\s+)?(?:[Pp]ort\\s+of\\s+)?(?!(?:${KIND})\\b)\\p{Lu}[\\p{L}.'-]*(?:\\s+(?!(?:${KIND})\\b)\\p{Lu}[\\p{L}.'-]*){0,3}(?:,\\s*\\p{Lu}[\\p{L}.'-]*(?:\\s+\\p{Lu}[\\p{L}.'-]*){0,2})?)`, tidy = (x: string) => x.replace(/^(?:the\s+)?port of\s+/i, '').trim();
  const via = new RegExp(`(?<![\\p{L}])${name}\\s+via\\s+.{2,60}?\\s(?:to|->)\\s+${name}${stop}`, 'u').exec(t); if (via) return [via[1]!, via[2]!].map(tidy);
  const two = new RegExp(`(?<![\\p{L}])${name}\\s*(?:->|→|–|—|\\s-\\s|\\s(?:[Tt]o|TO)\\s)\\s*${name}${stop}`, 'u').exec(t); if (two) return [two[1]!, two[2]!].map(tidy);
  const from = new RegExp(`\\b(?:from|in|leaving|departing|origin:?)\\s+${name}${stop}`, 'u').exec(t)?.[1], to = new RegExp(`\\b(?:to|into|at|through|via|for|arriving|arriving in|destination:?|bound for)\\s+${name}${stop}`, 'u').exec(t)?.[1];
  return [...new Set([from, to].filter((x): x is string => !!x).map(tidy))].filter((x) => !/^(?:January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\b/.test(x));
}
/** The canals that ships use between these two places. We know it only when both ends are known. */
export function canals(p: { lat: number; lon: number }[]): string[] {
  if (p.length !== 2) return [];
  const side = (x: { lat: number; lon: number }) => x.lon < -100 || (x.lat < 8 && x.lon < -69) || (x.lat < 18 && x.lon < -94) ? 'west' : x.lon < -30 ? 'east' : x.lon < 42 ? 'europe' : 'asia', s = p.map(side).sort().join(' ');
  return s === 'asia europe' ? ['Suez', 'Red Sea'] : ['asia east', 'east west', 'europe west'].includes(s) ? ['Panama Canal'] : [];
}
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
/** The first day that the text names, if it is one. */
/** "leaving in early February 2027" names no day, and the weather of the next 72 hours says nothing about it. */
export function monthAhead(text: string, now: number): number | null {
  const m = /\b(?:in|during|for|early|mid|late|by|of|next)[\s-]+(?:in\s+)?(january|february|march|april|may|june|july|august|september|october|november|december)\b(?!\s+\d{1,2}\b)(?:,?\s+(20\d\d))?/i.exec(text); if (!m) return null;
  const at = new Date(now), k = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'].indexOf(m[1]!.toLowerCase()), y = m[2] ? +m[2] : at.getUTCFullYear() + (k < at.getUTCMonth() ? 1 : 0), t = Date.UTC(y, k, /\blate\b/i.test(m[0]) ? 25 : /\bmid\b/i.test(m[0]) ? 15 : /\bearly\b/i.test(m[0]) ? 5 : 15);
  return k === at.getUTCMonth() && y === at.getUTCFullYear() || t <= now ? null : t;
}
export function dayIn(text: string, now: number): number | null {
  const found: { at: number; t: number }[] = [], add = (at: number, y: number, m: number, d: number) => { const x = new Date(Date.UTC(y, m, d)); if (x.getUTCMonth() === m && x.getUTCDate() === d) found.push({ at, t: x.getTime() }); }, names = '(jan|feb|mar|apr|may|june?|july?|aug|sept?|oct|nov|dec)[a-z]*\\.?', year = (y: string | undefined, m: number, d: number) => { const n = new Date(now).getUTCFullYear(); return y ? +y : Date.UTC(n, m, d) < now - 60 * DAY ? n + 1 : n; }, month = (x: string) => MONTHS.indexOf(x.slice(0, 3).toLowerCase());
  for (const m of text.matchAll(/\b(20\d\d)-(\d\d)-(\d\d)\b/g)) add(m.index, +m[1]!, +m[2]! - 1, +m[3]!);
  for (const m of text.matchAll(new RegExp(`\\b${names}\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?:,?\\s+(20\\d\\d))?`, 'gi'))) add(m.index, year(m[3], month(m[1]!), +m[2]!), month(m[1]!), +m[2]!);
  for (const m of text.matchAll(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+${names}(?:,?\\s+(20\\d\\d))?\\b`, 'gi'))) add(m.index, year(m[3], month(m[2]!), +m[1]!), month(m[2]!), +m[1]!);
  return found.sort((x, y) => x.at - y.at)[0]?.t ?? null;
}
/** The share of the named carrier, or else of the whole kind of transport. */
export function baseOf(mode: Mode, text: string): Base {
  const b = mode === 'ocean' && /\b(?:ferr(?:y|ies)|ro-?ro|short[ -]sea)\b/i.test(text) ? SHORT_SEA : BASE[mode], c = CARRIERS.filter((x) => x.mode === mode && x.re.test(text));
  return c.length === 1 ? { ...b, late: round(1 - c[0]!.ok / 100, 3), what: `${c[0]!.name}`, say: `${b.say.replace(/, so about.*$/, '.')} ${c[0]!.name} alone: ${c[0]!.ok}% on time, so ${round(100 - c[0]!.ok, 1)}% late.` } : b;
}
/** True when the only share that the sentence about the delay gives is this one. */
export function repeats(answer: string, p: number): boolean {
  const said = [...(/^[^.]*(?:\.\d[^.]*)*\b(?:risk|chance|probability|delay|late)\b[^.]*(?:\.\d[^.]*)*/i.exec(answer)?.[0] ?? '').matchAll(/(\d+(?:\.\d+)?)\s?%/g)].map((m) => Number(m[1]));
  return said.length > 0 && said.every((n) => n === Math.round(p * 100));
}
/** What the question itself says. It is told, not checked. */
const EFFECT: Record<string, string> = { 'customs problem': 'the goods wait until the papers are cleared', congestion: 'ships and trucks wait for a free place', strike: 'cargo stands still until it ends', 'missed connection': 'the goods wait for the next departure', 'change of ship on the way': 'a late first ship can miss the second', 'already behind': 'lost time is seldom made up', 'peak season': 'space and staff are short' };
const TOLD: [RegExp, string, number][] = [[/\b(?:customs (?:hold|backlog|delay|inspection|exam)|held (?:at|by|in) customs|missing (?:documents?|paperwork))\b/i, 'customs problem', 2.5], [/\b(?:port )?congest(?:ion|ed)|(?<!customs )\bbacklog\b|\bqueue of (?:ships|vessels)\b/i, 'congestion', 0.7], [/\b(?:strike|walkout|lockout|industrial action)\b/i, 'strike', 1.6], [/\b(?:blizzard|hurricane|typhoon|snowstorm|winter storm|storm|flood(?:ing)?|gale|icing|freezing spray)\b/i, 'bad weather', 1.2], [/\b(?:rolled|missed (?:the )?(?:connection|vessel|cutoff))\b/i, 'missed connection', 1.4], [/\btrans-?ship?ments?\b/i, 'change of ship on the way', 0.4], [/\b(?:already (?:late|delayed)|behind schedule|no (?:scan|update) (?:for|in|since))\b/i, 'already behind', 3.5], [/\b(?:peak season|holiday season|christmas rush)\b/i, 'peak season', 0.4]];

export async function shipment(q: { shipment: string }, cities: Cities, now = Date.now(), open: Open = new Map()): Promise<Answer> {
  const text = clean(q.shipment, 2000); if (!text.replace(/\W/g, '')) throw new InputError('Give "shipment": the kind of transport and the lane, for example "container from Shanghai to Rotterdam, arriving next week".');
  const mode = modeOf(text), base = baseOf(mode, text), ends = lane(text), places = (await Promise.all(ends.map((e) => locate(e, cities, open).catch((x) => { if (x instanceof InputError || x instanceof UpstreamError) return null; throw x; })))).filter((p): p is Place => !!p), factors: Factor[] = [], notes: string[] = [];
  const named = dayIn(text, now) ?? monthAhead(text, now), when = named !== null && named > now ? named : now, soon = when - now < 5 * DAY;
  const light = [...text.matchAll(/\b(?:open port|normal|low|light|clear) (?:port )?congestion\b|\bcongestion(?: status| level)?(?: is|:)? (?:normal|low|light|clear|none|open)\b/gi)]; // "congestion low" is no congestion, at that place only
  for (const [re, name, step] of TOLD) { const said = [...text.matchAll(new RegExp(re.source, 'gi'))].filter((x) => !(name === 'congestion' && light.some((l) => x.index >= l.index && x.index < l.index + l[0].length)) && !/\b(?:no|not|without)\s+(?:\w+\s+){0,2}$/i.test(text.slice(0, x.index))), m = said[0]; if (m) factors.push({ name, step, why: `your question says "${m[0]}"; we did not check it`, short: `${list([...new Set(said.map((x) => x[0].toLowerCase()))].slice(0, 2))}, ${name === 'bad weather' ? (mode === 'ocean' ? 'which can slow a ship down or keep it outside the port' : 'which can close roads and hubs') : `so ${EFFECT[name] ?? 'time is lost'}`}` }); }
  // Good conditions that the question gives count too, and then they are the weather that it asks about.
  const calm = /\b(?:calm (?:winds?|seas?|weather|conditions)|(?:clear|good|fair|mild) (?:weather|skies|conditions)|light winds?|(?:sea|weather|wind)s?(?: conditions)?(?: is| are|:)? (?:normal|calm|fair)|normal (?:sea|weather)(?: conditions| state)|no (?:storms?|weather (?:risk|warnings?|alerts?)))\b/i.exec(text), free = /\b(?:open port|no|normal|low|light|clear) (?:port )?congestion\b|\bcongestion(?: status| level)?(?: is|:)? (?:normal|low|light|clear|none|open)\b|\b(?:open|free|available) berths?\b|(?<!\b(?:warehouse|roads?|highways?|motorways?|airport|hub|depot)(?: is| are)? )\b(?:uncongested|not congested)\b/i.exec(text), foul = factors.some((f) => f.name === 'bad weather');
  for (const m of [foul ? null : calm, factors.some((f) => f.name === 'congestion') ? null : free]) if (m && (/^no\b/i.test(m[0]) || !/\b(?:no|not|without|lack of|few)\s+(?:\w+\s+){0,2}$/i.test(text.slice(0, m.index)))) factors.push({ name: m === calm ? 'good weather' : 'no queue at the port', step: -0.5, why: `your question says "${m[0]}"; we did not check it`, short: m[0].toLowerCase() === 'uncongested' ? 'an uncongested port' : m[0].toLowerCase() });
  const lands = [...new Set([...places.map((p) => p.country), ...ends.map((e) => countryOf(e))].filter((c): c is string => !!c))];
  if (new Set(places.map((p) => p.country)).size > 1 && mode !== 'ocean') factors.push({ name: 'border', step: 0.3, why: 'the lane crosses a border, so customs can stop it' });
  for (const h of HOLIDAYS) if ((named !== null || /\b(?:today|tomorrow|now|this week|next week|currently)\b/i.test(text)) && when >= Date.parse(h.from) && when < Date.parse(h.to) + DAY && (!h.lands || h.lands.some((l) => lands.includes(l))) && (!h.modes || h.modes.includes(mode))) factors.push({ name: h.name, step: h.step, why: h.why, url: h.url });
  const today = Math.floor(now / DAY) * DAY, news = load(today - 20 * DAY, today, now).catch((x) => { if (x instanceof UpstreamError) return null; throw x; });
  const winds = await Promise.all((soon ? places : []).map((p) => storm({ location: `${p.lat}, ${p.lon}`, window_hours: '72' }, cities, now, open).catch((x) => { if (x instanceof InputError || x instanceof UpstreamError) return null; throw x; })));
  winds.forEach((w, i) => { const n = places[i]!.name; if (!w) { notes.push(`the weather of ${n} could not be read`); return; } const r = Number(w.risk_score), alerts = (w.official_alerts as string[] | null) ?? []; if (r >= 0.35 && !(calm && !foul && r < 0.6)) factors.push({ name: `weather at ${n}`, step: r >= 0.6 ? 0.8 : 0.4, short: `storm risk at ${n} in the next 72 hours`, why: `storm risk ${w.risk_level} in the next 72 hours${alerts.length ? `, official alerts: ${list(alerts.slice(0, 3))}` : ''}` }); else notes.push(`weather at ${n}: storm risk ${w.risk_level} in the next 72 hours`); });
  if (!soon && places.length) notes.push(`the weather: ${new Date(when).toISOString().slice(0, 10)} is too far ahead for a forecast`);
  // News of the last three weeks: a strike, a closure or an attack that names an end of the lane or a canal on the way.
  const ways = mode === 'ocean' ? canals(places) : [], where = [...new Set([...places.map((p) => p.name.split(',')[0]!), ...ways])], items = places.length ? await news : [];
  if (!items) notes.push('the news of the last three weeks could not be read');
  const of = (w: string, x: Item) => ` ${plain(`${x.story} ${x.text}`)} `.includes(` ${plain(w)} `) && /\b(?:strikes?|walkout|port|shipping|vessels?|ships?|canal|containers?|blockade|freight|cargo|tankers?|customs|airport|railway)\b/i.test(x.text) && /\b(?:strikes?|walkout|clos(?:e[sd]?|ure)|suspend\w*|halt\w*|disrupt\w*|delay\w*|block\w*|attack\w*|sinks?|sank|sinking|colli\w+|collaps\w+|fire|explo\w+|seiz\w+|congest\w+|cancel\w*|ground(?:ed|ing)|derail\w*)\b/i.test(x.text) && !/\b(?:air|missile|drone) ?strikes?\b/i.test(x.text), used = new Set<Item>();
  for (const w of where) { const x = (items ?? []).filter((i) => of(w, i) && !used.has(i)).sort((a, b) => b.day.localeCompare(a.day))[0]; if (x) { used.add(x); factors.push({ name: `news about ${w}`, step: 0.3, why: `${x.day}, ${x.paper}: ${clean(x.text, 200)}`, url: x.url }); } }
  if (items && where.length && !used.size) notes.push(`news of the last three weeks: nothing about ports, ships or strikes for ${list(where)}`);
  // A share that the question gives, with its own steps, is the answer that was asked for. Ours stands beside it.
  const own = shareTerms(text), ours = round(back(logit(base.late) + factors.reduce((n, f) => n + f.step, 0)), 2), p = own?.p ?? ours, risk = p >= 0.9 ? 'severe' : p >= 0.65 ? 'high' : p >= 0.25 ? 'moderate' : 'low', sources = [...new Set([base.url, ...factors.map((f) => f.url)].filter((x): x is string => !!x))], code = /\b(?=[A-Z0-9]*\d)[A-Z]{3}[UJZ]\d{6,7}\b|\b1Z[0-9A-Z]{16}\b|\b\d{12,22}\b/.exec(text)?.[0];
  // A cause that the question rules out is not named again.
  const causes = (base === SHORT_SEA ? ['gales', 'a full berth', 'a technical fault of the ship'] : CAUSES[mode]).filter((c) => !(factors.some((f) => f.name === 'good weather') && /weather|gales/.test(c)) && !(factors.some((f) => f.name === 'no queue at the port') && /queue|full berth/.test(c)));
  const gain = (n: number) => { const x = Math.round((back(logit(base.late) + n) - base.late) * 100); return `${x < 0 ? '' : '+'}${x} point${Math.abs(x) === 1 ? '' : 's'}`; }, goods = GOODS.filter(([re]) => re.test(text)).map(([, w]) => w), up = factors.filter((f) => f.step > 0).sort((a, b) => b.step - a.step), down = factors.filter((f) => f.step < 0);
  const told = factors.map((f) => `${f.name} (${gain(f.step)} alone): ${f.why}${f.url ? ` ${f.url}` : ''}`), summary = `${risk[0]!.toUpperCase()}${risk.slice(1)} risk: about ${Math.round(p * 100)}% to come late${ends.length > 1 ? ` on ${ends.join(' to ')}` : ends.length ? ` for ${ends[0]}` : ''}${own ? `, by the numbers in your question: ${own.say}` : ''}. ${own ? `Our own estimate from public figures, without your share, is ${Math.round(ours * 100)}%` : up.length ? `Main reason beside the usual share of ${Math.round(base.late * 100)}%: ${up[0]!.name}` : down.length ? `The conditions in your question are in its favour: ${list(down.map((f) => f.name))}` : `This is the usual share for ${base.what}`}.`;
  return { status: 'estimated', risk_level: risk, delay_probability: p, factors: [...factors.map((f) => `${f.name}: ${f.why}`), ...goods, ...(up.length ? [] : [`usual causes: ${list(causes)}`])], summary, base_rate: base.late, mode, lane: ends, read_from_question: own ? 'share' : null, sources, source: 'Published on-time figures, MET Norway and US National Weather Service, current events on Wikipedia', as_of: new Date(now).toISOString(),
    // The steps of the number, for a reader who wants to check it. In the answer they hid the result.
    estimate_basis: `${told.length ? `Added: ${told.join('; ')}. ` : ''}Start: ${base.say}${base.url ? ` ${base.url} .` : ''} ${notes.length ? `Read, and nothing added: ${notes.join('; ')}. ` : ''}${ends.length > places.length ? 'Not each end of the lane was found on our map. ' : ''}${base.advice} The size of each step is our own choice. Moderate is 25% to 65%, high goes up to 90%.`,
    answer: own ? `${summary} ${base.advice}` : `${risk[0]!.toUpperCase()}${risk.slice(1)} risk of delay: about ${Math.round(p * 100)}%${ends.length > 1 ? ` on ${ends.join(' to ')}` : ends.length ? ` for ${ends[0]}` : ''}. ${factors.length ? `Main factors: ${[...up, ...down].slice(0, 3).map((f) => f.short ?? `${f.name} (${clean(f.why, 140)})`).join('; ')}. ` : mode === 'local' ? 'A short local delivery has no customs and no change of carrier. ' : `This is the usual share for ${base.what}. `}${up.length ? '' : `What can still delay it: ${list(causes, 'or')}. `}${goods.length && mode !== 'local' ? `${goods.map((g) => `${g[0]!.toUpperCase()}${g.slice(1)}`).join('. ')}. ` : ''}${code ? `We cannot see the tracking of ${code}. ` : ''}${mode === 'ocean' && base !== SHORT_SEA ? '' : `${base.advice} `}This is an estimate${factors.some((f) => f.why.startsWith('your question says')) ? '; the conditions come from your question, and we did not check them' : ', not a tracking result'}.` };
}
