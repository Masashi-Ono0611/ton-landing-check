import { InputError, UpstreamError, clean, type Answer } from './errors.ts';
import { grab, grabJson, list } from './get.ts';
import { cached, type Open } from './price.ts';

/** An address as a number, with its length in bits. Null when the text is no address. */
export function num(text: string): { bits: 32 | 128; n: bigint } | null {
  const four = (s: string) => { const p = s.split('.'); return p.length === 4 && p.every((x) => /^(0|[1-9]\d{0,2})$/.test(x) && Number(x) < 256) ? p.reduce((a, x) => a * 256n + BigInt(x), 0n) : null; };
  const v4 = four(text); if (v4 !== null) return { bits: 32, n: v4 };
  if (!/^[0-9a-f:.]+$/i.test(text) || !text.includes(':')) return null;
  let t = text; const tail = /:(\d+\.\d+\.\d+\.\d+)$/.exec(t)?.[1];
  if (tail) { const v = four(tail); if (v === null) return null; t = t.replace(tail, `${(v >> 16n).toString(16)}:${(v & 0xffffn).toString(16)}`); }
  const sides = t.split('::'); if (sides.length > 2) return null;
  const [a, b] = sides.map((s) => (s ? s.split(':') : [])), gap = 8 - a!.length - (b?.length ?? 0);
  if (sides.length === 2 ? gap < 1 : a!.length !== 8) return null;
  const all = [...a!, ...Array(sides.length === 2 ? gap : 0).fill('0'), ...(b ?? [])];
  if (!all.every((x) => /^[0-9a-f]{1,4}$/i.test(x))) return null;
  const n = all.reduce((s, x) => s * 65536n + BigInt(`0x${x}`), 0n);
  return n >> 32n === 0xffffn ? { bits: 32, n: n & 0xffffffffn } : { bits: 128, n };
}
export function inside(ip: { bits: number; n: bigint }, cidr: string): boolean {
  const [base, len] = cidr.split('/'), b = num(base!), size = len === undefined ? b?.bits ?? 0 : Number(len);
  if (!b || b.bits !== ip.bits || !(size >= 0 && size <= b.bits)) return false;
  const shift = BigInt(b.bits - size); return ip.n >> shift === b.n >> shift;
}
const SPECIAL: [string, string][] = [['10.0.0.0/8', 'a private network address'], ['172.16.0.0/12', 'a private network address'], ['192.168.0.0/16', 'a private network address'], ['127.0.0.0/8', 'a loopback address, which means "this computer"'], ['169.254.0.0/16', 'a link-local address'], ['ff00::/8', 'a multicast address, which stands for a group of machines'], ['::/128', 'the empty address, which stands for no machine'], ['100.64.0.0/10', 'an address inside the network of a provider'], ['192.0.2.0/24', 'an address for examples in documents'], ['198.51.100.0/24', 'an address for examples in documents'], ['203.0.113.0/24', 'an address for examples in documents'], ['224.0.0.0/4', 'a multicast address'], ['240.0.0.0/4', 'a reserved address'], ['0.0.0.0/8', 'a reserved address'], ['::1/128', 'a loopback address, which means "this computer"'], ['fc00::/7', 'a private network address'], ['fe80::/10', 'a link-local address'], ['2001:db8::/32', 'an address for examples in documents']];
/** Big public services. Attack reports name them, because people send bad traffic through them or forge their address. */
const SHARED: [string, string][] = [['8.8.8.8', 'Google Public DNS'], ['8.8.4.4', 'Google Public DNS'], ['1.1.1.1', 'the public DNS of Cloudflare'], ['1.0.0.1', 'the public DNS of Cloudflare'], ['9.9.9.9', 'the public DNS of Quad9'], ['208.67.222.222', 'OpenDNS'], ['208.67.220.220', 'OpenDNS']];

type Feed = { name: string; says: string; weight: 'high' | 'some' | 'weak' | 'none'; /** Kinds of address that the list holds. */ bits: number[]; url: string; read(text: string): (ip: { bits: number; n: bigint }, plain: string, asn: number | null) => boolean | number };
const rows = (t: string) => t.split('\n').flatMap((l) => { try { return l.startsWith('{') ? [JSON.parse(l) as Record<string, unknown>] : []; } catch { return []; } });
const flat = (t: string) => { const all = new Set(t.split('\n').map((x) => x.trim()).filter((x) => x && !x.startsWith('#'))); if (!all.size) throw new UpstreamError('an empty list'); return (ip: { bits: number; n: bigint }, p: string) => all.has(p) || (ip.bits === 128 && [...all].some((x) => x.includes(':') && num(x)?.n === ip.n)); };
const nets = (t: string) => { const all = rows(t).map((r) => r.cidr).filter((c): c is string => typeof c === 'string'); if (!all.length) throw new UpstreamError('an empty list'); return (ip: { bits: number; n: bigint }) => all.some((c) => inside(ip, c)); };
export const FEEDS: Feed[] = [
  { name: 'Spamhaus DROP', says: 'its network is run by criminals or was hijacked, and providers are told to drop all of its traffic', weight: 'high', bits: [32], url: 'https://www.spamhaus.org/drop/drop_v4.json', read: nets },
  { name: 'Spamhaus DROP (IPv6)', says: 'its network is run by criminals or was hijacked, and providers are told to drop all of its traffic', weight: 'high', bits: [128], url: 'https://www.spamhaus.org/drop/drop_v6.json', read: nets },
  { name: 'Spamhaus ASN-DROP', says: 'the operator of its network is listed as a criminal one', weight: 'high', bits: [32, 128], url: 'https://www.spamhaus.org/drop/asndrop.json', read: (t) => { const all = new Set(rows(t).map((r) => r.asn)); if (all.size < 2) throw new UpstreamError('an empty list'); return (_i, _p, asn) => asn !== null && all.has(asn); } },
  { name: 'CINS Army', says: 'sensors of the CINS network saw attacks from it', weight: 'some', bits: [32], url: 'https://cinsscore.com/list/ci-badguys.txt', read: flat },
  { name: 'blocklist.de', says: 'servers reported attacks from it in the last 48 hours', weight: 'some', bits: [32, 128], url: 'https://lists.blocklist.de/lists/all.txt', read: flat },
  { name: 'Emerging Threats', says: 'it is on the list of compromised machines', weight: 'some', bits: [32], url: 'https://rules.emergingthreats.net/blockrules/compromised-ips.txt', read: flat },
  // IPsum counts on how many of its lists an address stands. One or two can be an old or a wrong report.
  { name: 'IPsum', says: 'of the more than 30 lists that it collects', weight: 'some', bits: [32], url: 'https://raw.githubusercontent.com/stamparm/ipsum/master/ipsum.txt', read: (t) => { if (t.length < 1000) throw new UpstreamError('an empty list'); return (_i, p) => { const i = t.indexOf(`\n${p}\t`); return i < 0 ? 0 : Number(/\t(\d+)/.exec(t.slice(i, i + 40))?.[1] ?? 0); }; } },
  { name: 'Tor exit list', says: 'it is an exit of the Tor network, so many strangers share it', weight: 'none', bits: [32], url: 'https://check.torproject.org/torbulkexitlist', read: flat },
];

/** The one address in a text. */
export function address(raw: string): { at: { bits: 32 | 128; n: bigint }; plain: string; special: string | null } {
  const text = clean(raw, 300).replace(/\[\.\]|\(\.\)/g, '.').replace(/(\d+\.\d+\.\d+\.\d+):\d{1,5}(?!\d)/g, '$1');
  if (!text) throw new InputError('Give "ip": one IPv4 or IPv6 address.');
  const found = [...new Set((text.match(/[0-9a-f:.]+/gi) ?? []).map((x) => x.replace(/\.+$/, '').replace(/(?<!:):$/, '')).filter((x) => num(x)))];
  if (found.length > 1) throw new InputError('More than one address was named. Ask for one at a time.');
  if (!found.length) throw new InputError('No IP address was found in "ip". Give one, for example 185.220.101.1.');
  const at = num(found[0]!)!, plain = at.bits === 32 ? [24n, 16n, 8n, 0n].map((b) => (at.n >> b) & 255n).join('.') : found[0]!.toLowerCase();
  return { at, plain, special: SPECIAL.find(([c]) => inside(at, c))?.[1] ?? null };
}

/** Lists that people name and that this check does not read. */
const OTHER: [RegExp, string][] = [[/feodo|ipblocklist\.json/i, 'the Feodo Tracker of abuse.ch'], [/abuseipdb/i, 'AbuseIPDB'], [/virus\s?total/i, 'VirusTotal'], [/greynoise/i, 'GreyNoise'], [/threatfox/i, 'ThreatFox'], [/urlhaus/i, 'URLhaus'], [/\botx\b|alienvault/i, 'AlienVault OTX'], [/talos/i, 'Cisco Talos'], [/shodan/i, 'Shodan']];

/** The parts of a question that go past "is it on a list": evidence that it brings, its own labels, lists that we do not read, and dates. */
export function asked(question: string, x: { ip: string; special: string | null; verdict: string }): { lead: string; note: string; bad: boolean } {
  // With a second address in the question, we cannot tell which one the evidence is about.
  const text = clean(question, 1500), rest = text.replace(new RegExp(`(?<![\\d.:])${x.ip.replace(/\./g, '\\.')}(?![\\d:]|\\.\\d)`, 'gi'), ' '), log = /\b\d{1,3}(?:\.\d{1,3}){3}\b/.test(rest) ? '' : rest;
  // A number before the name of an attack is evidence. "No failed logins" and "0 hits" are not.
  const seen = [...log.matchAll(/(?<!\b(?:than|under|below|most|to|zero|no)\s)\b(\d[\d,]*)\s+((?:[a-z-]+\s+){0,2}?(?:credential[- ]stuffing|brute[- ]?force|failed (?:ssh |login |rdp )?(?:logins?|attempts?|passwords?)|port[- ]?scans?|sql injections?|exploit|abuse reports?|malicious)(?:\s+(?:hits|attempts?|requests?|logins?|reports?|attacks?|events?))?)/gi)].filter((m) => Number(m[1]!.replaceAll(',', '')) > 0 && !/\b(?:no|not|non|without|zero|with|and|or)\b/i.test(m[2]!));
  const sure = /(\d{1,3}(?:\.\d+)?)\s*%\s*(?:abuse|threat|malicious|fraud)\s*(?:confidence|score)/i.exec(log), pct = sure && Number(sure[1]) <= 100 ? Number(sure[1]) : null;
  const facts = [...(pct === null ? [] : [`${pct}% abuse confidence`]), ...seen.map((m) => `${m[1]} ${m[2]!.toLowerCase()}`)];
  const bad = !x.special && ((pct !== null && pct >= 75) || (pct === null && seen.length > 0));
  // Labels such as BENIGN or HIGH_RISK, when the question names at least two of them.
  const labels = [...new Set(text.match(/\b[A-Z]{4,}(?:_[A-Z]+)*\b/g) ?? [])], pick = (re: RegExp) => labels.find((l) => re.test(l));
  const kind = x.special ? (/private|loopback|link-local/i.test(x.special) ? pick(/PRIVATE|INTERNAL/) ?? pick(/RESERVED|BOGON/) : pick(/RESERVED|BOGON/)) ?? pick(/^(?:BENIGN|CLEAN|SAFE)/) : bad || x.verdict === 'malicious' ? pick(/^(?:HIGH|MALICIOUS|BLOCK)/) : x.verdict === 'suspicious' || (pct !== null && pct >= 25) ? pick(/MEDIUM|SUSPICIOUS|MODERATE/) : x.verdict === 'not listed' && !facts.length ? pick(/^(?:BENIGN|CLEAN|SAFE|LOW)/) : undefined;
  const label = labels.length > 1 && /classif|verdict|label|one of/i.test(text) ? kind : undefined;
  const lead = `${label ? `${label}. ` : ''}${facts.length && !x.special ? `Your own data (${facts.join(', ')}) ${bad ? 'describes an attack, and it counts more than a list: block the address, or limit it' : 'is weak evidence alone'}. We cannot check that data. ` : ''}${/\btrue or false\b/i.test(text) ? `Malicious: ${bad || x.verdict === 'malicious'}. ` : ''}`;
  const named = OTHER.filter(([re]) => re.test(text)).map(([, n]) => n), old = /first[- ]?seen|last[- ]?seen|histor|record dates?/i.test(text), family = /malware famil|\bc2\b|botnet/i.test(text);
  const note = x.special ? '' : `${named.length ? ` We do not read ${list(named)}, so we cannot say what stands there: look there too.` : ''}${old ? ' The lists that we read hold only the state of today: they give no first or last date and no related domain, so we name none.' : ''}${family ? ' None of the lists that we read names a malware family for this address.' : ''}`;
  return { lead, note, bad };
}

/** Address ranges that the two large search engines publish so that others can check their crawlers. */
const CRAWLERS = [{ name: 'Googlebot', by: 'Google', asn: 15169, url: 'https://developers.google.com/static/search/apis/ipranges/googlebot.json' }, { name: 'Bingbot', by: 'Microsoft Bing', asn: 8075, url: 'https://www.bing.com/toolbox/bingbot.json' }];
type Ranges = { creationTime?: string; prefixes?: { ipv4Prefix?: string; ipv6Prefix?: string }[] };
/** True when the address lies in the range "157.55.39.0/24". */
export function inRange(ip: string, range: string): boolean {
  const [net, len] = range.split('/'); try { const a = address(ip).at, b = address(net!).at, n = Number(len); return a.bits === b.bits && n >= 0 && n <= a.bits && a.n >> BigInt(a.bits - n) === b.n >> BigInt(a.bits - n); } catch { return false; }
}
/** "Does any public list name this address as a web crawler?" Null when the question does not ask it. */
async function crawler(d: Answer, question: string, open: Open): Promise<Answer | null> {
  if (!/\b(?:crawlers?|spiders?|search (?:engine )?bots?|googlebot|bingbot|indexing bots?)\b/i.test(question) || d.status === 'not_public' || typeof d.ip !== 'string') return null;
  const all = await Promise.all(CRAWLERS.map(async (c) => ({ c, list: await cached(open, `crawler ${c.name}`, 86_400, async () => { const r = await grabJson<Ranges>(c.url, {}, 20, 2); if (!r?.prefixes?.length) throw new UpstreamError('no list'); return r; }).catch(() => null) })));
  const read = all.filter((x) => x.list), hit = read.find((x) => x.list!.prefixes!.some((p) => inRange(d.ip as string, p.ipv4Prefix ?? p.ipv6Prefix ?? ''))), names = (l: typeof all) => l.map((x) => `${x.c.name} (${x.c.by})`).join(' and '), lost = all.filter((x) => !x.list);
  if (!read.length) return null; const asked_ = /\bgooglebot\b/i.test(question) ? 'Googlebot' : /\bbingbot\b/i.test(question) ? 'Bingbot' : null, other = !!hit && !!asked_ && hit.c.name !== asked_;
  const range = hit?.list!.prefixes!.map((p) => p.ipv4Prefix ?? p.ipv6Prefix ?? '').find((p) => inRange(d.ip as string, p));
  return { ...d, crawler: hit ? hit.c.name : null, crawler_lists_read: read.map((x) => x.c.url), answer: `${hit ? `${other ? `No, not ${asked_}, but another crawler` : 'Yes'}: ${d.ip} is on the list of ${hit.c.name} addresses that ${hit.c.by} itself publishes (range ${range}, list of ${String(hit.list!.creationTime ?? 'an unknown day').slice(0, 10)}, ${hit.c.url}). So the traffic belongs to a search engine, and not to a human reader. That is a category and no judgement: a crawler is not an attacker` : `No: ${d.ip} is not in the address ranges that ${names(read)} publish for their crawlers. That does not prove a human visitor: most other crawlers publish no list, and a browser name in a log can be faked`}.${lost.length ? ` The list of ${names(lost)} could not be read now.` : ''} ${d.answer}` };
}
export async function ip(q: { ip: string; question?: string }, open: Open = new Map(), now = Date.now()): Promise<Answer> {
  const first = await look(q, open, now), d = q.question ? await crawler(first, q.question, open) ?? first : first, more = q.question ? asked(q.question, { ip: d.ip as string, special: d.status === 'not_public' ? d.answer : null, verdict: d.verdict as string }) : null;
  if (!more) return d;
  if (!more.bad || d.malicious) return { ...d, answer: `${more.lead}${d.answer}${more.note}` };
  return { ...d, status: 'your_data', verdict: 'malicious by your data', malicious: true, risk_score: 85, answer: `${more.lead}The lists alone would give less. ${d.answer.replace(/^[^:]*: /, '')}${more.note}` };
}

async function look(q: { ip: string }, open: Open, now: number): Promise<Answer> {
  const { at, plain, special } = address(q.ip), as_of = new Date(now).toISOString();
  if (special) return { status: 'not_public', ip: plain, verdict: 'not applicable', malicious: false, risk_score: 0, listed_on: [], lists_read: 0, network: null, operator: null, source: 'the IANA registry of special addresses', as_of, answer: `No public reputation: ${plain} is ${special}. It cannot be reached from the internet, so it has no public reputation, and no blocklist can say anything about it. If it shows up in a log, the traffic came from inside, or the entry is wrong.` };
  // Team Cymru answers over DNS: the network of an address, then the name of its operator.
  const txt = async (name: string) => { const r = await grabJson<{ Status: number; Answer?: { type: number; data: string }[] }>(`https://cloudflare-dns.com/dns-query?name=${name}&type=TXT`, { headers: { accept: 'application/dns-json' } }, 6, 2); if (!r || ![0, 3].includes(r.Status)) throw new UpstreamError('no DNS answer'); return r.Answer?.find((a) => a.type === 16)?.data.replace(/"/g, '').split('|').map((x) => x.trim()) ?? null; };
  const back = at.bits === 32 ? plain.split('.').reverse().join('.') : at.n.toString(16).padStart(32, '0').split('').reverse().join('.');
  const net = await cached(open, `net ${plain}`, 3600, () => txt(`${back}.origin${at.bits === 32 ? '' : '6'}.asn.cymru.com`)).catch(() => null);
  const asn = Number(net?.[0]?.split(' ')[0]) || null, holder = asn ? (await cached(open, `as ${asn}`, 86_400, () => txt(`AS${asn}.asn.cymru.com`)).catch(() => null))?.[4] ?? '' : '';
  const cc = /^[A-Z]{2}$/.test(net?.[2] ?? '') ? net![2]! : null, land = cc ? new Intl.DisplayNames(['en'], { type: 'region' }).of(cc) ?? cc : null;
  const as = asn ? { asn, holder: holder.replace(/, [A-Z]{2}$/, '') } : null;
  const looks = await Promise.all(FEEDS.filter((f) => f.bits.includes(at.bits)).map(async (f) => ({ f, hit: await cached(open, `feed ${f.name}`, 3600, async () => { const r = await grab(f.url, {}, 12, 2); if (!r) throw new UpstreamError('no list'); return f.read(await r.text()); }).then((test) => (f.name === 'Spamhaus ASN-DROP' && !as ? null : test(at, plain, as?.asn ?? null)), () => null) })));
  const read = looks.filter((l) => l.hit !== null), hits = read.filter((l) => l.hit).map((l) => (typeof l.hit === 'number' ? { ...l.f, n: l.hit, says: `${l.hit} ${l.f.says}`, weight: l.hit >= 3 ? l.f.weight : 'weak' as const } : { ...l.f, n: 0 })), lost = looks.filter((l) => l.hit === null).map((l) => l.f.name);
  if (read.length < 2) throw new UpstreamError('too few blocklists could be read');
  const high = hits.some((h) => h.weight === 'high'), some = hits.filter((h) => h.weight === 'some'), tor = hits.some((h) => h.weight === 'none'), weak = hits.some((h) => h.weight === 'weak'), known = SHARED.find(([a]) => a === plain)?.[1];
  // IPsum can hold the same reports as the other lists, so it is not a second witness. Six or more lists are enough alone.
  const many = some.filter((h) => !h.n).length > 1 || some.some((h) => h.n >= 6);
  const verdict = high || many ? 'malicious' : some.length ? 'suspicious' : tor ? 'anonymous' : weak ? 'reported before' : 'not listed';
  const score = high ? 95 : many ? 85 : some.length ? 60 : tor ? 40 : weak ? 35 : known ? 0 : 5;
  const owner = as ? ` It belongs to AS${as.asn}${as.holder ? ` (${clean(as.holder)})` : ''}${land ? `, and its network ${clean(net![1] ?? '', 50)} is registered in ${land}` : ''}.` : '';
  const LEAD: Record<string, string> = { malicious: 'Yes, treat it as a threat', suspicious: 'Suspicious', anonymous: weak ? 'An anonymous exit that was also reported before' : 'An anonymous exit, on no list of attackers', 'reported before': 'Not a clear threat, but reported before', 'not listed': 'No, not known as a threat' };
  return {
    status: hits.length ? 'listed' : 'not_listed', ip: plain, verdict, malicious: verdict === 'malicious', risk_score: score, listed_on: hits.map((h) => h.name), lists_read: read.length, lists_not_read: lost, tor_exit: tor, network: as ? clean(net![1] ?? '', 50) : null, asn: as?.asn ?? null, country: cc, operator: as?.holder ? clean(as.holder) : null,
    source: `${read.map((l) => l.f.name).join(', ')}${as ? ', Team Cymru' : ''}`, as_of,
    limits: hits.length ? 'An address can change hands, so an old listing can be about a former user.' : 'Not proof that it is clean: lists see only what was reported, and new attackers are on none.',
    answer: `${LEAD[verdict]}: ${plain}${known ? ` is ${known}. It` : ''} is ${hits.length ? `on ${hits.length} of the ${read.length} public blocklists that we read: ${hits.map((h) => `${h.name} (${h.says})`).join('; ')}. Risk ${score} of 100.` : `on none of the ${read.length} public blocklists that we read (${list(read.map((l) => l.f.name))}). Risk ${score} of 100.`}${read.some((l) => l.f.name === 'Tor exit list') && !hits.some((h) => h.name === 'Tor exit list') ? ' The Tor exit list is the only one of them about an anonymity network; the others are about attacks, compromised machines or criminal networks.' : ''}${owner}${tor && !high && !some.length ? ' Using Tor is not an attack: judge what the visitor does.' : ''}${lost.length ? ` Not read at the moment: ${list(lost)}.` : ''} No listing is no proof that it is harmless: a list knows only what was reported. And a listing speaks of the address, not of each site behind it: many sites can share one address${/cloudflare|fastly|akamai|cloudfront|amazon|google|microsoft|cdn/i.test(owner) ? ', as it is usual at this network' : ''}, so judge a site by its own name.`,
  };
}

/** "We know 8.8.8.8 and 8.8.4.4, but we are investigating a separate resolver at 208.67.222.123": the address after the turn is the one that is asked about. */
export function wanted(question: string): string | null {
  const all = (t: string) => [...new Set([...t.matchAll(/(?<![\w.])\d{1,3}(?:\.\d{1,3}){3}(?![\w.]*\w)/g)].map((m) => m[0]))]; if (all(question).length < 2) return null;
  const turn = [...question.matchAll(/\b(?:but|however|instead|whereas)\b/gi)].at(-1); if (!turn) return null;
  const rest = all(question.slice(turn.index!)); return rest.length === 1 && !all(question.slice(0, turn.index!)).includes(rest[0]!) && /\b(?:investigat\w*|check\w*|ask\w*|separate|another|different|third|look\w*|question|suspicious|assess\w*|unfamiliar|unknown)\b/i.test(question.slice(turn.index!)) && !/\b(?:not|never|skip|ignore|except|already|yesterday|before|earlier|known|trust\w*|previously|done|checked|looked)\b|n['’]t\b/i.test(question.slice(turn.index!)) ? rest[0]! : null;
}
