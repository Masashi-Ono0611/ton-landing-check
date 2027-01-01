import { session } from './stock.ts';
import type { Answer } from './errors.ts';

const now = () => new Date().toISOString();

/** The SPF records that stand in the question, walked for the one address that it names. Null when a term needs the real DNS. */
export function spfWalk(text: string): Answer | null {
  if (!/\bSPF\b/i.test(text) || !/\b(?:result|pass|fail|lookups?|count|authori[sz]ed|permitted|allowed)\b/i.test(text)) return null;
  // A record without quotation marks ends with its "all".
  if (!/["'“‘`]v=spf1\b/i.test(text)) text = text.replace(/\bv=spf1(?:\s+[^\s"'“”‘’`]+)*?\s+[+\-~?]?all\b/gi, (r) => `"${r}"`);
  // A sender with an IPv6 address needs its own reading, and an answer for the others alone would look complete.
  if (/(?<![\w:.])(?:[0-9a-f]{1,4}:){2,7}(?::?[0-9a-f]{1,4}){1,6}(?![\w:])/i.test(text.replace(/v=spf1[^"'“”‘’`]*/gi, ' '))) return null;
  const quotes = [...text.matchAll(/["'“‘`](v=spf1\b[^"'”’`]*)["'”’`]/gi)]; if (!quotes.length || quotes.length > 12) return null;
  const outside = quotes.reduce((t, q) => t.replace(q[0], ' '), text), ips = [...new Set(outside.match(/(?<![\d.])(?:\d{1,3}\.){3}\d{1,3}(?![\d./]*\d)/g) ?? [])]; if (ips.length !== 1) return null;
  const num = (ip: string) => { const p = ip.split('.').map(Number); return p.length === 4 && p.every((n) => n >= 0 && n <= 255) ? p.reduce((a, b) => a * 256 + b, 0) : NaN; }, at = num(ips[0]!); if (Number.isNaN(at)) return null;
  // "The policy at example.net is 'v=spf1 ...'": the last name before the quote is its domain.
  const records = new Map<string, string>(); let own: string | null = null, end = 0;
  for (const q of quotes) { const before = text.slice(end, q.index), name = (before.match(/(?<![\w@.-])(?:[a-z0-9_-]+\.)+[a-z]{2,}(?![\w-])/gi) ?? []).at(-1)?.toLowerCase(); end = q.index + q[0].length; if (own === null) { own = q[1]!; if (name) records.set(name, q[1]!); } else if (!name || records.has(name)) return null; else records.set(name, q[1]!); }
  const path: string[] = [], WORD: Record<string, string> = { '+': 'pass', '-': 'fail', '~': 'softfail', '?': 'neutral' }; let used = 0;
  const walk = (record: string, deep: number): string | null => {
    if (deep > 10) return null; let after: string | null = null;
    for (const raw of record.trim().split(/\s+/).slice(1)) {
      const m = /^([+\-~?])?([a-z0-9]+)(?:[:=](.+))?$/i.exec(raw); if (!m) return null; const sign = WORD[m[1] ?? '+']!, kind = m[2]!.toLowerCase(), value = m[3] ?? '';
      if (kind === 'all') return sign;
      if (kind === 'ip4') { const [ip, bits = '32'] = value.split('/'), low = num(ip!), n = Number(bits); if (Number.isNaN(low) || !(n >= 0 && n <= 32)) return null; const size = 2 ** (32 - n); if (Math.floor(low / size) === Math.floor(at / size)) { path.push(`${ips[0]} matches ${raw}`); return sign; } }
      else if (kind === 'ip6' || kind === 'exp') continue;
      else if (kind === 'include') { const next = records.get(value.toLowerCase()); if (!next) return null; used++; path.push(raw); const sub = walk(next, deep + 1); if (sub === null) return null; if (sub === 'pass') return sign; }
      else if (kind === 'redirect') after = value.toLowerCase();
      else return null; // a, mx, exists and ptr ask the real DNS
    }
    if (after) { const next = records.get(after); if (!next) return null; used++; path.push(`redirect=${after}`); return walk(next, deep + 1); }
    return 'neutral';
  };
  const result = walk(own!, 0); if (result === null) return null; const said = used > 10 ? 'permerror' : result;
  return { status: 'from_your_facts', spf_result: said, dns_lookups: used, lookup_limit: 10, source: 'the records in the question, walked by code by the rules of RFC 7208', as_of: now(), answer: `SPF result for ${ips[0]}: ${said}. It uses ${used} of the 10 allowed DNS lookups${used ? `: ${path.filter((p) => /^[+\-~?]?(?:include|redirect)/i.test(p)).join(', ')}` : ''}. The first fetch of the record of the sender does not count, and ip4, ip6 and all need no lookup.${path.at(-1)?.includes(' matches ') ? ` Why: ${path.at(-1)}${used ? ', and a pass inside an include is a match of that include' : ''}.` : ' No address in the records matches, so the last rule decides.'} This rests on the records in your question; we did not read them from the DNS.` };
}

const MONTH = 'january february march april may june july august september october november december'.split(' ');
/** "a reference of $480 at 16:00 New York time on 31 December 2026. At noon New York time on 1 January 2027, how old is it?" */
export function savedQuote(text: string): Answer | null {
  if (!/\bhow old\b|\bage of\b|\bhow (?:many hours|long)\b/i.test(text) && !(/\b(?:stored|saved|retained|kept|cached|captured|recorded|archived|logged|published|received|time-?stamped|holds?|held)\b/i.test(text) && /\b(?:annotat\w*|label\w*|caption\w*|describe\w*|description|appear|presented?|display\w*|freshness|its age|what age|accompany|(?:trading|market) status)\b[^?]*\?/i.test(text))) return null;
  const all = [...text.matchAll(/\b(noon|midday|midnight|\d{1,2}:\d{2}(?:\s*[ap]\.?m\.?)?|\d{1,2}\s*[ap]\.?m\.?)\s+(New York time|Eastern(?: time)?|E[SD]?T|UTC|GMT)\s+(?:on\s+)?(?:(\d{1,2})\s+([A-Z][a-z]+)|([A-Z][a-z]+)\s+(\d{1,2})),?\s+(20\d\d)/gi)];
  if (all.length !== 2 || /\b(?:target|limit price|stop price|budget)\b/i.test(text)) return null;
  const when = all.map((m) => { const w = m[1]!.toLowerCase().replace(/[.\s]/g, ''), c = /^(\d{1,2})(?::(\d{2}))?([ap]m)?$/.exec(w), h = /^(?:noon|midday)$/.test(w) ? 12 : w === 'midnight' ? 0 : c ? (c[3] ? (Number(c[1]) % 12) + (c[3] === 'pm' ? 12 : 0) : Number(c[1])) : NaN, mo = MONTH.indexOf((m[4] ?? m[5])!.toLowerCase()); return mo < 0 || !(h < 24) ? NaN : Date.UTC(Number(m[7]), mo, Number(m[3] ?? m[6]), h, Number(c?.[2] ?? 0)); });
  if (when.some(Number.isNaN)) return null;
  // The clock of New York, turned into a moment: the gap between the two readings of the same moment is the offset.
  const off = (at: number) => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }).formatToParts(at).map((x) => [x.type, Number(x.value)])); return at - Date.UTC(p.year!, p.month! - 1, p.day, p.hour, p.minute); }, real = (wall: number) => wall + off(wall + off(wall));
  const [saved, asked] = when.map((w, i) => (/^(?:UTC|GMT)$/i.test(all[i]![2]!) ? w : /^EST$/i.test(all[i]![2]!) ? w + 5 * 3_600_000 : /^EDT$/i.test(all[i]![2]!) ? w + 4 * 3_600_000 : real(w))) as [number, number], hours = (asked - saved) / 3_600_000; if (!(hours > 0)) return null;
  // The list of holidays that we have starts here.
  const known = asked >= Date.UTC(2026, 11, 24) && asked < Date.UTC(2028, 0, 1), s = session(asked), old = `${Number(hours.toFixed(2)).toLocaleString('en-US')} hour${hours === 1 ? '' : 's'}`, price = /[$€£]\s?\d[\d,]*(?:\.\d+)?/.exec(text)?.[0];
  return { status: 'from_your_facts', price_usd: null, age_hours: Number(hours.toFixed(2)), ...(known ? { market_open: s.open } : {}), source: 'the times in the question and the calendar of the New York Stock Exchange', as_of: now(), answer: `The saved price${price ? ` of ${price}` : ''} is ${old} old at that moment. ${known ? `${s.open ? 'The regular session is open then, but a saved price is still no live price' : `No, do not show it as a live price of the regular session: ${s.words} at that moment`}. ` : 'Do not show a saved price as a live one. '}Label it as a reference of the past, with its own date and time. We did not check the saved price itself.` };
}

/** "Receives a fresh benchmark every ten minutes. At 14:03 UTC on 1 January 2027, the newest observation is $1,485.20 from 13:57 UTC. What should it display?" */
export function dueReading(text: string): Answer | null {
  const N = 'one two three four five six seven eight nine ten fifteen twenty thirty sixty'.split(' '), V = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 15, 20, 30, 60], every = new RegExp(String.raw`\bevery\s+(${N.join('|')}|\d{1,3})\s+minutes\b`, 'i').exec(text), at = /\bat\s+(\d{1,2}):(\d{2})\s+UTC\s+on\s+(\d{1,2})\s+([A-Z][a-z]+)\s+(20\d\d)/i.exec(text), from = [...text.matchAll(/([$€£]\s?\d[\d,]*(?:\.\d+)?)\s+(?:from|at|stamped|dated)\s+(\d{1,2}):(\d{2})\s+UTC\b(?!\s+on)/gi)]; if (!from.length) { const m = /()\b(?:observation|reading|quotation|quote|value|update)\s+(?:dates\s+from|is\s+from|came\s+at|was\s+written\s+at)\s+(\d{1,2}):(\d{2})\s+UTC\b(?!\s+on)/i.exec(text); if (m) from.push(m as unknown as RegExpExecArray); } if (new Set(text.match(/\b\d{1,2}:\d{2}(?=\s+UTC\b)/gi) ?? []).size !== 2 || !every || !at || from.length !== 1 || !/\b(?:display\w*|show|appear|presented?|publish|communicate|indicate|say)\b[^?]*\?/i.test(text) || /\b(?:withdr[ae]wn?|retracted|erroneous|invalid\w*|corrected|suspended|halted|yesterday|tolerat\w*|grace|accepts?|allow\w*|unless|if|maximum|stale after|older than)\b/i.test(text) || (text.match(/\b(?:\d{1,2}\s+(?:January|February|March|April|May|June|July|August|September|October|November|December)|(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2})\b/gi) ?? []).length !== 1) return null;
  const mo = MONTH.indexOf(at[4]!.toLowerCase()), step = V[N.indexOf(every[1]!.toLowerCase())] ?? Number(every[1]), hm = (h: string, m: string) => Number(h) * 60 + Number(m), age = hm(at[1]!, at[2]!) - hm(from[0]![2]!, from[0]![3]!); if (mo < 0 || !(step > 0) || !(age >= 0) || Number(at[1]) > 23 || Number(from[0]![2]) > 23) return null;
  const fresh = age <= step, p = from[0]![1]! || 'the last value', time = `${from[0]![2]}:${from[0]![3]} UTC`, lost = Math.floor(age / step);
  return { status: 'from_your_facts', fresh, age_minutes: age, update_every_minutes: step, source: 'the times in the question', as_of: now(), answer: fresh ? `Show ${p}, with its own time, ${time}. It is ${age} minute${age === 1 ? '' : 's'} old, and a new one is due every ${step} minutes, so it is the newest that can be expected. Call it a reference of ${time} and not a live trade price. We did not check the price itself.` : `Do not show ${p} as the current price. It is ${age} minutes old, and a new one is due every ${step} minutes, so about ${lost} update${lost === 1 ? ' is' : 's are'} missing. Show "price not available" or, clearly marked, "last known: ${p} at ${time}", and look at the feed. We did not check the price itself.` };
}
