import { readFileSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import { measure } from '../src/bots.ts';
import { cert, type Leaf, type Wire } from '../src/cert.ts';
import { credit, pay } from '../src/credit.ts';
import { down } from '../src/down.ts';
import { fx } from '../src/fx.ts';
import { geo } from '../src/geo.ts';
import { marked, task } from '../src/made.ts';
import { coinsOf } from '../src/pairs.ts';
import { spot } from '../src/packages.ts';
import { hoursIn } from '../src/index.ts';
import { twoLimits } from '../src/limits.ts';
import { byNickname } from '../src/papers.ts';
import { stale } from '../src/stale.ts';
import { returnTerms } from '../src/terms.ts';
import { patch, type Api } from '../src/patch.ts';
import { aitext } from '../src/records.ts';
import { sanctions, type Lists } from '../src/sanctions.ts';
import { scan } from '../src/scan.ts';
import { caption } from '../src/senses.ts';
import { numbersIn, targetIn } from '../src/uptime.ts';
import { settle } from '../src/books.ts';
import { wash } from '../src/wash.ts';
import { signup } from '../src/signup.ts';
import { stock } from '../src/stock.ts';
import { txrisk } from '../src/txrisk.ts';
import { voice } from '../src/voice.ts';

/* Things that one service left out again and again. Each answer now holds them, or says that they could not be read. */
const NOW = Date.parse('2027-01-01T06:00:00Z'), DAY = 86_400_000;
const lists = JSON.parse(readFileSync(new URL('../yaml/lists.json', import.meta.url), 'utf8')) as Lists;
const says = (o: object) => (async () => o) as never;
afterEach(() => { vi.unstubAllGlobals(); });
const web = (f: (u: string) => unknown) => vi.stubGlobal('fetch', async (u: string | URL) => { const r = f(String(u)); return r instanceof Response ? r : typeof r === 'number' ? new Response('', { status: r }) : new Response(typeof r === 'string' ? r : JSON.stringify(r)); });

it('a picture: lettering is always answered, and a wrong premise is corrected first', async () => {
  const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 5, 0, 0, 0, 4, 8, 2, 0, 0, 0, 0, 0, 0, 0]), file = async () => ({ bytes: png, type: 'image/png', cut: false });
  const ai = (premise: string) => ({ run: async () => ({ response: JSON.stringify({ alt: 'A cat looks forward', caption: 'A striped cat.', subjects: ['cat'], words: '', unsure: '', premise }) }) }) as never, ask = async (p: string) => String((await caption({ image: 'Which marine animal is this? https://example.com/a.png' }, ai(p), file)).answer);
  expect(await ask('The picture shows a domestic cat, not a marine animal')).toMatch(/^The picture shows a domestic cat, not a marine animal\. Alt text: A cat looks forward\. .*No readable words were found/);
  expect(await ask('A cat')).toMatch(/^Alt text:/); expect(await ask('')).toMatch(/^Alt text:/);
});
it('a sanctions hit: exact or near, birthplace, other names, and what the programme is for', () => {
  const s = (name: string, list: string) => String(sanctions({ name, list }, lists, Date.parse(lists.read)).answer);
  expect(s('Ramzan Akhmatovich Kadyrov', 'OFAC SDN')).toMatch(/^Yes, .*exact match with the main name.*GLOMAG \(serious human rights abuse or corruption\).*not the written reasons.*born 05 Oct 1976 in Tsenteroi.*other names/);
  expect(s('Konstantin Valeryevich Malofeyev', 'OFAC SDN')).toMatch(/approximate match, not an exact one/); expect(s('Ahmed Diriye', 'UN')).toMatch(/Al-Shabaab/);
  const one = { ...lists, entries: [{ l: 'UK' as const, i: '1', t: 'p' as const, n: ['Jon QUILLFEATHER'], g: 'Russia', b: '1970' }] };
  expect(String(sanctions({ name: 'Jon Quillfeather', list: 'UK' }, one, Date.parse(lists.read)).answer)).toContain('We have no place of birth and no nationality and no other names from it');
  for (const n of ['Ahmed Diriye', 'Ramzan Akhmatovich Kadyrov', 'Yevgeniy Prigozhin']) expect(s(n, '').length).toBeLessThan(2000);
}, 30_000);
it('a text: a clue for each side, and the weak one is called weak', async () => {
  const text = 'For twelve years I have welcomed you into each new morning. Yesterday I accidentally thanked the traffic lights instead of the traffic team. They sent me a red bulb as a leaving present.';
  const a = await aitext({ text }, says({ likelihood: 0.25, cues: [{ side: 'human', cue: 'odd anecdote', words: 'They sent me a red bulb' }] })); expect(a.ai_likelihood).toBe(0.25);
  expect(a.answer).toMatch(/Points to a human: odd anecdote.*no clear trace of AI in it; a weak sign for AI is one complete, formal sentence without a contraction \("For twelve years/);
  const b = await aitext({ text }, says({ likelihood: 0.7, cues: [{ side: 'ai', cue: 'smooth opening', words: 'welcomed you into each new morning' }] })); expect(b.answer).toMatch(/no clear trace of a human in it; a weak sign for a human is a line about the writer's own experience/);
  expect((await aitext({ text: "it's fine, don't worry" }, says({ likelihood: 0.2, cues: [{ side: 'human', cue: 'short', words: "it's fine" }] }))).answer).toContain('We found no clear trace of AI in it.');
});
it('a link: the age of the domain is given, or its absence is said', async () => {
  const long = Array.from({ length: 900 }, (_, i) => `bad${i}.example.org`).join('\n'), net = (rdap: unknown) => web((u) => (u.includes('dns-query') ? { Status: 0, Answer: [{ type: 1, data: '5.6.7.8' }] } : u.includes('cert.pl') ? long : u.includes('rdap.org') ? rdap : new Response('ok')));
  net(500); const a = String((await scan({ url: 'https://www.loc.gov/' }, new Map(), NOW)).answer); expect(a).toMatch(/^No threat found.*both answered, without a listing.*could not get the date when the domain was registered/);
  net({ events: [{ eventAction: 'registration', eventDate: '2010-01-01T00:00:00Z' }] }); const b = String((await scan({ url: 'https://www.loc.gov/' }, new Map(), NOW)).answer); expect(b).toMatch(/17 years old \(registered 2010-01-01\)/); expect(b).not.toContain('could not get');
  expect((await scan({ url: 'https://me.github.io/' }, new Map(), NOW)).answer).toContain('anybody can open a page under this shared name');
  // The filter says 0.0.0.0, and the open resolver that would confirm it is silent: that is no clean result.
  web((u) => (u.includes('security.') ? { Status: 0, Answer: [{ type: 1, data: '0.0.0.0' }] } : u.includes('dns-query') ? 500 : u.includes('cert.pl') ? long : u.includes('rdap') ? 500 : new Response('ok')));
  expect((await scan({ url: 'https://www.loc.gov/' }, new Map(), NOW)).answer).toMatch(/We could not read the filter of Cloudflare/);
});
it('a certificate that fails is judged check by check', async () => {
  const leaf = (o: Partial<Leaf>): Leaf => ({ from: NOW - 10 * DAY, to: NOW + 80 * DAY, names: ['shop.com'], issuer: 'Some CA', subject: 'shop.com', self: false, ...o }), wire = (l: Leaf): Wire => ({ trusted: async () => { throw new Error('no'); }, leaf: async () => l });
  expect((await cert({ host: 'shop.com' }, wire(leaf({ to: NOW - DAY })), new Map(), NOW)).answer).toMatch(/^No, .*the name fits; the dates are not valid now; the chain could not be judged by itself/);
  expect((await cert({ host: 'shop.com' }, wire(leaf({})), new Map(), NOW)).answer).toMatch(/the name fits; the dates are valid now; the chain is not trusted\./);
});
it('an account: the spread of the pauses, and quiet hours or why there are none', () => {
  const posts = (n: number, step: number) => Array.from({ length: n }, (_, i) => ({ at: NOW - i * step, text: `post number ${i}`, link: false, reply: true })), of = (n: number, step: number) => measure({ posts: posts(n, step), made: null, total: null, followers: null, follows: null }, NOW).map((s) => `${s.name}: ${s.value}`).join('; ');
  expect(of(100, 30 * 60_000)).toMatch(/quiet hours: not measured: the posts cover only 2\.1 days.*pauses between posts: median 30 minutes, the middle half from 30 minutes to 30 minutes/); expect(of(100, 3_600_000)).toMatch(/quiet hours: none/);
});
it('a payment: why the act hides the trail', async () => {
  const r = async (transaction: string) => String((await txrisk({ transaction, chain: '' }, lists, NOW)).answer);
  expect(await r('A client wants 9 transfers of $4,000 split across accounts after the coins left a mixer.')).toMatch(/the link between the sender and the receiver is lost.*no single report shows the whole sum/);
  expect(await r('A service asks me to sign a permit for 60 DAI')).toMatch(/the signature itself moves nothing/);
});
it('a sign-up: what was not given is said, and a completed check counts', async () => {
  const a = await signup({ subject: 'The applicant used the email domain mail.com and completed email verification, but failed 12 phone verification attempts.' }, async () => false, undefined, (async () => ({ status: 0, count: 1, plain: ['10 mx.mail.com'] })) as never);
  expect(a.good_signs).toContain('the mail or the phone was confirmed'); expect(a.answer).toMatch(/mail\.com is not on the public list of disposable domains.*The text gives no IP address, so no blocklist was asked/);
  expect((await signup({ subject: 'The same device created 20 accounts in 15 minutes' }, async () => false)).answer).toMatch(/no mail address or domain that we could read/);
});
it('a commit: both places are named with their counts', async () => {
  const sha = 'a'.repeat(40), api = (old: unknown): Api => async <T>(p: string) => (p.includes('/check-runs') ? { total_count: 2, check_runs: [{ name: 'a', status: 'completed', conclusion: 'success' }, { name: 'b', status: 'completed', conclusion: 'skipped' }] } : p.includes('/status') ? old : null) as T;
  expect((await patch({ patch: `o/r@${sha}` }, api({ sha, total_count: 0, statuses: [] }))).answer).toMatch(new RegExp(`^Yes: .*Commit ${sha} of o/r\\. Read in both places.*2 check runs and 0 commit statuses \\(1 passed, 0 failed, 0 cancelled, 0 waiting, 1 skipped`));
  expect((await patch({ patch: `o/r@${sha}` }, api(null))).answer).toContain('GitHub gave no answer for the commit statuses, so this rests on the check runs alone: 2 check runs (');
});
it('debt to income: gross and take-home are both given and never mixed up', () => {
  const a = credit({ question: 'My gross monthly income is $6,000 and my take-home pay is $4,500. My debts are $1,800 a month. What is my debt-to-income ratio?' }, NOW); expect(a).toMatchObject({ debt_to_income_percent: 30, take_home_percent: 40 }); expect(a.answer).toMatch(/^Debt to income is 30%.*take-home income of 4500 a month, the same debt is 40%/);
  const b = credit({ question: 'I take home $4,000 a month net and my monthly debts are $1,200. What is my DTI?' }, NOW); expect(b.debt_to_income_percent).toBeNull(); expect(b.answer).toMatch(/^Against the take-home income.*30%.*gross income, which the text does not give/);
  expect(credit({ question: 'My debts are $1,800 a month and my income is $6,000 a month. DTI?' }, NOW).answer).toContain('we took it as gross');
  expect(pay('$72,000 a year before tax', 'before[- ]tax')).toBe(6000); expect(pay('I make $72,000 gross a year', 'gross')).toBe(6000); expect(pay('I am paid $1,350 gross every week', 'gross')).toBeNull(); expect(pay('net worth of $90,000', 'net(?!\\s+worth)')).toBeNull();
});
const Q = (who: string) => `${who} must submit a knitting pattern specifying yarn weight, needle diameter, stitch count and row count. Her submission reads, 'Worsted yarn, 5 mm needles, cast on 84 stitches. Row count to be determined.' What completion status should I assign?`;
it('graded work: the share, the gap and the person, counted by code', async () => {
  expect(marked(Q('Elena'))).toEqual({ who: 'Elena', asked: 4, open: ['row count'] }); expect(marked(Q('Elena').replace('Row count to be determined', '120 rows'))).toBeNull(); expect(marked(Q('Elena').replace('Worsted yarn, ', ''))).toBeNull();
  const ask = (result: string) => { let n = 0; return (async () => (n++ ? { faults: [] } : { parts: [{ part: 'Assign a status', can: 'yes', result, missing: '' }], steps: [], brief: '' })) as never; };
  expect((await task({ task: Q('Elena') }, ask('Incomplete'))).answer).toMatch(/^Partially completed: 3 of the 4 required items are given \(75%\)\. Still missing: row count, which Elena must supply\.\n\nIncomplete/);
  expect((await task({ task: Q('Elena') }, ask('The needle size is wrong.'))).answer).not.toContain('75%');
});
it('smaller gaps: root servers, the Chainlink feed, the second source, the login, the clock', async () => {
  const file = async (n: string) => ({ 'index.json': JSON.stringify({ month: '2026-12', c4: ['0'], c6: ['0'], a4: ['0'], a6: ['0'] }), 'c4-0.txt': 'US\tNew Hampshire\tNewmarket\t43\t-70\n\n0 0', 'a4-0.txt': '3557\tInternet Systems Consortium, Inc.\n\n0 0' } as Record<string, string>)[n]!;
  expect((await geo({ ip: '192.5.5.241' }, file)).answer).toMatch(/F-root, a root server of the domain name system run by Internet Systems Consortium, which answers from many cities/);
  expect((await stock({ ticker: 'AAPL' }, async () => ({ value: 345, at: NOW / 1000 - 60 }), NOW)).answer).toMatch(/a trigger and not a promise.*reference price from the Chainlink feed for AAPL\/USD/);
  const r = await fx({ from_currency: 'CZK', to_currency: 'DKK', amount: '67500' }, { feed: async () => { throw new Error('x'); }, ecb: async () => ({ day: '2026-12-31', rates: { EUR: 1, USD: 1.2, CZK: 25, DKK: 7.5 } }) }, NOW); expect(r.answer).toMatch(/1 EUR = 25 CZK and 1 EUR = 7\.5 DKK.*no Chainlink feed for CZK or DKK, so there is no second source/);
  const d = await down({ question: 'Does https://app.example.net/ open for you?' }, new Map(), NOW, undefined, async () => ({ status: 'healthy', reachable: true, http_status: 200, response_ms: [100], answer: 'It looks healthy.' })); expect(d.answer).toContain('we did not try it with an account');
  const v = (q: string) => String(voice({ text: '', question: q }, NOW).spoken_text), say = "Prepare this English announcement as SSML: 'Parking covers the night and expires at 14:45. Breakfast is at 06:30.'"; expect(v(say)).toMatch(/two forty-five P M\. Breakfast is at six thirty A M/); expect(v(`${say} Use the 24-hour clock in the speech.`)).toContain('fourteen forty-five');
});
it('stays fast on long odd text', () => {
  for (const x of ['a'.repeat(20_000), 'Ann must do '.repeat(2000), '1 '.repeat(3000), 'net '.repeat(3000), ', and '.repeat(3000), "'".repeat(5000), 'Ann must submit a file with ' + 'a, '.repeat(2000)]) { const t = performance.now(); marked(x); pay(x, 'take[- ]home|net(?!\\s+worth)'); pay(x, 'gross'); expect(performance.now() - t, x.slice(0, 12)).toBeLessThan(200); }
});
it('counts only what belongs together', () => {
  expect(pay('My gross monthly income is $6000 plus an annual bonus', 'gross')).toBe(6000);
  expect(pay('My gross income is $72,000+ per year', 'gross')).toBe(6000); expect(pay('My gross pay is $25+ per hour', 'gross')).toBeNull(); expect(pay('My gross monthly income is $6000 + yearly bonus', 'gross')).toBe(6000);
  expect(marked("Elena must submit a report listing revenue, expenses and profit. Her submission reads 'Revenue $100, revenue $100, profit TBD.' How complete is it?")).toBeNull();
  expect(marked("Elena must submit a report listing order status and tracking number. Her submission reads 'Order status pending, tracking number ABC123.' Is it complete?")).toBeNull();
  let at = Date.UTC(2026, 11, 1); const posts = [at, ...[10, 10, 10, 10, 110, 110, 110, 110].map((g) => (at += g * 1000))];
  expect(JSON.stringify(measure({ posts: posts.map((t) => ({ at: t, text: 'post', link: false, reply: true })), made: null, total: null, followers: null, follows: null }, at))).toContain('median 60 seconds');
});
it('counts the token that the question names, finds the pool behind it, and shows what few trades hold', async () => {
  const P = `0x${'a'.repeat(40)}`, T = `0x${'b'.repeat(40)}`, U = `0x${'c'.repeat(40)}`, pad = (a: string) => `0x${'0'.repeat(24)}${a.slice(2)}`, TR = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef', asked: string[] = [];
  const who = (i: number) => `0x${String(i + 1).padStart(40, '7')}`, leg = (i: number) => ({ address: U, topics: [TR, pad(P), pad(who(i))], data: '0x64', transactionHash: `0x${i}`, blockNumber: `0x${(100 + i).toString(16)}` });
  const ask = (n: number) => async (_c: string, method: string, params: unknown[]) => {
    if (method === 'eth_getCode') return '0x60' + '00'.repeat(60); if (method === 'eth_blockNumber') return '0x20000';
    if (method === 'eth_call') { const c = params[0] as { to: string; data: string }; return c.data === '0x313ce567' ? `0x${'0'.repeat(63)}2` : c.to !== P ? null : c.data === '0x0dfe1681' ? pad(T) : c.data === '0xd21220a7' ? pad(U) : null; }
    const f = params[0] as { address: string; topics: (string | null)[] }; asked.push(f.address); if (f.topics.length === 1) return []; if (Array.isArray(f.topics[1])) return paths; return f.topics[1] ? Array.from({ length: n }, (_, i) => leg(i)) : f.topics[2] === pad(P) ? sells : [];
  };
  let paths: unknown[] = [], sells: unknown[] = [];
  const all_: Record<string, unknown> = {}, go = (n: number, subject: string) => wash({ subject }, ask(n) as never, async (_c, l) => l.map((a) => (a === P ? `0x${'60'.repeat(60)}` : '0x')), (async (_c: string, txs: string[]) => txs.map((tx) => ({ tx, logs: [all_[tx] ?? leg(Number(tx.slice(2)))] }))) as never);
  const r = await go(12, `Volume of token ${U} in pool ${P} on ethereum`); expect(r).toMatchObject({ status: 'checked', pool: P, token: U }); expect(new Set(asked)).toEqual(new Set([U]));
  const few = await go(3, `${P} on ethereum, token ${U}`); expect(few).toMatchObject({ status: 'not_enough_data', transactions: 3 }); expect(few.answer).toMatch(/The volume in them is 3 \S+.*the base of these shares\. By kind: 0% of the volume is what one address moved out of the pool and back into it, and 0% is a path over two wallets/);
  expect((await go(0, `${P} on ethereum, token ${U}`)).answer).toMatch(/both undefined, and not zero/);
  // The first wallet buys, sends to a new one, and that one sells: 2 of the 4 legs.
  const B = `0x${'e'.repeat(40)}`; sells = [all_['0x99'] = { ...leg(50), transactionHash: '0x99', topics: [TR, pad(B), pad(P)] }]; paths = [{ ...leg(20), transactionHash: '0x98', topics: [TR, pad(who(0)), pad(B)] }];
  expect((await go(3, `${P} on ethereum, token ${U}`)).answer).toMatch(/and 50% is a path over two wallets/);
  paths = [{ ...leg(90), transactionHash: '0x98', topics: [TR, pad(who(0)), pad(B)] }]; // sent on after the sale: no path
  expect((await go(3, `${P} on ethereum, token ${U}`)).answer).toMatch(/and 0% is a path over two wallets/);
});
it('keeps Ethereum Classic away from Ethereum', () => {
  const of = (t: string) => coinsOf(t).map((x) => x.value);
  expect(of('10 Ethereum Classic in XMR')).toEqual(['ETC', 'XMR']); expect(of('Bitcoin Cash or Bitcoin?')).toEqual(['BCH', 'BTC']); expect(of('PEPE vs BONK')).toEqual(['PEPE', 'BONK']); expect(of('the sand near the cake, in USDT on Optimism')).toEqual([]); expect(of('Is ETH cheaper on Uniswap than on Coinbase?')).toEqual(['ETH']);
});
it('keeps the "al-" of a name, so that Saif al-Adel is not taken for somebody called Adel', () => {
  const lists = JSON.parse(readFileSync(new URL('../yaml/lists.json', import.meta.url), 'utf8')) as Lists;
  const a = sanctions({ name: 'An application came under the name Saif al-Adel. Does the UN Security Council list recognize this alias?', list: '' }, lists, Date.parse('2027-01-01')); expect(a.answer).toMatch(/QDi\.001/); expect(a.answer).not.toMatch(/"Adel"/);
  // The word after the full stop is no part of the name: a listed company must not look like an unknown one.
  const ask = (q: string) => sanctions({ name: q, list: '' }, lists, Date.parse('2027-01-01')).answer;
  expect(ask('A new customer gave the name Everest Investment L.L.C. Is that name on the US OFAC SDN list?')).toMatch(/^Yes/);
  expect(ask('We received an offer from Gazprom Neft International Sa. What does the US OFAC SDN list say?')).toMatch(/^Yes/);
  expect(ask('We received an offer from Aktsionernoe obschestvo Elektroprivod. What does the EU consolidated list say?')).toMatch(/^Yes/);
  expect(ask('Screen BORISAT WI. A. FRUT CHAMKAT against the US OFAC SDN list.')).toMatch(/^Yes/); expect(ask('Is Toloo on the US OFAC SDN list?')).toMatch(/TOLOU/); expect(ask('Is Jane Park on the US OFAC SDN list?')).not.toMatch(/^Yes/);
  expect(ask('Check CIMEX, sales office in Havana, against the US OFAC SDN list.')).not.toMatch(/"CIMEX, sa"/);
  expect(ask('Check Everest Investment L.L.C. I am onboarding them. Is it on the US OFAC SDN list?')).toMatch(/^Yes/); expect(ask('Is Mayegas, s.a. de c.v. on the US OFAC SDN list?')).toMatch(/^Yes/);
  const own = { ...lists, entries: ['Tony Brown', 'Umar Hassan', 'Vali Khan', 'M. I Khan'].map((n, i) => ({ ...lists.entries[0]!, l: 'SDN' as const, t: 'p' as const, i: String(i), n: [n], w: [] })) }, at = (n: string) => (sanctions({ name: `Is ${n} on the US OFAC SDN list?`, list: '' }, own, Date.parse('2027-01-01')).matches as { id: string }[]).map((m) => m.id);
  expect(at('Tina Brown')).toEqual([]); expect(at('Omer Hassan')).toEqual(['1']); expect(at('Wali Khan')).toContain('2'); expect(at('M. I Khan')).toContain('3');
  for (const q of ['We received an offer from Blue Lantern Bakery Ltd. Is that name on the US OFAC SDN list?', 'Our supplier is Nordic Pine Furniture Co. What does the EU consolidated list say?']) expect(ask(q)).toMatch(/^No: "(?:Blue Lantern Bakery Ltd|Nordic Pine Furniture Co)\.?"/);
}, 30_000);
it('reads a target and a debt in other words', () => {
  for (const [q, want] of [['101 minutes of outage in 28 days: does that satisfy a 99.5% availability agreement?', '99.5'], ['The contract says 99.9%. We had 20 minutes of downtime in 30 days. Was it met?', '99.9'], ['Our uptime was 99.7% this month. Is that good?', ''], ['Is three nines enough?', '99.9']] as const) expect(targetIn(q)).toBe(want);
  for (const [q, met] of [['111 minutes of outage in 14 days: does that satisfy a 99.5% availability agreement?', false], ['In a 90-day period the service had 12 minutes of downtime. The contract says 99.99%. Was the target met?', true], ['In a 31-day period the service had 45 minutes of downtime. The agreement requires 99.95%. Was it met?', false]] as const) expect(numbersIn(q, q)).toMatchObject({ compliant: met });
  expect(credit({ question: 'I earn $8,950 a month before tax and pay $2,410 a month on debts. What DTI is that?' }).answer).toMatch(/^Debt to income is 26\.9%/);
  expect(credit({ question: 'I earn $6,000 a month before tax and pay $1,200 each month towards my debts. What is my ratio of debt to income?' }).answer).toMatch(/20%/);
});
it('holds an invoice against its order when nothing is said about the delivery', () => {
  const q = (n: string) => `Our purchase order was for 9 chairs at $120.00 each plus 10% tax. The invoice asks for $${n}. Does the invoice match the order?`;
  expect(settle(q('1,188.00'))).toMatchObject({ verified: true }); expect(settle(q('1,188.00'))!.answer).toMatch(/^Yes, the invoice matches the order: USD 1,188\.00/);
  expect(settle(q('1,198.00'))).toMatchObject({ verified: false, discrepancy: 10 }); expect(settle(q('1,198.00'))!.answer).toMatch(/^No, the invoice does not match the order\. Pay USD 1,188\.00/);
  expect(settle('I ordered 10 chairs at $20 each. The invoice is $250. Was I overcharged?')!.answer).toMatch(/^The invoice does not match the order\. Pay USD 200\.00/);
  for (const t of ['We ordered 100 chairs at $50 each, then cancelled 50. The invoice is $5,000. Is it correct?', 'We ordered 10 boxes at $20 each plus VAT of 20%. The invoice is $200. Is it correct?', 'I ordered 10 chairs at $20 each. The invoice is $200 for tables. Does it match the order?']) expect(settle(t)).toBeNull();
  expect(settle('I ordered 10 chairs at $20 each. The invoice is $200 for chairs. Does it match the order?')).toMatchObject({ verified: true });
  for (const t of [q('1,188.00').replace('The invoice', 'Two are missing. The invoice'), q('1,188.00').replace('The invoice', 'Freight is $30. The invoice'), q('1,188.00').replace('Does the invoice match the order?', 'What is the tax rate?')]) expect(settle(t)).toBeNull();
});
it('finds the package in more kinds of sentence', () => {
  for (const q of ['Our lock file pins the Python package requests to version 2.31.0. Was that version published on PyPI?', 'Our inventory says requests is fixed to 2.31.0 (PyPI). Is there such a release?', 'We run requests at version 2.31.0, installed from PyPI. Does that release exist?']) expect(spot(q), q).toBe('pypi:requests@2.31.0');
  for (const q of ['We moved from 2.30.0 to 2.31.0. Is that fine?', 'Upgrade the service to 3.1 on Friday.', 'We upgraded it to 2.31.0 (PyPI).', 'It moved to 2.31.0 from PyPI.']) expect(spot(q), q).toBeNull();
});
it('answers on the thing that was asked, and not on its neighbour', async () => {
  expect(hoursIn('Which hours in the next twelve look most vulnerable?')).toBe(hoursIn('the next 12 hours')); expect(hoursIn('the hours in the next two days')).toBe(hoursIn('the next two days'));
  expect((await stock({ ticker: "Alphabet's nonvoting Class C shares, ticker GOOG" })).answer).toMatch(/^No price: GOOG is the class C share/);
  expect(byNickname('Could you retrieve the original preprint “Generative Adversarial Nets” and its arXiv number?')).toBe('10.48550/arXiv.1406.2661');
  expect(stale('Our widget receives fresh prices every ten minutes. At 15:00 UTC its newest observation is timestamped 13:20 UTC and reports $640. What should it display?')).toMatchObject({ status: 'old_value', age_minutes: 100 });
  expect(returnTerms('Boots are accepted within 14 days after delivery. If the deadline falls on a public holiday, it moves to the next working day. They arrived 18 December 2026. Can I return them on 4 January 2027?', Date.parse('2027-01-01'))).toBeNull();
  const q = (x: string) => `A bike service requires liveness of at least 0.90 and facial similarity of at least 0.87. The applicant scored 0.96 and 0.93 respectively. The provider ${x}. Should registration proceed?`;
  expect(twoLimits(q('detected a presentation attack using a photograph'))).toMatchObject({ status: 'attack_reported', verdict: 'fail' }); for (const x of ['has not detected a presentation attack', 'detected a mask worn for medical reasons']) expect(twoLimits(q(x))?.status, x).not.toBe('attack_reported'); expect(twoLimits(q('is known to us').replace('Should', 'What if the provider detected a replay attack? Should'))?.status).not.toBe('attack_reported');
  expect(byNickname('Who wrote the BERT preprint on biomedical text mining?')).toBeNull(); expect(hoursIn('Which hours in the next twenty-four hours will be dry?')).toBe('24'); expect(hoursIn('Which hours in the next twenty-four are dry?')).toBe('24');
});
