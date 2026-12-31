import { InputError, UpstreamError, clean, type Answer } from './errors.ts';

type Reply = { status: number; records: string[] };
export type Ask = (name: string, type: 'TXT' | 'MX') => Promise<Reply>;
const CODE = { TXT: 16, MX: 15 };

const SERVERS = ['https://cloudflare-dns.com/dns-query', 'https://dns.google/resolve'];
const BUDGET = 46; // Workers allow 50 requests for one question

/** One set of DNS questions. All of them share the budget, retries included. */
function resolver(): Ask {
  let left = BUDGET;
  return async (name, type) => {
    for (const server of SERVERS) {
      if (left-- <= 0) throw new UpstreamError('too many DNS questions for one check');
      try {
        const res = await fetch(`${server}?name=${encodeURIComponent(name)}&type=${type}`, { headers: { accept: 'application/dns-json' }, signal: AbortSignal.timeout(6000) });
        if (!res.ok) { await res.body?.cancel(); continue; }
        const b = (await res.json()) as { Status: number; Answer?: { type: number; data: string }[] };
        if (b.Status !== 0 && b.Status !== 3) continue; // SERVFAIL and others: ask the other resolver
        return { status: b.Status, records: (b.Answer ?? []).filter((r) => r.type === CODE[type]).map((r) => (type === 'TXT' ? r.data.replace(/^"|"$/g, '').replace(/"\s+"/g, '') : r.data)) };
      } catch { /* try the other resolver */ }
    }
    throw new UpstreamError(`no resolver answered for ${type}`);
  };
}

const RR: Record<string, number> = { A: 1, NS: 2, CNAME: 5, SOA: 6, PTR: 12, MX: 15, TXT: 16, AAAA: 28, SRV: 33, DS: 43, DNSKEY: 48, TLSA: 52, NAPTR: 35, SSHFP: 44, SVCB: 64, HTTPS: 65, CAA: 257 };
const DNS_WORD: Record<number, string> = { 0: 'NOERROR', 1: 'FORMERR', 2: 'SERVFAIL', 3: 'NXDOMAIN', 4: 'NOTIMP', 5: 'REFUSED' };
export type Look = (name: string, type: string) => Promise<{ status: number; count: number; plain: string[] }>;
/** One lookup, exactly as it was asked for. A refusal of the name servers is an answer here, not a failure of this service. */
export const look: Look = async (name, type) => {
  let bad: number | null = null;
  for (const server of SERVERS) {
    try {
      const res = await fetch(`${server}?name=${encodeURIComponent(name)}&type=${type}`, { headers: { accept: 'application/dns-json' }, signal: AbortSignal.timeout(6000) });
      if (!res.ok) { await res.body?.cancel(); continue; }
      const b = (await res.json()) as { Status: number; Answer?: { type: number; data: string }[] };
      if (b.Status !== 0 && b.Status !== 3) { bad = b.Status; continue; } // one resolver can have a bad moment, so ask the other one too
      // Only short records without free text are shown, because a DNS record is text from a stranger.
      const got = (b.Answer ?? []).filter((r) => r.type === RR[type]); // an alias on the way is not a record of the type
      return { status: b.Status, count: got.length, plain: got.map((r) => r.data).filter((d) => /^[\da-z._: -]{1,120}$/i.test(d)).slice(0, 6) };
    } catch { /* try the other resolver */ }
  }
  if (bad === null) throw new UpstreamError(`no resolver answered for ${type}`);
  return { status: bad, count: 0, plain: [] };
};
/** Mail records that live in a TXT record, and the name that holds each of them. */
const HELD: Record<string, string> = { SPF: '', DMARC: '_dmarc.', DKIM: '_domainkey.', BIMI: 'default._bimi.', 'MTA-STS': '_mta-sts.', 'TLS-RPT': '_smtp._tls.' };

const SELECTORS = ['google', 'selector1', 'selector2', 's1', 's2', 'k1', 'k2', 'default', 'dkim', 'mail', 'fm1', 'pm', 'zoho'];
const TWO = /^(co|com|net|org|ac|gov|edu|go|or|ne|gob|gouv|gen)\.[a-z]{2}$/;

/** The registered domain, by a short rule and not by the full public suffix list. */
export const parent = (d: string) => { const p = d.split('.'); return p.slice(TWO.test(p.slice(-2).join('.')) ? -3 : -2).join('.'); };
export const tags = (r: string) => Object.fromEntries(r.split(';').map((x) => x.split('=')).filter((x) => x.length > 1).map(([k, ...v]) => [k!.trim().toLowerCase(), v.join('=').trim()])) as Record<string, string>;

export function host(text: string): string {
  const t = text.trim().replace(/^mailto:/i, '').replace(/^.*@/, '').replace(/[>\s].*$/, '');
  let h = '';
  try { h = new URL(/^https?:\/\//i.test(t) ? t : `http://${t}`).hostname.replace(/\.$/, ''); } catch { /* reported below */ }
  if (!/^(?=.{1,253}$)([a-z0-9_]([a-z0-9_-]{0,61}[a-z0-9_])?\.)+[a-z][a-z0-9-]{1,62}$/.test(h)) throw new InputError('Give "domain": a domain name or an email address.');
  return h;
}

export type Spf = { state: 'none' | 'broken' | 'unknown' | 'ok'; all: string; open: boolean; blind: boolean; lookups: number; note: string; record: string | null };
const MECH = /^([+?~-]?)(all|include|a|mx|ptr|exists|ip4|ip6)(?:([:/])(\S+))?$/i;

/**
 * Reads the record the way a receiver does: from left to right, into every include, and no further than "all".
 * More than 10 DNS lookups break a record that looks fine, and one "+all" anywhere lets the whole world pass.
 */
export async function spf(domain: string, ask: Ask): Promise<Spf> {
  let lookups = 0, open = false, partial = false, blind = false;
  const known = new Map<string, Promise<string[]>>();
  const load = (d: string) => { let r = known.get(d); if (!r) known.set(d, r = ask(d, 'TXT').then((x) => x.records.filter((t) => /^v=spf1(\s|$)/i.test(t)))); return r; };
  const walk = async (rec: string, path: string[]): Promise<string> => {
    let redirect = '';
    const terms = rec.trim().split(/\s+/).slice(1);
    for (const t of terms) if (!MECH.test(t) && !/^[a-z][\w.-]*=/i.test(t)) throw new InputError('it has a term that SPF does not know');
    const go = async (d: string, why: string) => {
      if (++lookups > 10) throw new InputError('it needs more than the 10 DNS lookups that SPF allows');
      // A macro with the sender's address gives another answer to each sender, so it does not let everybody in.
      if (/%/.test(d)) { partial = true; if (!/%\{[ihv]/.test(d)) blind = true; return ''; }
      if (path.includes(d)) throw new InputError(`its ${why} leads back to itself`);
      const next = await load(d);
      if (next.length !== 1) throw new InputError(`its ${why} points to ${clean(d, 60)}, which has ${next.length ? 'more than one' : 'no'} SPF record`);
      return walk(next[0]!, [...path, d]);
    };
    for (const t of terms) {
      const m = t.match(MECH);
      if (!m) { redirect = t.match(/^redirect=(\S+)$/i)?.[1]?.toLowerCase() ?? redirect; continue; }
      const sign = m[1] || '+', kind = m[2]!.toLowerCase(), arg = (m[4] ?? '').toLowerCase();
      if (kind === 'all') { if (sign === '+') open = path.length === 1 || open; return `${sign}all`; }
      if (kind === 'include') { if ((await go(arg, 'include')) === '+all' && sign === '+') open = true; }
      else if (kind === 'ip4' || kind === 'ip6') { const bits = arg.match(/\/(\d+)$/)?.[1]; if (sign === '+' && bits !== undefined && +bits === 0) open = true; }
      else {
        if (++lookups > 10) throw new InputError('it needs more than the 10 DNS lookups that SPF allows');
        if (kind === 'exists' && sign === '+' && !/%\{[ihv]/.test(arg)) partial = blind = true; // it asks the same question for every sender
      }
    }
    if (!redirect) return '';
    const all = await go(redirect, 'redirect');
    if (all === '+all') open = true;
    return all;
  };
  const own = await load(domain);
  if (!own.length) return { state: 'none', all: '', open, blind, lookups, record: null, note: 'there is no SPF record' };
  if (own.length > 1) return { state: 'broken', all: '', open, blind, lookups, record: null, note: `there are ${own.length} SPF records, and receivers must then treat SPF as an error` };
  // Shown only if every word in it is SPF: a DNS record is text from a stranger.
  const record = own[0]!.length < 600 && own[0]!.split(/\s+/).slice(1).every((t) => MECH.test(t) || /^(redirect|exp)=[\w.%{}-]+$/i.test(t)) ? own[0]! : null;
  try {
    const all = await walk(own[0]!, [domain]);
    const means: Record<string, string> = { '-all': 'refuses other senders', '~all': 'marks other senders as suspicious', '?all': 'says nothing about other senders' };
    const count = `${partial ? 'at least ' : ''}${lookups} of 10 DNS lookups`;
    if (open) return { state: 'ok', all, open, blind, lookups, record, note: `SPF lets every server in the world send as this domain (${count})` };
    if (partial) return { state: 'unknown', all, open, blind, lookups, record, note: 'SPF has rules that depend on each message, so it could not be read to the end' };
    return { state: 'ok', all, open, blind, lookups, record, note: `SPF ${means[all] ?? 'has no final rule about other senders'} (${all || 'no "all"'}, ${count})` };
  } catch (e) {
    if (e instanceof InputError) return { state: 'broken', all: '', open, blind, lookups, record, note: `SPF is broken: ${e.message}` };
    if (e instanceof UpstreamError) return { state: 'unknown', all: '', open, blind, lookups, record, note: 'SPF could not be read to the end' };
    throw e;
  }
}

/** The DNS tree walk of the current DMARC standard (RFC 9989): the exact name first, then up, and "psd" can end the walk. */
export async function dmarc(domain: string, ask: Ask) {
  const p = domain.split('.');
  const names = [domain, ...p.map((_, i) => p.slice(i).join('.')).slice(p.length > 8 ? p.length - 7 : 1).filter((n) => n.includes('.'))];
  const found = await Promise.all(names.map(async (name) => {
    const recs = (await ask(`_dmarc.${name}`, 'TXT')).records.filter((x) => /^v=DMARC1\s*(;|$)/i.test(x));
    return { name, count: recs.length, tags: recs.length === 1 ? tags(recs[0]!) : null };
  }));
  const valid = found.filter((f) => f.tags);
  let org = valid.at(-1);
  for (const [i, f] of valid.entries()) {
    const psd = f.tags!.psd?.toLowerCase();
    if (psd === 'n') { org = f; break; }
    if (psd === 'y' && f.name !== domain) { org = valid[i - 1]; break; }
  }
  const use = found[0]!.count ? found[0]! : org;
  return { root: org?.name ?? parent(domain), use, inherited: !!use && use.name !== domain };
}

export async function domainCheck(domain: string, ask: Ask) {
  const [mx, s, dm, keys, dk] = await Promise.all([
    ask(domain, 'MX'), spf(domain, ask), dmarc(domain, ask),
    Promise.all(SELECTORS.map((k) => ask(`${k}._domainkey.${domain}`, 'TXT').then((r) => (r.records.some(isKey) ? k : null), () => null))),
    ask(`_domainkey.${domain}`, 'TXT').catch(() => null),
  ]);
  const { root, use, inherited } = dm, t = use?.tags ?? {}, many = (use?.count ?? 0) > 1;
  const exists = mx.status !== 3;
  const raw = (inherited ? ((!exists ? t.np : undefined) ?? t.sp ?? t.p) : t.p)?.toLowerCase();
  const policy = ['none', 'quarantine', 'reject'].includes(raw ?? '') ? raw! : null;
  const pct = t.pct && /^\d+$/.test(t.pct) ? Math.min(100, +t.pct) : 100;
  const test = t.t?.toLowerCase() === 'y';
  const found = keys.filter((k): k is string => !!k);
  // RFC 8020: "no such name" for _domainkey means that nothing exists under it. An empty answer means that something does.
  const dkim = found.length ? 'found' : dk?.status === 3 ? 'none' : 'unknown';
  const policed = (policy === 'reject' || policy === 'quarantine') && pct === 100 && !test;
  const blind = policed && s.blind && !s.open;
  const enforced = policed && !s.open && !blind; // with an open SPF record a forger passes SPF, and so DMARC
  const nullMx = mx.records.length === 1 && /^0\s+\.$/.test(mx.records[0]!.trim());
  // Only known tags with plain values: a DNS record is text from a stranger, and it can name a mailbox.
  const record = t.v || use?.tags ? ['v=DMARC1', ...['p', 'sp', 'np', 'pct', 'adkim', 'aspf', 't', 'psd'].filter((k) => /^[a-z0-9]{1,10}$/i.test(t[k] ?? '')).map((k) => `${k}=${t[k]}`)].join('; ') : null;
  const parts = [
    many ? `there are ${use!.count} DMARC records, so receivers ignore them` : !policy ? (use ? 'the DMARC record has no valid policy' : 'there is no DMARC record') : `DMARC${inherited ? ` (from ${use!.name})` : ''} says "${policy}"${policy === 'none' ? ', which only watches and stops nothing' : ''}${pct < 100 ? `, but only for ${pct}% of the mail` : ''}${test ? ', but it is in test mode' : ''}`,
    s.note,
    dkim === 'found' ? `DKIM keys exist (selector ${found.join(', ')})` : dkim === 'none' ? 'there are no DKIM keys' : `no DKIM key was found under ${SELECTORS.length} common selectors, which is not proof that there is none, because selectors cannot be listed`,
  ];
  const status = blind ? 'undetermined' : enforced ? 'protected' : policed ? 'open' : policy ? 'monitoring_only' : 'open';
  return { domain, root, record, status, enforced, blind, policy, pct, inherited, subdomain_policy: t.sp?.toLowerCase() ?? null, dkim, selectors: found, spf: s, mx: mx.records.slice(0, 10).map((x) => x.trim().toLowerCase()).filter((x) => /^\d{1,5}\s+[a-z0-9._-]{1,253}$/.test(x)), receives_mail: nullMx ? false : mx.records.length > 0 ? true : null, exists, parts };
}

function isKey(record: string): boolean {
  const t = tags(record), p = (t.p ?? '').replace(/\s/g, '');
  return (!t.v || t.v === 'DKIM1') && /^[A-Za-z0-9+/]{40,}={0,2}$/.test(p); // an empty p= is a key that was withdrawn
}

/** The parts of a raw message that matter for spoofing. Every header here can be written by the sender. */
/** "Headers: From: a@b.com, Return-Path: c@d.com" in one line of prose becomes one header on each line. */
const inLines = (m: string) => (/(?:^|\n)From:/i.test(m) ? m : m.replace(/(?:^|[\s,;.("'])(?=(?:From|Return-Path|Reply-To|Authentication-Results|DKIM-Signature|Received-SPF|Subject|To):)/gi, '\n').replace(/^(From|Return-Path|Reply-To):([^\n]*?)[\s,;.]+$/gim, '$1:$2'));
export function headers(message: string) {
  const head = inLines(message.replace(/\r\n/g, '\n').replace(/\\n/g, '\n')).split(/\n\n/)[0]!.replace(/\n[ \t]+/g, ' ');
  const all = (n: string) => [...head.matchAll(new RegExp(`(?:^|\\n)${n}:[ \\t]*([^\\n]*)`, 'gi'))].map((m) => m[1]!.trim());
  // Quoted names and comments go first: the address that counts is the one a mail program would use.
  const plain = (v = '') => { let t = v.replace(/"(?:\\.|[^"\\])*"/g, ' '); for (let o = ''; o !== t;) { o = t; t = t.replace(/\([^()]*\)/g, ' '); } return t; };
  const boxes = (v?: string) => plain(v).split(',').map((x) => (x.match(/<([^<>]*)>/)?.[1] ?? x).trim().match(/@([a-z0-9.-]+\.[a-z0-9-]{2,})$/i)?.[1]?.toLowerCase().replace(/\.$/, '')).filter((x): x is string => !!x);
  const dom = (v?: string) => boxes(v)[0] ?? null;
  const from = all('From'), auth = all('Authentication-Results')[0] ?? '';
  const res = (k: string) => auth.match(new RegExp(`\\b${k}=([a-z]+)`, 'i'))?.[1]?.toLowerCase() ?? null;
  return { from: dom(from[0]), many_from: from.length > 1 || boxes(from[0]).length > 1, name: from[0]?.match(/^"?([^"<]*?)"?\s*</)?.[1] ?? '', reply: dom(all('Reply-To')[0]), path: dom(all('Return-Path')[0]), signed: all('DKIM-Signature').map((d) => d.match(/\bd=([^;\s]+)/)?.[1]?.toLowerCase()).filter((x): x is string => !!x), spf: res('spf'), dkim: res('dkim'), dmarc: res('dmarc'), judged: auth.match(/\bheader\.from=([a-z0-9.-]+)/i)?.[1]?.toLowerCase().replace(/\.$/, '') ?? null };
}

/** SPF and DMARC records that the caller wrote into the message. They can differ from the DNS of now. */
export function givenRecords(message: string) {
  message = message.replace(/\r\n|\\n/g, '\n').split(/\n\n/)[0]!.replace(/^Subject:.*$/gim, ' '); // a record in the body of a mail is only talk about records
  const d = /\bv=DMARC1\s*;[^'"`\n]{0,300}/i.exec(message)?.[0], s = /\bv=spf1\s[^'"`\n]{0,400}/i.exec(message)?.[0], t = d ? tags(d) : {}, one = (k: string, of: RegExp) => (of.test(t[k] ?? '') ? t[k]!.toLowerCase() : null);
  return { pct: /^\d{1,3}$/.test(t.pct ?? '') ? Math.min(100, Number(t.pct)) : 100, policy: one('p', /^(?:none|quarantine|reject)$/i), aspf: one('aspf', /^[rs]$/i) ?? 'r', adkim: one('adkim', /^[rs]$/i) ?? 'r', all: s ? /(?:^|\s)([-~?+]?all)(?=\s|$)/i.exec(s)?.[1]?.toLowerCase() ?? null : null, any: !!(d || s) };
}

export async function mail(q: { domain: string; message: string; record_type?: string }, ask: Ask = resolver(), direct: Look = look): Promise<Answer> {
  if (q.message.length > 20_000) throw new InputError('"message" is too long. The headers are enough.');
  const h = q.message.trim() ? headers(q.message) : null;
  if (!q.domain && !h?.from) throw new InputError(h ? 'No sender address was found in "message". Send the raw headers.' : 'Give "domain", or "message" with the raw email headers.');
  const domain = host(h?.from ?? q.domain);
  // The network asks how one lookup went. The check reads all that matter for spoofing, and must not mix up the two:
  // a very long SPF record is a fault of the domain, not a failed lookup.
  const type = /\b(MX|TXT|SPF|DMARC|DKIM|BIMI|MTA-STS|TLS-RPT|CNAME|AAAA|CAA|SOA|SRV|PTR|NS|DS|DNSKEY|TLSA|NAPTR|SSHFP|SVCB|HTTPS|A(?=\s+RECORDS?\b|\s*$))\b/.exec(q.record_type?.toUpperCase() ?? '')?.[1] ?? 'TXT';
  const only = q.record_type?.trim().toUpperCase() ?? '';
  if (/^[A-Z0-9]{2,10}$/.test(only) && only !== type && !/^(ANY|ALL|DNS|MAIL|EMAIL|AUTH|ARC|RECORDS?)$/.test(only)) throw new InputError(`"${only}" is not a DNS record type that is read here.`);
  const name = `${domain.includes(HELD[type] ?? '') ? '' : HELD[type]}${domain}`, asked = type in HELD ? 'TXT' : type;
  const [one, checked] = await Promise.all([direct(name, asked).catch((e) => { if (e instanceof UpstreamError && h) return null; throw e; }), domainCheck(domain, ask).catch((e) => { if (e instanceof UpstreamError) return e; throw e; })]);
  const word = one && (DNS_WORD[one.status] ?? `status ${one.status}`);
  const named = h || !one || !q.record_type?.trim() ? '' : one.status !== 0 ? `No: the DNS ${asked} lookup for ${name} failed with ${word}${one.status === 3 ? ' (there is no such name)' : one.status === 2 ? ' (its name servers gave no valid answer)' : ''}. `
    : `Yes: the DNS ${asked} lookup for ${name} worked (NOERROR) and returned ${one.count || 'no'} record${one.count === 1 ? '' : 's'}${one.count ? '' : ' of this type'}${asked !== 'TXT' && one.plain.length ? `: ${one.plain.map((x) => x.replace(/\.$/, '')).join(', ')}` : ''}. ${asked === 'MX' && one.count === 1 && /^0\s+\.$/.test(one.plain[0] ?? '') ? 'That record is "0 .", which means that this domain takes no mail. ' : ''}`;
  if (checked instanceof UpstreamError) {
    if (h || !named) throw checked;
    return { status: 'undetermined', lookup_ok: one!.status === 0, dns_status: word, domain, spoofable: null, source: 'public DNS records', as_of: new Date().toISOString(), answer: `${named}The protection of ${domain} against forged mail could not be read.` };
  }
  const d = checked;
  const as_of = new Date().toISOString();
  const verdict = !d.exists && d.status === 'open' ? `${d.domain} does not exist in the DNS, so no real mail can come from it.`
    : d.status === 'protected' ? `${d.domain} is protected against direct spoofing of its visible sender address: receivers that follow DMARC ${d.policy === 'reject' ? 'refuse' : 'put aside'} mail that fails.`
      : d.status === 'undetermined' ? `Not clear: ${d.domain} has a DMARC policy that stops forged mail, but part of its SPF record could let anybody pass, and that part could not be read.`
      : `${d.domain} can be spoofed: ${d.status === 'monitoring_only' ? 'it has a DMARC record, but the record does not stop all forged mail' : d.spf.open ? 'its SPF record lets anybody send, so forged mail can pass the DMARC check' : 'no DMARC policy tells receivers to stop forged mail'}.`;
  let extra = '', lead = '';
  const flags: string[] = [];
  if (h) {
    const kin = (x: string | null) => !x || parent(x) === d.root;
    if (h.many_from) flags.push('the message names more than one sender');
    const inName = h.name.toLowerCase().match(/@([a-z0-9.-]+\.[a-z]{2,})/)?.[1];
    if (inName && parent(inName) !== d.root) flags.push(`the display name shows an address at ${clean(inName, 60)}, but the mail is from ${d.domain}`);
    if (!kin(h.reply)) flags.push(`replies go to another domain, ${clean(h.reply!, 60)}`);
    if (!kin(h.path)) flags.push(`the return path is at another domain, ${clean(h.path!, 60)}, so an SPF pass there says nothing about ${d.domain}`);
    for (const k of ['spf', 'dkim', 'dmarc'] as const) if (h[k] && !['pass', 'none', 'neutral'].includes(h[k]!)) flags.push(`${k.toUpperCase()} is reported as ${h[k]}`);
    if (h.judged && parent(h.judged) !== parent(d.domain)) flags.push(`the authentication result is about another domain, ${clean(h.judged, 60)}`);
    if (h.signed.length && !h.signed.some(kin)) flags.push('the DKIM signature belongs to another domain');
    const told = givenRecords(q.message), apart = h.path && (told.aspf === 's' ? h.path !== d.domain : parent(h.path) !== d.root), signedBy = h.dkim === 'pass' && h.signed.some((x) => (told.adkim === 's' ? x === d.domain : kin(x)));
    if (told.any) lead = `By the records that you sent, ${[told.policy && `the DMARC policy of ${d.domain} is "${told.policy}"${told.aspf === 's' ? ' and SPF must match the sender domain exactly' : ''}`, told.all && `SPF says "${told.all}"`].filter(Boolean).join(', and ') || 'no policy can be read'}. ${told.policy && h.path && apart && !signedBy && h.dmarc !== 'pass' ? `The mail came through ${clean(h.path, 60)}, which does not align with ${d.domain}${h.spf === 'pass' ? ', so its SPF pass does not count for DMARC' : ''}. ${h.dmarc === 'fail' || h.dkim && h.dkim !== 'pass' ? `No DKIM signature of ${d.domain} is shown as valid, so DMARC fails, and` : `Without a valid DKIM signature of ${d.domain}, and none is shown here, DMARC fails, and then`} ${told.policy === 'reject' ? 'a receiver that follows the policy refuses the mail' : told.policy === 'quarantine' ? 'a receiver that follows the policy puts the mail into spam' : 'the policy "none" still lets the mail through'}${told.pct < 100 && told.policy !== 'none' ? `, but only for ${told.pct}% of such mail` : ''}. ${h.dmarc === 'fail' || h.dkim && h.dkim !== 'pass' ? 'Treat the sender as forged' : 'Do not trust the sender until such a signature is shown'}. ` : ''}The public DNS of now is a second matter: `;
    extra = ` In the message: ${flags.length ? `${flags.join('; ')}.` : 'nothing in the headers contradicts the sender.'}${h.dmarc === 'pass' ? ' It says "dmarc=pass", but the sender can write that line too: trust it only if your own mail server added it.' : ' Headers are only text, and the sender can write any of them.'} The signature itself was not checked.`;
  }
  return {
    status: h ? (flags.length ? 'suspicious' : 'no_contradiction') : d.status, lookup_ok: one && one.status === 0, dns_status: word, domain: d.domain, spoofable: d.blind ? null : !d.enforced, dmarc_policy: d.policy, dmarc_percent: d.policy ? d.pct : null, dmarc_inherited: d.inherited, subdomain_policy: d.subdomain_policy, dmarc_record: d.record, spf_record: d.spf.record,
    spf: d.spf.state, spf_all: d.spf.all || null, spf_lookups: d.spf.lookups, dkim: d.dkim, dkim_selectors: d.selectors, receives_mail: d.receives_mail, message_flags: h ? flags : null,
    source: 'public DNS records', as_of,
    answer: `${lead}${named}${verdict} ${d.parts.map((p) => p[0]!.toUpperCase() + p.slice(1)).join('. ')}.${d.record ? ` DMARC record, without its report addresses: ${d.record}.` : ''}${d.spf.record ? ` SPF record: ${clean(d.spf.record, 200)}.` : ''}${d.enforced && ['none', 'broken'].includes(d.spf.state) && d.dkim !== 'found' && d.receives_mail ? ' With no working SPF and no DKIM key found, its own mail may fail as well.' : ''}${d.enforced && d.subdomain_policy === 'none' ? ' Its subdomains are not covered (sp=none).' : ''}${extra} DMARC does not stop lookalike domains or a familiar name in front of a strange address.`,
  };
}
