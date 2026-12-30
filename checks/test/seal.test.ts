import { describe, expect, it } from 'vitest';
import { keeper } from '../src/keeper.ts';
import { cbor, seal } from '../src/seal.ts';

const te = new TextEncoder(), join = (...p: Uint8Array[]) => Uint8Array.from(p.flatMap((x) => [...x])), n32 = (n: number) => Uint8Array.of(n >>> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255);
const head = (m: number, n: number) => (n < 24 ? Uint8Array.of((m << 5) | n) : n < 256 ? Uint8Array.of((m << 5) | 24, n) : Uint8Array.of((m << 5) | 25, n >> 8, n & 255));
const enc = (v: unknown): Uint8Array => v instanceof Uint8Array ? join(head(2, v.length), v) : typeof v === 'string' ? join(head(3, te.encode(v).length), te.encode(v)) : typeof v === 'number' ? (v < 0 ? head(1, -1 - v) : head(0, v)) : Array.isArray(v) ? join(head(4, v.length), ...v.map(enc)) : v instanceof Map ? join(head(5, v.size), ...[...v].flatMap(([k, x]) => [enc(k), enc(x)])) : v === null ? Uint8Array.of(0xf6) : enc(new Map(Object.entries(v as object)));
const box = (type: string, body: Uint8Array) => join(n32(body.length + 8), te.encode(type), body), named = (label: string, ...kids: Uint8Array[]) => box('jumb', join(box('jumd', join(new Uint8Array(16), Uint8Array.of(3), te.encode(label), Uint8Array.of(0))), ...kids));
const der = (tag: number, ...p: Uint8Array[]) => { const b = join(...p); return join(b.length < 128 ? Uint8Array.of(tag, b.length) : Uint8Array.of(tag, 0x81, b.length), b); };
const sha = async (b: Uint8Array) => new Uint8Array(await crypto.subtle.digest('SHA-256', b as BufferSource));

/** A small signed JPEG: the picture bytes, and one credential with a hash of them. */
async function signed() {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']) as CryptoKeyPair, spki = new Uint8Array(await crypto.subtle.exportKey('spki', pair.publicKey) as ArrayBuffer), empty = der(0x30);
  const cert = der(0x30, der(0x30, der(2, Uint8Array.of(1)), empty, empty, empty, der(0x30, der(0x31, der(0x30, der(6, Uint8Array.of(0x55, 4, 3)), der(12, te.encode('Test Camera'))))), spki));
  const tail = join(Uint8Array.of(0xff, 0xda, 0, 2), te.encode('the light of the scene'), Uint8Array.of(0xff, 0xd9)), start = Uint8Array.of(0xff, 0xd8);
  const build = async (size: number) => {
    const hash = named('c2pa.hash.data', box('cbor', enc({ exclusions: [{ start: 2, length: size }], alg: 'sha256', hash: await sha(join(start, tail)) }))), claim = enc({ alg: 'sha256', assertions: [{ url: 'self#jumbf=c2pa.assertions/c2pa.hash.data', hash: await sha(hash.subarray(8)) }] }), prot = enc(new Map([[1, -7]]));
    const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, pair.privateKey, enc(['Signature1', prot, new Uint8Array(), claim]) as BufferSource));
    const all = named('c2pa', named('urn:uuid:1', named('c2pa.assertions', hash), named('c2pa.claim', box('cbor', claim)), named('c2pa.signature', box('cbor', join(Uint8Array.of(0xd2), enc([prot, new Map([[33, cert]]), null, sig])))))), n = all.length + 10;
    return join(Uint8Array.of(0xff, 0xeb, n >> 8, n & 255, 0x4a, 0x50, 0, 1), n32(1), all);
  };
  let block = await build(1000); block = await build(block.length); return join(start, block, tail);
}
const swap = (b: Uint8Array, from: string, to: string) => { const s = Buffer.from(b), i = s.indexOf(from); expect(i).toBeGreaterThan(0); s.write(to, i); return new Uint8Array(s); };

describe('the seal of a picture', () => {
  it('finds a file that nobody touched, and names the signer', async () => { expect(await seal(await signed())).toMatchObject({ state: 'intact', signer: 'Test Camera' }); });
  it('finds a changed picture', async () => { const r = await seal(swap(await signed(), 'light', 'night')); expect(r).toMatchObject({ state: 'broken' }); expect(r!.why).toContain('bytes of the picture'); });
  it('finds a changed claim, which only the signature shows', async () => { const r = await seal(swap(await signed(), 'self#', 'half#')); expect(r).toMatchObject({ state: 'broken' }); expect(r!.why).toContain('signature'); });
  it('gives no verdict for a file without a credential or with a damaged one', async () => {
    expect(await seal(Uint8Array.of(0xff, 0xd8, 0xff, 0xda, 0, 2, 1))).toBeNull(); expect(await seal(swap(await signed(), 'c2pa.signature', 'c2pa.signaturX'))).toMatchObject({ state: 'not_checked' });
  });
  it('stops on broken CBOR', () => { expect(() => cbor(Uint8Array.of(0x9f, 1))).toThrow(RangeError); expect(() => cbor(Uint8Array.of(0x58, 9, 1))).toThrow(RangeError); });
});
describe('the record of the publisher', () => {
  it('reads how the author made the picture', async () => {
    const get = async () => ({ query: { pages: { 1: { title: 'File:A b.jpg', imageinfo: [{ timestamp: '2013-07-16T16:14:39Z', extmetadata: { ImageDescription: { value: 'A hotel. <b>Exposure fusion</b> from a single exposure.' }, Artist: { value: '<a href="x">Ann</a>' } } }] } } } }) as never;
    const r = await keeper('https://commons.wikimedia.org/wiki/File:A_b.jpg', get); expect(r!.says).toContain('how the picture was made: "Exposure fusion from a single exposure"'); expect(r!.source).toBe('https://commons.wikimedia.org/wiki/File:A_b.jpg');
  });
  it('asks nobody about another site', async () => { expect(await keeper('https://a.com/File:x.jpg', async () => { throw new Error('asked'); })).toBeNull(); });
});
