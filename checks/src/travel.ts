import { InputError, UpstreamError, clean, type Answer } from './errors.ts';
import { grab, list } from './get.ts';
import { cached, type Open } from './price.ts';

/** Busy US airports: code, then the names that people use. A name that fits several airports gives all of them. */
const AIRPORTS: Record<string, string[]> = Object.fromEntries('ATL atlanta,hartsfield|BOS boston,logan|BWI baltimore|CLE cleveland|CLT charlotte|CMH columbus|CVG cincinnati|DAL dallas,love field|DCA washington,reagan|DEN denver|DFW dallas,fort worth|DTW detroit|EWR newark,new york,nyc|FLL fort lauderdale|HNL honolulu|HOU houston,hobby|IAD washington,dulles|IAH houston,bush intercontinental|IND indianapolis|JAX jacksonville|JFK new york,nyc,kennedy|LAS las vegas,harry reid|LAX los angeles|LGA new york,nyc,laguardia,la guardia|MCI kansas city|MCO orlando|MDW chicago,midway|MEM memphis|MIA miami|MKE milwaukee|MSP minneapolis|MSY new orleans|BNA nashville|OAK oakland|ORD chicago,ohare,o hare|PDX portland|PHL philadelphia|PHX phoenix|PIT pittsburgh|RDU raleigh|RSW fort myers|SAN san diego|SAT san antonio|AUS austin|SEA seattle|SFO san francisco|SJC san jose|SJU san juan|SLC salt lake city|SMF sacramento|SNA orange county,santa ana|STL st louis,saint louis|TPA tampa|TEB teterboro|ANC anchorage|ABQ albuquerque'.split('|').map((s) => [s.slice(0, 3), s.slice(4).split(',')]));

export type Trouble = { airport: string; kind: 'ground stop' | 'ground delay' | 'arrival delay' | 'departure delay' | 'closure' | 'limited closure'; /** The notice is about private, military or small aircraft, so airlines are free. */ free?: boolean; reason: string; minutes: number | null; text: string };
const minutes = (s: string) => { const h = /(\d+)\s*hour/.exec(s), m = /(\d+)\s*minute/.exec(s); return h || m ? Number(h?.[1] ?? 0) * 60 + Number(m?.[1] ?? 0) : null; };
const un = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const tag = (xml: string, name: string) => un(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`).exec(xml)?.[1] ?? '').trim();
const each = (xml: string, name: string) => [...xml.matchAll(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`, 'g'))].map((m) => m[1]);
/** "2611261248" in a notice is a UTC time. */
const stamp = (s: string) => Date.UTC(2000 + Number(s.slice(0, 2)), Number(s.slice(2, 4)) - 1, Number(s.slice(4, 6)), Number(s.slice(6, 8)), Number(s.slice(8, 10)));

/** Kinds of aircraft that are not airlines. A notice frees the airlines only when it names nothing else. */
const OTHERS_ALL = /\b(NON[- ]?SKED|GA|GENERAL AVIATION|V-?22|F-?\d+|VTOL|MIL|MILITARY|HEL|HELICOPTERS?|GLIDERS?|ULTRALIGHTS?)\b/g, OTHERS = new RegExp(OTHERS_ALL.source);

/** Reads the public list of the FAA. An airport that is "closed" there is often closed only to private or military aircraft. */
export function troubles(xml: string, now: number): Trouble[] {
  const out: Trouble[] = [];
  for (const x of each(xml, 'Ground_Stop_List').flatMap((l) => each(l, 'Program'))) out.push({ airport: tag(x, 'ARPT'), kind: 'ground stop', reason: tag(x, 'Reason'), minutes: null, text: `a ground stop${tag(x, 'End_Time') ? ` until ${tag(x, 'End_Time')}` : ''}: flights to it wait at their first airport` });
  for (const x of each(xml, 'Ground_Delay')) out.push({ airport: tag(x, 'ARPT'), kind: 'ground delay', reason: tag(x, 'Reason'), minutes: minutes(tag(x, 'Avg')), text: `a ground delay programme: arriving flights wait ${tag(x, 'Avg') || 'some time'} on average, and up to ${tag(x, 'Max') || 'an unknown time'}` });
  for (const x of each(xml, 'Delay')) for (const m of x.matchAll(/<Arrival_Departure Type="(\w+)">([\s\S]*?)<\/Arrival_Departure>/g)) {
    const kind = m[1].toLowerCase() === 'arrival' ? 'arrival' : 'departure';
    out.push({ airport: tag(x, 'ARPT'), kind: `${kind} delay`, reason: tag(x, 'Reason'), minutes: minutes(tag(m[2], 'Max')), text: `${kind} delays of ${tag(m[2], 'Min')} to ${tag(m[2], 'Max')}${tag(m[2], 'Trend') ? `, ${tag(m[2], 'Trend').toLowerCase()}` : ''}` });
  }
  for (const x of each(xml, 'Airport')) {
    const reason = tag(x, 'Reason'), span = /\b(\d{10})-(\d{10})(?:EST)?\b/.exec(reason);
    if (span && (now < stamp(span[1]) || now >= stamp(span[2]))) continue;
    // "CLSD EXC ..." is closed to everybody else. "CLSD TO ..." is closed only to those that it names.
    const to = /CLSD\s+TO\s+(.*?)(?:\s+EXC(?:EPT)?\b|\s+\d{10}-|$)/.exec(reason)?.[1], but = /CLSD\s.*?\bEXC(?:EPT)?\s+(.*?)(?:\s+\d{10}-|$)/.exec(reason)?.[1];
    out.push({ airport: tag(x, 'ARPT'), kind: to ? 'limited closure' : 'closure', free: !!to && OTHERS.test(to) && !to.replace(OTHERS_ALL, '').replace(/\b(ACFT|AIRCRAFT|TRANSIENT|AND|OR|OPS|OPNS)\b/g, '').replace(/[\s,/&-]+/g, ''), reason, minutes: null, text: to ? `closed to these aircraft only: ${clean(to, 80)}${but ? `, except ${clean(but, 80)}` : ''}` : `closed${but ? ` except for ${clean(but, 80)}` : ''}${tag(x, 'Reopen') ? ` until ${tag(x, 'Reopen').replace(/\.$/, '')}` : ''}` });
  }
  return out;
}

type Stop = { from: number; next: number; ports: string[]; name: string };
const COMMON = new Set('flight flights flying fly delay delays travel trip trips going get go route status is are be the and any now for what how a an see have know do airport my our this that closed open arrive leave today tomorrow'.split(' '));
const NOT_CODES = new Set('FAA USA ETA ETD ATC UTC GMT EST EDT PST PDT CST CDT MST MDT THE AND ANY ARE NOW FOR'.split(' '));
/** Reads the airports of a question in their order. The word before a place says its part: "from" the start, "to" the end, "via" both. A place that we do not know is kept as `lost`. */
export function itinerary(text: string, known: Set<string>) {
  const words = text.replace(/\b([A-Z]{3})\s*(?:->|-|–|→|\/)\s*(?=[A-Z]{3}\b)/g, '$1 to ').replace(/\b(to|from|in|into) (?:and|or) (from|to|out of)\b/gi, 'via').replace(/\bout of\b/gi, 'from').replace(/['’]s\b/gi, '').replace(/[-–]/g, ' ').replace(/['’](?=\p{L}{2})/gu, '').split(/[^\p{L}\p{N}.]+/u).map((w) => w.replace(/\./g, '')).filter((w) => w && !/^(international|intl|airports?)$/i.test(w));
  const low = words.map((w) => w.toLowerCase()), is = (i: number, r: RegExp) => r.test(low[i] ?? '');
  const TO = /^(to|into)$/, FROM = /^from$/, VIA = /^(via|through)$/;
  const near = (i: number, n: number) => is(i - 1, TO) || is(i - 1, FROM) || is(i - 1, VIA) || is(i + n, TO) || is(i + n, VIA) || words.length === n;
  const stops: Stop[] = [];
  for (let i = 0; i < words.length;) {
    let hit: Stop | null = null;
    for (let n = Math.min(4, words.length - i); n > 0 && !hit; n--) {
      const name = low.slice(i, i + n).join(' '), ports = Object.entries(AIRPORTS).filter(([, names]) => names.includes(name)).map(([c]) => c);
      if (ports.length) hit = { from: i, next: i + n, ports, name };
    }
    const code = low[i].toUpperCase().replace(/^K(?=[A-Z]{3}$)/, '');
    if (!hit && known.has(code) && (words[i] === words[i].toUpperCase() || near(i, 1))) hit = { from: i, next: i + 1, ports: [code], name: code };
    if (!hit) { i++; continue; }
    // "New York LaGuardia" is one airport.
    const last = stops.at(-1), both = last?.next === i ? last.ports.filter((c) => hit!.ports.includes(c)) : [];
    if (last && both.length) { last.ports = both; last.next = hit.next; } else stops.push(hit);
    i = hit.next;
  }
  const start: string[] = [], end: string[] = [], free: string[] = [], lost: string[] = [];
  let before = 0;
  for (const [k, s] of stops.entries()) {
    // "to Miami or Boston": the word before Miami counts for Boston too.
    const joined = k > 0 && is(s.from - 1, /^(and|or)$/) && s.from - 1 === stops[k - 1].next;
    if (!joined) before = s.from - 1;
    const via = is(before, VIA), into = is(before, TO), out = is(before, FROM) || is(s.next, TO) || (is(s.next, VIA) && !into);
    if (via || out) start.push(...s.ports);
    if (via || into) end.push(...s.ports);
    if (!via && !out && !into) free.push(...s.ports);
  }
  if (start.length + end.length) { start.push(...free); end.push(...free); }
  const taken = (i: number) => stops.some((s) => i >= s.from && i < s.next), large = (i: number) => /^\p{Lu}/u.test(words[i] ?? '');
  const miss = (i: number) => i >= 0 && i < words.length && !taken(i) && !COMMON.has(low[i]) && !/\d/.test(words[i]);
  for (let i = 0; i < words.length; i++) {
    if (/^[A-Z]{3}$/.test(words[i]) && miss(i) && !NOT_CODES.has(words[i])) { lost.push(words[i]); continue; }
    if (!is(i, TO) && !is(i, FROM) && !is(i, VIA)) continue;
    // After "JFK to", also a small letter is a place.
    if (miss(i + 1) && (large(i + 1) || taken(i - 1))) { let n = i + 2; while (miss(n) && large(n)) n++; lost.push(words.slice(i + 1, n).join(' ')); }
    if (!is(i, FROM) && miss(i - 1) && (large(i - 1) || (i === 1 && taken(i + 1)))) { let n = i - 1; while (miss(n - 1) && large(n - 1)) n--; lost.push(words.slice(n, i).join(' ')); }
  }
  return { ports: [...new Set(stops.flatMap((s) => s.ports))], start, end, lost: [...new Set(lost)] };
}

export async function travel(q: { route_or_flight: string }, now = Date.now(), open: Open = new Map()): Promise<Answer> {
  const text = clean(q.route_or_flight, 300);
  if (!text) throw new InputError('Give "route_or_flight": an airport, a route such as JFK to LAX, or a flight.');
  const flight = /\b([A-Z]{2}|[A-Z]\d|\d[A-Z])\s?(\d{1,4})\b/.exec(text)?.[0].replace(/\s/, '') ?? null;
  const xml = await cached(open, 'faa', 60, async () => { const t = await (await grab('https://nasstatus.faa.gov/api/airport-status-information'))?.text() ?? ''; if (!/<AIRPORT_STATUS_INFORMATION>[\s\S]*<\/AIRPORT_STATUS_INFORMATION>\s*$/.test(t)) throw new UpstreamError('FAA: no list'); return t; });
  const all = troubles(xml, now), written = Date.parse(tag(xml, 'Update_Time'));
  const base = { route_or_flight: text, flight, source: 'FAA National Airspace System status', as_of: Number.isNaN(written) ? new Date(now).toISOString() : new Date(written).toISOString() };
  if (Number.isNaN(written) || now - written > 3600_000) throw new UpstreamError('FAA: the list is old');
  const known = new Set([...Object.keys(AIRPORTS), ...all.map((x) => x.airport)]);
  const { ports, lost, start, end } = itinerary(text, known);
  const full = start.length + end.length > 0;
  const lead = flight ? `We cannot see the single flight ${flight}: only the airline knows if it is late or cancelled. ` : '';
  if (!ports.length) return { ...base, airports: [], disrupted: null, status: 'not_covered', delay_minutes: null, reason: null, answer: `${lead}No US airport was found in "${clean(text, 80)}". We read only the list of the US aviation authority (FAA), so we do not know about this one. That is not the same as "no delay". Ask the airline or the airport${flight ? ', or ask again with the airports of the flight' : ''}.` };
  // On a route, a late departure counts at the start, and everything about arriving flights counts at the end.
  const counts = (x: Trouble) => !full || x.kind === 'closure' || (x.kind === 'departure delay' ? start : end).includes(x.airport);
  const hits = all.filter((x) => ports.includes(x.airport)), wide = hits.filter((x) => x.kind !== 'limited closure'), real = wide.filter(counts), other = wide.filter((x) => !counts(x)), minor = hits.filter((x) => x.kind === 'limited closure'), unsure = lost.length > 0 || minor.some((x) => !x.free);
  const free = ports.filter((c) => !wide.some((x) => x.airport === c));
  const wait = real.map((x) => x.minutes).filter((x): x is number => x !== null);
  const status = real.some((x) => x.kind === 'closure') ? 'closed' : real.some((x) => x.kind === 'ground stop') ? 'ground_stop' : real.length ? 'delayed' : lost.length ? 'partly_covered' : unsure ? 'limited_closure' : 'no_delay_listed';
  return {
    ...base, airports: ports, disrupted: real.length ? true : unsure ? null : false, status, delay_minutes: wait.length ? Math.max(...wait) : null, reason: real.length ? list([...new Set(real.map((x) => clean(x.reason, 60)))]) : null, limited_closures: minor.length,
    answer: `${real.length ? `Yes: ${real.map((x) => `${x.airport} has ${x.kind === 'closure' ? `a notice that it is ${x.text}` : x.text} (reason: ${clean(x.reason, 60) || 'not given'})`).join('. ')}.${free.length ? ` For ${list(free)} the FAA lists nothing.` : ''}` : other.length ? `The FAA lists nothing that delays flights in this direction, ${clean(text, 80)}.` : `The FAA lists no ground stop, delay programme or full closure for ${list(ports)} now.`} ${lead}${lost.length ? `We do not know about ${list([...new Set(lost.map((x) => clean(x, 30)))])}: it is not an airport that we can read in the FAA list. ` : ''}${other.length ? `Also listed, but for the other direction: ${other.map((x) => `${x.airport} has ${x.text}`).join('. ')}. ` : ''}${minor.length ? `The FAA page also has "closures" that are not full ones: ${minor.map((x) => `${x.airport} is ${x.text}`).join('; ')}. ${minor.every((x) => x.free) ? 'These notices do not name airline flights. ' : 'Ask the airline if its aircraft is one of them. '}` : ''}${real.length ? 'These are values for the airport, so one flight can have a shorter or longer wait.' : 'The FAA lists only delays of about 15 minutes or more that affect a whole airport. One flight can still be late or cancelled.'}`,
  };
}
