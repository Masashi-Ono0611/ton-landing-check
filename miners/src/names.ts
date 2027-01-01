import { createHash } from 'node:crypto';
import { Address, beginCell, Dictionary, type Cell, type Slice, type TupleItem, type TupleReader } from '@ton/core';
import { InputError, UpstreamError } from './errors';
import { units } from './num';
import type { Answer } from './services';
import { MethodError, withTon, type Ton } from './ton';
import { count, readJson } from './web';

/** Telegram's own collections, run through Fragment, and the collection of .ton names. */
export const USERNAMES = Address.parse('EQCA14o1-VWhS2efqoh_9M1b_A9DtKTuoqfmkn83AbJzwnPi');
export const NUMBERS = Address.parse('EQAOQdwdw8kGftJCSFgOErM1mBjYPe4DBPq8-AhF6vr9si5N');
const YEAR = 31_622_400; // 366 days, as in the .ton contract

export type Name = { kind: 'username' | 'number' | 'ton'; /** Without its ending: "news", "8888888", "foundation". */ label: string; shown: string };

/** Read @news, t.me/news, news.t.me, fragment.com links, +888 numbers and .ton names. Null for anything else. */
export function parseName(input: string): Name | null {
  const text = input.trim().toLowerCase().replace(/^(https?|tonsite):\/\//, '').replace(/[/?#]+$/, '').replace(/\.$/, '');
  const username = /^@([a-z0-9_]{4,32})$/.exec(text) ?? /^(?:www\.)?(?:t\.me|telegram\.me|fragment\.com\/username)\/([a-z0-9_]{4,32})$/.exec(text) ?? /^((?:[a-z0-9_-]+\.)*[a-z0-9_]{4,32})\.t\.me$/.exec(text);
  if (username) return { kind: 'username', label: username[1], shown: username[1].includes('.') ? `${username[1]}.t.me` : `@${username[1]}` };
  const digits = text.replace(/^fragment\.com\/number\//, '').replace(/[\s()-]/g, '');
  if (/^\+?888\d{4,8}$/.test(digits) && (digits.startsWith('+') || text.startsWith('fragment.com') || /^888\d{8}$/.test(digits))) {
    const label = digits.replace('+', '');
    return { kind: 'number', label, shown: `+${label}` };
  }
  const ton = /^((?:[a-z0-9-]+\.)*[a-z0-9-]{4,126})\.ton$/.exec(text);
  return ton ? { kind: 'ton', label: ton[1], shown: `${ton[1]}.ton` } : null;
}

/** "alice.ton" is "ton\0alice\0" on TON. */
export function encodeName(name: string): Buffer {
  const b = Buffer.from(`${name.split('.').reverse().join('\0')}\0`);
  if (b.length > 126) throw new InputError('The name is too long for TON DNS.');
  return b;
}

export const category = (name: string) => BigInt(`0x${createHash('sha256').update(name).digest('hex')}`);
const NEXT = category('dns_next_resolver');
const KNOWN = ['wallet', 'site', 'storage'].map((n) => [n, category(n)] as const);

export type Records = { wallet: string | null; site: string | null; storage: string | null; other: number };

export function readRecords(dict: Cell | null): Records {
  const out: Records = { wallet: null, site: null, storage: null, other: 0 };
  if (!dict) return out;
  for (const [key, cell] of Dictionary.loadDirect(Dictionary.Keys.BigUint(256), Dictionary.Values.Cell(), dict)) {
    if (key === NEXT) continue;
    const name = KNOWN.find(([, k]) => k === key)?.[0];
    const s = cell.beginParse();
    const tag = s.remainingBits >= 16 ? s.loadUint(16) : 0;
    if (name === 'wallet' && tag === 0x9fd3) out.wallet = s.loadAddress().toString();
    else if (name === 'site' && tag === 0xad01) out.site = `ADNL ${s.loadBuffer(32).toString('hex')}`;
    else if ((name === 'site' || name === 'storage') && tag === 0x7473) out[name] = `TON Storage bag ${s.loadBuffer(32).toString('hex')}`;
    else out.other++;
  }
  return out;
}

/** Walk the resolver contracts from the root in the network config. Returns every contract asked and the records found. */
async function resolve(ton: Ton, name: string): Promise<{ path: Address[]; done: boolean; records: Records }> {
  const { config } = await ton.client.getConfig(ton.block);
  const root = config.get(4);
  if (!root) throw new UpstreamError('the network config has no DNS root');
  let at = new Address(-1, root.beginParse().loadBuffer(32));
  let left = Buffer.concat([Buffer.from([0]), encodeName(name)]);
  const path = [at];
  for (let i = 0; i < 6; i++) {
    let r;
    try {
      r = await ton.call(at, 'dnsresolve', [{ type: 'slice', cell: beginCell().storeBuffer(left).endCell() }, { type: 'int', value: 0n }]);
    } catch (e) {
      if (e instanceof MethodError) return { path, done: false, records: readRecords(null) }; // not a resolver, or the item was never set up
      throw e;
    }
    const bits = Number(r.readBigNumber());
    const found = r.pop();
    if (bits === 0) return { path, done: false, records: readRecords(null) };
    if (bits % 8 || bits > left.length * 8) throw new UpstreamError('a resolver returned an unexpected length');
    if (bits === left.length * 8) return { path, done: true, records: readRecords(found.type === 'cell' ? found.cell : null) };
    if (found.type !== 'cell') return { path, done: false, records: readRecords(null) };
    const s = found.cell.beginParse();
    if (s.loadUint(16) !== 0xba93) throw new UpstreamError('a resolver returned an unexpected record');
    at = s.loadAddress();
    path.push(at);
    left = left.subarray(bits / 8);
  }
  throw new UpstreamError('too many resolvers for one name');
}

export const address = (i: TupleItem): string | null => {
  if (i.type !== 'slice' && i.type !== 'cell' && i.type !== 'builder') return null;
  const s: Slice = i.cell.beginParse();
  return s.loadMaybeAddress()?.toString() ?? null;
};
export const maybe = (r: Promise<TupleReader>) => r.catch((e) => {
  if (e instanceof MethodError) return null;
  throw e;
});

export type Auction = { bidder: string | null; bid: bigint; minimum: bigint | null; ends: number };
export type Item = { address: string; minted: boolean; touched: boolean; owner: string | null; auction: Auction | null; filled: number | null; records: Records; resolved: boolean };

export async function readName(ton: Ton, n: Name): Promise<Item> {
  let item: Address | null = null;
  let records = readRecords(null);
  let resolved = false;
  if (n.kind === 'number') {
    item = (await ton.call(NUMBERS, 'get_nft_address_by_index', [{ type: 'int', value: category(n.label) }])).readAddress();
  } else {
    const r = await resolve(ton, n.kind === 'username' ? `${n.label}.t.me` : `${n.label}.ton`);
    records = r.records;
    resolved = r.done;
    item = r.path[2] ?? null; // root, collection, item
    if (n.kind === 'username' && r.path[1] && !r.path[1].equals(USERNAMES)) throw new UpstreamError('t.me names moved to another collection');
  }
  if (!item) throw new UpstreamError('the name has no item contract');
  const none = { address: item.toString(), minted: false, owner: null, auction: null, filled: null, records, resolved };
  if (!(await ton.isActive(item))) return { ...none, touched: false };
  const d = await ton.get(item, 'get_nft_data');
  if (d.readBigNumber() === 0n) return { ...none, touched: true };
  d.skip(2);
  const owner = address(d.pop());
  let auction: Auction | null = null;
  let filled: number | null = null;
  if (n.kind === 'ton') {
    const [a, f] = await Promise.all([ton.get(item, 'get_auction_info'), ton.get(item, 'get_last_fill_up_time')]);
    const bidder = address(a.pop());
    const [bid, ends] = [a.readBigNumber(), a.readNumber()];
    if (ends) auction = { bidder, bid, minimum: null, ends };
    filled = f.readNumber();
  } else {
    const a = await maybe(ton.get(item, 'get_telemint_auction_state')); // fails when there is no auction
    if (a) {
      const bidder = address(a.pop());
      const bid = a.readBigNumber();
      a.skip(1);
      auction = { bidder, bid, minimum: a.readBigNumber(), ends: a.readNumber() };
    }
  }
  return { address: item.toString(), minted: true, touched: true, owner, auction, filled, records, resolved };
}

const date = (t: number) => new Date(t * 1000).toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
const gram = (n: bigint) => `${count(Number(units(n, 9)))} GRAM`;

/** What the contracts say about a name, in plain words. */
export function describeName(n: Name, i: Item, now: number): { status: string; owner: string | null; expires: number | null; text: string } {
  const what = n.kind === 'username' ? `${n.shown} as a collectible Telegram username` : n.kind === 'number' ? `the anonymous Telegram number ${n.shown}` : `the TON name ${n.shown}`;
  const sub = n.kind !== 'number' && n.label.includes('.');
  if (!i.minted) {
    const why = i.touched ? ' A contract stands at its address, but it was never set up, so any coins there belong to no owner of the name.' : '';
    const meaning = n.kind === 'username' ? ' The username may still be in use inside Telegram: most usernames are, and only those sold or assigned through Fragment exist on TON.' : n.kind === 'number' ? ' No such number was ever issued on Fragment.' : ' Anyone can start an auction for it.';
    return { status: 'not on chain', owner: null, expires: null, text: `TON has no owner for ${what}.${why}${meaning}` };
  }
  const a = i.auction;
  const over = a !== null && a.ends <= now;
  if (a && !over) return { status: 'in auction', owner: i.owner, expires: null, text: `${what[0].toUpperCase()}${what.slice(1)} is in an auction that ends ${date(a.ends)}. ${a.bidder ? `The highest bid is ${gram(a.bid)} from ${a.bidder}.` : 'There is no bid yet.'}${a.minimum ? ` The next bid must be at least ${gram(a.minimum)}.` : ''}` };
  const owner = over && a.bidder ? a.bidder : i.owner;
  const claim = over && a.bidder ? ` The auction ended ${date(a.ends)} at ${gram(a.bid)}, and the winner has not used the name yet, so the contract still shows the state before it.` : '';
  const expires = n.kind === 'ton' && i.filled ? i.filled + YEAR : null;
  const expired = expires !== null && expires <= now;
  const life = expires === null ? '' : expired ? ` It expired on ${date(expires)}: the owner has not renewed it for a year, so anyone can put it up for auction now, although it still resolves.` : ` It must be renewed by ${date(expires)}, or anyone can put it up for auction.`;
  const caution = n.kind === 'username' ? ' The NFT owner is the wallet that holds the name. It is not proof of who runs the Telegram account.' : n.kind === 'number' ? ' It is not a phone line: it only works for signing in to Telegram, and it has no DNS records.' : '';
  return { status: expired ? 'expired' : 'owned', owner, expires, text: `${sub ? `The parent of ${n.shown}` : what[0].toUpperCase() + what.slice(1)} belongs to ${owner ?? 'nobody'}.${claim}${life}${caution}` };
}

function recordText(n: Name, i: Item, shows: (k: string) => boolean): string {
  const list = (['wallet', 'site', 'storage'] as const).filter((k) => i.records[k] && shows(k)).map((k) => `${k} = ${i.records[k]}`);
  const full = n.kind === 'username' ? `${n.label}.t.me` : n.shown;
  if (list.length) return ` TON DNS records of ${full}: ${list.join('; ')}.${i.records.other ? ` There are also ${i.records.other} record(s) of another kind.` : ''}`;
  return ` ${full} has no TON DNS ${i.records.wallet || i.records.site || i.records.storage ? 'record of that type' : 'records'}${i.records.wallet ? '' : ', so a wallet app cannot send coins to the name'}.`;
}

/** The wallet a name points at. A name without a wallet record falls back to its owner, and says so. */
export async function walletOf(ton: Ton, n: Name): Promise<{ address: Address; note: string }> {
  const i = await readName(ton, n);
  if (i.records.wallet) return { address: Address.parse(i.records.wallet), note: `${n.shown} points at this wallet in TON DNS.` };
  const d = describeName(n, i, Date.now() / 1000);
  if (!d.owner || (n.kind !== 'number' && n.label.includes('.'))) throw new InputError(`${n.shown} has no wallet record. ${d.text}`);
  return { address: Address.parse(d.owner), note: `${n.shown} has no wallet record, so this is the wallet that owns the name.` };
}

// ---------------------------------------------------------------- ordinary DNS

const TYPES: Record<string, number> = { A: 1, NS: 2, CNAME: 5, SOA: 6, PTR: 12, MX: 15, TXT: 16, AAAA: 28, SRV: 33, NAPTR: 35, DS: 43, DNSKEY: 48, TLSA: 52, SVCB: 64, HTTPS: 65, CAA: 257 };
const USUAL = ['A', 'AAAA', 'CNAME', 'MX', 'NS', 'TXT'];
const STATUS: Record<number, string> = { 2: 'SERVFAIL', 5: 'REFUSED' };

/** Record types named in the question. Mail policies are TXT records, and DMARC sits on its own subdomain. */
export function parseTypes(text: string, name: string): { type: string; name: string; only?: RegExp; label?: string }[] {
  const words = text.toUpperCase().split(/[^A-Z0-9]+/).filter((w) => w && !['RECORD', 'RECORDS', 'AND', 'DNS'].includes(w));
  if (!words.length || words.some((w) => w === 'ALL' || w === 'ANY')) return USUAL.map((type) => ({ type, name }));
  return [...new Set(words)].map((w) => {
    if (w === 'SPF') return { type: 'TXT', name, only: /^v=spf1(\s|$)/i, label: 'SPF' };
    if (w === 'DMARC') return { type: 'TXT', name: name.startsWith('_dmarc.') ? name : `_dmarc.${name}`, only: /^[vV][ \t]*=[ \t]*DMARC1[ \t]*(;|$)/, label: 'DMARC' };
    if (!TYPES[w]) throw new InputError(`"${w}" is not a supported DNS record type. Supported: ${Object.keys(TYPES).join(', ')}, SPF, DMARC.`);
    return { type: w, name };
  });
}

/** The reverse name of an IPv6 address: each of its 32 hex digits, the last one first. Null when the text is no such address. */
export function reverse6(text: string): string | null {
  const t = text.trim().replace(/^\[|\]$/g, '').toLowerCase(); if (!/^[0-9a-f:]{2,39}$/.test(t) || (t.match(/:/g) ?? []).length < 2) return null;
  const halves = t.split('::'); if (halves.length > 2) return null;
  const [a, b] = halves.map((h) => (h ? h.split(':') : [])) as [string[], string[] | undefined], missing = 8 - a.length - (b?.length ?? 0);
  if ([...a, ...(b ?? [])].some((g) => !/^[0-9a-f]{1,4}$/.test(g)) || (b ? missing < 1 : missing !== 0)) return null;
  return `${[...a, ...Array<string>(b ? missing : 0).fill('0'), ...(b ?? [])].map((g) => g.padStart(4, '0')).join('').split('').reverse().join('.')}.ip6.arpa`;
}
export function hostOf(text: string): string {
  const six = reverse6(text); if (six) return six;
  const t = text.trim().replace(/^[a-z][a-z0-9+.-]*:\/\//i, '').replace(/^[^/@]*@/, '').split(/[/?#:\s]/)[0].replace(/\.$/, '');
  const ip = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(t);
  if (ip?.slice(1).some((x) => Number(x) > 255)) throw new InputError(`"${t}" is not an IP address.`);
  if (ip) return `${ip.slice(1).reverse().join('.')}.in-addr.arpa`;
  let host = '';
  try {
    host = new URL(`http://${t}`).hostname; // puts names in other scripts into their DNS form
  } catch { /* reported below */ }
  // "uk." with its dot is a top level domain, and a word without a dot is none.
  if (!/^[a-z]{2,18}\.$/i.test(text.trim()) && !/^(?=.{1,253}$)([a-z0-9_]([a-z0-9_-]{0,61}[a-z0-9_])?\.)+[a-z0-9-]{2,63}$/.test(host)) throw new InputError(`"${text.trim()}" is not a domain name.`);
  return host;
}

type Reply = { status: number; signed: boolean; records: { data: string; ttl: number; type: number }[] };
const clean = (data: string) => (data.startsWith('"') ? data.replace(/^"|"$/g, '') : data).replace(/"\s+"/g, '');
/** What a list of CAA records allows, in words. */
export function caaWords(list: string[]): string {
  const of = (tag: string) => list.flatMap((d) => { const m = new RegExp(`^\\d+\\s+${tag}\\s+"?([^";]*)`, 'i').exec(d.trim()); return m ? [m[1]!.trim()] : []; }), one = of('issue'), wild = of('issuewild'), who = [...new Set(one.filter(Boolean))], star = [...new Set(wild.filter(Boolean))];
  return `${one.length ? who.length ? ` By the "issue" records only the certificate ${who.length === 1 ? 'authority that uses the name' : 'authorities that use the names'} ${who.join(', ')} may issue certificates for this name.` : ' By the "issue" record no certificate authority may issue certificates for this name.' : ''}${wild.length ? star.length ? ` For wildcard names: ${star.join(', ')}.` : ' None may issue wildcard certificates.' : ''}`;
}

async function ask(server: string, name: string, type: string): Promise<Reply> {
  return readJson(`${server}?name=${encodeURIComponent(name)}&type=${TYPES[type]}&do=1`, 20_000, (b) => ({ status: b.Status as number, signed: b.AD === true,
    records: ((b.Answer ?? []) as any[]).filter((r) => r.type === TYPES[type] || r.type === TYPES.CNAME).map((r) => ({ data: clean(String(r.data)), ttl: Number(r.TTL), type: Number(r.type) })) }), { headers: { accept: 'application/dns-json' } });
}

/** "6 different name servers": how many different values a list of records holds. Capital letters and the dot at the end make no second name. */
export function distinct(type: string, list: string[]): string {
  if (list.length < 1 || !/^(?:NS|A|AAAA|MX)$/.test(type)) return ''; const n = new Set(list.map((x) => x.trim().replace(/^\d+\s+(?=\S)/, '').replace(/\.$/, '').toLowerCase()).filter(Boolean)).size, what = { NS: 'name server', A: 'IPv4 address', AAAA: 'IPv6 address', MX: 'mail server' }[type as 'NS'];
  return !n ? '' : `${n} different ${what}${n === 1 ? '' : type === 'A' || type === 'AAAA' ? 'es' : 's'}`;
}
async function web(name: string, wanted: string): Promise<{ text: string; exists: boolean | null; records: object[]; signed: boolean; differ: string[] }> {
  const reverse = /\.(?:in-addr|ip6)\.arpa$/.test(name) && !wanted.trim();
  const asks = reverse ? [{ type: 'PTR', name }] : parseTypes(wanted, name);
  const rows = await Promise.all(asks.map(async (q: { type: string; name: string; only?: RegExp; label?: string }) => {
    const both = await Promise.allSettled([ask('https://cloudflare-dns.com/dns-query', q.name, q.type), ask('https://dns.google/resolve', q.name, q.type)]);
    const got = both.flatMap((b) => (b.status === 'fulfilled' ? [b.value] : []));
    const good = got.filter((g) => g.status === 0 || g.status === 3);
    if (!got.length) throw (both[0] as PromiseRejectedResult).reason;
    const own = (r: Reply) => r.records.filter((x) => x.type === TYPES[q.type] && (!q.only || q.only.test(x.data)));
    const main = good.find((g) => own(g).length) ?? good.find((g) => g.status === 0) ?? good[0] ?? got[0];
    const key = (r: Reply) => JSON.stringify([r.status, ...own(r).map((x) => (q.type === 'TXT' ? x.data : x.data.toLowerCase())).sort()]);
    return { ...q, main, list: q.type === 'MX' ? own(main).sort((a, b) => parseInt(a.data) - parseInt(b.data)) : own(main), alias: main.records.find((r) => r.type === TYPES.CNAME), differ: good.length === 2 && key(good[0]) !== key(good[1]), alone: good.length < 2 };
  }));
  const bad = rows.filter((r) => r.main.status !== 0 && r.main.status !== 3);
  if (bad.length === rows.length) {
    return { text: `The name servers of ${name} did not give a usable answer: a public resolver reports ${STATUS[bad[0].main.status] ?? `code ${bad[0].main.status}`}. That usually means a broken delegation or failed DNSSEC, not a missing name.`, exists: null, records: [], signed: false, differ: [] };
  }
  const missing = rows.filter((r) => r.main.status === 3);
  if (missing.length === rows.length) return { text: `${rows[0].name} does not exist in the public DNS (NXDOMAIN).`, exists: false, records: [], signed: missing[0].main.signed, differ: [] };
  const parts = rows.filter((r) => r.list.length).map((r) => `${r.label ?? r.type}${r.name === name ? '' : ` at ${r.name}`}: ${r.list.slice(0, 12).map((x) => x.data).join(', ')}${r.list.length > 12 ? ` and ${r.list.length - 12} more` : ''} (${distinct(r.type, r.list.map((x) => x.data)) && !r.label && !r.only ? `${distinct(r.type, r.list.map((x) => x.data))}, ` : ''}TTL ${r.list[0].ttl} s)${r.type === 'MX' && r.list.length === 1 && /^0 \.?$/.test(r.list[0].data.trim()) ? '. This is a "null MX": the domain says that it takes no mail (RFC 7505)' : r.type === 'MX' && r.list.length === 1 ? '. The number is the preference: the lowest is tried first, and servers with equal numbers would share the mail, but here there is only one' : ''}${r.type === 'MX' && r.list.length > 1 ? '. A sender tries the lowest number first and the next one only if that server fails, and servers with equal numbers share the mail in random order' : ''}`);
  const start = rows.find((r) => r.type === 'SOA' && r.list.length === 1)?.list[0]!.data.trim().split(/\s+/), soa = start?.length === 7 && start.slice(2).every((x) => /^\d+$/.test(x)) ? ` In the SOA record the primary name server is ${start[0]}, the mailbox field is ${start[1]} (the first dot without a backslash stands for "@"), the serial number is ${start[2]}, and the times are refresh ${start[3]} s, retry ${start[4]} s, expire ${start[5]} s and minimum ${start[6]} s (how long a "no such name" is kept).` : '';
  const caa = rows.find((r) => r.type === 'CAA' && r.list.length), may = caa ? caaWords(caa.list.map((x) => x.data)) : '';
  const empty = rows.filter((r) => !r.list.length && !bad.includes(r)).map((r) => (r.label ?? r.type));
  const alias = rows.find((r) => r.alias && r.type !== 'CNAME')?.alias;
  const differ = rows.filter((r) => r.differ).map((r) => r.type);
  const signed = rows.every((r) => r.main.signed);
  return { exists: true, signed, differ, records: rows.flatMap((r) => r.list.map((x) => ({ type: r.type, name: r.name, value: x.data, ttl: x.ttl }))),
    text: `${name} ${parts.length ? `has these DNS records. ${parts.join('. ')}.${soa}${may}` : 'exists in the public DNS.'}${alias ? ` The name is an alias (CNAME) of ${alias.data}.` : ''}${empty.length ? ` It has no ${empty.join(', ')} record.` : ''}`
      + (differ.length ? ` Cloudflare and Google returned different ${differ.join(', ')} records, which is normal for sites that answer by location; the ones shown are from the first that answered.` : rows.some((r) => r.alone) ? ' Only one public resolver answered.' : ' Cloudflare and Google returned the same records.')
      + (signed ? ' The answer is signed and was checked with DNSSEC.' : ' The answer is not protected by DNSSEC.') };
}

export async function dns(q: { name: string; type: string }): Promise<Answer> {
  if (!q.name.trim()) throw new InputError('Missing "name".');
  const as_of = new Date().toISOString();
  const n = parseName(q.name);
  if (!n) {
    const host = hostOf(q.name);
    const w = await web(host, q.type);
    return { name: host, network: 'dns', exists: w.exists, records: w.records, dnssec: w.signed, resolvers_differ: w.differ, source: 'Cloudflare and Google public resolvers', as_of, answer: w.text };
  }
  const onTon = async (): Promise<Answer> => withTon(async (ton) => {
    const i = await readName(ton, n);
    const d = describeName(n, i, Date.now() / 1000);
    const asked = q.type.toLowerCase();
    const some = ['wallet', 'site', 'storage'].filter((k) => asked.includes(k));
    const text = d.text + (n.kind === 'number' || !i.minted ? '' : recordText(n, i, (k) => !some.length || some.includes(k)));
    return { name: n.kind === 'username' ? `${n.label}.t.me` : n.shown, network: 'ton', exists: n.kind !== 'number' && n.label.includes('.') ? i.resolved && (i.records.other > 0 || !!(i.records.wallet ?? i.records.site ?? i.records.storage)) : i.minted, status: d.status, owner: d.owner, expires: d.expires === null ? null : new Date(d.expires * 1000).toISOString(), item_contract: i.address,
      records: (['wallet', 'site', 'storage'] as const).flatMap((k) => (i.records[k] ? [{ type: k, value: i.records[k] }] : [])), block: ton.block.seqno, source: 'TON DNS and Fragment contracts, read from a liteserver', as_of,
      answer: `${text} Read from the contracts at masterchain block ${ton.block.seqno}.` };
  });
  // username.t.me is a name in both systems. A question for a type such as A is about the ordinary one.
  if (n.kind !== 'username' || !/\.t\.me$/i.test(hostLike(q.name))) {
    const a = await onTon();
    return n.kind === 'ton' ? { ...a, answer: `${a.answer} The ordinary DNS has no .ton ending, so normal resolvers and browsers cannot find it.` } : a;
  }
  const [t, w] = await Promise.allSettled([onTon(), web(hostLike(q.name).toLowerCase(), q.type)]);
  if (t.status === 'rejected' && w.status === 'rejected') throw t.reason;
  if (t.status === 'rejected') return { name: hostLike(q.name), network: 'dns', exists: (w as PromiseFulfilledResult<any>).value.exists, records: (w as PromiseFulfilledResult<any>).value.records, source: 'Cloudflare and Google public resolvers', as_of, answer: `${(w as PromiseFulfilledResult<any>).value.text} The TON side of this name could not be read.` };
  if (w.status === 'rejected') return { ...t.value, answer: `The ordinary DNS could not be read, so this is only the TON side. ${t.value.answer}` };
  return { ...t.value, dns_records: w.value.records, answer: `In the ordinary DNS: ${w.value.text} On TON: ${t.value.answer}` };
}

const hostLike = (text: string) => text.trim().replace(/^[a-z][a-z0-9+.-]*:\/\//i, '').split(/[/?#:]/)[0].replace(/\.$/, '');
