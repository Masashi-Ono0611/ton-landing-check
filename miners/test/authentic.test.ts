import { beginCell, TupleReader, type Address, type TupleItem } from '@ton/core';
import { describe, expect, it, vi } from 'vitest';
import { authentic, classify, codeIn, giftPage, gs1, gtinCheck, inspect, isbn10Check, luhn, ndcForms, officialItem, parseGift, unproven, vinCheck } from '../src/authentic';
import { GIFTS } from '../src/gifts';
import { MethodError, parseTonAddress, type Ton } from '../src/ton';

describe('product numbers', () => {
  it('computes check digits', () => {
    expect(gtinCheck('3017620422003')).toBe(3);
    expect(gtinCheck('036000291452')).toBe(2);
    expect(gtinCheck('00012345600012')).toBe(2);
    expect(gtinCheck('96385074')).toBe(4);
    expect(isbn10Check('080442957X')).toBe('X');
    expect(luhn('490154203237518')).toBe(true);
    expect(luhn('490154203237519')).toBe(false);
    expect(vinCheck('1M8GDM9AXKP042788')).toBe('X');
  });
  it('knows prefixes that name no product', () => {
    expect(gs1('2012345678900').restricted).toBe(true);
    expect(gs1('4901234567894')).toEqual({ office: 'GS1 Japan', restricted: false });
  });
  it('finds the code inside a product text', () => {
    const kind = (t: string) => classify(codeIn(t));
    expect(kind('Nutella jar 3017620422003')).toEqual({ kind: 'gtin', code: '3017620422003' });
    expect(kind('Matilda, ISBN 978-0-14-032872-1')).toEqual({ kind: 'isbn', code: '9780140328721' });
    expect(kind('Apple iPhone 15, serial number C39XK0ABCD12')).toEqual({ kind: 'serial', code: 'C39XK0ABCD12' });
    expect(kind('serial ABCDEF')?.kind).toBe('serial');
    expect(kind('Samsung phone with IMEI 490154203237518')).toEqual({ kind: 'imei', code: '490154203237518' });
    expect(kind('Telegram gift Plush Pepe #1')?.kind).toBe('gift');
    expect(kind('the username @durov')?.kind).toBe('name');
  });
  it('gives no verdict for a name without a code, and says what is missing', async () => {
    for (const name of ['Rolex Submariner', 'Nike Air Max 90 shoes', 'a leather bag from a market stall with a certificate', 'Amoxicillin 250 mg capsules']) { expect(codeIn(name)).toBe(''); expect(unproven(name)).toMatchObject({ verdict: 'undetermined', authentic: null, answer: expect.stringMatching(/^Inconclusive: /) }); }
    expect(unproven('Amoxicillin 250 mg capsules').answer).toContain('pharmacist');
  });
  it('reads a US drug number from the FDA list', async () => {
    expect(ndcForms('00002-8215-01')).toEqual(['0002-8215-01', '00002-8215-1']); expect(ndcForms('50580-0449-05')).toEqual(['50580-449-05', '50580-0449-5']); expect(ndcForms('0002-8215-01')).toEqual(['0002-8215-01']);
    expect(ndcForms('01234-5678')).toEqual(['01234-5678']); expect(classify('NDC 85691020350')).toEqual({ kind: 'ndc', code: '85691-0203-50' }); expect(classify('NDC 85691-203')).toEqual({ kind: 'ndc', code: '85691-203' }); expect(classify('85691-203-50')?.kind).toBe('ndc'); expect(classify('serial 85691-203-50')?.kind).toBe('serial'); expect(classify('2026-12-29')?.kind).not.toBe('ndc'); expect(codeIn('drug package 85691-203-50')).toBe('85691-203-50');
    let reply = () => Response.json({ results: [{ brand_name: 'Facial Sunscreen', generic_name: 'Zinc Oxide', labeler_name: 'LEDUC', dosage_form: 'LOTION', packaging: [{ package_ndc: '85691-203-50', description: '50 g in 1 TUBE' }] }] });
    vi.stubGlobal('fetch', async () => reply());
    const a = await authentic({ code: '85691-203-50', brand: '' });
    expect(a).toMatchObject({ verdict: 'valid_number', authentic: null }); expect(a.answer).toContain('LEDUC');
    reply = () => new Response('', { status: 404 }); expect(await authentic({ code: '85691-203-51', brand: '' })).toMatchObject({ verdict: 'undetermined', authentic: null });
    reply = () => new Response('', { status: 429 }); await expect(authentic({ code: '85691-203-52', brand: '' })).rejects.toThrow(/openFDA/);
    vi.unstubAllGlobals();
  });
  it('sorts codes into kinds', () => {
    const kind = (t: string) => classify(t)?.kind;
    expect(classify('GTIN 00012345600012')).toEqual({ kind: 'gtin', code: '00012345600012' });
    expect(classify('ISBN-13: 978-0-14-032872-1')).toEqual({ kind: 'isbn', code: '9780140328721' });
    expect(classify('serial 8F2K-99213')).toEqual({ kind: 'serial', code: '8F2K-99213' });
    expect(kind('1HGCM82633A004352')).toBe('vin');
    expect(kind('490154203237518')).toBe('imei');
    expect(kind('@news')).toBe('name');
    expect(kind('+888 0000 1234')).toBe('name');
    expect(kind('https://t.me/nft/PlushPepe-1')).toBe('gift');
    expect(kind('hello')).toBe(undefined);
  });
  it('reads the ways a gift is written', () => {
    for (const t of ['Plush Pepe #1', 'Plush Pepes 1', 'PlushPepe-1', 'https://t.me/nft/PlushPepe-1', 'Telegram gift Plush Pepe #1']) expect(parseGift(t)).toEqual({ slug: 'plushpepe', id: 1 });
    expect(parseGift('Durov’s Cap #100')).toEqual({ slug: 'durovscap', id: 100 });
    expect(parseGift('Galaxy S-24')).toBe(null);
  });
});

describe('labelled codes', () => {
  it('keeps the type that the label names', () => {
    expect(classify('IMEI 4006381333931')).toEqual({ kind: 'imei', code: '4006381333931' });
    expect(classify('IMEI 9780306406157')?.kind).toBe('imei');
    expect(classify('IMEI 080442957X')?.kind).toBe('imei');
    expect(classify('4006381333931')).toEqual({ kind: 'gtin', code: '4006381333931' });
  });
  it('does not count a letter as an IMEI digit', async () => {
    expect((await authentic({ code: 'IMEI 123456789012345X', brand: '' })).answer).toMatch(/no letters/);
  });
  it('does not take sheet music (979-0) for a book', () => {
    expect(classify('9790000000001')?.kind).toBe('gtin');
    expect(classify('9791090636071')?.kind).toBe('isbn');
  });
  it('does not call a request genuine when a part of it was not checked', async () => {
    const a = await authentic({ code: 'IMEI 490154203237518, ???', brand: '' });
    expect(a).toMatchObject({ not_checked: 1, authentic: null });
    expect(a.answer).toMatch(/not checked/);
    await expect(authentic({ code: 'x'.repeat(601), brand: '' })).rejects.toThrow('too long');
  });
});

describe('the public page of a gift', () => {
  it('needs the page of the same gift, or the page that Telegram shows for no gift', () => {
    expect(giftPage('Plush Pepe #42', 'plushpepe', 42)).toBe(true);
    expect(giftPage('Plush Pepe &#35;42', 'plushpepe', 42)).toBe(true);
    expect(giftPage('Durov&#39;s Cap #100', 'durovscap', 100)).toBe(true);
    expect(giftPage('Telegram – a new era of messaging', 'plushpepe', 5000)).toBe(false);
    expect(() => giftPage('Just a moment...', 'plushpepe', 42)).toThrow('another kind of page');
    expect(() => giftPage(undefined, 'plushpepe', 42)).toThrow('another kind of page');
  });
});

describe('NFT contracts', () => {
  const [item, copy, other] = ['EQD4cqiFvMZbiLUr9PDWdbdJT2twpysX7ICq4ZvueLti4xHm', 'EQCxE6mUtQJKFnGfaROTKOt1lZbDiiX1kCixRv7Nw2Id_sDs', 'EQBfBWT7X2BHg9tXAxzhz2aKiNTU1tpt5NsiK0uSDW_YAJ67'].map(parseTonAddress);
  const slice = (a: Address): TupleItem => ({ type: 'slice', cell: beginCell().storeAddress(a).endCell() });
  /** A chain where every NFT claims `home`, and every collection confirms `item` only. */
  const chain = (home: Address, minted = true) => ({
    block: { seqno: 1 },
    isActive: async () => true,
    call: async (_: Address, method: string) => {
      if (method === 'get_nft_data') return new TupleReader([{ type: 'int', value: minted ? -1n : 0n }, { type: 'int', value: 7n }, slice(home), minted ? slice(other) : { type: 'null' }, { type: 'cell', cell: beginCell().endCell() }]);
      if (method === 'get_nft_address_by_index') return new TupleReader([slice(item)]);
      throw new MethodError(method);
    },
  }) as unknown as Ton;
  const pepe = parseTonAddress(GIFTS.plushpepe);
  it('accepts an item that the official collection confirms', async () => {
    expect((await inspect(chain(pepe), item, false)).verdict).toBe('genuine');
  });
  it('does not call an empty contract at an official address genuine', async () => {
    const f = await inspect(chain(pepe, false), item, true);
    expect(f.verdict).toBe('not_genuine');
    expect(f.text).toMatch(/never issued/);
    expect(await officialItem(chain(pepe, false), item)).toBe(null);
    expect(await officialItem(chain(pepe), item)).toBe('Telegram gifts "plushpepe"');
  });
  it('catches a copy that only claims the official collection', async () => {
    const f = await inspect(chain(pepe), copy, false);
    expect(f.verdict).toBe('not_genuine');
    expect(f.text).toMatch(/counterfeit/);
  });
  it('does not call an independent collection fake unless it is sold as a Telegram one', async () => {
    expect((await inspect(chain(other), item, false)).verdict).toBe('undetermined');
    expect((await inspect(chain(other), item, true)).verdict).toBe('not_genuine');
  });
});
