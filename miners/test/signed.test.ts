import { createHash, generateKeyPairSync, sign as edSign } from 'node:crypto';
import { Address } from '@ton/core';
import { keyPairFromSeed, sign } from '@ton/crypto';
import { privateKeyToAccount } from 'viem/accounts';
import { describe, expect, it } from 'vitest';
import { proofHash, signDataHash, signed, type SignedQuery } from '../src/signed';

const wallet = Address.parse('EQCxE6mUtQJKFnGfaROTKOt1lZbDiiX1kCixRv7Nw2Id_sDs');
const pair = keyPairFromSeed(Buffer.alloc(32, 7));
const now = Date.parse('2026-12-29T00:00:00Z'), time = BigInt(now / 1000 - 60);
const ask = (q: Partial<SignedQuery>, off = false, key: Buffer | null = pair.publicKey) =>
  signed({ document: '', signature: '', signer: '', domain: '', timestamp: '', checksum: '', ...q }, async () => (key ? { key, off } : null), async () => 'no contract', now);

describe('TON wallet signatures', () => {
  const text = 'I agree to the terms', domain = 'shop.example';
  const signature = sign(signDataHash(wallet, domain, time, 'txt', Buffer.from(text)), pair.secretKey).toString('base64');
  const q = { document: text, signature, signer: wallet.toString(), domain, timestamp: String(time) };
  it('accepts the text as signed and refuses any change', async () => {
    expect((await ask(q)).status).toBe('genuine');
    expect((await ask({ ...q, document: `${text}.` })).genuine).toBe(false);
    expect((await ask({ ...q, timestamp: String(time + 1n) })).genuine).toBe(false);
    expect((await ask({ ...q, domain: 'shop.exampIe' })).genuine).toBe(false);
  });
  it('checks a signed text that is itself JSON as it is', async () => {
    const doc = '{"payload":{"type":"text","text":"hello"}}';
    const own = sign(signDataHash(wallet, domain, time, 'txt', Buffer.from(doc)), pair.secretKey).toString('base64');
    expect((await ask({ ...q, document: doc, signature: own })).status).toBe('genuine');
  });
  it('reads the whole reply of a wallet, and finds another site', async () => {
    const reply = JSON.stringify({ result: { signature, address: wallet.toRawString(), timestamp: Number(time), domain, payload: { type: 'text', text } } });
    expect((await ask({ document: reply })).status).toBe('genuine');
    expect((await ask({ document: reply, domain: 'other.example' })).status).toBe('wrong_site');
    expect((await ask({ document: reply, signer: 'EQCGScrZe1xbyWqWDvdI6mzP-GAcAWFv6ZXuaJOuSqemxku4' })).status).toBe('wrong_signer');
  });
  it('does not vouch for a key that is switched off or unknown', async () => {
    expect((await ask(q, true)).genuine).toBeNull();
    expect((await ask(q, false, null)).status).toBe('undetermined');
  });
  it('checks a sign-in proof', async () => {
    const proof = { timestamp: Number(time), domain: { lengthBytes: domain.length, value: domain }, payload: 'nonce1', signature: sign(proofHash(wallet, domain, time, 'nonce1'), pair.secretKey).toString('base64') };
    expect((await ask({ document: JSON.stringify({ address: wallet.toRawString(), proof }) })).status).toBe('genuine');
    expect((await ask({ document: JSON.stringify({ address: wallet.toRawString(), proof: { ...proof, payload: 'nonce2' } }) })).genuine).toBe(false);
  });
});

describe('other signatures', () => {
  it('Ethereum, Ed25519 and checksums', async () => {
    const account = privateKeyToAccount(`0x${'11'.repeat(32)}`);
    const signature = await account.signMessage({ message: 'hello' });
    expect((await ask({ document: 'hello', signature, signer: account.address })).genuine).toBe(true);
    expect((await ask({ document: 'hellO', signature, signer: account.address })).genuine).toBe(false);
    const k = generateKeyPairSync('ed25519');
    const raw = k.publicKey.export({ format: 'der', type: 'spki' }).subarray(-32).toString('hex');
    expect((await ask({ document: 'hello', signature: edSign(null, Buffer.from('hello'), k.privateKey).toString('hex'), signer: raw })).genuine).toBe(true);
    const sum = '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824';
    expect(await ask({ document: 'hello', checksum: `sha256:${sum}` })).toMatchObject({ status: 'unchanged', genuine: null, checksum_matches: true });
    expect((await ask({ document: 'hello ', checksum: sum })).genuine).toBe(false);
    expect((await ask({ document: 'hello', checksum: '5d41402abc4b2a76b9719d911017c592' })).genuine).toBeNull(); // MD5
  });
  it('finds the checksum in a whole question', async () => {
    const sum = '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824';
    expect(await ask({ document: 'hello', checksum: `Is the document text "hello" unchanged? Its SHA-256 checksum is ${sum}.` })).toMatchObject({ status: 'unchanged' });
    expect(await ask({ document: 'hellO', checksum: `Is the document text "hellO" unchanged? Its SHA-256 checksum is ${sum}.` })).toMatchObject({ status: 'altered', genuine: false });
    await expect(ask({ document: 'hello', checksum: `Is it ${sum} or ${'ab'.repeat(32)} ?` })).rejects.toThrow('more than one');
    await expect(ask({ document: 'hello', checksum: `Its MD5 checksum is ${sum}` })).rejects.toThrow('MD5');
    await expect(ask({ document: 'hello', checksum: `Use MD5, not SHA-256. The MD5 checksum is ${sum}` })).rejects.toThrow('more than one kind');
    await expect(ask({ document: 'hello', checksum: `The SHA-256 checksum is ${sum}hello` })).rejects.toThrow('not a SHA-256');
    await expect(ask({ document: 'hello', checksum: `The SHA-256 checksum is ${sum}_00` })).rejects.toThrow('not a SHA-256');
    await expect(ask({ document: 'hello', checksum: `The SHA-256 checksum is "${sum}/00"` })).rejects.toThrow('not a SHA-256');
    await expect(ask({ document: 'MD5', checksum: `The "MD5" checksum is ${createHash('sha256').update('MD5').digest('hex')}` })).rejects.toThrow('says MD5');
    await expect(ask({ document: 'MD5', checksum: `Its MD5 checksum is ${createHash('sha256').update('MD5').digest('hex')}` })).rejects.toThrow('says MD5');
    await expect(ask({ document: 'hello', checksum: 'Is this text unchanged?' })).rejects.toThrow('not a SHA-256');
    expect(await ask({ document: `see ${sum}`, checksum: `Is "see ${sum}" unchanged? Its MD5 is 5d41402abc4b2a76b9719d911017c592` })).toMatchObject({ status: 'altered' });
  });
  it('says what is missing instead of guessing', async () => {
    expect((await ask({ document: 'A PDF with a notary seal' })).status).toBe('undetermined');
    const login = 'query_id=AA&user=%7B%22id%22%3A1%7D&auth_date=1798460000&hash=ab';
    const a = await ask({ document: login });
    expect(a).toMatchObject({ status: 'not_accepted', genuine: null });
    expect(JSON.stringify(a)).not.toContain('user%22');
  });
  it('does not take one signer for another, or an odd contract for a wallet', async () => {
    const reply = JSON.stringify({ result: { signature: 'A'.repeat(86), address: wallet.toRawString(), timestamp: Number(time), domain: 'a.example', payload: { type: 'text', text: 'x' } } });
    await expect(ask({ document: reply, signer: '0x55fe93a11013cd7fc0523178b46bff5fd8c8fa19' })).rejects.toThrow('not a TON address');
    const a = await signed({ document: reply, signature: '', signer: '', domain: '', timestamp: '', checksum: '' }, async () => 'unknown', undefined, now);
    expect(a.genuine).toBeNull();
    expect((await ask({ document: '{"proof":{"domain":{"value":{"toString":null}},"signature":"' + 'A'.repeat(86) + '"}}', signer: wallet.toString() })).genuine).toBeNull();
    await expect(ask({ document: 'abc', checksum: 'sha512:ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad' })).rejects.toThrow('SHA512');
    await expect(ask({ document: 'abc', checksum: 'sha224:ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad' })).rejects.toThrow('SHA224');
    await expect(ask({ document: reply.replace('"x"', '7') })).rejects.toThrow('must be a text');
  });
});
