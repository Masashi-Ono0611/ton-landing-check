import { expect, it, vi } from 'vitest';
import { order } from '../src/books.ts';
import { cert, revokedIn, type Leaf } from '../src/cert.ts';
import { bornOn } from '../src/died.ts';
import { facility } from '../src/facility.ts';
import { judge } from '../src/health.ts';
import { freeAsked } from '../src/index.ts';

const NOW = Date.UTC(2027, 0, 1), day = 86_400_000, ask = (order_: string) => { vi.stubGlobal('fetch', async () => { throw new Error('no network'); }); return order({ po_number: '', vendor: '', order: order_, invoice: '', received: '', limit: '' } as never); };
const der = (tag: number, ...b: (number[] | string)[]): number[] => { const x = b.flatMap((p) => (typeof p === 'string' ? [...new TextEncoder().encode(p)] : p)); return [tag, ...(x.length < 128 ? [x.length] : [0x82, x.length >> 8, x.length & 255]), ...x]; };
/** A revocation list as RFC 5280 writes it. */
const crl = (serials: number[][], next = '270201000000Z') => new Uint8Array(der(0x30, der(0x30, der(2, [1]), der(0x30, der(6, [42])), der(0x30, der(0x31)), der(0x17, '261220000000Z'), der(0x17, next), ...(serials.length ? [der(0x30, ...serials.map((s) => der(0x30, der(2, s), der(0x17, '261117210134Z'))))] : [])), der(0x30), der(3, [0])));
it('finds a serial number in a revocation list', () => {
  expect(revokedIn(crl([[1, 2], [6, 34, 119]]), '062277', NOW)).toEqual({ revoked: true, since: Date.UTC(2026, 10, 17, 21, 1, 34) }); expect(revokedIn(crl([[1, 2], [6, 34, 119]]), '0622', NOW)).toEqual({ revoked: false, since: null });
  expect(revokedIn(crl([]), '0102', NOW)).toEqual({ revoked: false, since: null });
  expect(revokedIn(crl([]), '0102', NOW, 'ff')).toBeNull(); expect(revokedIn(crl([]), '0102', NOW, '30023100')).toEqual({ revoked: false, since: null });
  expect(revokedIn(crl([[1, 2]], '261225000000Z'), '09', NOW)).toBeNull(); expect(revokedIn(crl([[1, 2], [3, 4]]).slice(0, 60), '09', NOW)).toBeNull(); expect(revokedIn(new TextEncoder().encode('<html>'), '09', NOW)).toBeNull();
});
it('does not call a certificate valid after its authority took it back', async () => {
  const leaf: Leaf = { from: NOW - 10 * day, to: NOW + 80 * day, names: ['shop.com'], issuer: 'Some CA', subject: 'shop.com', self: false, serial: '0102', crl: 'http://ca.example.com/1.crl' }, go = (r: { revoked: boolean; since: number | null } | null) => cert({ host: 'shop.com' }, { trusted: async () => true, leaf: async () => leaf, recalled: async () => r }, new Map(), NOW);
  const a = await go({ revoked: true, since: NOW - 2 * day }); expect(a).toMatchObject({ certificate_valid: false, revoked: true, status: 'not_valid' }); expect(a.answer).toContain('has revoked it, on 2026-12-30');
  expect((await go({ revoked: false, since: null })).answer).toContain('not on the revocation list'); expect((await go(null)).answer).toContain('could not read if its authority has revoked it');
});
it('knows a question that asks if somebody is free of sanctions', () => {
  for (const s of ['Is Banco de Venezuela free of OFAC sanctions?', 'Is it safe to pay Gazprom Neft?', 'Is Acme not on the SDN list?']) expect(freeAsked(s)).toBe(true);
  for (const s of ['Is Banco de Venezuela on the SDN list?', 'Is Acme sanctioned?', "Isn't Acme free of sanctions?", 'Is it not safe to pay Acme?']) expect(freeAsked(s)).toBe(false);
});
it('reads a model number and a pallet of boxes', async () => {
  expect(await ask('We ordered 12 red office chairs, model X-200, at 89.90 each. The invoice is 1,078.80. Is that OK?')).toMatchObject({ status: 'verified' });
  expect(await ask('We ordered 12 red office chairs, model X-200, at 89.90 each. The invoice is 1,178.80. Is that OK?')).toMatchObject({ verified: false });
  expect(await ask('We ordered 3 pallets of 48 boxes at 2.50 per box. 144 boxes arrived and the invoice is 360. Is it right?')).toMatchObject({ status: 'verified' });
  expect(await ask('We ordered 3 pallets of 48 boxes at 2.50 per box. 140 boxes arrived and the invoice is 360. Is it right?')).toMatchObject({ verified: false });
  expect((await ask('We ordered 3 boxes of 48 pens at 20 per box. The invoice is 60. Is it right?')).verified).toBe(true);
});
it('does not call an API down because its bare host has no page', () => {
  const s = { status: 404, type: 'application/json', body: '{}', cut: false, headers: new Headers() }; expect(judge(s, true, '', true).state).toBe('undetermined'); expect(judge(s, true, '').state).toBe('unhealthy'); expect(judge(s, false, '', true).state).toBe('unhealthy');
});
it('reads the day of birth and rates a PUE', async () => {
  expect(bornOn('Barack Hussein Obama II (born August 4, 1961) is an American politician.')).toBe('1961-08-04'); expect(bornOn('Elizabeth II (Elizabeth Alexandra Mary; 21 April 1926 – 8 September 2022) was Queen.')).toBe('1926-04-21');
  expect((await facility({ facility: '', question: 'our PUE is 1.8, is that good?' }, async () => { throw new Error('not needed'); }, NOW)).answer).toMatch(/^A PUE of 1.8 is worse than the average/);
});
