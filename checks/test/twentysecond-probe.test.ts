import { expect, it, vi } from 'vitest';
import { order } from '../src/books.ts';
import { deathAsked } from '../src/died.ts';
import { direction } from '../src/direction.ts';
import { aboutCert, freeAsked } from '../src/index.ts';

const ask = (order_: string) => { vi.stubGlobal('fetch', async () => { throw new Error('no network'); }); return order({ po_number: '', vendor: '', order: order_, invoice: '', received: '', limit: '' } as never); };
it('fits the first word to the direction of the question', () => {
  const full = 'Yes, as of 30 November 2026: the latest report shows 100.12%.', gap = 'No: the reported reserves of X are smaller than its supply, at 97%.';
  expect(direction('/reserves', 'Is USDC under-collateralised?', full)).toBe('No, the report shows no shortfall. As of 30 November 2026: the latest report shows 100.12%.'); expect(direction('/reserves', 'Is X undercollateralized?', gap)).toMatch(/^Yes, there is a shortfall\. The reported/);
  expect(direction('/reserves', 'Is USDC fully backed?', full)).toBe(full); expect(direction('/reserves', 'Is USDC not under-collateralised?', full)).toBe(full);
  const kept = 'Yes, the service kept its target of 99.9%: x.', lost = 'No, the service missed its target of 99.9%: x.';
  expect(direction('/sla', 'Did we miss our 99.9% target?', kept)).toMatch(/^No, it was not missed: the service kept/); expect(direction('/sla', 'Did we miss our 99.9% target?', lost)).toMatch(/^Yes: the service missed/); expect(direction('/sla', 'Did we keep our target?', lost)).toBe(lost);
  expect(direction('/reserves', 'Is the issuer insolvent?', 'No, this feed cannot show that: it is at 101%.')).toMatch(/^No, this feed/); expect(direction('/sla', 'Did we meet our 99.9% SLA if 20 of 10000 requests failed?', lost)).toBe(lost);
  expect(direction('/landing', 'Is it unsafe to enter a password there?', 'No, do not type a password at x.')).toMatch(/^Yes, it is unsafe\. Do not type/);
  const lei = 'Apple Inc. is listed as active; the state of its LEI record is ISSUED.'; expect(direction('/registry', 'Is the LEI of Apple Inc. valid through 2030?', lei)).toBe(lei); expect(direction('/registry', 'Has the LEI of Apple Inc. lapsed?', lei)).toMatch(/^No, the LEI is ISSUED/); expect(direction('/registry', 'Is Apple Inc. active?', lei)).toBe(lei);
});
it('knows a problem with a certificate and a clean name', () => {
  const bad = { answer: 'No, the TLS certificate of a.com is not valid: x.' }; expect(aboutCert('Is there anything wrong with the certificate of a.com?', bad, 0)).toMatch(/^Yes, there is a problem\. The TLS/); expect(aboutCert('Is there a problem with the certificate of a.com?', { answer: 'Yes, the TLS certificate of a.com is valid: x.' }, 0)).toMatch(/^No, we found no problem\./);
  expect(freeAsked('Is Aeroflot clean on the UK sanctions list?')).toBe(true);
});
it('reads what was billed, and 3 x 40 as a quantity', async () => {
  expect(await ask('We ordered 8 at 12.50 each and were billed 110. Were we overcharged?')).toMatchObject({ verified: false, discrepancy: 10 }); expect(await ask('We ordered 8 at 12.50 each and were billed 100. Is anything wrong?')).toMatchObject({ status: 'verified' });
  expect((await ask('We ordered 10 widgets at 2 each and were billed for 20 widgets. Were we overcharged?')).verified).not.toBe(true); expect((await ask('We ordered 3 x 40 tiles, so we get a 10% discount, at 2.00 per tile. The invoice is 240.00. Right?')).verified).not.toBe(true);
  expect(await ask('We ordered 3 x 40 tiles, that is 3 boxes of 40, at 2.00 per tile. The invoice is 240.00. Right?')).toMatchObject({ status: 'verified', amount: 240 });
});
it('reads a person with one name', () => { expect(deathAsked('Did Mozart die on 5 December 1791?', true)).toEqual({ name: 'Mozart', day: '1791-12-05' }); });
