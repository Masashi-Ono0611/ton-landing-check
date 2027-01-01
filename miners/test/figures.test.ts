import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { cardNet, inSatoshis, leftWallet, otherCase, wholeTimes } from '../src/figures.js';
import { first, verdictOn } from '../src/said.js';

const dice = (seed: number) => { let x = seed; const next = () => { x = (x * 1103515245 + 12345) % 2147483648; return x / 2147483648; }; return (a: number, b: number) => a + Math.floor(next() * (b - a + 1)); };
const silent = (f: (q: string) => unknown, l: string[]) => { for (const q of l) expect(f(q), q).toBeNull(); };
/** Wei as a decimal text, by another way than the code under test. */
const eth = (wei: bigint) => { const s = wei.toString().padStart(19, '0'); return `${s.slice(0, -18)}.${s.slice(-18)}`.replace(/0+$/, '').replace(/\.$/, ''); };

describe('a payment and its network fee', () => {
  const Q = 'My Ethereum wallet successfully purchased a prepaid service voucher. The receipt confirms a payment of 0.045 ETH to the voucher contract, with 64,000 gas consumed at an effective price of 25 gwei. How much ETH left my wallet altogether?';
  it('adds the two', () => { expect(first('/tx', Q)).toMatchObject({ value_eth: 0.045, fee_eth: 0.0016, total_eth: 0.0466 }); expect(String(first('/tx', Q)!.answer)).toMatch(/^0\.0466 ETH left the wallet altogether/); expect(leftWallet('I sent 1.5 ETH to the exchange. Gas used was 21,000 at 12.5 gwei. What total left my wallet?')).toMatchObject({ total_eth: 1.5002625 }); });
  it('agrees with whole wei', () => { const r = dice(9); for (let i = 0; i < 200; i++) { const v = r(1, 9999), g = r(21_000, 900_000), p = r(1, 99_999), all = BigInt(v) * 10n ** 14n + BigInt(g) * BigInt(p) * 10n ** 6n; expect(String(leftWallet(`A payment of ${v / 10_000} ETH went to the shop, with ${g.toLocaleString('en-US')} gas used at ${p / 1000} gwei. How much left my wallet in total?`)!.answer).split(' ')[0]).toBe(eth(all)); } });
  it('is silent when more than that can have moved', () => silent(leftWallet, [Q.replace('64,000 gas consumed', 'a gas limit of 64,000 gas'), Q.replace('a payment of 0.045 ETH', 'a fee of 0.045 ETH'), Q.replace('The receipt', 'A part was refunded. The receipt'), Q.replace('successfully', 'twice'), Q.replace('a payment of', 'two payments of'), Q.replace('25 gwei', '25 gwei plus a tip of 2 gwei'), Q.replace('successfully purchased', 'failed to purchase'), Q.replace('a payment of 0.045 ETH to', 'a total of 0.045 ETH to')]));
});

describe('whole actions for a budget', () => {
  const at = (wei: bigint, gas: number) => ({ answer: `In block 18750000 on ethereum the base fee was ${Number(wei) / 1e9} gwei (${wei} wei). At that price ${gas.toLocaleString('en-US')} gas cost ${eth(wei * BigInt(gas))} ETH, without a tip.` });
  const Q = 'A decentralised messaging service on Ethereum mainnet needs 36,000 gas to register an encryption key. At block 18,750,000, how many registrations could a budget of 0.01 ETH cover if we consider only the base fee?', A = at(53793445039n, 36_000);
  it('rounds down', () => { const a = verdictOn('/gas', Q, A)!; expect(a.affordable_count).toBe(5); expect(a.answer).toMatch(/^5 whole registrations: .*rounded down/); expect(wholeTimes('How many mints could 0.01 ETH cover at 50,000 gas each, base fee only?', at(20_000_000_000n, 50_000))!.text).toMatch(/^10 whole mints: .*exactly 10.*nothing is left over/); expect(wholeTimes('How many times could 0.0005 ETH pay for 50,000 gas?', at(20_000_000_000n, 50_000))!.more).toMatchObject({ affordable_count: 0, within_budget: false }); });
  it('agrees with whole wei', () => { const r = dice(21); for (let i = 0; i < 200; i++) { const wei = BigInt(r(1_000_000, 2_000_000_000)) * 50n, gas = r(21_000, 400_000), b = r(1, 5000), one = wei * BigInt(gas), n = Number(BigInt(b) * 10n ** 14n / one); expect(wholeTimes(`How many votes could ${b / 10_000} ETH cover at ${gas.toLocaleString('en-US')} gas each?`, at(wei, gas))!.more.affordable_count).toBe(n); } });
  it('is silent when the gas or the money is not that of one', () => { for (const q of [Q.replace('needs 36,000 gas', 'needs 36,000 gas in total'), Q.replace('a budget of 0.01 ETH', 'a budget of 0.01 ETH after a reserve of 0.002 ETH'), Q.replace('36,000', '40,000'), Q.replace('only the base fee', 'the base fee and a priority fee'), Q.replace('how many registrations', 'how much gas'), 'How many blocks could 0.01 ETH cover at 36,000 gas?']) expect(wholeTimes(q, A), q).toBeNull(); });
});

describe('a card that paid and got something back', () => {
  const Q = 'A locksmith quoted $95 for a callout and $48 for a replacement lock, plus $11.44 tax. My card shows a completed debit of $164.44 and a completed credit of $6. What correction is still due?';
  it('compares the net payment with the bill', () => { expect(first('/invoice', Q)).toMatchObject({ amount_due: 154.44, amount_paid: 158.44, difference: 4 }); expect(String(first('/invoice', Q)!.answer)).toMatch(/^\$4\.00 is still due back to you/); expect(String(cardNet(Q.replace('$6', '$10'))!.answer)).toMatch(/^No correction is due/); expect(String(cardNet(Q.replace('$6', '$30'))!.answer)).toMatch(/^The net payment is \$20\.00 below the bill\. .*unless/); });
  it('agrees with plain arithmetic', () => { const r = dice(31), m = (x: number) => `$${(x / 100).toFixed(2)}`; for (let i = 0; i < 200; i++) { const a = r(100, 90_000), b = r(100, 9000), d = r(10_000, 120_000), c = r(1, 9000); expect(cardNet(`The shop billed me ${m(a)} for a desk and ${m(b)} for a lamp. My statement shows a settled payment of ${m(d)} and a settled refund of ${m(c)}. What is still due?`)!.difference).toBeCloseTo((d - c - a - b) / 100, 6); } });
  it('is silent when a movement is open or not read', () => silent(cardNet, [Q.replace('completed credit', 'pending credit'), Q.replace('a completed credit of $6', 'a promised credit of $6'), Q.replace('plus $11.44', 'including $11.44'), Q.replace('What', 'The shop waived $3. What'), Q.replace('What', 'I paid $5 in cash. What'), Q.replace('$6', '€6'), Q.replace('My card', 'My friend’s card')]));
});

it('gives the income in satoshis when they are asked for', () => {
  const a = { answer: '15 TH/s earns about 0.0000106135 BTC per day before costs.', your_income_btc_per_day: 0.0000106135 }, q = 'A bonus equals the gross reward of 15 TH/s. How many satoshis was that?';
  expect(verdictOn('/hashprice', q, a)!.answer).toMatch(/^1,061\.35 satoshis per day is the expected gross income of 15 TH\/s/); for (const x of [q.replace('satoshis', 'BTC'), q.replace('gross reward', 'gross reward after a 2% fee'), q.replace('that', 'that in 7 days')]) expect(inSatoshis(x, a), x).toBeNull();
});

describe('a checksum of the same letters in another case', () => {
  const sha = (t: string) => createHash('sha256').update(t).digest('hex'), ask = (t: string, hex: string) => String(first('/signed', `Is the SHA-256 of "${t}" equal to ${hex}?`)!.answer);
  it('names the text that fits', () => { expect(ask('WORLD', sha('world'))).toMatch(/^No, it does not match.*belongs to "world" in small letters.*does not show a bad intent/); expect(ask('hello there', sha('Hello There'))).toContain('"Hello There" with a capital at the start of each word'); });
  it('says nothing of the kind otherwise', () => { expect(ask('WORLD', sha('word'))).not.toMatch(/belongs to/); expect(ask('WORLD', sha('WORLD'))).toMatch(/^Yes/); expect(otherCase('123', () => true)).toBeNull(); });
});

describe('what a review found: a wrong sum is worse than none', () => {
  it('counts only money that goes out of the wallet of the asker', () => {
    const q = (x: string) => `${x} How much left my wallet in total?`; expect(leftWallet(q('I sent 1 ETH to Bob with 21,000 gas used at 20 gwei.'))).toMatchObject({ total_eth: 1.00042 });
    silent(leftWallet, ['Bob sent 1 ETH to my wallet using 21000 gas at 20 gwei. How much left my wallet?', q('A payment of 1 ETH from Bob to the shop used 21,000 gas at 20 gwei.'), q('My friend sent 1 ETH to the shop with 21,000 gas at 20 gwei.'), q('The shop sent 1 ETH to the bank with 21,000 gas at 20 gwei.'), q('I sent 1 ETH to the shop with at most 21,000 gas at 20 gwei.'), q('I sent 1 ETH to the shop with 21,000 gas at 20 gwei, and a relayer pays the gas.'), q('A payment of 1 ETH arrived, with 21,000 gas used at 20 gwei.'), q('I sent 1 ETH to Bob with 21,000 gas at 20 gwei and it was rejected.')]);
  });
  it('does not take the gas of many for the gas of one', () => {
    const a = { answer: 'In block 20000000 on ethereum the base fee was 10 gwei (10000000000 wei). At that price 500000 gas cost 0.005 ETH, without a tip.' }, q = (x: string, end = 'cover') => `At block 20000000, ${x} 500000 gas. How many registrations could 0.01 ETH ${end}?`;
    expect(wholeTimes(q('a registration uses'), a)!.more.affordable_count).toBe(2);
    silent((x) => wholeTimes(x, a), ['At Ethereum block 20000000, 10 registrations use 500000 gas. How many registrations could 0.01 ETH cover at that rate?', q('ten registrations use'), q('a dozen registrations use'), q('our registrations use'), q('a registration uses at least'), q('a registration does not use'), q('a registration uses', 'a day cover')]);
  });
  it('adds only the parts of one bill, and takes off only its own refunds', () => {
    const q = (bill: string, card = 'My card shows a posted debit of $120 and a posted credit of $5.') => `${bill} ${card} Is anything still due?`; expect(cardNet(q('The shop billed $100 for a desk.'))).toMatchObject({ difference: 15 });
    silent(cardNet, [q('The quote was $100 for standard or $150 for express. I chose standard.', 'My card shows a posted debit of $150 and a posted credit of $50.'), q('The bill was $100.', 'My card shows a posted debit of $100 and a posted credit of $20 from an unrelated shop.'), q('The invoice lists $100 for labor and a rebate of $20.', 'My card shows a posted debit of $100 and a posted credit of $20.'), q('The shop billed $100 a month.'), q('The shop billed at most $100.'), q('The shop billed $100 for a desk. The bank refused the refund.'), q('The shop billed my neighbour $100 for a desk.')]);
  });
});

it('stays fast on long text', () => { const t = performance.now(); for (const s of ['0.5 ETH 21,000 gas 5 gwei '.repeat(90), '$5 and '.repeat(350), '9'.repeat(2400), 'how many a '.repeat(220)]) { leftWallet(`total left my wallet ${s}?`); cardNet(`due ${s}?`); wholeTimes(`${s} how many mints could`, { answer: '5 gas cost 5 ETH gwei (5 wei)' }); } expect(performance.now() - t).toBeLessThan(1500); });
it('reads "that precise key" as the same nonce', () => {
  const q = "Our bridge journal shows a finalized Circle CCTP v1 MessageSent from Avalanche to Ethereum with source domain 1, destination domain 0 and nonce 763219. Ethereum's MessageTransmitter returned 1 for that precise source-domain and nonce key. How should we classify this transfer?";
  expect(first('/crossing', q)?.answer).toMatch(/^Received: by these records the message with nonce 763219 from source domain 1 was consumed on Ethereum/); for (const x of [q.replace('that precise', 'another'), 'CCTP MessageSent has source domain 0 and nonce 592814. Optimism usedNonces returns 1 for (0, 592815). Is that the same key?', 'CCTP MessageSent has source domain 0 and nonce 592814. Does Optimism usedNonces return 1 for that exact pair?', 'CCTP MessageSent has source domain 0 and nonce 592814. Optimism MessageTransmitter local version is 1. How do I check that same nonce?']) expect(first('/crossing', x), x).toBeNull();
});
