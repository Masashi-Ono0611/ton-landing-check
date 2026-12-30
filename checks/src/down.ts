import { InputError, UpstreamError, clean, type Answer } from './errors.ts';
import { elsewhere, frontDoor, type Place } from './elsewhere.ts';
import { grab, list, plain } from './get.ts';
import { health } from './health.ts';
import { cached, ago, type Open } from './price.ts';
import { findPage, read, type Component } from './sla.ts';
import type { Page } from './sla-data.ts';

/*
 * "Is it down, or is it me?" The status page of a company says what the company admits, and a request of our own says what one place in the network sees.
 * The two can disagree, and then the answer shows both. A green page is not a proof.
 */
type Incident = { name: string; status: string; impact: string; started_at?: string; created_at: string; updated_at?: string; components?: { name: string }[] };
type Summary = { status?: { indicator?: string; description?: string }; components?: (Component & { status?: string })[]; incidents?: Incident[] };
const WORD: Record<string, string> = { degraded_performance: 'slow or with errors', partial_outage: 'partly down', major_outage: 'down', full_outage: 'down', under_maintenance: 'in maintenance' };
/** Clouds have no summary in the usual form. Google lists incidents, and one without an end is open. Amazon lists what is open now. */
type Cloud = { at: string; open: Incident[] };
type Google = { begin: string; end?: string; external_desc: string; status_impact: string; affected_products?: { title: string }[]; currently_affected_locations?: { title?: string; id: string }[] };
type Aws = { arn: string; date: string; status: string; region_name: string; service_name: string; summary: string }[];
export const googleOpen = (all: Google[]): Incident[] => all.filter((i) => !i.end).map((i) => ({ name: clean(i.external_desc, 140), status: 'open', impact: clean(i.status_impact, 30), created_at: utc(i.begin) }));
/** Only the events of the region that the question names, and then all of them. */
export const awsOpen = (all: Aws, region: string | null): Incident[] => all.filter((e) => /^[123]$/.test(String(e.status)) && !/^\[?resolved/i.test(e.summary) && (!region || e.arn.split(':')[3] === region)).map((e) => ({ name: clean(`${e.service_name}, ${e.region_name}: ${e.summary}`, 140), status: 'open', impact: { 1: 'information', 2: 'slow or with errors', 3: 'outage' }[String(e.status)]!, created_at: new Date(Number(e.date) * 1000).toISOString() }));
async function cloud(page: Page, region: string | null): Promise<Cloud> {
  if (page.amazon) { const r = await grab('https://health.aws.amazon.com/public/currentevents', {}, 9), b = r && new Uint8Array(await r.arrayBuffer()); if (!b || b.length > 4e6) throw new UpstreamError('AWS: no list'); const v = JSON.parse(new TextDecoder(b[0] === 0xfe ? 'utf-16be' : b[0] === 0xff ? 'utf-16le' : 'utf-8').decode(b)) as Aws; if (!Array.isArray(v)) throw new UpstreamError('AWS: no list'); return { at: 'https://health.aws.amazon.com/health/status', open: awsOpen(v, region) }; }
  const w = page.workspace, r = await read<Google[]>(w ? 'www.google.com' : 'status.cloud.google.com', w ? '/appsstatus/dashboard/incidents.json' : '/incidents.json', 12); if (!Array.isArray(r) || !r.length) throw new UpstreamError('Google: no list');
  return { at: w ? 'https://www.google.com/appsstatus/dashboard/summary' : 'https://status.cloud.google.com/', open: googleOpen(r) };
}
export const siteOf = (t: string) => { const m = /\bhttps?:\/\/[^\s"'<>)]+/i.exec(t)?.[0] ?? /(?<![\w.@+-])(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+(?:com|org|net|io|dev|ai|app|co|gov|edu|info|cloud|xyz|me|tv|uk|de|fr|jp|eu|ca|au|in|us|ch|nl|se|no|it|es|br)(?:\/[^\s"'<>)]*)?(?![\w-]|\.\w|[\w.-]*@)/i.exec(t)?.[0] ?? null; return m && m.replace(/[.,;:!?]+$/, ''); };
/** "Is Slack down?" names no address. The name with ".com" is a guess, and the answer says which address was asked. */
export const guessed = (t: string) => { const m = /^\W*(?:is|are|check (?:if|whether)|has|can you check (?:if|whether))\s+(?:the\s+)?([a-z][a-z0-9]{2,20})(?:'s)?(?:\s+(?:website|site|app|service|api|servers?|platform))?\s+(?:is\s+)?(?:currently\s+|really\s+|still\s+)?(?:down|up|online|offline|working|available|reachable|operational|running|having|experiencing|back)\b/i.exec(t)?.[1]?.toLowerCase(); return m && !/^(?:my|our|your|this|that|the|there|any|server|website|site|service|internet|network|system|app|api|host|database|everything|anything|email|wifi|production|staging|all|it|its)$/.test(m) ? `${m}.com` : null; };
/** Statuspage writes times with the offset of the company. */
const utc = (s: string) => { const t = Date.parse(s); return Number.isFinite(t) ? new Date(t).toISOString() : s; };
/** Numbers that can be readings: no part of a date or a clock time, and not how many samples there are. */
const hasReadings = (t: string) => (t.replace(/\b\d{4}-\d{2}-\d{2}\S*|\b\d{1,2}(?:st|nd|rd|th)?\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?,?(?:\s+\d{4})?|\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{1,2}(?:st|nd|rd|th)?,?(?:\s+\d{4})?|\b[a-z]+(?:-[a-z]+)+-\d\b|\b(?:in|since|during|year)\s+(?:19|20)\d{2}\b|\b\d{1,2}:\d{2}(?::\d{2})?\b|\b\d+\s+(?:[a-z]+\s+)?(?:samples?|readings?|measurements?|pairs|values|data ?points?|timings?|percentile)\b|\b\d{1,3}(?:st|nd|rd|th)\b|\bp\d{2}\b/gi, ' ').match(/(?<![\w.])\d*\.?\d+/g) ?? []).length > 0;
/** Who asks for a report names the lines of it: availability, status code, latency, errors. */
const wantsReport = (t: string) => [/\b(?:availab\w*|uptime|reachab\w*)\b/i, /\bstatus codes?\b|\bhttp (?:codes?|status)\b/i, /\blatency\b|\bresponse times?\b|\bttfb\b|\bhow (?:fast|slow)\b/i, /\berrors?\b/i].filter((r) => r.test(t)).length > 1;
const SILENT = /no answer within|the connection failed/;
/** A site that gives us no answer for some seconds is asked from other places too. When they get one, there is no reason to wait longer for ours. */
export async function views(site: string, probe: typeof health, far: (site: string) => Promise<Place[]>, patience = 5000): Promise<{ seen: Answer | null; places: Place[] }> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const own = probe({ url: site, expect: '' }).catch((e) => { if (e instanceof InputError || e instanceof UpstreamError) return null; throw e; }), late = new Promise<'late'>((go) => { timer = setTimeout(() => go('late'), patience); });
  const first = await Promise.race([own, late]).finally(() => clearTimeout(timer)), mute = (a: Answer | null) => !!a && a.status === 'unhealthy' && a.reachable !== true && SILENT.test(String(a.answer));
  if (first !== 'late' && !mute(first)) return { seen: first, places: [] };
  const asked = far(site).catch((): Place[] => []), settled = first === 'late' ? await Promise.race([own.then((a) => (mute(a) ? asked.then(() => a) : a)), asked.then((p) => (p.length > 1 ? null : own))]) : first;
  if (settled && !mute(settled)) return { seen: settled, places: [] };
  const door = frontDoor(site), places = await asked;
  return { places, seen: settled ?? { status: 'unhealthy', reachable: false, http_status: null, answer: `${clean(site.replace(/^https?:\/\//i, ''), 80)} gave our own network no answer in time.${door ? '' : ' This is one place only.'}` } };
}
/** One line for each place: "Finland (HTTP 200)". */
const placeName = (() => { let names: Intl.DisplayNames | null = null; return (c: string) => { try { names ??= new Intl.DisplayNames(['en'], { type: 'region' }); return names.of(c) ?? c; } catch { return c; } }; })();
export async function down(q: { question: string }, open: Open = new Map(), now = Date.now(), get: (host: string) => Promise<Summary> = (host) => read<Summary>(host, '/api/v2/summary.json', 9, 2), probe = health, far_: (site: string) => Promise<Place[]> = (site) => elsewhere(site)): Promise<Answer> {
  const text = clean(q.question, 1200); if (!text) throw new InputError('Give "question": the service or the address, for example "Is GitHub down?" or "Is https://example.com up?".');
  const region = /\b[a-z]{2}(?:-gov)?-(?:north|south|east|west|central)[a-z]*-\d\b/i.exec(text)?.[0]?.toLowerCase() ?? null;
  // "app.vercel.app" is a site of a customer and no question about Vercel, so an address names a service only when it is the front page of that service.
  const bare = text.replace(/\bhttps?:\/\/\S+|\b(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/\S*)?/gi, (w) => ` ${(/^(?:https?:\/\/)?(?:www\.)?([a-z0-9-]+\.[a-z]{2,})\/?[?.,!]*$/i.exec(w)?.[1] ?? '').replace(/\.com$/i, '').replace('.', 'dot')} `), page = findPage(bare.replace(/\b(?:down|up|right now|currently|having|experiencing|issues?|problems?|outages?|working|operational|running|online|offline|live|status|check|whether|if|please|there|any|today|servers?|cloud services)\b/gi, ' ')), told = siteOf(text), hunch = !told && !page ? guessed(text) : null, site = told ?? hunch, base = { as_of: new Date(now).toISOString() };
  // "From these paired samples, compute the mean": the samples did not come with the question, so the result is what is missing and how it is worked out.
  if (/\b(?:compute|calculate|work out|average|median|percentile|(?:the|a|their) (?:\w+ )?mean)\b/i.test(bare) && /\b(?:these|this|the|following|given|paired|above|below)\b[^.?!]{0,40}\b(?:samples?|readings?|measurements?|data ?points?|timings?|figures|values|pairs)\b/i.test(bare) && !hasReadings(bare)) {
    const pairs = /\bpair(?:s|ed)?\b/i.test(bare), median = /\bmedian\b/i.test(bare), centile = /\bpercentile\b/i.test(bare), mean = /\b(?:mean|average)\b/i.test(bare);
    return { ...base, status: 'no_samples', up: null, incidents: [], affected: [], source: 'none', answer: `This cannot be computed: the question speaks of ${pairs ? 'paired samples' : 'samples'}, but it holds none of their values.${told ? ` We have none either: we measure ${clean(told, 80)} only at the moment of a question, so we keep no readings of another day or place.` : ''} ${mean || median || centile ? `The arithmetic: ${pairs ? 'if each pair is a start and an end time, latency = end - start for each pair (setup latency: connection ready - connection started). Then ' : ''}${centile ? 'sort the values; the percentile is the value below which that share of them lies' : median ? 'sort the values; the median is the middle one, or the mean of the two in the middle' : `mean = the sum of the ${pairs ? 'latencies' : 'values'} / the number of ${pairs ? 'pairs' : 'samples'}`}. ` : ''}Leave out a sample that lacks a value, and say how many you left out. Send the values with their unit, and the result can be worked out.` };
  }
  // Readings of somebody else and a question what they mean: a request to the address of the example would answer another question.
  if ((told && /(?:^|[/.])example\.(?:com|org|net)\b/i.test(told) && /\b(?:reports?|reported|saw|sees|returned|time-?outs?|samples?|readings?|while|succeed(?:s|ed)?|fail(?:s|ed)?)\b/i.test(text)) || /\b(?:conclusion|conclude|compute|calculate|root cause|what does (?:this|that|it) (?:mean|show|suggest)|most likely|false (?:alarm|positive))\b/i.test(bare)) return { ...base, status: 'not_known', up: null, incidents: [], affected: [], source: 'none', answer: 'Not known: the question is about readings that we did not take, and they do not settle it by themselves.' };
  const far = !!page && !page.host;
  const [said, look, sky] = await Promise.all([
    page?.host ? cached(open, `down ${page.host}`, 60, async () => { const r = await get(page.host!); if (typeof r.status?.indicator !== 'string' || !Array.isArray(r.components) || !r.components.some((c) => !c.group && typeof c.status === 'string')) throw new UpstreamError(`${page.host}: no state in the summary`); return r; }).catch((e) => { if (e instanceof UpstreamError) return 'lost' as const; throw e; }) : null,
    site ? views(site, probe, far_) : null,
    far ? cached(open, `down ${page.label} ${region}`, 60, () => cloud(page, region)).catch((e) => { if (e instanceof UpstreamError || e instanceof SyntaxError) return null; throw e; }) : null,
  ]);
  // Other places see the front page only. A full address can be broken behind a front page that works.
  const deep = !!site && /^[^/?#]+(?:\/.|\/?[?#])/.test(site.replace(/^https?:\/\//i, '')), seen = look?.seen ?? null, places = look?.places ?? [], open3 = places.filter((p) => p.code !== null && p.code < 500);
  if (sky && page) {
    const who = page.amazon ? `AWS${region ? `, ${region}` : ''}` : page.workspace ? 'Google Workspace' : 'Google Cloud', hard = region !== null && sky.open.some((i) => i.impact === 'outage'), own = seen ? ` Our own request: ${seen.answer}` : '';
    const lines = sky.open.slice(0, 4).map((i) => `"${i.name}" (${i.impact.toLowerCase().replace(/_/g, ' ')}, since ${i.created_at.slice(0, 16).replace('T', ' ')} UTC)`);
    const clash = !!seen && seen.status === 'unhealthy' && !sky.open.length;
    return { ...base, status: clash ? 'they_disagree' : hard ? 'partly_down' : sky.open.length ? 'up_with_problems' : 'up', up: hard || clash ? null : true, service: who, part: null, affected: [], incidents: sky.open.slice(0, 5).map((i) => ({ name: i.name, stage: i.status, impact: i.impact, since: i.created_at })), source: sky.at,
      answer: `${clash ? `Two answers: the status page is green, but ${clean(site!, 80)} did not work for us. ` : ''}${sky.open.length ? `${who} has ${sky.open.length === 1 ? 'one open incident' : `${sky.open.length} open incidents`} on its public status page: ${list(lines)}${sky.open.length > 4 ? ' and more' : ''}. ${hard ? '' : 'All other parts have no reported trouble.'}` : `${who} is up: its public status page has no open incident now.`}${own} A company fills this page by hand, often some minutes late, and trouble of a single account does not show there.`.replace(/ {2,}/g, ' ') };
  }
  if ((!said || said === 'lost') && !seen) return { ...base, status: page ? 'source_not_available' : 'not_known', up: null, incidents: [], affected: [], source: page?.host ? `https://${page.host}` : 'none', answer: page ? `Not known: ${page.label} ${'has a public status page, but it gave us no usable answer now'}. Give the address that you use, and we ask it directly.` : 'Not known: the question names no service whose status page we know, and no web address. Give the address, for example https://example.com, and we ask it now.' };
  const times = Array.isArray(seen?.response_ms) ? (seen.response_ms as number[]) : [], report = !!told && !!seen && seen.reachable === true && Number.isInteger(seen.http_status) && times.length > 0 && wantsReport(text);
  const parts: string[] = [], front: string[] = []; let state = 'up', affected: { name: string; state: string }[] = [], incidents: { name: string; stage: string; impact: string; since: string }[] = [], named: string | null = null;
  if (said && said !== 'lost') {
    const t = ` ${plain(text)} `, all = (said.components ?? []).filter((c) => !c.group), bad = all.filter((c) => c.status && c.status !== 'operational');
    named = all.filter((c) => { const n = plain(c.name); return n.length > 2 && !page!.names.includes(n) && !/^(?:support|live|status|services?|other|website|web|api)$/.test(n) && t.includes(` ${n} `); }).sort((a, b) => b.name.length - a.name.length)[0]?.name ?? null;
    affected = bad.map((c) => ({ name: clean(c.name, 80), state: c.status! })); incidents = (said.incidents ?? []).filter((i) => !/^(?:resolved|postmortem|completed)$/.test(i.status)).map((i) => ({ name: clean(i.name, 140), stage: clean(i.status, 30), impact: clean(i.impact, 20), since: utc(i.started_at ?? i.created_at) }));
    const own = named ? all.find((c) => c.name === named)! : null, hard = bad.filter((c) => /major|full/.test(c.status ?? '')), level = said.status?.indicator ?? '';
    state = own ? (own.status === 'operational' ? 'up' : /major|full/.test(own.status ?? '') ? 'down' : own.status === 'under_maintenance' ? 'maintenance' : 'partly_down') : /critical/.test(level) || (all.length && hard.length === all.length) ? 'down' : /major/.test(level) || (all.length && bad.length === all.length && bad.every((c) => /outage/.test(c.status ?? ''))) ? 'partly_down' : !bad.length && !incidents.length ? 'up' : level === 'maintenance' || bad.every((c) => c.status === 'under_maintenance') && bad.length ? 'maintenance' : 'up_with_problems';
    const who = named ? `${page!.label}, ${clean(named, 60)}` : page!.label;
    parts.push({ up: `${who} is up: its status page reports ${named ? 'this part as working' : `all ${all.length || ''} parts as working`.replace('  ', ' ')}.`, down: `${who} is down, says its own status page.`, partly_down: `${who} is partly down, says its own status page.`, maintenance: `${who} is in maintenance, says its own status page.`, up_with_problems: `${who} is up, with a problem in some parts: "${clean(said.status?.description ?? '', 80)}".` }[state]!);
    // Who gives an address asks about that address. When it works, trouble in other parts of the company is one sentence and not the result.
    if (told && !own && state === 'up_with_problems' && seen?.status === 'healthy') { state = 'up'; parts.splice(0, parts.length, ...(report ? [] : [`The status page of ${page!.label} names trouble elsewhere: "${clean(said.status?.description ?? '', 80)}"${affected.length ? `, ${affected.length} of ${all.length} parts` : ''}${incidents.length ? `, ${incidents.length} open incident${incidents.length === 1 ? '' : 's'}` : ''}. Your address answered normally.`])); }
    else {
    if (affected.length) parts.push(`Not normal now: ${list(affected.slice(0, 5).map((c) => `${c.name} (${WORD[c.state] ?? clean(c.state, 30)})`))}${affected.length > 5 ? `, and ${affected.length - 5} more of ${all.length} parts` : ''}.`);
    parts.push(incidents.length ? `Open incidents: ${incidents.slice(0, 3).map((i) => `"${i.name}", ${i.stage}, since ${i.since.slice(0, 16).replace('T', ' ')} UTC${Date.parse(i.since) < now ? ` (${ago((now - Date.parse(i.since)) / 1000)})` : ''}`).join('; ')}${incidents.length > 3 ? `, and ${incidents.length - 3} more` : ''}.` : 'There is no open incident on the page.');
    }
  } else if (page) parts.push(`The status page of ${page.label} gave no usable answer now.`);
  // Some sites drop requests from the networks of cloud providers. Silence towards us is no proof that the site is down for people.
  const silent = !!seen && seen.status === 'unhealthy' && seen.reachable !== true && (places.length > 0 || SILENT.test(String(seen.answer)));
  if (seen) {
    const ok = seen.status === 'healthy', bad = seen.status === 'unhealthy';
    // Who gives an address wants the result of that address first.
    const host = clean(site!.replace(/^https?:\/\//i, '').replace(/\/.*$/, ''), 80), told3 = list(places.map((p) => `${placeName(p.country)} (${p.code === null ? 'no answer' : `HTTP ${p.code}${p.ms === null ? '' : `, ${Math.round(p.ms)} ms`}`})`));
    if (silent && places.length > 1) {
      front.push(open3.length === places.length ? `${host} is up: it answers in ${told3}.` : open3.length ? `${host} answers in some places and not in others: ${told3}.` : `${host} is down for everybody we could ask: ${told3}, and our own request got no answer either.`);
      if (open3.length) front.push('It gave no answer to our own request, so it probably drops requests from networks of cloud providers. If it does not open for you, look at your own network first.');
      if (deep) front.push(`They asked for the front page only, so we cannot say if ${clean(site!, 100)} itself works.`);
    } else front.push(silent ? `${said && said !== 'lost' ? 'Our own request' : 'Not known'}: ${host} gave us no answer in time.` : `${said && said !== 'lost' ? 'Our own request: ' : ''}${seen.answer}`);
    if (silent && places.length < 2) front.push('That does not settle it: some sites drop requests from the networks of cloud providers, and then a browser at home still opens them. We could not check it from enough other places just now, so open it once from another network, for example a phone without Wi-Fi.');
    if (!said || said === 'lost') state = silent ? (places.length < 2 ? 'no_answer_to_us' : open3.length === places.length ? (deep ? 'not_known' : 'up') : open3.length ? 'partly_down' : 'down') : ok || (seen.status === 'undetermined' && seen.reachable === true) ? 'up' : bad ? (seen.reachable === true && !(Number(seen.http_status) >= 500) ? 'up_with_problems' : 'down') : seen.status === 'degraded' ? 'up_with_problems' : 'undetermined';
    else if (bad && (!silent || (places.length > 1 && !open3.length)) && state === 'up') { state = 'they_disagree'; front.unshift(`Two answers: the status page is green, but ${clean(site!, 80)} did not work for us.`); }
  }
  // Who asks for the error wants to read that there was none.
  if (report && !named) front.splice(state === 'they_disagree' ? 1 : 0, front.length, `${clean(site!.replace(/^https?:\/\//i, ''), 100)}: the server answers. Status code: ${seen!.http_status}. Latency to the first byte: ${times[0]} ms${times.length > 1 ? ` (a second request right after: ${times[1]} ms)` : ''}. Error: ${seen!.status === 'healthy' ? 'none' : seen!.status === 'unhealthy' ? 'yes' : 'none that we can judge'}.`, String(seen!.answer).replace(/ Time to the first byte: .*? ms\./, ''));
  else if (seen?.status === 'healthy' && /\berrors?\b/i.test(text)) front.push('We hit no error.');
  if (hunch && seen) {
    if (seen.reachable !== true && !open3.length) return { ...base, status: 'not_known', up: null, incidents: [], affected: [], source: 'our own request', answer: `Not known: the question gives no address. We tried ${hunch}, a guess from the name, and it did not answer us. That can mean that the address is wrong. Give the address, and we ask it now.` };
    parts.push(`The question gives no address, so we asked ${hunch}, a guess from the name. The front page can work while a part behind the login does not.`);
  }
  parts.push(`${said && said !== 'lost' && !(report && !named) ? 'A company fills its status page by hand, often some minutes late. ' : ''}${seen && silent && places.length > 1 ? `This is one moment, seen from ${places.length + 1} networks. The other places belong to Globalping.` : seen ? 'We asked two times from one place in the network, so a trouble in another region does not show.' : 'We did not send a request to the service itself; give an address and we do.'}`);
  return { ...base, status: state, up: { up: true, up_with_problems: true, down: false }[state] ?? null, service: page?.label ?? clean(site!, 100), part: named, affected: affected.slice(0, 20), incidents: incidents.slice(0, 5), seen_from: places, source: [said && said !== 'lost' ? `https://${page!.host}` : '', seen ? 'our own request' : '', places.length ? `Globalping (${places.length} place${places.length === 1 ? '' : 's'})` : ''].filter(Boolean).join('; '), answer: [...front, ...parts].join(' ') };
}
