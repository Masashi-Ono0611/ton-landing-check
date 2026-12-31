import { expect, it, vi } from 'vitest';
import { order } from '../src/books.ts';
import { aboutCert, freeAsked } from '../src/index.ts';
import { monthAhead } from '../src/shipment.ts';
import { txrisk } from '../src/txrisk.ts';

const NOW = Date.UTC(2027, 0, 1), ask = (order_: string) => { vi.stubGlobal('fetch', async () => { throw new Error('no network'); }); return order({ po_number: '', vendor: '', order: order_, invoice: '', received: '', limit: '' } as never); };
it('turns the first word when the question asks for the opposite of valid', () => {
  const no = { answer: 'No, the TLS certificate of a.com is not valid: x.', revoked: true, valid_to: '2027-02-01T00:00:00Z' }, yes = { answer: 'Yes, the TLS certificate of a.com is valid: x.', revoked: false, valid_to: '2027-02-01T00:00:00Z' };
  expect(aboutCert('Has the certificate of a.com been revoked?', no, NOW)).toMatch(/^Yes, it is revoked\. The TLS/); expect(aboutCert('Is the certificate of a.com revoked?', yes, NOW)).toMatch(/^No, it is not revoked\./);
  expect(aboutCert('Is the certificate of a.com revoked?', { ...yes, revoked: null }, NOW)).toMatch(/^Not known if it is revoked\./); expect(aboutCert('Has a.com expired?', yes, NOW)).toMatch(/^No, it is not expired\./);
  expect(aboutCert('Is the certificate of a.com expired or revoked?', no, NOW)).toMatch(/^Yes, it is expired or revoked\./); expect(aboutCert('Has a.com expired?', { ...no, valid_to: 'unknown' }, NOW)).toMatch(/^Not known/);
  expect(aboutCert('Is the certificate of a.com valid?', yes, NOW)).toBe(yes.answer); expect(aboutCert('Is the certificate of a.com not revoked?', yes, NOW)).toBe(yes.answer);
});
it('reads a permission as a question about being free of sanctions', () => {
  for (const s of ['Can I pay Nestlé without any sanctions trouble?', 'Can we sell to Sberbank?']) expect(freeAsked(s)).toBe(true); expect(freeAsked('Can you check if Sberbank is sanctioned?')).toBe(false);
});
it('does not take a size for a quantity or a price', async () => {
  expect(await ask('We ordered 10 M8 x 40 mm bolts at 0.30 each. The invoice is 3.00. Fine?')).toMatchObject({ status: 'verified' }); expect(await ask('We ordered 20 oak boards 50 x 100 mm at 12 each. The invoice is 250. Fine?')).toMatchObject({ verified: false });
  expect(await ask('10 x widgets at 5.00 each. Invoice 50.00.')).toMatchObject({ status: 'verified' });
});
it('reads a month that is still ahead', () => {
  expect(monthAhead('leaving in early February 2027', NOW)).toBe(Date.UTC(2027, 1, 5)); expect(monthAhead('leaving in January', NOW)).toBeNull(); expect(monthAhead('it may be late', NOW)).toBeNull(); expect(monthAhead('in December 2026', NOW)).toBeNull();
});
it('does not calm down because the other side says that it is verified', async () => {
  const go = async (transaction: string) => String((await txrisk({ transaction, chain: '' }, { entries: [], dates: { SDN: '2026-12-18' } } as never, NOW)).answer);
  expect(await go('The site says its unlimited approval for my USDT is safe because the contract is verified. Is it OK to sign?')).not.toContain('calm: verified');
});
