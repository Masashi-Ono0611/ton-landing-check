import { siteIn } from './asked.ts';
import { InputError, clean, type Answer } from './errors.ts';
import { hash, type Look } from './hash.ts';
import { ip, num } from './ip.ts';
import type { Open } from './price.ts';
import { scan } from './scan.ts';

/** One indicator of any kind out of a sentence: a file hash, an address, a link or a domain. */
export function indicatorIn(text: string): { kind: 'hash' | 'ip' | 'link'; value: string } | null {
  const t = text.replace(/\[\.\]|\(\.\)/g, '.').replace(/hxxp/gi, 'http'), one = (l: string[] | null) => { const u = [...new Set((l ?? []).map((x) => x.toLowerCase()))]; return u.length === 1 ? u[0]! : null; };
  // A hash or an address inside a link belongs to the link.
  const link = /\bhttps?:\/\/[^\s"'<>]+/i.test(t), h = link ? null : one(t.match(/(?<![0-9a-z])(?:[0-9a-f]{64}|[0-9a-f]{40}|[0-9a-f]{32})(?![0-9a-z])/gi)); if (h) return { kind: 'hash', value: h };
  if (!link) { const v4 = one((t.match(/(?<![\w.])\d{1,3}(?:\.\d{1,3}){3}(?![\w]|\.\d)/g) ?? []).filter((x) => num(x))) ?? one((t.match(/(?<![\w:])[0-9a-f]{0,4}(?::[0-9a-f]{0,4}){2,7}(?![\w:])/gi) ?? []).filter((x) => num(x))); if (v4) return { kind: 'ip', value: v4 }; }
  const site = siteIn(t); return /\s/.test(site.trim()) || !/[a-z0-9-]\.[a-z]{2,}|^https?:/i.test(site) ? null : { kind: 'link', value: site.trim().replace(/[?!.,;:]+$/, '') };
}

/** "Is it reported as malicious?" Each kind goes to its own public lists. A report is not a proof, and no report is not a clean bill. */
export async function indicator(q: { indicator: string; question?: string }, open: Open = new Map(), look?: Look): Promise<Answer> {
  const x = indicatorIn(clean(q.indicator, 3000)) ?? indicatorIn(clean(q.question ?? '', 3000)); if (!x) throw new InputError('Give one indicator: an IP address, a domain, a link or a file hash (MD5, SHA-1 or SHA-256).');
  const a = x.kind === 'hash' ? await hash({ indicator: x.value }, ...(look ? [look] as const : [])) : x.kind === 'ip' ? await ip({ ip: x.value }, open) : await scan({ url: x.value }, open);
  const lists = (Array.isArray(a.listed_on) ? a.listed_on : []) as string[], tor = a.tor_exit === true, attackers = lists.filter((l) => l !== 'Tor exit list');
  const reported = x.kind === 'hash' ? (a.malicious as boolean | null) : attackers.length > 0, kind = x.kind === 'hash' ? 'file hash' : x.kind === 'ip' ? 'IP address' : /^https?:/i.test(x.value) ? 'link' : 'domain';
  const lead = x.kind === 'hash' ? '' : tor ? (reported ? `Yes, ${x.value} is reported as malicious. It is also an exit of the Tor network, so many strangers share it, and a report says little about its owner. ` : `No attack list reports ${x.value}, but it is an exit of the Tor network, which many strangers share. `) : reported ? `Yes, ${x.value} is reported as malicious. ` : a.verdict === 'suspicious' ? `No list reports ${x.value}, but it looks suspicious. ` : `No, ${x.value} is not reported as malicious. `;
  return { status: a.status, indicator: x.value, kind, malicious: reported, verdict: a.verdict ?? (reported ? 'malicious' : reported === null ? 'unknown' : 'not listed'), risk_score: a.risk_score ?? null, listed_on: x.kind === 'hash' ? (reported ? [a.source] : []) : lists, tor_exit: tor, source: a.source, as_of: a.as_of, limits: 'A list holds what somebody reported. A new threat is on none, and an old report can be about a former owner.', answer: x.kind === 'hash' || a.verdict === 'not applicable' ? a.answer : `${lead}${a.answer.replace(/^[^:.]*: /, '')}` };
}
