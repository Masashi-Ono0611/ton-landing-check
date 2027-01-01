import { InputError, UpstreamError, clean, type Answer } from './errors.ts';
import { grab, until } from './get.ts';
import { target } from './health.ts';
import { cached, type Open } from './price.ts';

export type Leaf = { from: number; to: number; names: string[]; issuer: string; subject: string; self: boolean; serial?: string; crl?: string | null; by?: string };
/** `trusted`: a full handshake that checks the chain and the name. `leaf`: the certificate as the server sends it. */
export type Wire = { trusted(host: string): Promise<boolean>; leaf(host: string): Promise<Leaf | null>; recalled?(url: string, serial: string, now: number, by?: string): Promise<{ revoked: boolean; since: number | null } | null> };

type Node = { tag: number; body: Uint8Array; all: Uint8Array };
/** The parts of one ASN.1 value. A length that does not fit stops it. */
function parts(b: Uint8Array): Node[] {
  const out: Node[] = [];
  for (let i = 0; i < b.length;) {
    const start = i, tag = b[i++]!; let n = b[i++];
    if (n === undefined) throw new UpstreamError('broken certificate');
    if (n & 0x80) { const k = n & 0x7f; if (!k || k > 3) throw new UpstreamError('broken certificate'); n = 0; for (let j = 0; j < k; j++) n = n * 256 + (b[i++] ?? NaN); }
    if (!(i + n <= b.length)) throw new UpstreamError('broken certificate');
    out.push({ tag, body: b.subarray(i, i + n), all: b.subarray(start, i + n) }); i += n;
  }
  return out;
}
const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
const text = (b: Uint8Array) => clean(new TextDecoder().decode(b), 100);
const when = (n: Node) => { const s = text(n.body), y = n.tag === 0x17 ? `${Number(s.slice(0, 2)) < 50 ? '20' : '19'}${s}` : s; return Date.parse(`${y.slice(0, 4)}-${y.slice(4, 6)}-${y.slice(6, 8)}T${y.slice(8, 10)}:${y.slice(10, 12)}:${y.slice(12, 14)}Z`); };
/** The organisation and the common name of an X.501 name. */
const named = (b: Uint8Array) => { const get = (oid: string) => { for (const set of parts(b)) for (const one of parts(set.body)) { const [k, v] = parts(one.body); if (k && v && hex(k.body) === oid) return text(v.body); } return ''; }; return { cn: get('550403'), o: get('55040a') }; };
export function readLeaf(der: Uint8Array): Leaf {
  const tbs = parts(parts(parts(der)[0]!.body)[0]!.body), at = tbs[0]!.tag === 0xa0 ? 1 : 0;
  const issuer = named(tbs[at + 2]!.body), subject = named(tbs[at + 4]!.body), [from, to] = parts(tbs[at + 3]!.body).map(when);
  let crl: string | null = null; const names: string[] = [], ext = tbs.find((n) => n.tag === 0xa3);
  for (const e of ext ? parts(parts(ext.body)[0]!.body) : []) { const f = parts(e.body); if (hex(f[0]!.body) === '551d1f') { const u = /https?:\/\/[\x21-\x7e]{4,300}?\.crl\b/i.exec(new TextDecoder('latin1').decode(f.at(-1)!.body)); crl = u ? u[0] : null; } if (hex(f[0]!.body) === '551d11') for (const n of parts(parts(f.at(-1)!.body)[0]!.body)) if (n.tag === 0x82) names.push(text(n.body).toLowerCase()); }
  if (!Number.isFinite(from) || !Number.isFinite(to)) throw new UpstreamError('broken certificate');
  return { from: from!, to: to!, names, issuer: [...new Set([issuer.o, issuer.cn])].filter(Boolean).join(', '), subject: subject.cn, self: hex(tbs[at + 2]!.all) === hex(tbs[at + 4]!.all), serial: hex(tbs[at]!.body), crl, by: hex(tbs[at + 2]!.all) };
}
/** Looks for a serial number in a revocation list (RFC 5280). Null when the list is broken or out of date, so its silence means nothing. */
export function revokedIn(list: Uint8Array, serial: string, now: number, by?: string): { revoked: boolean; since: number | null } | null {
  try {
    const tbs = parts(parts(parts(list)[0]!.body)[0]!.body), times = tbs.filter((n) => n.tag === 0x17 || n.tag === 0x18).map(when), rows = tbs.filter((n) => n.tag === 0x30).at(2);
    if (times.length < 2 || !(times[0]! <= now + 3_600_000) || !(times[1]! >= now)) return null;
    // The list of another authority says nothing about this certificate.
    if (by && !tbs.slice(0, 3).some((n) => n.tag === 0x30 && hex(n.all) === by)) return null;
    if (!rows) return { revoked: false, since: null };
    // The rows are walked by their lengths, and nothing is copied: a list can hold a hundred thousand of them.
    const b = rows.body, want = serial.match(/../g)!.map((x) => parseInt(x, 16));
    const size = (i: number): [number, number] => { let n = b[i]!; if (!(n & 0x80)) return [n, i + 1]; const k = n & 0x7f; n = 0; for (let j = 1; j <= k; j++) n = n * 256 + b[i + j]!; return [n, i + 1 + k]; };
    for (let i = 0; i < b.length;) {
      if (b[i] !== 0x30) return null; const [n, at] = size(i + 1); if (!(at + n <= b.length) || b[at] !== 2) return null;
      const [m, s] = size(at + 1); if (m === want.length && want.every((x, j) => b[s + j] === x)) { const t = parts(b.subarray(s + m, at + n))[0]; return { revoked: true, since: t ? when(t) : null }; }
      i = at + n;
    }
    return { revoked: false, since: null };
  } catch { return null; }
}
/** Reads the revocation list that the certificate itself names. */
async function recalled(url: string, serial: string, now: number, by?: string): Promise<{ revoked: boolean; since: number | null } | null> {
  const res = await fetch(target(url).href, { redirect: 'manual', signal: AbortSignal.timeout(6000), headers: { 'user-agent': 'false-green/0.1 (certificate check)' } }); if (res.status !== 200 || !res.body || Number(res.headers.get('content-length') ?? 0) > 6_000_000) { await res.body?.cancel(); return null; }
  const got: Uint8Array[] = []; let size = 0; for (const r = res.body.getReader();;) { const { done, value } = await r.read(); if (done) break; size += value.length; if (size > 6_000_000) { await r.cancel(); return null; } got.push(value); }
  const all = new Uint8Array(size); let at = 0; for (const x of got) { all.set(x, at); at += x.length; } return revokedIn(all, serial, now, by);
}
export const covers = (names: string[], host: string) => names.some((n) => n === host || (n.startsWith('*.') && host.slice(host.indexOf('.')) === n.slice(1)));

const u16 = (n: number) => [n >> 8, n & 255];
const vec = (b: number[]) => [...u16(b.length), ...b];
/** A TLS 1.2 hello. In 1.2 the server sends its certificate in the clear, so it can be read without a full handshake. */
export function hello(host: string): Uint8Array {
  const ext = (id: number, b: number[]) => [...u16(id), ...vec(b)], name = [...new TextEncoder().encode(host)];
  const exts = [...ext(0, vec([0, ...vec(name)])), ...ext(10, vec([0, 29, 0, 23, 0, 24])), ...ext(11, [1, 0]), ...ext(13, vec([4, 3, 5, 3, 8, 4, 8, 5, 8, 6, 4, 1, 5, 1, 6, 1, 2, 1]))];
  const suites = [0xc02b, 0xc02c, 0xcca9, 0xc02f, 0xc030, 0xcca8, 0xc013, 0xc014, 0x9c, 0x9d, 0x2f, 0x35].flatMap(u16);
  const body = [3, 3, ...crypto.getRandomValues(new Uint8Array(32)), 0, ...vec(suites), 1, 0, ...vec(exts)];
  const shake = [1, 0, ...vec(body)];
  return new Uint8Array([22, 3, 1, ...vec(shake)]);
}
/** The first certificate in the bytes of a server. "more" when it has not all come yet, null when the server refuses. */
export function firstCert(b: Uint8Array): Uint8Array | 'more' | null {
  const shake: number[] = [];
  for (let i = 0; i + 5 <= b.length;) {
    const type = b[i]!, n = b[i + 3]! * 256 + b[i + 4]!;
    if (type === 21 || type !== 22) return null;
    const end = Math.min(b.length, i + 5 + n); for (let j = i + 5; j < end; j++) shake.push(b[j]!);
    if (end < i + 5 + n) break;
    i = end;
  }
  for (let i = 0; i + 4 <= shake.length;) {
    const n = shake[i + 1]! * 65536 + shake[i + 2]! * 256 + shake[i + 3]!;
    if (shake[i] === 11) { const at = i + 7; if (at + 3 > shake.length) return 'more'; const m = shake[at]! * 65536 + shake[at + 1]! * 256 + shake[at + 2]!; return at + 3 + m <= shake.length ? new Uint8Array(shake.slice(at + 3, at + 3 + m)) : 'more'; }
    if (shake[i] === 14) return null;
    i += 4 + n;
  }
  return 'more';
}

type Plug = { opened: Promise<unknown>; readable: ReadableStream<Uint8Array>; writable: WritableStream<Uint8Array>; close(): Promise<void> };
const plug = async (host: string, secureTransport: 'on' | 'off'): Promise<Plug> => { const name = 'cloudflare:sockets'; const m = (await import(/* @vite-ignore */ name)) as { connect(a: object, o: object): Plug }; return m.connect({ hostname: host, port: 443 }, { secureTransport, allowHalfOpen: false }); };
const live: Wire = {
  recalled,
  async trusted(host) {
    const s = await plug(host, 'on');
    try { await until(Date.now() + 8000, host, s.opened); return true; } finally { s.close().catch(() => {}); }
  },
  async leaf(host) {
    const s = await plug(host, 'off');
    try {
      return await until(Date.now() + 8000, host, (async () => {
        await s.opened;
        const w = s.writable.getWriter(); await w.write(hello(host)); w.releaseLock();
        const r = s.readable.getReader(); let all = new Uint8Array(0);
        for (;;) {
          const { done, value } = await r.read();
          if (done || !value || all.length > 65_536) return null;
          const next = new Uint8Array(all.length + value.length); next.set(all); next.set(value, all.length); all = next;
          const got = firstCert(all);
          if (got !== 'more') return got && readLeaf(got);
        }
      })());
    } finally { s.close().catch(() => {}); }
  },
};

type Issue = { not_before: string; not_after: string; dns_names?: string[]; issuer?: { friendly_name?: string } };
/** The newest certificate that public logs hold for a name. It is not proof of what the server sends. */
async function logged(host: string): Promise<{ from: number; to: number; issuer: string } | null> {
  const res = await grab(`https://api.certspotter.com/v1/issuances?domain=${encodeURIComponent(host)}&expand=dns_names&expand=issuer&match_wildcards=true`, {}, 6, 1);
  const all = ((await res?.json()) as Issue[] | undefined) ?? [];
  const now = Date.now(), fit = (Array.isArray(all) ? all : []).filter((i) => Date.parse(i.not_after) > now && Date.parse(i.not_before) <= now && covers((i.dns_names ?? []).map((n) => n.toLowerCase()), host)).sort((a, b) => Date.parse(b.not_before) - Date.parse(a.not_before))[0];
  return fit ? { from: Date.parse(fit.not_before), to: Date.parse(fit.not_after), issuer: clean(fit.issuer?.friendly_name ?? '', 80) } : null;
}
const date = (ms: number) => new Date(ms).toISOString().slice(0, 10), stamp = (ms: number) => new Date(ms).toISOString().replace('.000Z', 'Z');

/** A certificate that browsers accept proves who runs the name, not that the site is honest. */
export async function cert(q: { host: string; also?: string }, wire: Wire = live, open: Open = new Map(), now = Date.now()): Promise<Answer> {
  const asked = q.host.trim().replace(/^["'<]+|["'>.,?]+$/g, '').replace(/:443(?=\/|$)/, '');
  const host = target(asked || (() => { throw new InputError('Give "host": the name of the site, for example example.com.'); })()).hostname;
  const [ok, own] = await Promise.all([wire.trusted(host).catch((e): false | null => (e instanceof UpstreamError ? null : false)), wire.leaf(host).catch(() => null)]);
  // Cloudflare does not let us open a plain connection to its own network. A normal request then does the handshake.
  // A timeout says nothing about the chain. A fault that the certificate itself shows is enough.
  const names = own ? (own.names.length ? own.names : [own.subject.toLowerCase()]) : [], bad = !!own && (own.to < now || own.from > now || own.self || !covers(names, host));
  let how = 'a full TLS handshake', valid: boolean | null = bad ? false : ok, code = 0;
  if (!bad && !ok && (!own || ok === null)) {
    const res = await fetch(`https://${host}/`, { method: 'HEAD', redirect: 'manual', signal: AbortSignal.timeout(8000), headers: { 'user-agent': 'false-green/0.1 (certificate check)' } }).catch(() => null);
    code = res?.status ?? 0; await res?.body?.cancel();
    how = 'an HTTPS request'; valid = code === 526 ? false : code && !(code >= 520 && code <= 530) ? true : null;
  }
  // A handshake does not ask if the authority took the certificate back.
  const back = !bad && own?.serial && own.crl && wire.recalled ? await wire.recalled(own.crl, own.serial, now, own.by).catch(() => null) : null; if (back?.revoked) valid = false;
  const log = own ? null : await cached(open, `ct ${host}`, 3600, () => logged(host)).catch(() => null);
  const c = own ?? log, days = c ? Math.floor((c.to - now) / 86_400_000) : null;
  const why = !own || valid !== false ? '' : back?.revoked ? `its authority has revoked it${back.since ? `, on ${date(back.since)}` : ''}, by the revocation list that the certificate names` : own.to < now ? `it expired on ${date(own.to)}` : own.from > now ? `it is not valid before ${date(own.from)}` : !covers(names, host) ? `it is for other names (${own.names.slice(0, 3).join(', ') || own.subject}), not for ${host}` : own.self ? 'it is self-signed, so no known authority stands behind it' : 'its chain does not lead to a trusted authority, or the server leaves out a part of the chain';
  const status = valid === null ? 'no_connection' : valid ? 'valid' : 'not_valid';
  const more = q.also ? (own?.names.length ? ` ${covers(own.names, q.also.toLowerCase()) ? `It also covers ${q.also}` : `It does not cover ${q.also}: that name is not among the ${own.names.length} names in it`}.` : ` We did not see the names in it, so we cannot say if it covers ${q.also}.`) : '';
  const dates = c ? ` ${own ? 'The certificate' : 'The newest certificate in the public logs for this name'} is from ${c.issuer || 'an unnamed authority'}, valid from ${date(c.from)} to ${date(c.to)} (exactly ${stamp(c.from)} to ${stamp(c.to)})${days !== null && days >= 0 ? ` (${days} days left)` : ''}.${own ? '' : ' The server can be sending another one: we did not see its bytes, so its issuer, its names and its dates are not confirmed.'}` : ' The dates could not be read.', recall = !valid ? '' : back ? ' It is not on the revocation list of its authority, which we read now (we compared the name of the authority and not the signature of the list).' : ' We could not read if its authority has revoked it.';
  // A refusal has three possible causes, and each one is said by itself. Without the bytes of the certificate, two of them stay open.
  const byPart = valid === false && own ? ` Check by check: the name ${covers(names, host) ? 'fits' : 'does not fit'}; the dates ${own.to < now || own.from > now ? 'are not valid now' : 'are valid now'}; the chain ${ok ? 'is trusted' : own.self ? 'is not trusted, because the certificate is self-signed' : bad ? 'could not be judged by itself, because the handshake checks all three together' : 'is not trusted'}.` : '';
  return {
    status, host, certificate_valid: valid === true, revoked: back ? back.revoked : null, checked: valid !== null, issuer: c?.issuer ?? null, valid_from: c ? new Date(c.from).toISOString() : null, valid_to: c ? new Date(c.to).toISOString() : null, days_remaining: days, dates_from: own ? 'the server' : log ? 'certificate transparency logs' : null, reason: valid === null ? 'no TLS connection' : why || 'trusted chain, matching name, inside its dates',
    source: `${how} from the Cloudflare network${log ? ', and Cert Spotter' : ''}`, as_of: new Date(now).toISOString(),
    covers_other_name: q.also && own?.names.length ? covers(own.names, q.also.toLowerCase()) : null,
    answer: valid && q.also && own?.names.length && !covers(own.names, q.also.toLowerCase()) ? `No, the certificate that ${host} serves does not cover ${q.also}: that name is not among the ${own.names.length} names in it. For ${host} itself it is valid: ${how} passed.${dates}` : valid === null ? `No valid certificate was seen for ${host}: no TLS connection to port 443 could be made. The name may not exist, or the server is down or blocks this check.` : valid ? `Yes, the TLS certificate of ${host} is valid: ${how} passed, so the chain is trusted, the name fits and the dates are right.${(() => { const hit = own?.names.find((n) => n.toLowerCase() === host) ?? own?.names.find((n) => covers([n.toLowerCase()], host)); return hit ? ` The entry in it that fits is ${hit}${own!.names.length > 1 ? `, one of ${own!.names.length} names` : ''}.` : ''; })()}${more}${recall}${dates} A valid certificate proves the name of the server. It does not prove that the site is honest: fake shops have valid ones too.` : `No, the TLS certificate of ${host} is not valid${why ? `: ${why}` : ': the handshake was refused'}.${byPart}${dates}`,
  };
}
