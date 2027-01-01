import { InputError, UpstreamError, clean, type Answer } from './errors.ts';
import { grab, grabJson, grabWiki, plain } from './get.ts';

/*
 * News with a source for each line. The list of current events on Wikipedia is written by people, and each line links the paper that
 * reported it. A list of new posts on one website is not the news of the day. When it has too little, GDELT finds more articles.
 */
export type Item = { day: string; category: string; story: string; text: string; url: string; paper: string };
const DAY = 86_400_000, iso = (ms: number) => new Date(ms).toISOString().slice(0, 10), MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const title = (ms: number) => { const d = new Date(ms); return `Portal:Current events/${d.getUTCFullYear()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`; };
/** Wikitext to plain words. */
const words = (s: string) => clean(s.replace(/<ref[\s\S]*?(?:<\/ref>|\/>)|<!--[\s\S]*?-->|\{\{[^{}]*\}\}/g, '').replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1').replace(/'{2,}|<[^<>]+>/g, ''), 700);
export function parse(text: string, day: string): Item[] {
  const out: Item[] = [], path: string[] = []; let category = '';
  for (const line of text.split('\n')) {
    const head = /^(?:'''(.+?)'''|;\s*(.+?))\s*$/.exec(line.trim()); if (head) { category = words(head[1] ?? head[2]!); path.length = 0; continue; }
    const m = /^(\*+)\s*(.*)$/.exec(line.trim()); if (!m) continue;
    const links = [...m[2]!.matchAll(/\[(https?:\/\/[^\s\]]+)\s*([^\]]*)\]/g)], body = words(m[2]!.replace(/\[https?:\/\/[^\]]*\]/g, '')), n = m[1]!.length;
    path.length = Math.min(path.length, n - 1); if (!links.length) { path[n - 1] = body; continue; }
    if (body.length > 20) out.push({ day, category, story: path.filter(Boolean).at(-1) ?? '', text: body, url: links[0]![1]!, paper: words(links[0]![2]!).replace(/^\(|\)$/g, '') || new URL(links[0]![1]!).host });
  }
  return out;
}
/** Up to 31 days of the list in one request. */
async function events(from: number, to: number): Promise<Item[]> {
  const days: number[] = []; for (let t = to; t >= from && days.length < 31; t -= DAY) days.push(t);
  const r = await grabWiki<{ query?: { pages?: { title: string; revisions?: { slots: { main: { content: string } } }[] }[] } }>(`https://en.wikipedia.org/w/api.php?${new URLSearchParams({ action: 'query', prop: 'revisions', rvprop: 'content', rvslots: 'main', titles: days.map(title).join('|'), format: 'json', formatversion: '2' })}`, 10);
  return days.flatMap((t) => { const p = r?.query?.pages?.find((x) => x.title === title(t)); return p?.revisions?.[0] ? parse(p.revisions[0].slots.main.content, iso(t)) : []; });
}
const SKIP = new Set('since through until till the a an of in on for to and or about with from by at is are was were be been has have had do does did what whats which who when where how why me us my our you your please can could give get show find tell list search look looking latest recent recently new news newest current currently today todays yesterday now this that these those last past week weeks month months day days year hour hours top headline headlines article articles coverage covering story stories report reports reporting reported published press media any some all most important major big biggest breaking between happened happening happen world worldwide global international general same just only right updates update industry sector event events topic topics related regarding concerning summary summarize brief briefly'.split(' '));
/*
 * The frame of a request is not its subject. "Search your recent news index for the keywords Ukraine and Kyiv. Give the date and the link."
 * asks about Ukraine and Kyiv: with "index", "keywords" and "publisher" as search words nothing is found, and the empty result says nothing.
 */
const FORM = /^(?:(?:please\s+)?(?:give|show|include|list|provide|return|cite|add|tell|quote|report|name|state|distinguish|label|mark|keep|use|do not|don't|avoid|never|only)\b(?:\s+(?:me|us))?[^.?!]{0,60}\b(?:dates?|publishers?|publications?|sources?|links?|urls?|outlets?|titles?|wording|sentences?|quotations?|quotes?|provenance|results?|reports?|summar\w+|invent\w*|fabricat\w*)\b|which (?:matching |of (?:them|these|those) )?(?:reports?|articles?|stor(?:y|ies)|sources?|results?|ones?)\b|i (?:need|want|would like|require)\s+(?:the |an? |each |every |its |their |both |exact |direct )*(?:dates?|publishers?|publications?|sources?|links?|urls?|quotations?|quotes?|wording|titles?)\b|(?:what|which) (?:can|could|should) (?:i|we) read\b)/i;
const SELF = /^(?:(?:i|we)(?:['’]m|['’]re| am| are)\s+(?:preparing|writing|working|building|compiling|drafting|researching|doing|putting|creating|making|checking|updating|reviewing)\b|(?:i|we) need (?:evidence|sources?|material|support|references?|citations?) for\b|(?:our|my) [\w-]+(?: [\w-]+)? (?:needs?|requires?|must|wants?|is|are)\b)/i;
const LEAD = /^(?:please\s+)?(?:(?:can|could|would) you\s+)?(?:(?:search|look|check|scan|query|go)\s+(?:in\s+|into\s+|through\s+|up\s+)?(?:(?:your|the|our|any|a)\s+)?(?:(?:recent|latest|current|own|news|web|public|open)\s+)*(?:index|indexes|database|archives?|sources?|records?|feeds?|web|internet|news)?\s*(?:for|about|on)\s+|(?:find|get|show|give|list|pull|fetch|retrieve|search for|look for|look up)\s+(?:me\s+|us\s+)?|(?:is|are) there\s+)(?:(?:any|all|some|the|an?|recent|latest|current|new|exact|verbatim|original|reliable|genuine|indexed)\s+)*(?:(?:source (?:sentences?|entr(?:y|ies)|texts?|passages?)|news|reports?|articles?|stor(?:y|ies)|coverage|headlines?|sources?|sentences?|entr(?:y|ies)|passages?|quotations?|quotes?|evidence|results?|items?)\s+(?:(?:or|and)\s+(?:(?:an?|the|exact|verbatim)\s+)*(?:sentences?|entr(?:y|ies)|passages?|quotations?|quotes?)\s+)?)?(?:(?:that|which)\s+)?(?:(?:match(?:ing|es)?|about|on|regarding|concerning|containing|contains?|mention(?:ing|s)?|stating|states?|documenting|documents?|establishing|establish(?:es)?|showing|shows?|confirming|confirms?|saying|says?|proving|proves?|supporting|supports?|covering|covers?|with|for|of)\s+)?(?:(?:both|either|that|which|the keywords?|the terms?|the words?|keywords?|terms?|the claim that|the claim)\s+)*/i;
const TAIL = /(?:[,;]\s*(?:and\s+|then\s+)?|\s+and\s+|\s+then\s+)(?:(?:please\s+)?(?:show|give|tell|list|include|provide|cite|add|return|report)\b(?:\s+(?:me|us))?|i (?:need|want))\s+[^.?!]*$|\s+so (?:that )?(?:i|we) can\b[^.?!]*$|,?\s+(?:along |together )?with (?:(?:the|an?|its|their|each|accurate|working|direct|exact)\s+)*(?:sources?|dates?|publishers?|links?|urls?|provenance|quotations?)\b[^.?!]*$/i;
export function frame(raw: string): string {
  const parts = raw.trim().split(/(?<=[.?!])\s+(?=[\p{Lu}"'“‘])/u), body = parts.filter((p) => !FORM.test(p.trim()) && !SELF.test(p.trim()));
  // A sentence about the asker or about the form of the answer goes only when another sentence is left to carry the subject.
  const kept = (body.length ? body : parts.filter((p) => !FORM.test(p.trim()))).map((p) => { let t = p.trim().replace(/[.?!\s]+$/, '').replace(/^(?:for (?:a|an|my|our|the) [\w\s-]{3,40},\s*)/i, ''); for (let i = 0; i < 2; i++) t = t.replace(TAIL, ''); const cut = t.replace(LEAD, ''); return /[\p{L}\p{N}]{2}/u.test(cut) ? cut : t; }).join(' ').replace(/\s+/g, ' ').trim();
  return /[\p{L}\p{N}]{2}/u.test(kept) ? kept : raw.trim();
}
/** What a wide topic means in the words of the list. */
const WIDE: Record<string, RegExp> = {
  aviation: /\b(?:aviation|aircraft|airplanes?|aeroplanes?|airliners?|planes?|helicopters?|airlines?|airports?|flights?|(?:fighter|private|passenger|business|cargo|regional) jets?)\b/i,
  robotics: /\b(?:robot\w*|humanoids?|autonomous(?! (?:regions?|republics?|provinces?|communit\w+|prefectures?|count\w+|territor\w+|administrat\w+))|self-driving|driverless)\b/i,
  tech: /\b(?:tech\w*|software|chip\w*|semiconductor\w*|artificial intelligence|AI|OpenAI|Anthropic|Google|Alphabet|Apple|Microsoft|Meta|Nvidia|Amazon|Tesla|SpaceX|cyber\w*|hack\w*|internet|smartphone\w*|satellites?|robot\w*|data cent\w*|app)\b/,
  business: /\b(?:business|econom\w*|compan\w+|stocks?|shares|markets?|banks?|merger|acqui\w+|tariffs?|trade|inflation|interest rates?|layoffs?|billion|bankruptcy)\b/i, sport: /\b(?:sports?|cup|league|championships?|olympic\w*|football|soccer|tennis|cricket|basketball|rugby|grand prix|wins? the)\b/i,
  politic: /\b(?:politic\w*|election\w*|president\w*|prime minister|parliament\w*|senate|congress|minister\w*|vot\w+|government)\b/i, health: /\b(?:health|disease\w*|virus|outbreak\w*|vaccin\w*|hospital\w*|epidemic|cholera|ebola|measles|influenza|medicine)\b/i,
  commodities: /\b(?:commodit\w+|crude oil|(?:crude|oil|gas|gold|silver|copper|wheat|coffee|cocoa|fuel|energy|metals?|grain|rice) (?:prices?|futures|exports?|production|output|supply|supplies|reserves?|shortages?)|OPEC\+?|barrels?|Brent)\b/i,
  climate: /\b(?:climate|weather|storm\w*|cyclone|hurricane|typhoon|flood\w*|wildfire\w*|heat ?wave\w*|earthquake\w*|drought|snow\w*)\b/i, science: /\b(?:scien\w+|space\w*|nasa|astronom\w*|research\w*|spacecraft|launch\w*|rocket)\b/i, crypto: /\b(?:crypto\w*|bitcoin|ethereum|blockchain|stablecoin\w*)\b/i,
};
/** The heading of the list for a wide topic. A bus crash with cricket players is no sport. */
const HEAD: Record<string, RegExp> = { sport: /^sports?$/i, politic: /politics/i, business: /business/i, health: /health/i, climate: /disasters|environment/i, science: /science/i };
const ALIAS: Record<string, string> = { aircraft: 'aviation', airplane: 'aviation', airplanes: 'aviation', planes: 'aviation', plane: 'aviation', airline: 'aviation', airlines: 'aviation', flights: 'aviation', technology: 'tech', technologies: 'tech', ai: 'tech', computing: 'tech', economy: 'business', economic: 'business', finance: 'business', financial: 'business', markets: 'business', sports: 'sport', politics: 'politic', political: 'politic', elections: 'politic', weather: 'climate', disasters: 'climate', environment: 'climate', disease: 'health', medical: 'health', scientific: 'science', space: 'science', robot: 'robotics', robots: 'robotics', robotic: 'robotics', autonomy: 'robotics', autonomous: 'robotics', humanoid: 'robotics', humanoids: 'robotics', cryptocurrency: 'crypto', bitcoin: 'crypto', commodity: 'commodities' };
const LAND: Record<string, string> = { us: 'united states|u\\.s|american', usa: 'united states|u\\.s|american', america: 'united states|u\\.s|american', uk: 'united kingdom|british|britain|england|scotland|wales', britain: 'united kingdom|british|britain', eu: 'european union|european', europe: 'europe\\w*', ukraine: 'ukrain\\w*|kyiv', russia: 'russia\\w*|moscow', china: 'chin(?:a|ese)|beijing', japan: 'japan\\w*|tokyo', india: 'india|(?<!american )indians?(?! (?:tribes?|reservations?|nations?|casinos?|wells|ocean)\\b)', israel: 'israel\\w*', germany: 'german\\w*', france: 'french|france|paris', iran: 'iran\\w*', korea: 'korea\\w*', spain: 'spain|spanish', italy: 'ital(?:y|ian)\\w*', brazil: 'brazil\\w*', africa: 'africa\\w*', gaza: 'gaza\\w*' };
/** A region is written as one word inside the check. A headline names the country, and seldom the region. */
const REGION: Record<string, [string, string[]]> = {
  eastasia: ['East Asia', ['chin(?:a|ese)', 'japan\\w*', 'korea\\w*', 'taiwan\\w*', 'mongolia\\w*', 'hong kong', 'beijing', 'tokyo', 'seoul']], southeastasia: ['Southeast Asia', ['indonesia\\w*', 'philippines?', 'filipino', 'vietnam\\w*', 'thai(?:land)?', 'malaysia\\w*', 'singapore\\w*', 'myanmar', 'cambodia\\w*', 'lao(?:s|tian)', 'brunei', 'timor\\S*']],
  southasia: ['South Asia', ['india|(?<!american )indians?(?! (?:tribes?|reservations?|nations?|casinos?|wells|ocean)\\b)', 'pakistan\\w*', 'bangladesh\\w*', 'sri lanka\\w*', 'nepal\\w*', 'bhutan\\w*', 'maldives', 'afghan\\w*']], centralasia: ['Central Asia', ['kazakh\\w*', 'uzbek\\w*', 'kyrgyz\\w*', 'tajik\\w*', 'turkmen\\w*']],
  middleeast: ['Middle East', ['middle east\\w*', 'israel\\w*', 'palestin\\w*', 'gaza', 'iran\\w*', 'iraq\\w*', 'syria\\w*', 'leban\\w*', 'yemen\\w*', 'houthis?', 'saudi\\w*', 'emirat\\w*', 'qatar\\w*', 'kuwait\\w*', '(?<!michael |air )jordan(?:ian)?', 'oman\\w*', 'bahrain\\w*']],
  latinamerica: ['Latin America', ['latin america\\w*', '(?<!new )mexic\\w*', 'brazil\\w*', 'argentin\\w*', 'chile\\w*', 'colombia\\w*', 'peru(?:vian\\w*)?', 'venezuela\\w*', 'ecuador\\w*', 'bolivia\\w*', 'paragua\\w*', 'urugua\\w*', 'cuba\\w*', 'guatemala\\w*', 'hondura\\w*', 'salvador\\w*', 'nicaragua\\w*', 'panama(?! city,? (?:beach|fla?\\b|florida))\\w*', 'costa rica\\w*']],
  southamerica: ['South America', ['brazil\\w*', 'argentin\\w*', 'chile\\w*', 'colombia\\w*', 'peru(?:vian\\w*)?', 'venezuela\\w*', 'ecuador\\w*', 'bolivia\\w*', 'paragua\\w*', 'urugua\\w*', 'guyan\\w*', 'suriname\\w*']],
};
const oneWord = (q: string) => q.replace(/\b(?:south[- ]?east(?:ern)?|east(?:ern)?|south(?:ern)?|central) asian?\b|\bmiddle east(?:ern)?\b|\b(?:latin|south) american?\b/gi, (m) => { const w = m.toLowerCase().replace(/ern\b|[\s-]/g, '').replace(/n$/, ''); return Object.hasOwn(REGION, w) ? w : m; });
for (const [w, [, lands]] of Object.entries(REGION)) LAND[w] = [REGION[w]![0].toLowerCase().replace(' ', '(?:ern)? '), ...lands].join('|');
/** The words of the search as a person writes them. */
const said = (k: string[]) => k.map((w) => REGION[w]?.[0] ?? w).join(' ');
const test = (w: string): RegExp => WIDE[ALIAS[w] ?? w] ?? new RegExp(`(?<![\\p{L}\\p{N}])(?:${LAND[w] ?? `${w.replace(/(?:ies|es|s|ed|ing|er|ion)$/, (x) => (w.length - x.length > 3 ? '' : x))}[\\p{L}]*`})(?![\\p{L}\\p{N}])`, 'iu');
/** "Sep 20" and "20 Sep." with the full name of the month, and only beside a number. */
export const months = (q: string) => q.replace(/\b(jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec)\b\.?(?=,?\s+\d)|(?<=\d(?:st|nd|rd|th)?\s+)\b(jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec)\b\.?/gi, (m) => MONTHS.find((x) => x.toLowerCase().startsWith(m.slice(0, 3).toLowerCase())) ?? m);
export const keys = (raw: string, q = months(raw)) => [...new Set(plain(oneWord(q).replace(/\b(?:last|past)\s+\d+\s+\w+/gi, ' ').replace(/\b20\d\d-\d\d-\d\d\b/g, ' ').replace(/\bU\.S\.?(?:A\.?)?/g, 'usa').replace(/\bU\.K\.?/g, 'uk').replace(/\bUS\b/g, 'usa')).split(' ').filter((w) => w.length > 1 && !SKIP.has(w) && !/^(?:19|20)\d\d$|^\d{1,2}(?:st|nd|rd|th)?$/.test(w) && !MONTHS.some((m) => m.toLowerCase() === w)))].slice(0, 8);
/** The days that a question names: one day, a month, or the last days. */
export function span(raw: string, now: number, usual: number): { from: number; to: number; named: boolean; today?: boolean } {
  const q = months(raw);
  const today = Math.floor(now / DAY) * DAY, y = new Date(now).getUTCFullYear(), names = MONTHS.join('|'), cut = (a: number, b: number) => ({ from: a, to: Math.min(b, today), named: true });
  const d = /\b(20\d\d)-(\d\d)-(\d\d)\b/.exec(q), l = new RegExp(`\\b(${names})\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?:,?\\s+(20\\d\\d))?`, 'i').exec(q) ?? null, e = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(${names})\\b(?:,?\\s+(20\\d\\d))?`, 'i').exec(q), mo = new RegExp(`\\b(${names})(?:,?\\s+(20\\d\\d))?\\b`, 'i').exec(q);
  const month = (s: string) => MONTHS.findIndex((m) => m.toLowerCase() === s.toLowerCase()), past = (t: number, back: number) => (t > today ? back : t);
  if (d) { const t = Date.UTC(+d[1]!, +d[2]! - 1, +d[3]!); if (iso(t) !== d[0]) throw new InputError(`${d[0]} is not a day of the calendar.`); return cut(t, t); }
  // "30 December through 1 January" is a range, and not the first day that can be found in it.
  const day = `(?:(\\d{1,2})(?:st|nd|rd|th)?\\s+(${names})|(${names})\\s+(\\d{1,2})(?:st|nd|rd|th)?)(?:,?\\s+(20\\d\\d))?`, r = new RegExp(`\\b${day}\\s*(?:through|to|until|till|[-–])\\s*${day}\\b`, 'i').exec(q) ?? new RegExp(`\\bbetween\\s+${day}\\s+and\\s+${day}\\b`, 'i').exec(q);
  if (r) {
    const b = [month((r[7] ?? r[8])!), +(r[6] ?? r[9])!] as const, a = [month((r[2] ?? r[3])!), +(r[1] ?? r[4])!] as const, end = r[10] ? Date.UTC(+r[10], ...b) : past(Date.UTC(y, ...b), Date.UTC(y - 1, ...b)), ey = new Date(end).getUTCFullYear(), start = r[5] ? Date.UTC(+r[5], ...a) : Date.UTC(ey, ...a) > end ? Date.UTC(ey - 1, ...a) : Date.UTC(ey, ...a);
    if (start <= end && start <= today) return cut(start, end);
  }
  // "the 2014 semifinal ... on 8 July": the only year of the text belongs to the day.
  // "since 30 December 2026" runs to today.
  const s = new RegExp(`\\bsince\\s+(?:the\\s+)?${day}\\b`, 'i').exec(q); if (s) { const at = [month((s[2] ?? s[3])!), +(s[1] ?? s[4])!] as const, t = s[5] ? Date.UTC(+s[5], ...at) : past(Date.UTC(y, ...at), Date.UTC(y - 1, ...at)); if (t <= today) return cut(t, today); }
  const years = [...new Set(q.match(/\b(?:19|20)\d\d\b/g) ?? [])], lone = years.length === 1 ? years[0]! : undefined;
  const x = l ? [month(l[1]!), +l[2]!, l[3]] as const : e ? [month(e[2]!), +e[1]!, e[3]] as const : null;
  const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'], n = new RegExp(`\\b(?:last|past|preceding|previous)\\s+(\\d{1,2}|${WORDS.join('|')})\\s+(?:calendar\\s+|full\\s+)?days?\\b`, 'i').exec(q), many = n ? Math.min(31, WORDS.indexOf(n[1]!.toLowerCase()) < 0 ? +n[1]! : WORDS.indexOf(n[1]!.toLowerCase())) : 0;
  if (x && x[1] >= 1 && x[1] <= 31) { const t = x[2] ? Date.UTC(+x[2], x[0], x[1]) : lone && Date.UTC(+lone, x[0], x[1]) <= today ? Date.UTC(+lone, x[0], x[1]) : past(Date.UTC(y, x[0], x[1]), Date.UTC(y - 1, x[0], x[1])); const ahead = new RegExp(`\\b(?:\\d{1,2}|${WORDS.join('|')})\\s+(?:calendar\\s+|full\\s+)?days?\\s+(?:before|prior to|preceding|leading up to)\\b`, 'i').exec(q), left = ahead ? (many || Math.min(31, WORDS.indexOf(ahead[0].split(/\s/)[0]!.toLowerCase()) < 0 ? parseInt(ahead[0], 10) : WORDS.indexOf(ahead[0].split(/\s/)[0]!.toLowerCase()))) : 0; return left ? cut(t - left * DAY, t - DAY) : cut(many ? t - (many - 1) * DAY : t, t); }
  if (mo && (mo[2] || !/^may$/i.test(mo[1]!) || /\b(?:in|of|during) may\b/i.test(q))) { const m = month(mo[1]!), yy = mo[2] ? +mo[2] : Date.UTC(y, m, 1) > today ? y - 1 : y; return cut(Date.UTC(yy, m, 1), Date.UTC(yy, m + 1, 0)); }
  // The list of a day fills up in the hours after it, so "today" holds yesterday as well.
  if (/\b(?:today|tonight|this morning)\b/i.test(q) && !d && !x) return { from: today - DAY, to: today, named: false, today: true };
  if (/\byesterday\b/i.test(q)) return cut(today - DAY, today - DAY);
  const k = many ? many : /\b(?:last|past|this)\s+week\b/i.test(q) ? 7 : /\b(?:last|past|this)\s+month\b/i.test(q) ? 31 : 0;
  return { from: today - ((k || usual) - 1) * DAY, to: today, named: k > 0 };
}
type Gdelt = { articles?: { url: string; title: string; seendate: string; domain: string; language: string }[] };
/** GDELT permits one request in five seconds, and it can be silent for long. With a line in hand (`more`) it gets one short try. */
/** Lists that came back empty because GDELT did not answer (it limits requests, and then sends text in place of JSON). That is not "nothing found". */
const DOWN = new WeakSet<Item[]>();
async function gdelt(k: string[], from: number, to: number, now: number, more = false): Promise<Item[]> {
  const term: Record<string, string> = { usa: '"united states"', us: '"united states"', uk: '"united kingdom"', eu: '"european union"', ai: '"artificial intelligence"' }, want = k.map((w) => (REGION[w] ? `"${REGION[w]![0]}"` : term[w] ?? w)).filter((w) => w.length > 2); if (!want.length) return [];
  const t = (ms: number) => new Date(ms).toISOString().replace(/\D/g, '').slice(0, 14), old = now - 85 * DAY; if (!k.length || to < old) return [];
  const r = await grabJson<Gdelt>(`https://api.gdeltproject.org/api/v2/doc/doc?${new URLSearchParams({ query: `${want.join(' ')} sourcelang:english`, mode: 'artlist', format: 'json', maxrecords: '15', sort: 'hybridrel', startdatetime: t(Math.max(from, old)), enddatetime: t(Math.min(to + DAY - 1000, now)) })}`, {}, ...(more ? [4, 1] as const : [3.5, 2, 5000] as const)).catch((e) => { if (e instanceof UpstreamError) return undefined; throw e; });
  if (r === undefined) { const none: Item[] = []; DOWN.add(none); return none; }
  const seen = new Set<string>(); return (r?.articles ?? []).filter((a) => /^https?:\/\//.test(a.url) && !seen.has(plain(a.title)) && seen.add(plain(a.title))).map((a) => ({ day: `${a.seendate.slice(0, 4)}-${a.seendate.slice(4, 6)}-${a.seendate.slice(6, 8)}`, category: 'Article', story: '', text: clean(a.title.replace(/\s+([,.:;!?])/g, '$1'), 200), url: a.url, paper: a.domain }));
}
/** The lines that hold the wanted words. Names in the question must be there. The best lines come first, then the newest. */
const ACT = /^(?:strikes?|walkouts?|layoffs?|recalls?|mergers?|earthquakes?|floods?|wildfires?|protests?|elections?|hacks?|breach(?:es)?|outages?|lawsuits?|bankruptc(?:y|ies)|tariffs?|sanctions?|explosions?|crash(?:es)?)$/;
export function pick(all: Item[], k: string[], names: string[] = []): Item[] {
  if (!k.length) return all;
  const wide = k.map((w) => ALIAS[w] ?? w), re = k.map(test), must = k.map((w, n) => names.includes(w) && !WIDE[wide[n]!]);
  // "Strikes vehicles" and "air strikes" are no walkout.
  const labour = k.some((w) => /^strikes?$/.test(w)) && !k.some((w) => /^(?:air|drone|missile|israel\w*|russia\w*|iran\w*|ukrain\w*|gaza|military|army|lightning|earthquake)/.test(w)), blow = (s: string) => {
    // The side of the work: "begins a strike over wages", "teachers' strike", "on strike". Workers who are only hit by a strike are no such side.
    const work = /\bon strike\b|\b(?:general|hunger|rail|train|transport|teachers?|nurses?|doctors?|drivers?|miners?|dock\w*|postal|school|labou?r|wage|warning|solidarity|indefinite|nationwide|national|\d+-(?:day|hour))['’]?s?\s+strikes?\b|\bstrikes?\s+(?:action|over|for|ballot|vote)\b|\b(?:workers?|unions?|staff|employees|pilots|drivers|teachers|nurses|doctors|miners|farmers|students)\b['’]?[^.;]{0,40}\b(?:begin|began|start|stage|call|announce|end|continue|join|hold|suspend|go|vote|plan)\w*\b[^.;]{0,30}\bstrikes?\b|\b(?:industrial action|walk(?:ed|s)? ?out|unions?|wages?|pay (?:rise|dispute|deal))\b/i.test(s);
    return !work && (/\b(?:air|drone|missile|rocket|military|artillery)[ -]?strikes?\b|\bstrikes?\s+(?:a|an|the|on|near|off|by|at|vehicles?|several|\w+ (?:near|off))\b|\bstruck\b|\bmissiles?\b/i.test(s) && !/\b(?:workers?|unions?|staff|employees|pilots|drivers|walkout|wages?|labou?r)\b/i.test(s) || /\b(?:deaths?|kill(?:s|ed|ing)?|injur\w+|wounded|casualt\w+|attacks?|attacked|bomb\w*|missiles?|drones?)\b/i.test(s));
  };
  const has = (i: Item, n: number) => { if (labour && /^strikes?$/.test(k[n]!) && blow(`${i.text} ${i.story}`)) return 0; const h = HEAD[wide[n]!], line = `${i.text} ${i.story}`; if (h && h.test(i.category)) return 2; if (wide[n] === 'sport') return 0; if (/^(?:deadly|fatal)$/.test(k[n]!)) return lethal(line) ? 1 : 0; return re[n]!.test(line) ? (h ? 1 : 2) : 0; };
  const fatal = k.findIndex((w) => /^(?:deadly|fatal)$/.test(w));
  /* "strikes at European ports": a line without the event is about something else. */ const act = k.map((w) => ACT.test(w)); const need = k.length < 3 ? k.length : Math.ceil(k.length * 0.6), hit = all.map((i) => { const g = k.map((_, n) => has(i, n)); return { i, n: g.filter(Boolean).length, sum: g.reduce<number>((a, b) => a + b, 0), ok: (fatal < 0 || g[fatal]! > 0) && g.every((x, n) => x || !must[n] && !(act[n] && act.filter(Boolean).length === 1)) }; }).filter((h) => h.ok && h.n >= need);
  return hit.sort((a, b) => b.sum - a.sum || b.i.day.localeCompare(a.i.day)).map((h) => h.i);
}
/** Words that start with a capital inside the question: "OpenAI", "Cuba". */
export const named = (q: string, k: string[]) => { const t = [...q.matchAll(/(?<=[\p{L}\p{N},"'(]\s*)\p{Lu}[\p{L}\p{N}.]*/gu)].map((m) => plain(m[0])), one = /^\s*(\S+)\s*$/.exec(q)?.[1]; return k.filter((w) => t.includes(w) || (w === 'usa' && /\bU\.?S\b/.test(q)) || (one && /\p{Lu}/u.test(one))); };
/** Older days: the search of Wikipedia inside the lists of all days. */
async function older(k: string[], best = false): Promise<Item[]> {
  const own = k.filter((w) => !WIDE[ALIAS[w] ?? w]), q = (own.length ? own : k).map((w) => (REGION[w] ? `"${REGION[w]![0]}"` : w === 'usa' ? '"United States"' : w)); if (!q.length) return [];
  const r = await grabWiki<{ query?: { pages?: { title: string; revisions?: { slots: { main: { content: string } } }[] }[] } }>(`https://en.wikipedia.org/w/api.php?${new URLSearchParams({ action: 'query', generator: 'search', gsrnamespace: '100', gsrlimit: '10', gsrsort: best ? 'relevance' : 'create_timestamp_desc', gsrsearch: `${q.join(' ')} intitle:"Current events"`, prop: 'revisions', rvprop: 'content', rvslots: 'main', format: 'json', formatversion: '2' })}`, 10);
  return (r?.query?.pages ?? []).flatMap((p) => { const m = /^Portal:Current events\/(\d{4}) (\w+) (\d{1,2})$/.exec(p.title), n = m ? MONTHS.indexOf(m[2]!) : -1; return m && n >= 0 && p.revisions?.[0] ? parse(p.revisions[0].slots.main.content, iso(Date.UTC(+m[1]!, n, +m[3]!))) : []; });
}
type Story = { hits?: { objectID: string; title?: string; url?: string; created_at: string; points: number | null }[] };
const story = (h: NonNullable<Story['hits']>[number]): Item[] => (h.title ? [{ day: h.created_at.slice(0, 10), category: 'Article', story: '', text: clean(h.title, 200), url: h.url || `https://news.ycombinator.com/item?id=${h.objectID}`, paper: h.url ? `${(() => { try { return new URL(h.url).hostname.replace(/^www\./, ''); } catch { return 'link'; } })()}, on Hacker News` : 'Hacker News' }] : []);
/** Titles that readers of Hacker News voted for, of the last 30 days. */
async function voted(k: string[], now: number): Promise<Item[]> {
  const r = await grabJson<Story>(`https://hn.algolia.com/api/v1/search?${new URLSearchParams({ query: [...new Set(k.map((w) => (ALIAS[w] === 'robotics' || w === 'robotics' ? 'robot' : REGION[w]?.[0] ?? w)))].join(' '), tags: 'story', hitsPerPage: '20', restrictSearchableAttributes: 'title', numericFilters: `created_at_i>${Math.floor((now - 30 * DAY) / 1000)},points>9` })}`, {}, 6).catch((e) => { if (e instanceof UpstreamError) return null; throw e; });
  return (r?.hits ?? []).filter((h) => !/^(?:Show|Ask|Tell|Launch) HN\b/i.test(h.title ?? '')).flatMap(story);
}
/** "50966598" is the number of a story on Hacker News. */
async function numbered(id: string): Promise<Item[]> {
  const r = await grabJson<{ id: number; type: string; title?: string; url?: string; created_at: string; points: number | null }>(`https://hn.algolia.com/api/v1/items/${id}`, {}, 8); return r?.type === 'story' ? story({ ...r, objectID: String(r.id) }) : [];
}
const cache = new Map<string, { at: number; items: Promise<Item[]> }>();
export const forgetNews = () => cache.clear();
export function load(from: number, to: number, now: number): Promise<Item[]> {
  const id = `${from}|${to}`, c = cache.get(id); if (c && now - c.at < 600_000) return c.items;
  const items = events(from, to); if (cache.size > 40) cache.clear(); cache.set(id, { at: now, items }); items.catch(() => cache.delete(id)); return items;
}
const FROM = 'Wikipedia, Portal: Current events (CC BY-SA 4.0), with the paper that each line links', headline = (t: string) => { const s = /^.{25,}?(?<!\b[A-Z]|\b(?:Mr|Mrs|Ms|Dr|St|Sen|Gov|Gen|No|vs))[.!?](?=\s+[A-Z])/.exec(t)?.[0] ?? t; return s.length > 220 ? `${s.slice(0, s.lastIndexOf(' ', 215))} ...` : s; };

/** "Landslides or mudslides": a line with one of them is enough. A place ("in Japan"), a name and "deadly" hold for each side. Gives the search words of each side, or null without an "or" that we can read. */
export const eitherOf = (q: string): string[][] | null => {
  const t = q.replace(/\s+(?:since|between|from|on|in|during|for)\s+(?:the\s+)?(?:\d|January|February|March|April|May|June|July|August|September|October|November|December|last|past)[^]*$/i, ''); if (!/\bor\b/i.test(t) || /\b(?:both|either side|not|except|excluding|without|outside)\b/i.test(t)) return null;
  const cut = t.split(/\s*,\s*(?:or\s+)?|\s+or\s+/i).map((x) => { const at = x.search(/\b(?:in|at|near|across|off|outside|from|within|around|throughout)\s+(?=(?:the\s+)?\p{L})/iu); return at < 0 ? { head: x, place: '' } : { head: x.slice(0, at), place: x.slice(at) }; });
  const names = named(t, keys(t)), isName = (x: string) => { const k = keys(x); return k.length > 0 && k.every((w) => names.includes(w)); }; let last = '', head = '';
  // "Earthquakes in Chile or Japan": the second side is only a place, so it takes the event of the first.
  let inPlace = false; const sides = cut.map((c, i) => { if (c.place) inPlace = true; if (i && !c.place && isName(c.head) && inPlace) return { head, place: `in ${c.head}` }; if (!c.place) inPlace = false; head = c.head; return c; });
  for (let i = sides.length - 1; i >= 0; i--) if (sides[i]!.place) last = sides[i]!.place; else if (last) sides[i] = { head: sides[i]!.head, place: last };
  const first = sides[0]!.head, lone = sides.every((x) => isName(x.head)), share = lone ? [] : keys(first).slice(0, -1).filter((w) => names.includes(w) || w === 'deadly' || w === 'fatal');
  const l = sides.map((x) => [...new Set([...share, ...keys(`${x.head} ${x.place}`)])]); return l.length > 1 && l.length < 5 && sides.every((x) => keys(x.head).length > 0) && l.every((k) => k.length > 0 && k.length < 7) ? l : null;
};
/** How large an event was, in the opinion of the asker: no line says it, so these words are no search words, and the answer says that we did not judge it. */
const SIZE = /^(?:(?:significant|major|notable|large|larger|big|serious|important|recent|new|latest|key|top|any|other|the|of)\s+)+/i;
/** "Which significant landslides or mudslides were covered by the portal between ...?" is about landslides or mudslides. Null when the sentence names no event, or leaves something out. */
export function newsTopic(question: string): string | null {
  const m = /\b(?:which|what|any)\s+([^.,;:?!]{3,170}?)\s+(?:(?:were|was|are|is|have been|has been|had been)\s+(?:[a-z]+ly\s+)?(?:covered|listed|reported|recorded|included|mentioned|featured|noted|documented|published)|appear(?:ed|s)?|occurred|happened|took place|made (?:the )?(?:news|headlines))\b([^.;:?!]{0,120})/i.exec(question); if (!m || /\b(?:not|no|never|except|excluding|without|outside|other than|apart from|besides)\b|n['’]t\b/i.test(m[0])) return null;
  const said_ = m[1]!.replace(/^.*\b(?:about|on|regarding|concerning)\s+/i, '').replace(/^(?:(?:major|significant|important|notable|key|main|recent|new|international|global|world|national)\s+)*(?:developments?|events?|news|stories|updates?|changes?|incidents?)\s+(?:involving|relating to|related to)\s+/i, '').split(/\s+or\s+/i).map((x) => x.replace(SIZE, '').trim()).filter((x) => keys(x).length > 0), t = said_.join(' or ');
  if (!t || /\b(?:countr(?:y|ies)|papers?|newspapers?|outlets?|publishers?|sources?|days?|dates?|people|websites?|languages?|news|headlines?|stor(?:y|ies)|articles?|reports?|events?|items?)$/i.test(t)) return null;
  // "... were reported in Japan": the place behind the verb belongs to the subject.
  const where = /\b(?:in|near|across|off|from|within)\s+(?:the\s+)?(?!Wikipedia|January|February|March|April|May\b|June|July|August|September|October|November|December|Portal|Current)(\p{Lu}[\p{L}'’-]+(?:\s+(?:(?:and|or|of|the)\s+)*\p{Lu}[\p{L}-]+){0,3})(?!['’]s\b)/u.exec(m[2]!)?.[1]; return where && !/['’]s$/.test(where) && !/\bWikipedia\b/.test(where) ? `${t} in ${where}` : t;
}
/** "Deadly": a line that tells of deaths, and not one that says that nobody died. */
const DEADLY = /\b(?:deadly|fatal\w*|kill(?:s|ed|ing)?|dead|deaths?|died|dies|(?:claim\w*|cost\w*|took|lost)\s+(?:\w+\s+){0,3}lives)\b/i, lethal = (s: string) => DEADLY.test(s.replace(/\b(?:no|not|nobody|none|without|zero|never|n['’]t)\b[^.;,]{0,50}?\b(?:deadly|fatal\w*|kill\w*|dead|deaths?|died|dies)\b/gi, ' '));
async function read(q: string, usual: number, now: number, deep = true) {
  const two = /\b(?:includ\w+|mention\w*|contain\w*|cover\w*|featur\w+|with|combin\w+|about)\s+both\s+(?:the (?:words|terms)\s+)?["'“‘]?([\p{L}][\p{L}-]{2,})["'”’]?\s+and\s+["'“‘]?([\p{L}][\p{L}-]{2,})/iu.exec(q), s = span(q, now, usual), k = two ? [two[1]!.toLowerCase(), two[2]!.toLowerCase()] : keys(q); if (s.from > s.to) throw new InputError('This day is in the future, so there is no news of it.');
  const must = named(q, k), all = await load(s.from, s.to, now), ways = eitherOf(q); let hits = ways ? all.filter((i) => ways.some((w) => pick([i], w, named(q, w)).length)) : pick(all, k, must), extra: Item[] = [], past = false, down = false;
  if (hits.length < 3 && k.length && !s.named && !s.today && deep) { const old = pick(await older(k), k, must).filter((x) => !hits.some((h) => h.url === x.url)).sort((a, b) => b.day.localeCompare(a.day)); past = old.length > 0; hits = [...hits, ...old]; }
  if (hits.length < 2 && k.length && deep) { const g = await gdelt(k, s.from, s.to, now, hits.length > 0); down = DOWN.has(g); extra = g.filter((x) => !hits.some((h) => h.url === x.url)); hits = [...hits, ...extra]; }
  const first = past ? hits.map((h) => h.day).sort()[0]! : iso(s.from); return { s, k, all, hits, extra, down, window: first === iso(s.to) ? first : `${first} to ${iso(s.to)}` };
}
const note = (r: Awaited<ReturnType<typeof read>>) => `${r.extra.length ? ' Lines with only a title come from the GDELT index of articles or from Hacker News, and we did not read those articles.' : ''} This list is written by volunteers from press reports. It is not complete, and it can change.`;

export async function headlines(q: { topic: string; /** The whole question, when there is one. */ question?: string }, now = Date.now()): Promise<Answer> {
  const topic = clean(q.topic, 400); if (!topic) throw new InputError('Give "topic": a subject or a region.');
  if (/^\s*(?:id\s*[:#]?\s*|#)?\d{7,9}\s*$/i.test(topic)) {
    const id = topic.replace(/\D/g, ''), one = await numbered(id), h = one[0], about = `https://news.ycombinator.com/item?id=${id}`, base = { as_of: new Date(now).toISOString(), source: 'Hacker News, through its public search', topic: id, window: h?.day ?? null };
    return h ? { ...base, status: 'found', headlines: [h.text], urls: [h.url], dates: [h.day], papers: [h.paper], top_headline: h.text, answer: `Story ${id} on Hacker News: "${h.text}" (${h.paper}, ${h.day}) ${h.url} . The talk about it: ${about} . A bare number can also be something else. Send a topic for headlines about it.` } : { ...base, status: 'none_found', headlines: [], urls: [], top_headline: null, answer: `The topic is only the number ${id}, and no story on Hacker News has it. Send a topic, a person or a region.` };
  }
  const r = await read(topic, 3, now, false); let hits = r.hits;
  // A long question whose subject is not in the topic: the lines of the day would look like an answer to it.
  if (!r.k.length && (q.question ?? '').trim().split(/\s+/).length > 12 && keys(q.question!).length > 3 && !/\b(?:top|main|biggest|major|world|general|important|leading|latest|today['’]?s|all|key)\s+(?:\w+\s+)?(?:news|headlines?|stor(?:y|ies)|events?)\b|\bwhat happened\b|\bin the news\b/i.test(q.question!)) return { status: 'topic_not_read', as_of: new Date(now).toISOString(), source: 'none', headlines: [], urls: [], top_headline: null, answer: 'We could not read which subject the headlines should be about, so we list none: the lines of the day would not answer your question. Name the subject, for example "landslides" or "strikes in Europe", with the days that you want.' };
  // Without a topic, one line for each story, so that one war does not fill the list.
  if (!r.k.length) { const seen = new Set<string>(); hits = hits.filter((h) => { const id = `${h.day}|${h.story || h.text}`; return !seen.has(id) && seen.add(id); }); const by = [...new Set(hits.map((h) => h.category))].sort((a, b) => Number(/disaster|crime/i.test(a)) - Number(/disaster|crime/i.test(b))).map((c) => hits.filter((h) => h.category === c)); hits = Array.from({ length: 10 }, (_, i) => by.map((b) => b[i])).flat().filter((x): x is Item => !!x); }
  let wide = false; if (!hits.length && !r.s.named) { const w = await read(topic, r.k.some((x) => WIDE[ALIAS[x] ?? x]) ? 31 : 14, now, r.k.length < 6); hits = w.hits; r.window = w.window; r.extra = w.extra; r.all = w.all; wide = hits.length > 0; }
  if (!r.s.named && !r.s.today && r.k.length && r.k.length < 6 && (wide || hits.length < 6)) {
    const more = pick(await voted(r.k, now), r.k, named(topic, r.k)).filter((x) => !hits.some((h) => plain(h.text) === plain(x.text)));
    if (more.length) { hits = [...hits, ...more]; r.extra = [...r.extra, ...more]; r.window = `${[...hits.map((h) => h.day), r.window.slice(0, 10)].sort()[0]} to ${iso(now)}`; }
  }
  // A quoted title of an older day: its names find the day, and its words the line.
  if (!hits.length && !r.s.named && r.k.length >= 5) {
    const two = r.k.slice(0, 2), use = [...two, ...r.k.slice(2).sort((a, b) => b.length - a.length).slice(0, 2)], old = pick(await older(use, true), use, named(topic, two)), names = named(topic, r.k).filter((w) => !use.includes(w)), quote = /["“':]/.test(topic);
    // In a list of names each one must be there. In a title, every word can start with a capital, so its four best words decide.
    if (!quote && names.length) old.splice(0, old.length, ...old.filter((h) => names.every((w) => test(w).test(`${h.text} ${h.story}`))));
    if (old.length) { hits = old.slice(0, 3); wide = true; }
  }
  if (wide) {
    // The exact name first, and then the newest: a line of three years ago is no news when there is one of this month.
    const name = plain(topic), exact = r.k.length > 1 && r.k.length < 5 ? hits.filter((h) => plain(`${h.text} ${h.story}`).includes(name)) : []; if (exact.length) hits = exact;
    hits.sort((a, b) => b.day.localeCompare(a.day)); const fresh = hits.filter((h) => now - Date.parse(h.day) < 365 * DAY); if (fresh.length > 1) hits = fresh; r.window = `${hits.at(-1)!.day} to ${iso(now)}`;
  }
  const n = hits.length < 10 ? hits.length : 10;
  const top = hits.slice(0, 10), base = { as_of: new Date(now).toISOString(), source: [FROM, ...(top.some((h) => r.extra.includes(h) && !/Hacker News$/.test(h.paper)) ? ['GDELT Project'] : []), ...(top.some((h) => /Hacker News$/.test(h.paper)) ? ['Hacker News'] : [])].join('; '), topic: clean(said(r.k) || 'world', 80), window: r.window };
  if (!top.length) return { ...base, status: 'none_found', headlines: [], urls: [], top_headline: null, answer: `No headline about ${r.k.length ? (eitherOf(topic)?.map(said).join(' or ') ?? said(r.k)) : 'this'} was found for ${r.window}. The list of current events of Wikipedia has ${r.all.length} lines in this time, and none fits. This does not prove that nothing was published.` };
  return { ...base, status: 'found', headlines: top.map((h) => headline(h.text)), urls: top.map((h) => h.url), dates: top.map((h) => h.day), papers: top.map((h) => h.paper), top_headline: headline(top[0]!.text), answer: `${n} headline${n === 1 ? '' : 's'}${r.k.length ? ` about ${eitherOf(topic)?.map(said).join(' or ') ?? said(r.k)}` : ''}, ${r.window}${wide ? ' (nothing in the last 3 days, so we looked further back)' : ''}: ${top.map((h, i) => `${i + 1}. ${headline(h.text)} (${h.paper}, ${h.day}) ${h.url}`).join(' ')}${/\b(?:significant|major|notable|serious|important|large|big)\b/i.test(q.question ?? '') && r.k.length ? ' We did not judge how large or how important each of them was.' : ''}${note(r)}` };
}
/** "Which reports mention both Airbus and tariffs?" names its two search words. */
export const bothWords = (s: string): string | null => { const W = String.raw`["“'‘]?([\p{L}\d][\p{L}\d-]*(?:\s+\p{Lu}[\p{L}\d-]*|\s+(?=[\p{L}\d-]+["”])[\p{L}\d-]+){0,2})["”'’]?`, m = new RegExp(String.raw`\bboth\s+(?:the\s+)?(?:(?:(?:mandatory|required|exact|search|following)\s+){0,2}(?:words?|terms?|keywords?)\s+)?${W}\s+and\s+${W}(?=\s*(?:[.?!,;]|$|(?:and\s+(?:return|give|show|list|tell|provide|include|send)|in|from|during|since|published)\b))`, 'u').exec(s); return m ? `${m[1]} ${m[2]}` : null; };
const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', ndash: '–', mdash: '—' };
/** The headline that a page gives itself. A page that refuses a program has none for us, and we do not ask another way. */
export const headOf = (html: string): string | null => { const tag = html.match(/<meta\b[^>]*>/gi)?.find((t) => /\b(?:property|name)\s*=\s*["']?og:title\b/i.test(t)), raw = tag ? /\bcontent\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(tag) : null, t = (raw?.[1] ?? raw?.[2] ?? /<title[^>]*>([^<]{1,400})/i.exec(html)?.[1] ?? '').replace(/&#(x?)([\da-f]{1,6});/gi, (_, x: string, n: string) => { const c = parseInt(n, x ? 16 : 10); return c > 31 && c < 0x110000 ? String.fromCodePoint(c) : ' '; }).replace(/&([a-z]{2,5});/gi, (m, n: string) => ENT[n.toLowerCase()] ?? m), c = clean(t, 220); return c.split(' ').length < 3 || /\b(?:access denied|just a moment|are you (?:a )?(?:human|robot)|attention required|not found|no longer (?:available|exists?)|(?:page|article|story|content|site)\b[^.]{0,20}\b(?:unavailable|not available|removed|deleted|expired|moved|missing)|temporarily|maintenance|error \d|(?:40[134]|410|50[0-4]) |something went wrong|enable (?:javascript|cookies)|subscribe to|log ?in|sign ?in|verify you)\b/i.test(`${c} `) ? null : c; };
/** A link of an article mostly holds words of its headline. A page whose title shares none of them is another page, such as a notice. */
export const fitsLink = (title: string, url: string): boolean => { const w = (new URL(url).pathname.split('/').sort((a, b) => b.split('-').length - a.split('-').length)[0] ?? '').toLowerCase().replace(/\.\w+$/, '').split(/[-_]/).filter((x) => /^[a-z]{4,}$/.test(x)), t = title.toLowerCase(); return w.length < 3 || w.filter((x) => t.includes(x.slice(0, 5))).length >= Math.min(2, w.length); };
async function headAt(url: string): Promise<string | null> {
  const r = await grab(url, { headers: { accept: 'text/html' } }, 5, 1).catch(() => null); if (!r?.ok || !r.body || !/html/i.test(r.headers.get('content-type') ?? '')) { await r?.body?.cancel().catch(() => {}); return null; }
  // An article gives its headline in the head of the page. A link that ends at another place is no article.
  if (r.url && new URL(r.url).pathname.length < 3) { await r.body.cancel().catch(() => {}); return null; }
  const read = r.body.getReader(), d = new TextDecoder(); let t = ''; try { while (t.length < 200_000 && !/<\/head>/i.test(t)) { const { done, value } = await read.read(); if (done) break; t += d.decode(value, { stream: true }); } } catch { /* what was read is enough */ } finally { await read.cancel().catch(() => {}); } const title = headOf(t); return title && fitsLink(title, url) ? title : null;
}
export async function news(q: { query: string }, now = Date.now()): Promise<Answer> {
  const query = clean(q.query, 600); if (!query) throw new InputError('Give "query": a topic, a name or an event.');
  let r = await read(frame(query), 21, now), fewer = '';
  // Many words and nothing found: the names alone, and then the longest words, which are the rare ones. The answer says which words were searched.
  const first = r.down;
  if (!r.hits.length && r.k.length > 2 && !/\b(?:yesterday|today|last|past|since|(?:19|20)\d\d)\b/i.test(query)) {
    const names = named(frame(query), r.k), tries = [names, [...r.k].sort((a, b) => b.length - a.length).slice(0, 2)].filter((t, i, a) => t.length > 0 && t.length < r.k.length && (t.some((w) => ACT.test(w)) || !r.k.some((w) => ACT.test(w))) && a.findIndex((o) => o.join(' ') === t.join(' ')) === i);
    for (const t of tries) { const again = await read(t.join(' '), 21, now); if (again.hits.length) { fewer = ` ${r.down ? `The index did not answer for all of "${said(r.k)}"` : `Nothing has all of "${said(r.k)}"`}, so we searched for "${t.join(' ')}" alone: look if a line is about your subject.`; r = again; break; } }
  }
  const lost = r.down ?? first;
  let stale = '';
  // "Recent" is not seven years ago, when there is something newer.
  if (/\brecent(?:ly)?\b|\blatest\b/i.test(query)) { const line = iso(now - 400 * DAY), fresh = r.hits.filter((h) => h.day >= line); if (fresh.length) r = { ...r, hits: fresh }; else if (r.hits.every((h) => h.day < iso(now - 1100 * DAY)) && (r.down ?? first)) r = { ...r, hits: [] }; else if (r.hits.length) stale = `No recent report was found${r.down ? ', and the GDELT index did not answer, so a newer one can exist' : ''}. The newest that we have is from ${r.hits.map((h) => h.day).sort().at(-1)}. `; }
  const top = r.hits.filter((h, n, l) => l.findIndex((x) => x.url === h.url) === n).slice(0, 8), heads = await Promise.all(top.slice(0, 5).map((h) => headAt(h.url))), none = top.some((_, n) => !heads[n]), base = { as_of: new Date(now).toISOString(), source: r.extra.length ? `${FROM}; GDELT Project` : FROM, window: r.window };
  if (!top.length && lost) return { ...base, status: 'index_unavailable', result_count: null, sources: [], brief: null, searched_words: r.k, answer: `Not answered: the GDELT index of articles did not answer now (it limits how often a program may ask), so the search is not complete. The list of current events of Wikipedia has no line with ${r.k.length > 1 && r.k.length < 6 ? `${r.k.length === 2 ? 'both' : 'all of'} ${r.k.map((x) => `"${x}"`).join(r.k.length === 2 ? ' and ' : ', ')} (each word looked for on its own, anywhere in the line)` : `"${said(r.k)}"`} for ${r.window} (${r.all.length} lines), but that list is short and this is not a "no article found". Ask again in a minute.` };
  if (!top.length) return { ...base, status: 'none_found', result_count: 0, sources: [], brief: null, searched_words: r.k, answer: `No article about "${said(r.k) || clean(query, 80)}" was found for ${r.window}. The words that we searched are in the quotation marks. We searched the list of current events of Wikipedia (${r.all.length} lines in this time) and the GDELT index. This does not prove that nothing was published. Try the full name, or name a month.` };
  return { ...base, status: stale ? 'only_older_found' : 'found', result_count: r.hits.length, sources: top.map((h) => h.url), headlines: top.map((_, n) => heads[n] ?? null), brief: `${headline(top[0]!.text)} (${top[0]!.paper}, ${top[0]!.day})`, searched_words: r.k, answer: `${stale}${r.hits.length} report${r.hits.length === 1 ? '' : 's'} about ${said(r.k) || 'the world'}, ${r.window}:${fewer} ${top.map((h, i) => `${i + 1}. ${h.day}, ${h.paper}: ${heads[i] ? `"${heads[i]}". ` : ''}${h.text === heads[i] ? '' : `${heads[i] ? 'In short: ' : 'In short (headline not read): '}${h.text.length > 420 ? `${h.text.slice(0, h.text.lastIndexOf(' ', 415))} ...` : h.text}`} ${h.url}`).join(' ')}${heads.some(Boolean) ? ' The words in quotation marks are the headline that the page gives itself.' : ''}${none ? ' Where the headline was not read, the page did not let a program read it, or it is further down than the first five.' : ''}${note(r)}` };
}
