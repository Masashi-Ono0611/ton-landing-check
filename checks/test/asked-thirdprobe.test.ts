import { expect, it } from 'vitest';
import { settle } from '../src/books.ts';
import { credit } from '../src/credit.ts';
import { pairOf } from '../src/fx.ts';
import { worth } from '../src/index.ts';
import { ports } from '../src/ports.ts';
import { carrier } from '../src/policies.ts';
import { samples } from '../src/regression.ts';
import { riverIn } from '../src/sensor.ts';
import { returnTerms } from '../src/terms.ts';

it('pays only for what came, and leaves a text alone that holds more than one line', () => {
  expect(settle('We ordered 1,200 kg at USD 2.40 per kg. Received 1,150 kg. Invoice is for USD 2,880. A 2% early-payment discount applies to the supported amount. What should we pay?')).toMatchObject({ supported_amount: 2760, disputed_amount: 120, amount_to_pay: 2704.8 });
  expect(settle('A warehouse received 37 units against an order for 40 units at EUR 12,50 each. The invoice requests EUR 500,00 for all 40. How much is supported?')).toMatchObject({ supported_amount: 462.5, disputed_amount: 37.5 });
  expect(settle('PO for 100 units at $9.99 each plus 8% tax. 100 units received. The invoice total is $1,079.00. Is the invoice right?')).toMatchObject({ supported_amount: 1078.92, disputed_amount: 0.08 });
  expect(settle('We ordered 10 units at $5 each and 4 units at $9 each. Received 14 units. Invoice is $86.')).toBeNull();
  expect(settle('Ordered 10 units at $5 each. Received 10 units. The invoice total is $55 with $5 shipping.')).toBeNull();
  expect(settle('Ordered 10 units at $5 each. Received 10 units. The invoice total is EUR 50.')).toBeNull();
});
it('counts the first day when the rule counts it', () => {
  const now = Date.parse('2026-12-31T12:00:00Z'), ask = (d: string) => returnTerms(`The store rule says returns are accepted within 14 calendar days of purchase, counting purchase day as day 1. I bought on 18 December 2026. Can I return on ${d}?`, now);
  expect(ask('1 January 2027')?.returnable).toBe(false); expect(ask('31 December 2026')?.returnable).toBe(true);
  expect(returnTerms('Returns are accepted within 14 days of purchase. The day after purchase counts as day 1. I bought on 18 December 2026. Can I return on 1 January 2027?', now)?.returnable).toBe(true);
});
it('reads a list of allowed ports with its conditions', async () => {
  const a = await ports({ question: 'Policy permits TCP 22 from the admin network only, TCP 443 and UDP 53. The scan shows TCP 22 open to the internet, TCP 443 open, TCP 53 open and UDP 53 open. Which entries break the policy?' });
  expect(a.answer).toMatch(/^Not compliant: 22\/tcp \(SSH\) and 53\/tcp/); expect(a.answer).toContain('allowed only from the admin network');
  expect((await ports({ question: 'Policy allows 22 and 443. The scan shows 22/tcp open and 443/tcp open.' })).status).toBe('compliant');
});
it('holds each score against its own scale', () => { expect(credit({ question: 'A report shows FICO Score 8 of 851 and FICO Auto Score 9 of 249. Which of them is impossible?' }).answer).toMatch(/851 is NOT possible.*249 is NOT possible/); });
it('refuses a parcel over the girth of UPS', () => { const q = (n: number) => carrier({ carrier: 'UPS Ground', area: 'United States', question: `Can UPS Ground take a 100 lb package with length plus girth of ${n} inches?` }).serviceable; expect(q(166)).toBe(false); expect(q(165)).not.toBe(false); });
it('knows a place with a second name in brackets', () => { expect(carrier({ carrier: 'Royal Mail', area: 'Falkland Islands' }).answer).not.toContain('We cannot find the country'); });
it('takes both currencies and the direction from the question', () => {
  expect(pairOf('How many Swedish kronor do I get for 250 euros today?')).toEqual({ from_currency: 'EUR', to_currency: 'SEK', amount: '250' }); expect(pairOf('Convert 90 CHF into yen')).toEqual({ from_currency: 'CHF', to_currency: 'JPY', amount: '90' });
  expect(pairOf('How many yen is one euro?')).toMatchObject({ from_currency: 'EUR', to_currency: 'JPY' }); expect(pairOf('Compare the euro, the yen and the pound')).toBeNull(); expect(pairOf('Try to sell all euros')).toBeNull();
});
it('counts shares', () => { expect(worth('What is 150 TSLA shares worth in euros now?', 'TSLA', true)).toEqual({ amount: 150, to: 'EUR' }); expect(worth('What is the price of Tesla shares?', 'TSLA', true)).toBeNull(); });
it('compares two rows of samples', () => {
  expect(samples('Latency p95 was 120, 118, 122, 119, 121 ms before the deploy and 131, 129, 133, 130, 132 ms after. Is that a regression?')).toMatchObject({ status: 'regression', mean_before: 120, mean_after: 131 });
  expect(samples('Throughput: before 100, 102, 98 rps; after 130, 128, 131 rps')).toMatchObject({ status: 'improvement' }); expect(samples('Latency before: 120, 150, 90 ms, after: 125, 149, 95 ms')).toMatchObject({ status: 'not_clear' }); expect(samples('Tests 1, 2, 3 failed and 4, 5, 6 passed')).toBeNull();
});
it('finds the words of a gauge', () => { expect(riverIn('What is the current water level of the Potomac River at Little Falls?')).toEqual(['Potomac River', 'Little Falls']); expect(riverIn('Is my river sensor live?')).toBeNull(); });
it('reads the signs of wash trading that a question tells', async () => {
  const { wash } = await import('../src/wash.ts');
  expect(await wash({ subject: 'A token had 40 trades of exactly 1,000 USDC between the same two wallets in 10 minutes. Is that wash trading?' })).toMatchObject({ status: 'from_your_facts', verdict: 'likely_wash_trading' });
  expect(await wash({ subject: 'Is PEPE wash traded?' })).toMatchObject({ status: 'address_needed' });
});
it('keeps the points of the sixth review closed', async () => {
  for (const q of ['Ordered 10 widgets at $10 each. Received 5 on Monday and received 5 on Tuesday. Invoice $100. How much should we pay?', 'Ordered 100 kg at USD 10 each, received 100 grams, invoice USD 1000.', 'Ordered 10 units at USD 110 each including 10% VAT, received 10, invoice USD 1210.', 'Ordered 10 units at USD 100 each with a 20% unconditional discount, received 10, invoice USD 1000.', 'Ordered 10 units at USD 10 each, received 10, plus a mandatory USD 10 handling fee, invoice USD 110.', 'Ordered 10 units at USD 10 each, received 10, invoice -USD 100.']) expect(settle(q), q).toBeNull();
  expect(worth('I own 2 MSFT shares and 10 AAPL shares. What are my AAPL shares worth?', 'AAPL', true)?.amount).toBe(10);
  expect(samples('Latency before: 100, 101, 102 ms. After: 1, 1, 1 s.')).toBeNull(); expect(samples('Latency after: 200, 201, 202 ms. Before: 100, 101, 102 ms. Is it faster after?')).toMatchObject({ status: 'regression' });
  expect(pairOf('Convert USD250 to EUR.')).toEqual({ from_currency: 'USD', to_currency: 'EUR', amount: '250' });
  const p = async (question: string) => (await ports({ question })).status;
  expect(await p('Policy allows only 22 from VLAN10. Scan: 10/tcp open.')).toBe('not_compliant'); expect(await p('Policy allows 53/tcp from the admin network and 53/udp from anywhere. Scan: 53/udp open to the internet.')).toBe('compliant'); expect(await p('Policy allows 22 from the admin network. Scan: 22/tcp open but not from the internet.')).toBe('compliant');
  expect(carrier({ carrier: 'UPS Ground', area: 'United States', question: 'Can UPS ship a 10 lb parcel within the US with length plus girth under 170 inches?' }).status).not.toBe('not_served');
  expect(credit({ question: 'Are FICO 720 and VantageScore 900 possible?' }).valid).not.toBe(true);
});

it('keeps the points of the seventh review closed', async () => {
  const { wash } = await import('../src/wash.ts');
  expect(worth('What are 10 Apple shares worth in euros?', 'AAPL', true)).toEqual({ amount: 10, to: 'EUR' });
  for (const subject of ['A market maker placed exactly 100 orders of varying sizes on both sides of the order book. Is that wash trading?', 'The trades are not between the same two wallets and never have the same size. Is this wash trading?']) expect((await wash({ subject })).verdict).not.toBe('likely_wash_trading');
  expect((await ports({ question: 'Policy allows 22/tcp from the VPN. Only 22/tcp open to the internet. Is this compliant?' })).status).toBe('not_compliant');
  expect(carrier({ carrier: 'UPS', area: 'United States', question: 'Can UPS ship all my boxes within the United States if length plus girth is up to 170 inches?' }).serviceable).toBeNull();
});
it('reads the own search of arXiv', async () => {
  const { atom } = await import('../src/papers.ts');
  const e = (id: string) => `<entry><id>http://arxiv.org/abs/${id}</id><title>A &amp; B\n  of C</title><published>2017-06-12T17:57:34Z</published><author><name>Ashish Vaswani</name></author></entry>`;
  expect(atom(`<feed><title>q</title>${e('1706.03762v7')}${e('hep-th/9711200v3')}</feed>`)).toMatchObject([{ DOI: '10.48550/arxiv.1706.03762', title: ['A & B of C'], author: [{ family: 'Vaswani', given: 'Ashish' }], issued: { 'date-parts': [[2017]] } }, { DOI: '10.48550/arxiv.hep-th/9711200' }]);
  expect(atom('<html>Rate exceeded.</html>')).toEqual([]);
});
it('takes "recent" as a first year', async () => {
  const { wish } = await import('../src/papers.ts'), y = new Date().getUTCFullYear();
  expect(wish('What are recent papers on zero-knowledge proofs?').since).toBe(y - 2); expect(wish('Papers on graphene from the last five years').since).toBe(y - 5);
  expect(wish('Who wrote "Recent papers on love"?').since).toBeNull(); expect(wish('memory of recent events in mice').since).toBeNull();
});
it('reads a day and an hour in words', async () => {
  const { daySaid } = await import('../src/power.ts'), now = Date.parse('2027-01-01T23:30:00Z');
  expect(daySaid('What was the price in Germany yesterday at noon?', 'Europe/Berlin', now)).toBe('2027-01-01T12:00'); expect(daySaid('price tomorrow at 6 pm UTC', 'Europe/Berlin', now)).toBe('2027-01-02T18:00Z'); expect(daySaid('price yesterday', 'Europe/Berlin', now)).toBeNull();
  const { wash } = await import('../src/wash.ts'), { wish } = await import('../src/papers.ts');
  for (const subject of ['How can I check whether the same two wallets are trading identical amounts?', 'The same two wallets traded 10 and 500 tokens at the same price. Is this wash trading?']) expect((await wash({ subject })).verdict).not.toBe('likely_wash_trading');
  expect(wish('Find papers on healthcare spending in the last year of life.').since).toBeNull(); expect(worth('What are 20 US shares of Apple worth in euros?', 'AAPL', true)?.amount).toBe(20);
});
