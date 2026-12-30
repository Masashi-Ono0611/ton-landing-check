import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { entries, ledger, order, papersIn, read, sums } from '../src/books.ts';
import { cert, covers, firstCert, hello, readLeaf, type Leaf, type Wire } from '../src/cert.ts';
import { chainOf } from '../src/chain.ts';
import { contract, read as rules } from '../src/contract.ts';
import { asked, inside, ip, num } from '../src/ip.ts';
import { forget } from '../src/price.ts';
import type { Lists } from '../src/sanctions.ts';
import { UpstreamError } from '../src/errors.ts';
import { registered, scan, signs } from '../src/scan.ts';
import { calldata, described, txrisk } from '../src/txrisk.ts';

const NOW = Date.parse('2026-12-29T12:00:00Z');
const web = (answer: (url: string, body: any) => unknown) => vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
  const a = answer(url, init?.body ? JSON.parse(String(init.body)) : null);
  if (a === undefined) throw new Error(`not expected: ${url}`);
  return a instanceof Response ? a : typeof a === 'number' ? new Response('', { status: a }) : typeof a === 'string' ? new Response(a) : Response.json(a);
});
beforeEach(() => forget());
afterEach(() => vi.unstubAllGlobals());

describe('cert', () => {
  const day = 86_400_000, leaf = (o: Partial<Leaf> = {}): Leaf => ({ from: NOW - 10 * day, to: NOW + 80 * day, names: ['*.shop.com', 'shop.com'], issuer: 'Some CA', subject: 'shop.com', self: false, ...o });
  const wire = (ok: boolean, l: Leaf | null): Wire => ({ trusted: async () => { if (!ok) throw new Error('no'); return true; }, leaf: async () => l });
  it('says yes only after a full handshake', async () => {
    const a = await cert({ host: 'https://www.shop.com/x' }, wire(true, leaf()), new Map(), NOW);
    expect(a).toMatchObject({ status: 'valid', certificate_valid: true, days_remaining: 80, host: 'www.shop.com' });
  });
  it.each([[leaf({ to: NOW - day }), /expired on 2026-12-28/], [leaf({ names: ['other.com'] }), /other names \(other\.com\)/], [leaf({ self: true }), /self-signed/], [leaf({ from: NOW + day }), /not valid before/], [leaf(), /trusted authority/]])('names the fault %#', async (l, why) => {
    const a = await cert({ host: 'www.shop.com' }, wire(false, l), new Map(), NOW);
    expect(a.certificate_valid).toBe(false); expect(a.answer).toMatch(why);
  });
  it('does not call a site without a connection invalid for a fault that it did not see', async () => {
    web((u) => (u.includes('certspotter') ? [] : 522));
    expect(await cert({ host: 'gone.shop.com' }, wire(false, null), new Map(), NOW)).toMatchObject({ status: 'no_connection', checked: false });
  });
  it('uses a normal request when a plain connection is not possible', async () => {
    web((u) => (u.includes('certspotter') ? [{ not_before: '2026-12-01T00:00:00Z', not_after: '2027-03-01T00:00:00Z', dns_names: ['www.shop.com'], issuer: { friendly_name: 'Some CA' } }] : 200));
    const a = await cert({ host: 'www.shop.com' }, wire(false, null), new Map(), NOW);
    expect(a).toMatchObject({ status: 'valid', dates_from: 'certificate transparency logs' }); expect(a.answer).toMatch(/did not see its bytes/);
  });
  it('does not blame the chain after a timeout', async () => {
    const late: Wire = { trusted: async () => { throw new UpstreamError('late'); }, leaf: async () => leaf() }; web(() => 200);
    expect((await cert({ host: 'www.shop.com' }, late, new Map(), NOW)).status).toBe('valid'); web(() => 522); expect((await cert({ host: 'www.shop.com' }, late, new Map(), NOW)).checked).toBe(false);
    expect(await cert({ host: 'www.shop.com' }, { ...late, leaf: async () => leaf({ to: NOW - day }) }, new Map(), NOW)).toMatchObject({ status: 'not_valid' });
  });
  it('matches a wildcard for one level only', () => { expect(covers(['*.a.com'], 'x.a.com')).toBe(true); expect(covers(['*.a.com'], 'x.y.a.com')).toBe(false); expect(covers(['*.a.com'], 'a.com')).toBe(false); });
  it('waits for the rest of a cut answer, and stops at an alert', () => {
    const body = [11, 0, 0, 9, 0, 0, 6, 0, 0, 3, 7, 8, 9], all = new Uint8Array([22, 3, 3, 0, body.length, ...body]);
    expect(firstCert(all.slice(0, 12))).toBe('more'); expect(firstCert(all)).toEqual(new Uint8Array([7, 8, 9])); expect(firstCert(new Uint8Array([21, 3, 3, 0, 2, 2, 40]))).toBeNull();
    expect(hello('a.com')[0]).toBe(22);
  });
  it('refuses a broken certificate', () => expect(() => readLeaf(new Uint8Array([0x30, 0x82, 0xff, 0xff, 1]))).toThrow());
});

describe('ip', () => {
  const list = (o: Record<string, unknown> = {}) => web((u) => {
    for (const [k, v] of Object.entries(o)) if (u.includes(k)) return v;
    if (u.includes('drop_v4')) return '{"cidr":"1.10.16.0/20"}\n{"type":"metadata"}'; if (u.includes('drop_v6')) return '{"cidr":"2a0f::/32"}'; if (u.includes('asndrop')) return '{"asn":666}\n{"asn":667}';
    if (u.includes('cinsscore')) return '5.5.5.5\n6.6.6.6'; if (u.includes('blocklist.de')) return '6.6.6.6\n7.7.7.7'; if (u.includes('torproject')) return '9.8.7.6\n5.5.5.5';
    if (u.includes('origin')) return { Status: 0, Answer: [{ type: 16, data: '"64500 | 9.8.0.0/16 | US | arin | 2000-01-01"' }] }; if (u.includes('AS64500')) return { Status: 0, Answer: [{ type: 16, data: '"64500 | US | arin | 2000-01-01 | SOME-NET, US"' }] };
    return undefined;
  });
  it('reads addresses of both kinds', () => {
    expect(num('1.2.3.4')?.n).toBe(0x01020304n); expect(num('::ffff:1.2.3.4')).toEqual({ bits: 32, n: 0x01020304n }); expect(num('2001:db8::1')?.bits).toBe(128);
    for (const x of ['1.2.3', '1.2.3.256', '01.2.3.4', '1::2::3', ':::', 'abc', '12:34']) expect(num(x)).toBeNull();
    expect(inside(num('1.10.31.255')!, '1.10.16.0/20')).toBe(true); expect(inside(num('1.10.32.0')!, '1.10.16.0/20')).toBe(false); expect(inside(num('::1')!, '0.0.0.0/0')).toBe(false);
  });
  it.each([['1.10.16.9', 'malicious'], ['6.6.6.6', 'malicious'], ['7.7.7.7', 'suspicious'], ['9.8.7.6', 'anonymous'], ['4.4.4.4', 'not listed'], ['7[.]7[.]7[.]7:443', 'suspicious']])('grades %s as %s', async (x, v) => { list(); expect((await ip({ ip: x })).verdict).toBe(v); });
  it('reads the evidence, the labels and the names in a question about an address', () => {
    const x = { ip: '9.9.9.1', special: null, verdict: 'not listed' }, own = 'Reputation of 9.9.9.1 from telemetry: [92% abuse confidence, 850 credential-stuffing hits]. Classify risk verdict (BENIGN, HIGH_RISK, INTERNAL_PRIVATE, or RESERVED_BOGON).';
    expect(asked(own, x).lead).toMatch(/^HIGH_RISK\. Your own data \(92% abuse confidence, 850 credential-stuffing hits\) describes an attack/);
    expect(asked(own, { ...x, special: 'it is a private network address' }).lead).toBe('INTERNAL_PRIVATE. ');
    expect(asked(own.replace(/\[.*\]/, 'none'), x).lead).toBe('BENIGN. ');
    expect(asked('Is 9.9.9.1 malicious? Answer true or false.', x).lead).toBe('Malicious: false. ');
    expect(asked('0 failed logins and 5% abuse confidence for 9.9.9.1', x).lead).toMatch(/weak evidence/);
    expect(asked('Is 9.9.9.1 on the Feodo Tracker, and which malware family?', x).note).toMatch(/do not read the Feodo Tracker.*malware family/);
    expect(asked('Is 9.9.9.1 bad?', x)).toEqual({ lead: '', note: '', bad: false });
    for (const t of ['100 requests with no failed logins from 9.9.9.1', '99% confidence that 9.9.9.1 is benign', '8.8.8.8 made 500 failed logins. Is 9.9.9.1 malicious?', '19.9.9.1 made 500 failed logins. Is 9.9.9.1 malicious?', '9.9.9.1 had fewer than 5 failed logins']) expect(asked(t, x).bad).toBe(false);
    expect(asked('Classify 9.9.9.1 as UNSAFE or SAFE', x).lead).toBe('SAFE. ');
  });
  it('gives no reputation to a private address, without any request', async () => { web(() => undefined); expect(await ip({ ip: '10.0.0.5:22' })).toMatchObject({ status: 'not_public', malicious: false }); });
  it('names the lists that it could not read, and stops when there are too few', async () => {
    list({ cinsscore: 500 }); expect((await ip({ ip: '4.4.4.4' })).answer).toMatch(/Not read at the moment: CINS Army/); forget();
    list({ cinsscore: 500, 'blocklist.de': '', torproject: 500, asndrop: 500 }); await expect(ip({ ip: '4.4.4.4' })).rejects.toThrow(/too few/);
  });
  it('weighs how many collected lists name an address', async () => {
    const sums_ = (n: number) => `# head\n${'1.2.3.4\t1\n'.repeat(200)}3.3.3.3\t${n}\n3.3.3.33\t9\n`;
    list({ ipsum: sums_(1) }); expect(await ip({ ip: '3.3.3.3' })).toMatchObject({ verdict: 'reported before', malicious: false, risk_score: 35, listed_on: ['IPsum'] });
    forget(); list({ ipsum: sums_(5) }); const a = await ip({ ip: '3.3.3.3' }); expect(a.verdict).toBe('suspicious'); expect(a.answer).toContain('5 of the more than 30 lists');
    forget(); list({ ipsum: sums_(3), cinsscore: '3.3.3.3' }); expect((await ip({ ip: '3.3.3.3' })).verdict).toBe('suspicious'); forget(); list({ ipsum: sums_(8) }); expect((await ip({ ip: '3.3.3.3' })).verdict).toBe('malicious');
  });
  it('knows an address in any spelling', async () => {
    list(); expect(await ip({ ip: '0:0:0:0:0:ffff:0606:0606' })).toMatchObject({ ip: '6.6.6.6', verdict: 'malicious' }); expect((await ip({ ip: '2001:db8::' })).status).toBe('not_public');
    forget(); list({ 'blocklist.de': '2a01:0:0:0::5' }); expect((await ip({ ip: 'is 2a01::5 bad?' })).verdict).toBe('suspicious');
  });
  it('asks for one address', async () => { await expect(ip({ ip: '1.1.1.1 or 8.8.8.8' })).rejects.toThrow(/one at a time/); await expect(ip({ ip: 'example.com' })).rejects.toThrow(/No IP/); });
});

describe('scan', () => {
  const long = Array.from({ length: 900 }, (_, i) => `bad${i}.example.org`).join('\n');
  const net = (o: Record<string, unknown> = {}) => web((u) => {
    for (const [k, v] of Object.entries(o)) if (u.includes(k)) return v;
    if (u.includes('security.cloudflare')) return { Status: 0, Answer: [{ type: 1, data: '5.6.7.8' }] }; if (u.includes('cloudflare-dns')) return { Status: 0, Answer: [{ type: 1, data: '5.6.7.8' }] };
    if (u.includes('cert.pl')) return `evil.shop\n${long}`; if (u.includes('rdap.org')) return { events: [{ eventAction: 'registration', eventDate: '2010-01-01T00:00:00Z' }] };
    return new Response('ok');
  });
  it('calls a listed domain malicious, also for a name below it', async () => { net(); expect(await scan({ url: 'https://login.evil.shop/a' }, new Map(), NOW)).toMatchObject({ verdict: 'malicious', safe: false }); });
  it('reads the block answer of the filter', async () => { net({ 'security.cloudflare': { Status: 0, Answer: [{ type: 1, data: '0.0.0.0' }] } }); expect((await scan({ url: 'x.com' }, new Map(), NOW)).listed_on).toHaveLength(1); });
  it('does not call an old, unlisted site dangerous', async () => { net(); expect(await scan({ url: 'https://www.paypal.com/signin' }, new Map(), NOW)).toMatchObject({ verdict: 'no threat found', safe: true, risk_score: 0 }); });
  it('looks at the place where a link ends', async () => { net({ 'short.co': new Response('', { status: 302, headers: { location: 'https://paypa1.xyz/' } }) }); const a = await scan({ url: 'https://short.co/a' }, new Map(), NOW); expect(a.verdict).toBe('suspicious'); expect(a.final_host).toBe('paypa1.xyz'); });
  it('does not follow a link into a private network', async () => { const seen: string[] = []; web((u) => { seen.push(u); return u.includes('dns-query') ? { Status: 0, Answer: [] } : u.includes('cert.pl') ? long : u.includes('rdap') ? {} : new Response('', { status: 302, headers: { location: 'http://169.254.169.254/latest' } }); }); await scan({ url: 'https://a-site.com' }, new Map(), NOW); expect(seen.some((u) => u.startsWith('http://169'))).toBe(false); });
  it('needs both answers before it calls a name blocked', async () => { const zero = { Status: 0, Answer: [{ type: 1, data: '0.0.0.0' }] }; web((u) => (u.includes('security.') ? zero : u.includes('dns-query') ? 500 : u.includes('cert.pl') ? long : 404)); expect((await scan({ url: 'x.com' }, new Map(), NOW)).listed_on).toEqual([]); });
  it('does not call a stop on the way the end', async () => { net({ 'loop.co': new Response('', { status: 302, headers: { location: 'https://loop.co/a' } }) }); const a = await scan({ url: 'https://loop.co' }, new Map(), NOW); expect(a.final_host).toBeNull(); expect(a.answer).toMatch(/did not see where it ends/); });
  it('looks for a bare address on the IP lists', async () => { net({ drop_v4: '{"cidr":"1.10.16.0/20"}', asndrop: '{"asn":1}\n{"asn":2}', cinsscore: '5.5.5.5', 'blocklist.de': '6.6.6.6', torproject: '9.9.9.8' }); expect((await scan({ url: 'http://1.10.16.5/a' }, new Map(), NOW)).verdict).toBe('malicious'); });
  it('sees a program at the end of a link on the same site', async () => { net({ 'x.com/start': new Response('', { status: 302, headers: { location: '/setup.exe' } }) }); expect((await scan({ url: 'https://x.com/start' }, new Map(), NOW)).signs).toHaveLength(1); });
  it('gives no verdict without any list', async () => { net({ 'security.cloudflare': 500, 'cert.pl': 500 }); await expect(scan({ url: 'a.com' }, new Map(), NOW)).rejects.toThrow(/no threat list/); });
  it('sees copied names, and leaves real ones alone', () => {
    const w = (u: string) => signs(new URL(u)).reduce((n, s) => n + s.weight, 0);
    for (const u of ['https://paypa1.com', 'https://micros0ft.support', 'https://rnicrosoft.com', 'https://paypal.account-verify.com']) expect(w(u), u).toBeGreaterThanOrEqual(45);
    for (const u of ['https://www.amazon.co.uk', 'https://pay.google.com', 'https://github.com', 'https://pineapple.com', 'https://purchase.org']) expect(w(u), u).toBe(0);
    expect(registered('a.b.amazon.co.uk')).toBe('amazon.co.uk'); expect(registered('x.github.com')).toBe('github.com');
  });
});

describe('contract', () => {
  const A = `0x${'a1'.repeat(20)}`, B = `0x${'b2'.repeat(20)}`, pad = (a: string) => `0x${'0'.repeat(24)}${a.slice(2)}`, zero = `0x${'0'.repeat(64)}`;
  const names = (code: string) => rules(code).map((f) => f.swc);
  it('finds reentrancy, and not the safe order', () => {
    expect(names('contract V { mapping(address=>uint) bal; function w() public { (bool ok,)=msg.sender.call{value: bal[msg.sender]}(""); require(ok); bal[msg.sender]=0; } }')).toContain('SWC-107');
    expect(names('contract V { mapping(address=>uint) bal; function w() public { uint a=bal[msg.sender]; bal[msg.sender]=0; (bool ok,)=msg.sender.call{value: a}(""); require(ok); } }')).not.toContain('SWC-107');
    expect(names('contract V { mapping(address=>uint) bal; function w() public nonReentrant { (bool ok,)=msg.sender.call{value: 1}(""); require(ok); bal[msg.sender]=0; } }')).not.toContain('SWC-107');
  });
  it('finds other known faults', () => {
    expect(names('contract A { function a(address t) public { require(tx.origin==owner); } function k() external { selfdestruct(payable(msg.sender)); } function setOwner(address o) public { owner=o; } }')).toEqual(expect.arrayContaining(['SWC-115', 'SWC-106', 'SWC-105']));
    expect(names('contract A { function setOwner(address o) public onlyOwner { owner=o; } function rescuer() external view returns (address) { return r; } function initialize() public { require(!initialized); initialized=true; } }')).toEqual([]);
    expect(names('contract A { /* tx.origin == owner */ string s = "selfdestruct("; }')).toEqual([]);
  });
  it('reads a snippet without a contract around it', async () => {
    expect(names('uint256 price = reserve0 / reserve1;')).toEqual([null]); expect(names('function f(uint a, uint b) external pure returns (uint) { unchecked { return a - b; } }')).toEqual(['SWC-101']);
    expect(names('function f(uint a, uint b) external pure returns (uint) { require(a >= b); unchecked { return a - b; } }')).toEqual([]); expect(names('function f(uint a) external { require(msg.sender == owner); unchecked { b -= a; } }')).toEqual(['SWC-101']); expect(names('function f() external { unchecked { b -= 1; } }')).toEqual(['SWC-101']); expect(names('pragma solidity 0.7.6; contract C { struct S { uint x; } function f() external { S storage s; } }')).toEqual([]);
    expect(names('function f() external { for (uint i; i < 9;) { unchecked { ++i; } } }')).toEqual([]);
    expect(names('function pay() external { for (uint i; i < h.length; i++) { token.safeTransfer(h[i], s); } }')).toEqual(['SWC-113']);
    expect(names('pragma solidity 0.4.24; contract A { struct Seed { uint a; } address owner; function f() public { Seed s; s.a = 1; } }')).toEqual(['SWC-109']);
    expect((await contract({ contract: 'uint256 price = reserve0 / reserve1;', chain: '' }, NOW)).risk_level).toBe('HIGH'); expect((await contract({ contract: 'pool/Pool.sol::_onlyAdmin', chain: '' }, NOW)).answer).toMatch(/names a place in a source file/);
  });
  it('reads a described fault, and does not guess about an unknown one', async () => {
    expect(await contract({ contract: 'The withdraw function makes an external call before updating the balance', chain: '' }, NOW)).toMatchObject({ risk_level: 'HIGH', verdict: 'vulnerable' });
    expect(await contract({ contract: 'is my token contract safe', chain: '' }, NOW)).toMatchObject({ status: 'nothing_to_read', risk_level: null });
  });
  const chain = (o: { code?: string; impl?: string; owner?: string; ownerCode?: string; src?: unknown }) => web((u, b) => {
    if (u.includes('sourcify')) return o.src ?? 404;
    const [p] = b.params, result = b.method === 'eth_getCode' ? (p === A ? o.code ?? '0x6001' : o.ownerCode ?? '0x') : b.method === 'eth_getStorageAt' ? (o.impl && b.params[1].startsWith('0x3608') ? pad(o.impl) : zero) : o.owner ? pad(o.owner) : null;
    return result === null ? { error: { code: 3, message: 'execution reverted' } } : { result };
  });
  it('says that a wallet is no contract', async () => { chain({ code: '0x' }); expect(await contract({ contract: A, chain: '' }, NOW)).toMatchObject({ status: 'no_contract', risk_level: null }); });
  it('grades a hidden source as high', async () => { chain({}); expect(await contract({ contract: A, chain: 'base' }, NOW)).toMatchObject({ risk_level: 'HIGH', source_published: false, chain: 'base' }); });
  it('sees a proxy and a single key', async () => { chain({ impl: B, owner: B, src: { abi: [{ type: 'function', name: 'mint', stateMutability: 'nonpayable' }], sources: { 'a.sol': { content: 'contract A {}' } } } }); expect(await contract({ contract: A, chain: '' }, NOW)).toMatchObject({ upgradeable: true, implementation: B, owner_is_single_key: true, risk_level: 'MEDIUM', privileged_functions: ['mint'] }); });
  it('does not call the source hidden when Sourcify is down', async () => { chain({ src: 500 }); const a = await contract({ contract: A, chain: '' }, NOW); expect(a.source_published).toBeNull(); expect(a.risk_level).toBe('UNKNOWN'); expect(a.answer).toMatch(/could not be read/); });
  it('knows its chains', () => { expect(chainOf('Arbitrum One')).toBe('arbitrum'); expect(chainOf('')).toBe('ethereum'); expect(() => chainOf('solana')).toThrow(); expect(chainOf('Base mainnet please')).toBe('base'); });
  it('follows a beacon to the code, and lives with a slot that cannot be read', async () => {
    const C = `0x${'c3'.repeat(20)}`; let slots = true;
    web((u, b) => { if (u.includes('sourcify')) return u.includes(C) ? { abi: [], sources: { 'a.sol': { content: 'contract I { function k() public { selfdestruct(payable(msg.sender)); } }' } } } : { abi: [], sources: { 'p.sol': { content: 'contract P {}' } } };
      const [p] = b.params; if (b.method === 'eth_getCode') return { result: '0x6001' }; if (b.method === 'eth_getStorageAt') return slots ? { result: p === A && b.params[1].startsWith('0xa3f0') ? pad(B) : zero } : 500; return p.data === '0x5c60da1b' ? { result: pad(C) } : { error: { code: 3, message: 'reverted' } }; });
    expect(await contract({ contract: A, chain: '' }, NOW)).toMatchObject({ upgradeable: true, implementation: C, finding_count: 1 }); slots = false;
    const a = await contract({ contract: A, chain: '' }, NOW); expect(a.answer).toMatch(/could not read whether it is a proxy/); expect(a).toMatchObject({ upgradeable: null, risk_level: 'UNKNOWN' });
  });
  it('does not turn a denial or a log line into a fault', async () => { expect((await contract({ contract: 'The contract is protected against reentrancy.', chain: '' }, NOW)).finding_count).toBe(0); expect(names('contract A { function ping() external { emit Seen(tx.origin); } }')).toEqual([]); });
});

describe('transaction risk', () => {
  const bad = '0x1CAb8177ACe78b1B6B1c393371F4f2dCAE40CbEB', lists = { dates: { SDN: '2026-12-18' }, entries: [{ l: 'SDN', i: '1', t: 'p', n: ['SOMEBODY, Bad'], g: 'X', w: [bad] }] } as unknown as Lists;
  const go = (transaction: string, chain = '') => txrisk({ transaction, chain }, lists, NOW);
  it('stops at a sanctioned wallet, in any case of its letters', async () => expect(await go(`send 1 ETH to ${bad.toLowerCase()}`)).toMatchObject({ risk_level: 'CRITICAL', sanctions_match: true }));
  it('reads call data', () => {
    const who = `${'0'.repeat(24)}${'ab'.repeat(20)}`;
    expect(calldata(`0x095ea7b3${who}${'f'.repeat(64)}`).signs[0]!.weight).toBe(50); expect(calldata(`0x095ea7b3${who}${'0'.repeat(64)}`).signs).toEqual([]); expect(calldata(`0xa22cb465${who}${'0'.repeat(63)}1`).signs[0]!.why).toMatch(/every NFT/); expect(calldata('0x').signs).toEqual([]);
  });
  it('does not grade a number that only one company knows', async () => { expect(await txrisk({ transaction: 'TX-677264', chain: '' }, lists, NOW)).toMatchObject({ status: 'not_enough', risk_level: 'UNKNOWN', risk_score: null }); expect((await txrisk({ transaction: '$40 for books', chain: '' }, lists, NOW)).risk_level).toBe('LOW'); });
  // The network takes a fraction. It dropped a score of 0 to 100.
  it('gives the score as a fraction', async () => { const a = await txrisk({ transaction: '$600 crypto-voucher purchase, cardholder velocity alert', chain: '' }, lists, NOW); expect(a.risk_level).toBe('HIGH'); expect(a.risk_score).toBeGreaterThan(0.5); expect(a.risk_score).toBeLessThanOrEqual(1); });
  it('reads the usual words of a payment desk', () => {
    expect(described('Velocity: 1 payment this quarter')).toEqual([]); expect(described('normal velocity, velocity is low')).toEqual([]); expect(described('high velocity')).toHaveLength(1); const t0 = performance.now(); expect(described(`velocity${' '.repeat(5000)}high`)).toHaveLength(1); expect(performance.now() - t0).toBeLessThan(300); expect(described('$600 crypto-voucher purchase, cardholder velocity alert')).toHaveLength(3);
    expect(described('online gambling without a licence')).toHaveLength(2); expect(described('no fraud alerts')).toEqual([]);
  });
  it('does not take a denied warning for a warning', () => { expect(described('not sanctioned, no mixer exposure')).toEqual([]); expect(described('The recipient is not a sanctioned party or mixer.')).toEqual([]); expect(described('funds from Tornado Cash')).toHaveLength(1); expect(described('9,900 split into five payments')).toHaveLength(1); });
  it('keeps unknown apart from low', async () => { web(() => ({ result: null })); expect(await go(`0x${'12'.repeat(32)}`)).toMatchObject({ status: 'not_found', risk_level: 'UNKNOWN', risk_score: null }); web(() => 500); expect(await go(`0x${'12'.repeat(32)}`)).toMatchObject({ status: 'not_read', risk_level: 'UNKNOWN' }); });
  it('reads a transaction from the chain', async () => {
    web((_, b) => ({ result: b.method === 'eth_getTransactionByHash' ? { from: `0x${'11'.repeat(20)}`, to: bad, value: '0xde0b6b3a7640000', input: '0x', blockNumber: '0x1' } : b.method === 'eth_getTransactionReceipt' ? { status: '0x1' } : b.method === 'eth_getCode' ? '0x' : '0x64' }));
    const a = await go(`0x${'12'.repeat(32)}`, 'ethereum'); expect(a).toMatchObject({ risk_level: 'CRITICAL', transaction_state: 'confirmed', chain: 'ethereum' }); expect(a.answer).toMatch(/1 ETH to the wallet/);
  });
  it('grades a calm payment low', async () => expect(await go('Monthly payroll of $4,200 to a known recurring recipient, not sanctioned')).toMatchObject({ risk_level: 'LOW' }));
  it('gives no grade to a question with nothing in it', async () => { expect(await go('is it risky')).toMatchObject({ status: 'not_enough', risk_level: 'UNKNOWN', risk_score: null }); });
});

describe('books', () => {
  const po = (order_: string, o: Partial<Record<'invoice' | 'received' | 'limit', string>> = {}) => order({ po_number: '', vendor: '', order: order_, invoice: '', received: '', limit: '', ...o }, NOW);
  const led = (invoice: string, l = '', tolerance = '') => ledger({ invoice, ledger: l, tolerance }, NOW);
  it('takes the size of a pack for no quantity', async () => {
    for (const x of ['24 x coffee beans, 1 kg at 14.11, total 338.64 EUR', '24 x coffee beans, 1.5kg @ 14.11; total EUR 338.64']) expect((await led(x, 'total 338.64 EUR')).answer, x).toMatch(/^Reconciled/);
    expect((await led('2 x tea, 1 kg sugar at 3.00', '')).answer).not.toContain('338');
  });
  it('does not read an order number, a date or an account as an amount', () => {
    expect(read('Purchase order PO-4521 lists 200 units of valves at $15.50 each for a total of $3,100.00.')).toMatchObject({ lines: [{ item: 'valves', qty: 200, price: 155_000 }], total: 31_000_000 });
    expect(read('Ledger entry 2026-11-05 account 2100 credit $1,980.00').total).toBe(19_800_000);
  });
  it('adds an order up', async () => {
    expect(await po('PO #7788, 12 monitors @ $249.99, 12 docks @ $89.50, shipping $45.00, tax 7.5%, total $4,424.42')).toMatchObject({ verified: true, discrepancy: 0 });
    expect(await po('Widget | 10 | 25.00 | 250.00\nGear | 4 | 12.50 | 50.00\nSubtotal 300.00\nVAT 20% 60.00\nTotal 360.00')).toMatchObject({ verified: true, amount: 360 });
    expect(await po('10 x Widget @ 25.00 = 250.00; 4 x Gear @ 12.50 = 60.00; total 310.00')).toMatchObject({ status: 'discrepancy', verified: false });
    expect(await po('500 units at $4.20 per unit, total $2,150.00')).toMatchObject({ discrepancy: 50 });
  });
  it('compares the order, the invoice and the receipt, also inside one text', async () => {
    const a = await po('Verify PO-3391: ordered 40 chairs at $85.00 each. The invoice shows 45 chairs at $85.00 each. The goods receipt shows 40 chairs received.'); expect(a.discrepancy).toBe(425); expect(a.discrepancies).toHaveLength(3);
    expect(await po('PO-12 approved for $8,000; invoice INV-12 billed $8,000; goods receipt shows 0 units')).toMatchObject({ verified: false });
    expect(await po('50 laptops at $900 each, total $45,000', { limit: '$40,000' })).toMatchObject({ verified: false, discrepancy: 5000 });
  });
  it('does not confirm an order from its number', async () => { for (const x of ['PO-88421', 'Is PO-2024-001 with Initech valid for $5,000?']) expect(await po(x)).toMatchObject({ status: 'not_verified', verified: false }); });
  it('reconciles', async () => {
    expect(await led('Invoice INV-300 amount is $12,400.50. General ledger entry for INV-300 is $12,040.50.')).toMatchObject({ reconciled: false, discrepancy: 360 });
    expect(await led('Invoice total 1000.00', 'GL posted 1000.00')).toMatchObject({ reconciled: true, discrepancy: 0 });
    expect(await led('INV-20 total 1005', 'ledger 1000', '1%')).toMatchObject({ status: 'within_tolerance', reconciled: true }); expect(await led('INV-20 total 1015', 'ledger 1000', '1%')).toMatchObject({ reconciled: false });
    expect(await led('A $100, B $250, C $75, total $425', 'Ledger shows A $100, B $250, C $75')).toMatchObject({ reconciled: true });
  });
  it('finds errors that cancel out, and a double entry', async () => {
    const a = await led('INV-1 500; INV-2 300', 'INV-1 480; INV-2 320'); expect(a).toMatchObject({ reconciled: false, discrepancy: 0 }); expect(a.answer).toMatch(/totals alone would miss/);
    expect((await led('INV-1 500; INV-2 300', 'INV-1 500; INV-1 500; INV-2 300')).answer).toMatch(/more than once/);
  });
  it('does not compare two currencies, or one side alone', async () => { expect(await led('Invoice total EUR 100.00', 'ledger USD 100.00')).toMatchObject({ reconciled: false, discrepancy: null }); expect(await led('Invoice total 100.00')).toMatchObject({ status: 'not_enough', reconciled: false }); });
  it('reads the number of a contract as a number, not as a quantity', async () => {
    web(() => ({ results: [] }));
    expect(read('36C77622P0157, ELSEVIER INC.')).toMatchObject({ lines: [], total: null }); expect(read('purchase order 27000233 for $1,187.76').total).toBe(11_877_600); expect(read('USD382529.50 due').total).toBe(3_825_295_000);
    expect(await po('Is purchase order 27000233 (AUTO PARTS LLC, $1,187.76) real?')).toMatchObject({ verified: false, amount: 1187.76, answer: expect.stringContaining('cannot be confirmed') });
    const a = await po('Blue Inc., order of 3 March 2026', { invoice: 'USD 500.00', limit: '900' }); expect(a).toMatchObject({ verified: false, status: 'not_verified' }); expect(a.answer).toMatch(/inside the limit.*no figures here/);
  });
  it('looks a US federal order up', async () => {
    const award = { 'Award ID': '36C77622P0157', 'Recipient Name': 'ELSEVIER INC.', 'Award Amount': 382529.5, 'Awarding Agency': 'Department of Veterans Affairs', 'Start Date': '2022-09-30', 'End Date': null, Description: 'JOURNALS' }; let asked = 0;
    web((u, b) => { asked++; expect(b.filters.award_ids).toEqual(['36C77622P0157']); return { results: [award] }; });
    expect(await po('36C776-22-P-0157', { invoice: 'USD 382,529.50', limit: 'USD 3,825,295' })).toMatchObject({ verified: true, vendor: 'ELSEVIER INC.', amount: 382529.5, discrepancy: 0, answer: expect.stringMatching(/Verified against the public record.*inside the limit/) });
    expect(await order({ po_number: '36C77622P0157', vendor: 'Springer', order: '', invoice: 'USD 400,000', received: '', limit: '390000' }, NOW)).toMatchObject({ verified: false, discrepancy: 17470.5, discrepancies: [expect.stringContaining('Springer'), expect.stringContaining('17470.50'), expect.stringContaining('over the limit')] });
    // A true order does not make a wrong bill right.
    expect(await po('36C77622P0157', { invoice: 'USD 382,529.50', received: '0 units received' })).toMatchObject({ verified: false, discrepancies: [expect.stringContaining('nothing arrived')] });
    expect(await po('36C77622P0157', { invoice: 'EUR 382,529.50', limit: '100' })).toMatchObject({ verified: false, discrepancy: null, discrepancies: [expect.stringContaining('EUR')] });
    expect(await po('36C77622P0157', { invoice: '2 x Book @ 100.00 = 300.00; total USD 382,529.50' })).toMatchObject({ verified: false });
    asked = 0; expect((await order({ po_number: 'LOCAL-123', vendor: '', order: 'see 36C77622P0157, total $382,529.50', invoice: '', received: '', limit: '' }, NOW)).verified).toBe(false); expect(asked).toBe(0); asked = 2;
    await po('PO-4521, 10 units @ 5.00', { invoice: '10 units @ 5.00' }); expect(asked).toBe(2);
    web(() => 500); expect((await po('36C77622P0157')).answer).toMatch(/did not answer/); web(() => ({ results: [award, award] })); expect((await po('36C77622P0157')).verified).toBe(false);
  });
  it('knows a budget from an amount, and reads "3 cases of GBP 342.50"', async () => {
    const order_ = 'PO-Q88, Blue Oaks. 3 cases at GBP 342.50. The budget is 1028. Line authority is 342.50 per case inclusive.';
    expect(await po(order_, { invoice: '3 cases of GBP 342.50' })).toMatchObject({ verified: true, amount: 1027.5, answer: expect.stringContaining('inside the limit of GBP 1028.00') });
    expect(await po(order_.replace('1028', '1000'), { invoice: '3 cases of GBP 342.50' })).toMatchObject({ verified: false });
    expect(await led('INV-4144 math check: 18 qty at $222.59, 0% tax, ledger posted $3974.62.', 'ledger posted $3974.62')).toMatchObject({ reconciled: false, discrepancy: 32, invoice_total: 4006.62 });
  });
  it('takes no code for a budget, and no service for a ledger', async () => {
    expect((await po('Total $100; budget code 5000')).verified).toBe(false); expect((await po('2 x Pen @ 60.00; total $120; budget set at $100', { invoice: '2 x Pen @ 60.00' })).answer).toMatch(/over the limit/); expect(read('Contract    123456, $90').total).toBe(900_000);
    expect(await led('Invoice total $100, ledger = $90', '$90')).toMatchObject({ invoice_total: 100, discrepancy: 10 });
    expect(await led('Invoice total $100; ERP services total $200', 'Total $100')).toMatchObject({ reconciled: false });
  });
  it('counts the part that a builder keeps back', async () => {
    const book = 'PO requires 10% retention on certified work, cumulative. Certified to date 12,000. An earlier certificate paid GBP 7,200 after retention.';
    expect(await led('Interim invoice requests GBP 3,600.', book)).toMatchObject({ reconciled: true, ledger_total: 3600, discrepancy: 0 });
    expect(await led('Interim invoice requests GBP 4,800.', book)).toMatchObject({ reconciled: false, ledger_total: 3600, discrepancy: 1200, answer: expect.stringContaining('1200.00 too much') });
    // The ledger is the witness, not the invoice; and the currency must fit.
    expect((await led('certified work to date 1000; 5% retention; previous payments 100; total 850', 'total 700')).reconciled).toBe(false);
    expect((await led('total USD 850', 'certified work to date EUR 1000; 5% retention; previous payments EUR 100')).reconciled).toBe(false);
    expect((await led('total 850', 'certified work to date 1000; 5% retention; previous payments 100; total 700')).reconciled).toBe(false);
    expect((await led('total 1000', 'certified work to date 1000; 100% retention; previous payments 0')).explanation).not.toMatch(/less 0% retention/);
    expect(await led('Total 1,200.00 with 5% retention', 'Total 1,200.00')).toMatchObject({ reconciled: true, ledger_total: 1200 });
  });
  it('reads Indian commas, open brackets, and a tax in one line', async () => {
    expect(read('INR 1,00,30,000').total).toBe(100_300_000_000); expect(read('$1,234,567').total).toBe(12_345_670_000); expect(read('USD (50.00)').total).toBe(-500_000);
    expect(read('-100 + 18% GST (18) = 118').subtotal).not.toBe(1_000_000); expect(read('-(20) x Widget @ 5').lines[0]?.qty).toBe(-20); expect(read('(20) x Widget @ 5').lines[0]?.qty).toBe(20);
    expect(read('(20 metric tons ingots @ EUR 2,450.00/MT = EUR 49,000.00)').lines).toEqual([expect.objectContaining({ qty: 20, total: 490_000_000 })]);
    expect(await led('INR 85,00,000 + 18% GST (INR 15,30,000) = INR 1,00,30,000', 'Certified Work Done = INR 85,00,000')).toMatchObject({ reconciled: false, invoice_total: 10_030_000, ledger_total: 8_500_000, discrepancy: 1_530_000, answer: expect.stringContaining('the amounts before tax agree') });
  });
  it('does not stay silent about a receipt inside the ledger text', async () => {
    const inv = 'INV-3020 (20 metric tons ingots @ EUR 2,450.00/MT = EUR 49,000.00)', book = (w: string) => `PO-8820 (20 MT @ EUR 2,450.00/MT = EUR 49,000.00, +/-2% weight tolerance) and GRN-510 (certified scale weight: ${w} MT)`;
    expect(await led(inv, book('19.72'))).toMatchObject({ reconciled: true, status: 'within_tolerance', answer: expect.stringMatching(/receipt shows 19\.72, 1\.40% less, worth EUR 686\.00/) });
    expect(await led(inv, book('19.20'), '2%')).toMatchObject({ reconciled: false, discrepancies: [expect.stringContaining('4.00% less')] }); expect((await led(inv, book('20'))).status).toBe('reconciled');
  });
  it('stays fast on odd text', () => { for (const x of [`1${' '.repeat(11_000)}!`, '9'.repeat(12_000), '10 x a at '.repeat(1200), '('.repeat(12_000), `vendor${' '.repeat(11_000)}end`, '1'.repeat(12_000), '1,111'.repeat(2_400)]) { const t = performance.now(); read(x); papersIn(x); expect(performance.now() - t).toBeLessThan(500); } });
  it('is not misled by what is left out', async () => {
    expect(await po('10 widgets received', { invoice: '10 widgets received' })).toMatchObject({ amount: null });
    expect(await led('Invoice total EUR 100', 'ledger USD 101', '2')).toMatchObject({ reconciled: false }); expect(await led('INV-1 EUR 5; INV-2 EUR 6', 'INV-1 USD 5; INV-2 USD 6')).toMatchObject({ reconciled: false, discrepancy: null });
    expect(await led('INV-1 500; INV-2 300', 'INV-1 500; INV-2 300; adjustment 50')).toMatchObject({ reconciled: false, discrepancy: 50 }); expect(await led('INV-1 500; INV-2 300; total 800', 'INV-1 500; INV-2 300')).toMatchObject({ reconciled: true });
    expect(await po('Widget | 1 | 10 | 10', { invoice: 'Gear | 1 | 10 | 10' })).toMatchObject({ verified: false });
    expect(await led('Invoice total $100', 'Widget | 2 | 50 | 90; total $100')).toMatchObject({ reconciled: false }); expect(await led('Widgets $100, Gears $50, total $150', 'Widgets $90, Gears $60, total $150')).toMatchObject({ reconciled: false });
  });
  it('keeps the parts apart', () => { expect(papersIn('PO total $10.00 but the invoice total is $12.00').invoice).toMatch(/12/); expect(entries('INV-1 5; INV-2 6')).toHaveLength(2); expect(entries('total 5')).toBeNull(); expect(entries('INV-1 $10; INV-2 $20; PO-7 total $30')).toHaveLength(2); expect(entries('INV-1 total 10; INV-2 total 20')).toHaveLength(2); expect(sums(read('0.1 x a @ 0.2 = 0.02')).gaps).toEqual([]); });
});

it('every parameter of the new files is passed on', () => {
  const index = readFileSync(new URL('../src/index.ts', import.meta.url), 'utf8');
  for (const [f, names] of Object.entries({ cert: ['host'], link: ['url'], ip: ['ip'], contract: ['contract', 'chain'], 'tx-risk': ['transaction', 'chain'], order: ['order', 'po_number', 'vendor', 'invoice', 'received', 'limit'], ledger: ['invoice', 'ledger', 'tolerance'] })) {
    const y = readFileSync(new URL(`../yaml/false-green-${f}.yaml`, import.meta.url), 'utf8');
    for (const n of names) { expect(y).toContain(`- name: ${n}\n`); expect(index).toContain(`get('${n}')`); }
  }
});
