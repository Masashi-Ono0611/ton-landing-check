import { describe, expect, it } from 'vitest';
import { collected, consumed, rented } from '../src/records.js';
import { first, verdictOn } from '../src/said.js';

describe('/tx', () => {
  const Q = 'My Ethereum wallet successfully paid a protocol fee of 0.015 ETH to submit a storage request. The receipt shows no token transfers and records 135,000 gas used at 20 gwei. What was my total ETH expenditure?';
  it('adds the payment to the fee', () => {
    const a = first('/tx', Q)!; expect(a).toMatchObject({ fee_eth: 0.0027, total_eth: 0.0177 }); expect(a.answer).toMatch(/^0\.0177 ETH in total: 0\.015 ETH for the protocol fee and 0\.0027 ETH for the network\./);
    expect(first('/tx', 'I sent a payment of 1.2 ETH and the receipt shows 50,000 gas at 10 gwei. What is the total cost?')).toMatchObject({ total_eth: 1.2005 });
  });
  it('does not add a sum whose role is not clear', () => { const a = first('/tx', 'My wallet held 0.5 ETH. The transaction used 50,000 gas at 10 gwei. What was the fee?')!; expect(a.total_eth).toBeUndefined(); expect(a.answer).toMatch(/0\.5 ETH in your question are not in this fee/); });
});

describe('/gas', () => {
  const at = (wei: string, gwei: number) => ({ base_fee_gwei: gwei, answer: `In block 1 on ethereum the base fee was ${gwei} gwei (${wei} wei).` });
  it('gives the distance to the limit in wei', () => {
    expect(verdictOn('/gas', 'My relayer rejects quotes above 4 gwei. Would the base fee have triggered it, and by how many wei did it differ?', at('20101622', 0.020101622))!.answer).toMatch(/^No, it is not above 4 gwei\. It is 3,979,898,378 wei per gas \(3\.979898378 gwei\) below that\./);
    expect(verdictOn('/gas', 'Was it above 12.5 gwei?', at('13000000000', 13))!.answer).toMatch(/^Yes, it is above 12\.5 gwei\. It is 500,000,000 wei per gas \(0\.5 gwei\) above that/); expect(verdictOn('/gas', 'Was it above 13 gwei?', at('13000000000', 13))!.answer).toMatch(/^No, .* exactly that, to the wei/);
  });
  it('gives no distance with two limits', () => { expect(verdictOn('/gas', 'Was it above 4 gwei and below 9 gwei?', at('20101622', 0.020101622))).toBeNull(); });
});

describe('/hashprice', () => {
  const Q = 'A Bitcoin miner rented 450 TH/s for ten hours at block 805000, paying 18000 satoshis for the rental. What surplus or shortfall resulted before electricity?', say = { answer: '450 TH/s earns about 0.00103614 BTC per day before costs.' };
  it('takes the rent off the income', () => {
    expect(verdictOn('/hashprice', Q, say)).toMatchObject({ surplus_sats: 25_173 }); expect(rented('I leased 450 TH/s for 2 days and paid 0.003 BTC. Did I make a profit?', '450 TH/s', 0.00103614)).toMatchObject({ more: { expected_sats: 207_228, surplus_sats: -92_772 } });
  });
  it('leaves a price per hour, dollars and a pool fee alone', () => { for (const q of [Q.replace('18000 satoshis for the rental', '40 satoshis per TH'), Q.replace('18000 satoshis', '$9'), `${Q} The pool takes 2%.`]) expect(rented(q, '450 TH/s', 0.001), q).toBeNull(); });
});

describe('/crossing', () => {
  const Q = "Our Circle CCTP v1 records contain a finalized Ethereum MessageSent event with source domain 0, destination domain 2 and nonce 592814. Optimism's MessageTransmitter returns 1 for the key derived from domain 0 and nonce 592814. What settlement status do these records establish?";
  it('reads the nonce at the destination', () => { expect(first('/crossing', Q)).toMatchObject({ arrived: true, settled: true }); expect(consumed(Q.replace('returns 1', 'returns 0'))).toMatchObject({ arrived: false }); });
  it('is silent for another nonce, another domain, the wrong chain or another version', () => { for (const q of [Q.replace('and nonce 592814. What', 'and nonce 592815. What'), Q.replace('from domain 0', 'from domain 3'), Q.replace("Optimism's", "Base's"), Q.replace('v1', 'v2'), Q.replace("Optimism's MessageTransmitter", 'The MessageTransmitter')]) expect(consumed(q), q).toBeNull(); });
});

describe('/invoice', () => {
  const Q = 'My piano tuner quoted $120 for tuning and $35 for travel, with $9.30 tax. My card shows a settled payment of $164.30 and a pending authorization for $35. How much has actually been collected so far?';
  it('counts the settled payment and not the pending one', () => { const a = first('/invoice', Q)!; expect(a).toMatchObject({ amount_collected: 164.3, amount_pending: 35, amount_due: 164.3 }); expect(a.answer).toMatch(/^\$164\.30 has been collected so far/); expect(collected(Q.replace('$120', '$150'))).toMatchObject({ amount_collected: 164.3 }); expect(collected(Q.replace('$120', '$150'))!.answer).not.toMatch(/in full/); });
  it('is silent with a refund or two currencies', () => { for (const q of [`${Q} A refund is on its way.`, Q.replace('for $35. How', 'for €35. How')]) expect(collected(q), q).toBeNull(); });
});

it('stays fast on long text', () => { const t = performance.now(); for (const s of ['nonce 1 domain 0 '.repeat(200), '$1,000 settled payment of '.repeat(150), '10 hours 5 sats '.repeat(200)]) { consumed(`CCTP MessageSent usedNonces ${s}`); collected(`how much paid ${s}`); rented(`rent ${s}`, '1 TH/s', 1); } expect(performance.now() - t).toBeLessThan(1000); });

describe('the review of these sums', () => {
  it('/crossing wants the lookup on the chain of the destination, also by name', () => {
    const Q = 'CCTP MessageSent source domain 0 nonce 42, destination Arbitrum. Optimism MessageTransmitter usedNonces returns 1 for domain 0 nonce 42. Did it arrive?';
    expect(consumed(Q)).toBeNull(); expect(consumed(Q.replace('destination Arbitrum', 'destination Optimism'))).toMatchObject({ arrived: true }); expect(consumed(Q.replace('destination Arbitrum', 'sent to Solana'))).toBeNull();
    expect(consumed(Q.replace(', destination Arbitrum', '').replace('returns 1', 'returns 0'))).toBeNull(); expect(consumed(Q.replace('destination Arbitrum', 'destination Optimism').replace('returns 1', 'does not return 1'))).toBeNull(); expect(consumed(Q.replace('destination Arbitrum', 'destination Optimism').replace('returns 1 ', 'returns 12 '))).toBeNull();
  });
  it('/hashprice takes a price per hour for the whole time', () => {
    const Q = 'I rented 450 TH/s for ten hours at a cost of 1800 sats/hour. Was it profitable?', gap = (q: string) => rented(q, '450 TH/s', 0.00024)?.more.surplus_sats;
    expect(gap(Q)).toBe(-8000); expect(gap(Q.replace('sats/hour', 'sats per hour'))).toBe(-8000); expect(gap(Q.replace('1800 sats/hour', '18,000 sats'))).toBe(-8000); expect(gap(Q.replace('ten hours', '2 days').replace('1800 sats/hour', '20,000 sats a day'))).toBe(8000); expect(gap(Q.replace('a cost of 1800 sats/hour', 'an hourly price of 1800 sats'))).toBe(-8000);
    for (const q of [Q.replace('sats/hour', 'sats/TH'), Q.replace('rented', 'rented out'), Q.replace('ten hours', 'ten hours a day'), Q.replace('at a cost', 'not at a cost'), `${Q} There was a fee of 500 sats too.`, Q.replace('sats/hour', 'mBTC'), Q.replace('1800 sats/hour', '40 sats per TH per day')]) expect(rented(q, '450 TH/s', 0.00024), q).toBeNull();
  });
  it('/invoice counts each settled charge or says nothing', () => {
    const ask = (q: string) => collected(`${q} How much was collected?`);
    expect(ask('My card shows a settled payment of $100, a pending hold of $20 and a $50 charge that also settled.')).toBeNull(); expect(ask('My card shows a settled payment of $100, a settled charge of $50 and a pending hold of $20.')).toMatchObject({ amount_collected: 150, amount_pending: 20 });
    for (const q of ['My card shows settled payments of $100 and $50 and a pending hold of $20.', 'My card shows a settled payment of $100 and a pending hold of $20. I also paid $50 in cash.', 'My card shows a settled payment of $100 and a pending hold of $20 and $30.', 'The settled payment of $100 was not mine, and there is a pending hold of $20.', 'My card shows a settled payment of $100 and a pending hold of $20, which settled later.']) expect(ask(q), q).toBeNull();
  });
  it('/tx counts the network fee once', () => {
    const ask = (q: string) => first('/tx', q)!;
    for (const q of ['I used 21,000 gas at 10 gwei and paid a fee of 0.00021 ETH. What was the total cost?', 'I used 21,000 gas at 10 gwei and paid 0.00021 ETH for gas. What was the total cost?', 'I used 21,000 gas at 10 gwei and paid a total fee of 0.00021 ETH. What was the total cost?', 'I used 21,000 gas at 10 gwei and paid 0.00021 ETH in fees. What was the total cost?']) { expect(ask(q).total_eth, q).toBeUndefined(); expect(ask(q).answer, q).toMatch(/^The fee is 0\.00021 ETH.*counted once/); }
    expect(ask('I used 21,000 gas at 10 gwei and paid a fee of 0.5 ETH. What was the total cost?').total_eth).toBeUndefined(); expect(ask('I paid 1.00021 ETH including the fee, with 21,000 gas at 10 gwei. What was the total cost?').total_eth).toBeUndefined(); expect(ask('I sent 1 ETH with 21,000 gas at 10 gwei. What was the total cost?').total_eth).toBe(1.00021);
  });
  it('/gas gives no distance for a limit in another unit', () => { expect(verdictOn('/gas', 'Was it above 4 dollars?', { base_fee_gwei: 2, answer: 'the base fee was 2 gwei (2000000000 wei).' })).toBeNull(); });
});
it('stays silent, or right, in the last round of the review', () => {
  expect(collected('My bank shows a posted payment of $100 and the merchant shows a settled payment of $100 for the same order. There is also a pending hold of $20. How much was collected?')).toBeNull();
  const b = collected('My budget was $80 for food and $20 for drinks. I see a settled payment of $60, a settled payment of $40 and a pending hold of $30. How much was collected?'); if (b) expect(b.paid_in_full).toBeUndefined();
  expect(first('/tx', 'I paid 0.015 ETH for protocol fees. The transaction used 21000 gas at 10 gwei. What was the total cost?')!.answer).toMatch(/0\.01521 ETH/);
  expect(rented('I rented 100 TH/s for 100 hours and paid 0.000010005 BTC per hour. Did I make a profit?', '100 TH/s', 0.0001)).toMatchObject({ more: { rental_sats: 100050 } });
});
it('adds up a plain bill and holds it against what was paid', () => {
  const q = (paid: string) => `A garage billed me $300 for labour and $335 for parts, plus $4.50 tax. I paid $${paid}. Is the bill settled, or how much is open or overpaid?`;
  expect(first('/invoice', q('639.50'))!.answer).toMatch(/^The bill is settled/); expect(first('/invoice', q('619.50'))!.answer).toMatch(/^\$20\.00 is still open\./); expect(first('/invoice', q('654.50'))!.answer).toMatch(/^\$15\.00 was paid too much/);
  for (const x of [q('619.50').replace('plus', 'less a $20 discount, plus'), q('619.50').replace('$300 for labour', '3 hours at $100'), q('619.50').replace('I paid', 'A $5 voucher applied. I paid'), q('619.50').replace('$335', '€335'), 'The hospital billed me $500. I was paid $500 by my insurer. How much do I owe the hospital?', 'The garage quoted $800. They billed me $750. I paid $750. What is outstanding?', 'The shop billed me $100. I paid $120 and received a $20 refund. Have I overpaid?', 'The invoice shows $500 for repairs and -$100 for an adjustment. I paid $400. What is outstanding?', 'The dentist billed me $200. My bank shows a $200 payment and a remaining balance of $900. Have I overpaid?']) expect(first('/invoice', x), x).toBeNull();
});
