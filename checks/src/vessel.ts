import { InputError, clean, type Answer } from './errors.ts';
import { grabJson, grabWiki, list, plain, round } from './get.ts';
import { ago, cached, minute, type Open } from './price.ts';

/*
 * Where a ship is, from the open AIS feed of Fintraffic (Finland, CC BY 4.0). It hears ships in the Baltic Sea near Finland only.
 * A dot on a map looks live, so the age of the report comes first. For a ship elsewhere we say who she is, and that we do not know where.
 */
type Ship = { mmsi: number; imo: number; name: string; callSign?: string; destination?: string; draught: number; eta: number; shipType: number };
type Spot = { features?: { geometry?: { coordinates?: [number, number] }; properties?: { sog: number; cog: number; heading: number; navStat: number; timestampExternal: number } }[] };
const API = 'https://meri.digitraffic.fi/api/ais/v1', HEAD = { headers: { 'Digitraffic-User': 'false-green-checks', 'accept-encoding': 'gzip' } };
/** The first three digits of an MMSI name the country of the radio licence. */
const LAND: Record<string, string> = Object.fromEntries(`Albania 201;Belgium 205;Cyprus 209 210 212;Germany 211 218;Denmark 219 220;Spain 224 225;France 226 227 228;Malta 215 229 248 249 256;Finland 230;United Kingdom 232 233 234 235;Gibraltar 236;Greece 237 239 240 241;Croatia 238;Netherlands 244 245 246;Italy 247;Ireland 250;Iceland 251;Luxembourg 253;Portugal 263;Madeira 255;Norway 257 258 259;Poland 261;Sweden 265 266;Turkey 271;Ukraine 272;Russia 273;Latvia 275;Estonia 276;Lithuania 277;Antigua and Barbuda 304 305;Bahamas 308 309 311;Bermuda 310;Canada 316;Cayman Islands 319;United States 303 338 366 367 368 369;Panama 351 352 353 354 355 356 357 370 371 372 373 374;Barbados 314;Saint Vincent and the Grenadines 375 376 377;China 412 413 414;Hong Kong 477;Taiwan 416;India 419;Iran 422;Japan 431 432;South Korea 440 441;Saudi Arabia 403;United Arab Emirates 470 471;Australia 503;Marshall Islands 538;New Zealand 512;Indonesia 525;Malaysia 533;Philippines 548;Singapore 563 564 565 566;Thailand 567;Vietnam 574;Comoros 620;Egypt 622;Liberia 636 637;Gabon 626;Cameroon 613;Cook Islands 518;Palau 511;Tuvalu 572;Vanuatu 576 577;Brazil 710;Argentina 701;Chile 725`.split(';').flatMap((x) => { const m = /^(\D+) ([\d ]+)$/.exec(x)!; return m[2]!.split(' ').map((n) => [n, m[1]!]); }));
export const imoOk = (n: string) => /^\d{7}$/.test(n) && [...n.slice(0, 6)].reduce((s, d, i) => s + Number(d) * (7 - i), 0) % 10 === Number(n[6]);
const KIND: Record<number, string> = { 3: 'fishing, towing or work vessel', 4: 'high-speed craft', 5: 'tug, pilot or rescue vessel', 6: 'passenger ship', 7: 'cargo ship', 8: 'tanker', 9: 'other type' };
const DOES = ['under way with engine', 'at anchor', 'not under command', 'with restricted movement', 'limited by her draught', 'moored', 'aground', 'fishing', 'under sail'];
/** "MSC ANNA (IMO 9777204)" has a number, "Where is the Finnmaid?" has a name. */
export function wanted(text: string): { mmsi: string | null; imo: string | null; name: string | null } {
  const imo = /\bIMO\D{0,12}(\d{7})(?!\d)/i.exec(text)?.[1] ?? /(?<!\d)(\d{7})(?!\d)/.exec(text)?.[1] ?? null, mmsi = /(?<!\d)([2-7]\d{8})(?!\d)/.exec(text)?.[1] ?? null;
  const named = /"([^"]{2,40})"/.exec(text)?.[1] ?? text.replace(/\b(?:IMO|MMSI)\b\D{0,12}\d*/gi, ' ').replace(/\d{7,}/g, ' ').replace(/[?.!,;:()].*$/s, (x) => (/^[?.!,;:()\s]*$/.test(x) ? '' : x.replace(/^[^\p{L}]*$/su, ''))).split(/[?!;:(,]/)[0]!
    .replace(/^\s*(?:please\s+)?(?:(?:what|where|give|show|find|track|report|locate)\b(?:\s+(?:is|are|me|us|the|current|latest|last|live|ais|reported|position|speed|heading|course|draft|draught|destination|location|and|of|for|to|declared|telemetry|status))*)\s*/i, '').replace(/^\s*(?:(?:the|of|for|vessel|ship|cargo|container|tanker|ferry|cruise|bulk carrier|m\/?v|m\/?t|m\/?s|s\/?s)\s+)+/i, '').replace(/\s+(?:right now|now|currently|today|at the moment|heading|located)\b.*$/i, '').trim();
  return { mmsi, imo, name: clean(named, 40).length > 1 && /\p{L}{2}/u.test(named) ? clean(named, 40) : null };
}
/** The time in an AIS message has no year. */
export function due(n: number, now: number): number | null {
  const mo = n >> 16 & 15, d = n >> 11 & 31, h = n >> 6 & 31, mi = n & 63; if (!mo || mo > 12 || !d || h > 23 || mi > 59 || d > new Date(Date.UTC(2028, mo, 0)).getUTCDate()) return null;
  const y = new Date(now).getUTCFullYear(); return [y - 1, y, y + 1].map((x) => Date.UTC(x, mo - 1, d, h, mi)).sort((a, b) => Math.abs(a - now) - Math.abs(b - now))[0]!;
}
type Claims = Record<string, { mainsnak?: { datavalue?: { value?: unknown } } }[]>;
/** Who the ship is, from Wikidata. It never has a position. */
async function known(w: { mmsi: string | null; imo: string | null; name: string | null }): Promise<{ name: string; about: string; imo: string | null; mmsi: string | null } | null> {
  const wiki = 'https://www.wikidata.org/w/api.php?format=json&', by = [w.imo && `P458=${w.imo}`, w.mmsi && `P587=${w.mmsi}`].filter(Boolean).join('|');
  const s = by ? (await grabWiki<{ query?: { search?: { title: string }[] } }>(`${wiki}${new URLSearchParams({ action: 'query', list: 'search', srlimit: '2', srprop: '', srsearch: `haswbstatement:${by}` })}`))?.query?.search?.map((x) => x.title)
    : (await grabWiki<{ search?: { id: string }[] }>(`${wiki}${new URLSearchParams({ action: 'wbsearchentities', search: w.name!, language: 'en', type: 'item', limit: '10' })}`))?.search?.map((x) => x.id);
  if (!s?.length) return null;
  const e = (await grabWiki<{ entities?: Record<string, { labels?: { en?: { value: string } }; descriptions?: { en?: { value: string } }; claims?: Claims }> }>(`${wiki}${new URLSearchParams({ action: 'wbgetentities', ids: s.join('|'), props: 'labels|descriptions|claims', languages: 'en' })}`))?.entities ?? {};
  const one = (c: Claims | undefined, p: string) => { const v = c?.[p]?.[0]?.mainsnak?.datavalue?.value; return typeof v === 'string' ? v : null; };
  const fit = s.map((i) => e[i]).filter((x) => x?.labels?.en && (by || ((x.claims?.P458 || x.claims?.P587) && plain(x.labels.en.value).replace(/^(ms|mv|mt|ss) /, '') === plain(w.name!).replace(/^(ms|mv|mt|ss) /, ''))));
  return fit.length === 1 ? { name: clean(fit[0]!.labels!.en!.value, 60), about: clean(fit[0]!.descriptions?.en?.value ?? '', 120), imo: one(fit[0]!.claims, 'P458'), mmsi: one(fit[0]!.claims, 'P587') } : null;
}

export async function vessel(q: { vessel: string }, open: Open = new Map(), now = Date.now()): Promise<Answer> {
  const text = clean(q.vessel, 2000), w = wanted(text); if (!text || (!w.mmsi && !w.imo && !w.name)) throw new InputError('Give "vessel": a name, a 9-digit MMSI or a 7-digit IMO number.');
  const base = { as_of: new Date(now).toISOString(), source: 'Fintraffic / digitraffic.fi, license CC BY 4.0; Wikidata (CC0) for the names of ships' }, none = { vessel: w.name ?? (w.imo ? `IMO ${w.imo}` : `MMSI ${w.mmsi}`), speed_knots: null, latitude: null, longitude: null, course_deg: null, observed_at: null };
  if (w.imo && !w.mmsi && !imoOk(w.imo)) return { ...base, status: 'wrong_number', ...none, answer: `${w.imo} is not an IMO number: its last digit does not fit the other six. No ship can have it, so any position for it would be made up. Check the number.` };
  const ships = await cached(open, 'ships', 300, async () => { const l = await grabJson<Ship[]>(`${API}/vessels`, HEAD, 12, 2, 400, true); if (!l || l.length < 20) throw new Error('no ships'); return l; }).catch(() => null);
  const same = (ships ?? []).filter((s) => (w.mmsi ? String(s.mmsi) === w.mmsi && (!w.imo || !s.imo || String(s.imo) === w.imo) : w.imo ? String(s.imo) === w.imo : plain(s.name ?? '') === plain(w.name!)));
  if (!w.mmsi && same.length > 1) return { ...base, status: 'several_ships', ...none, candidates: same.slice(0, 6).map((s) => `${clean(s.name, 30)}, MMSI ${s.mmsi}`), answer: `${same.length} ships near Finland have the name ${clean(w.name ?? '', 40)}: MMSI ${list(same.slice(0, 6).map((s) => String(s.mmsi)))}. Ask with the MMSI or the IMO number.` };
  const other = w.mmsi && w.imo ? (ships ?? []).find((s) => String(s.mmsi) === w.mmsi && s.imo && String(s.imo) !== w.imo) : null;
  if (other) return { ...base, status: 'numbers_do_not_fit', ...none, answer: `The two numbers are of different ships: MMSI ${w.mmsi} reports IMO ${other.imo} (${clean(other.name, 40)}), and you gave IMO ${w.imo}. We give no position until you say which ship you mean.` };
  const ship = same[0], mmsi = ship ? String(ship.mmsi) : w.mmsi;
  const f = mmsi ? await grabJson<Spot>(`${API}/locations?mmsi=${mmsi}`, HEAD, 10).then((r) => r?.features?.[0] ?? null).catch(() => undefined) : null, p = f?.properties, at = f?.geometry?.coordinates;
  if (!p || !at) {
    const who = await known(ship && !w.imo ? { mmsi: String(ship.mmsi), imo: null, name: null } : w).catch(() => null), no = mmsi ?? who?.mmsi ?? null, land = no ? LAND[no.slice(0, 3)] ?? null : null, lost = ships === null || f === undefined;
    const id = [who ? `${who.name} is ${who.about ? `a ${who.about.replace(/^an? /i, '')}` : 'a ship'} (${[who.imo && `IMO ${who.imo}`, who.mmsi && `MMSI ${who.mmsi}`].filter(Boolean).join(', ')})` : '', land ? `the MMSI ${no} belongs to a radio licence of ${land}` : ''].filter(Boolean);
    return { ...base, status: lost ? 'source_silent' : 'out_of_range', ...none, vessel: who?.name ?? none.vessel, mmsi: no, imo: w.imo ?? who?.imo ?? null, flag: land,
      answer: `The position of ${who?.name ?? none.vessel} is not known to us${lost ? ': the open AIS feed did not answer' : '. We read the open AIS feed of Finland, which hears ships in the northern Baltic Sea only, and this ship is not in it now'}.${id.length ? ` ${id.map((x) => x[0]!.toUpperCase() + x.slice(1)).join('. ')}.` : ''} We give no position, speed or draught as a guess. For a ship on the open sea, reports come from satellites, are sold by their owners, and can be hours old. So ask for the time of the report too.` };
  }
  const seen = Math.floor(p.timestampExternal / 1000), age = Math.max(0, Math.floor(now / 1000) - seen), old = age > 3600, knots = p.sog < 102.3 ? round(p.sog) : null, course = p.cog < 360 ? round(p.cog) : null, head = p.heading < 360 ? p.heading : null;
  const name = clean(ship?.name ?? '', 40) || none.vessel, deep = ship && ship.draught > 0 ? ship.draught / 10 : null, to = clean(ship?.destination ?? '', 40) || null, eta = ship ? due(ship.eta, now) : null, lat = round(at[1], 5), lon = round(at[0], 5), does = DOES[p.navStat] ?? null, land = LAND[mmsi!.slice(0, 3)] ?? null;
  const odd = [does === 'at anchor' || does === 'moored' ? (knots !== null && knots > 3 ? `the crew's status says "${does}", but she moves at ${knots} knots` : '') : '', eta && eta < now - 6 * 3_600_000 ? `the arrival time that the crew typed (${minute(eta / 1000)}) is over, so the destination can be old too` : ''].filter(Boolean);
  return { ...base, status: old ? 'old_report' : 'live', vessel: name, mmsi, imo: ship?.imo ? String(ship.imo) : null, flag: land, type: ship ? KIND[Math.floor(ship.shipType / 10)] ?? null : null, speed_knots: knots, latitude: lat, longitude: lon, course_deg: course, heading_deg: head, navigation_status: does, draught_m: deep, destination: to, eta: eta ? new Date(eta).toISOString() : null, observed_at: new Date(seen * 1000).toISOString(), age_seconds: age, warnings: odd,
    answer: `${name} (MMSI ${mmsi}${ship?.imo ? `, IMO ${ship.imo}` : ''}${land ? `, ${land}` : ''}) ${old ? `was last heard ${ago(age)} ago, at ${minute(seen)}. She was then` : 'is'} at latitude ${lat}, longitude ${lon}${knots === null ? '' : `, speed ${knots} knots`}${course === null || !knots ? '' : `, course ${course}°`}${head === null ? '' : `, heading ${head}°`}${does ? `, ${does}` : ''}.${old ? ' That is too old to say where she is now.' : ` The report is from ${minute(seen)}, ${ago(age)} ago.`}${deep ? ` Draught ${deep} m` : ' No draught is reported'}${to ? `, destination "${to}"` : ', no destination is given'}${eta ? `, arrival ${minute(eta / 1000)}` : ''}. The crew types these last values by hand.${odd.length ? ` Note: ${odd.join('. ')}.` : ''}` };
}

type Point = [number, number];
const rad = Math.PI / 180;
/** Nautical miles and the first course on the direct line between two points. */
export function between([a, b]: Point, [c, d]: Point): { miles: number; course: number } {
  const [p, q, l] = [a * rad, c * rad, (d - b) * rad], h = Math.sin((q - p) / 2) ** 2 + Math.cos(p) * Math.cos(q) * Math.sin(l / 2) ** 2;
  return { miles: 2 * 3440.065 * Math.asin(Math.min(1, Math.sqrt(h))), course: (Math.atan2(Math.sin(l) * Math.cos(q), Math.cos(p) * Math.sin(q) - Math.sin(p) * Math.cos(q) * Math.cos(l)) / rad + 360) % 360 };
}
const PAIR = String.raw`\(?\s*(-?\d{1,3}(?:\.\d+)?)\s*°?\s*([NS])?\s*,\s*(-?\d{1,3}(?:\.\d+)?)\s*°?\s*([EW])?`;
const point = (m: RegExpExecArray | null, i = 1): Point | null => { if (!m?.[i]) return null; const a = Number(m[i]) * (/S/i.test(m[i + 1] ?? '') ? -1 : 1), b = Number(m[i + 2]) * (/W/i.test(m[i + 3] ?? '') ? -1 : 1); return Math.abs(a) <= 90 && Math.abs(b) <= 180 ? [a, b] : null; };
/** The values of a report that stands in the question: they answer it better than "we do not know where she is". */
export function stated(raw: string, own: Answer): Answer | null {
  let t = raw.replace(/\s+/g, ' ').slice(0, 4000); const n = (r: RegExp) => { const m = r.exec(t); return m ? Number(m[1]) : null; }, K = String.raw`(?:kn|knots?|kts?)\b`;
  const LIMIT = /\b(?:limit|max(?:imum)?(?: design)?(?: speed)?|design speed|top speed|service speed)\b[^\d.;]{0,14}(\d{1,3}(?:\.\d+)?)(?:\s*(?:kn|knots?|kts?)\b)?/i, limit = n(LIMIT), full = t; t = t.replace(LIMIT, ' ');
  const speed = n(new RegExp(String.raw`\b(?:speed(?: over ground)?|sog|doing|making|reports?|reported|at)\b[^\d.;]{0,14}(\d{1,3}(?:\.\d+)?)\s*${K}`, 'i')), course = n(/\b(?:course(?: over ground)?|cog)\b[^\d.;]{0,8}(\d{1,3}(?:\.\d+)?)/i), head = n(/\bheading\b[^\d.;]{0,8}(\d{1,3}(?:\.\d+)?)/i), deep = n(/\bdra(?:ft|ught)\b[^\d.;]{0,8}(\d{1,2}(?:\.\d+)?)\s*m?\b/i);
  const to = /\bdestination\b\s*(?:is|of|:|=)?\s*"?((?!if\b|port\b|and\b|coordinates\b)[A-Z][\p{L} .'>-]{1,40}?)"?(?=\s*\(|\s*[,;?"]|\.(?:\s|$)|\s+(?:ETA|draft|draught|speed|course|at|with)\b|$)/u.exec(t)?.[1]?.trim() ?? null, port = to ? point(new RegExp(String.raw`destination\b[^()]{0,60}${PAIR.replace(String.raw`\(?`, String.raw`\(`)}`, 'i').exec(t)) : null, here = point(new RegExp(String.raw`\b(?:position|pos|coordinates)\b\s*(?:is|:|=|at)?\s*${PAIR}`, 'i').exec(t));
  if ([speed, course, head, deep, to, here].filter((x) => x !== null).length < 2 && !(speed !== null && limit !== null)) return null;
  const time = (s: string | undefined) => (s ? Date.parse(`${s.replace(' ', 'T')}${s.length < 17 ? ':00' : ''}Z`) : NaN), T = String.raw`(\d{4}-\d\d-\d\d[ T]\d\d:\d\d(?::\d\d)?)`, askedAt = time(new RegExp(String.raw`\b(?:query time|queried|now|checked at|current time)\b[^\d]{0,8}${T}`, 'i').exec(t)?.[1]), all = [...t.matchAll(new RegExp(T, 'g'))].map((m) => time(m[1])).filter((x) => x !== askedAt), at = all.length === 1 ? all[0]! : NaN;
  const age = askedAt - at, way = here && port ? between(here, port) : null, hours = way && speed && speed > 0.5 ? way.miles / speed : null, aim = course ?? head, turn = way && aim !== null ? Math.abs(((aim - way.course + 540) % 360) - 180) : null;
  const odd = [speed !== null && limit !== null && speed > limit ? `${speed} knots is ${round(speed - limit)} knots over the limit of ${limit}, so the report cannot be right as it stands: check the unit and the time between two positions` : '', speed !== null && speed > 50 ? `${speed} knots is faster than any cargo ship` : '', aim !== null && aim >= 360 ? `a course of ${aim}° does not exist` : '', turn !== null && turn > 60 && way!.miles > 20 ? `her course ${aim}° does not point to ${to}, which lies on ${Math.round(way!.course)}°, so she goes around land, or the destination or the position is wrong` : ''].filter(Boolean);
  const facts = [to && `declared destination ${to}`, speed !== null && `speed ${speed} knots`, course !== null && `course ${course}°`, head !== null && `heading ${head}°`, here && `position ${here[0]}, ${here[1]}`, deep !== null && `draught ${deep} m`].filter(Boolean) as string[], q = full.split(/(?<=[.!])\s/).find((x) => x.includes('?')) ?? t;
  const first = /destination/i.test(q) && to && !/speed|course|position|eta/i.test(q) ? `The declared destination is ${to}. ` : limit !== null && speed !== null ? `${speed > limit ? 'No, the report is not plausible' : 'Yes, the speed is inside the limit'}: ${speed} knots against a limit of ${limit}. ` : '';
  const fresh = Number.isFinite(age) && age >= 0 ? ` The report was ${ago(Math.floor(age / 1000))} old at the time of the question, ${age > 6 * 3_600_000 ? 'too old to say where she is now' : age > 3_600_000 ? 'so she has moved on since' : 'which is fresh'}.` : Number.isFinite(at) ? ` The report is of ${minute(at / 1000)}.` : ' The text gives no time of the report, so its age is not known.';
  const trip = way && hours !== null ? ` The direct line to ${to} is ${Math.round(way.miles)} nautical miles, about ${hours < 48 ? `${round(hours, 1)} hours` : `${round(hours / 24, 1)} days`} at ${speed} knots${Number.isFinite(at) ? `, so not before ${minute((at + hours * 3_600_000) / 1000)}` : ''}. The way by sea can be much longer.` : '';
  return { ...own, status: 'from_your_facts', speed_knots: speed, latitude: here?.[0] ?? null, longitude: here?.[1] ?? null, course_deg: course, heading_deg: head, draught_m: deep, destination: to, observed_at: Number.isFinite(at) ? new Date(at).toISOString() : null, age_seconds: Number.isFinite(age) && age >= 0 ? Math.floor(age / 1000) : null, warnings: odd, source: `the report in your question${own.source ? `; ${own.source}` : ''}`,
    answer: `${first}By the report in your question: ${facts.join(', ')}${facts.length ? '' : `speed ${speed} knots`}.${speed !== null ? (speed > 0.5 ? ' She is under way.' : ' She is not moving.') : ''}${fresh}${trip}${odd.length ? ` Note: ${odd.join('. ')}.` : ''} The crew types the destination and the draught by hand, and we did not see this report ourselves.` };
}
