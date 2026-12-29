import { generateKeyPairSync, sign, constants } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { privateKeyToAccount } from 'viem/accounts';
import { sha256 } from '../src/pasted';
import { signed } from '../src/signed';

const doc = 'Change of bank details BC-7: Veda Harbor Logistics\nNew account ending: 7741\nEffective: 2026-10-01';
const ask = (checksum: string, document = '') => signed({ document, signature: '', signer: '', domain: '', timestamp: '', checksum }, async () => null, async () => 'no contract', Date.UTC(2026, 11, 30));
const text = (d: string, sig: string, key: string, more = '') => `Treasury received this signed change of bank details, which claims signing on 2026-09-20 with no trusted timestamp. Document (UTF-8, ${Buffer.byteLength(d)} bytes, SHA-256 ${sha256(doc)}, no trailing newline): <<${d}>> Signature (${more}base64): ${sig} Public key (PEM): ${key} Is it authentic?`;

describe('a question that holds the text, the signature and the key', () => {
  const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 }), ec = generateKeyPairSync('ec', { namedCurve: 'P-256' }), ed = generateKeyPairSync('ed25519');
  const pem = (k: { export: (o: { type: 'spki'; format: 'pem' }) => string | Buffer }) => String(k.export({ type: 'spki', format: 'pem' }));
  const cases: [string, string, string][] = [
    ['RSA (PKCS #1 v1.5)', sign('sha256', Buffer.from(doc), rsa.privateKey).toString('base64'), pem(rsa.publicKey)],
    ['RSA-PSS', sign('sha256', Buffer.from(doc), { key: rsa.privateKey, padding: constants.RSA_PKCS1_PSS_PADDING, saltLength: 32 }).toString('base64'), pem(rsa.publicKey)],
    ['ECDSA', sign('sha256', Buffer.from(doc), ec.privateKey).toString('base64'), pem(ec.publicKey)],
    ['Ed25519', sign(null, Buffer.from(doc), ed.privateKey).toString('base64'), pem(ed.publicKey)],
  ];
  it.each(cases)('accepts %s, also when the question lost the line ends', async (name, sig, key) => {
    for (const d of [doc, doc.replaceAll('\n', ' '), doc.replaceAll('\n', '\\n')]) for (const k of [key, key.replaceAll('\n', ' ')]) {
      const a = await ask(text(d, sig, k)); expect(a).toMatchObject({ status: 'genuine', genuine: true, checksum_matches: true }); expect(a.answer).toContain(name); expect(a.answer).toMatch(/date of signing is only a claim[^]*Call the partner/);
    }
  });
  it('never calls a real signature forged because of its form', async () => {
    const e = sign(null, Buffer.from('Hello\nWorld'), ed.privateKey).toString('base64'), k = pem(ed.publicKey), wrapped = `${e.slice(0, 64)}\n${e.slice(64)}`;
    expect((await ask(`Document: <<Hello\nWorld>> Signature: ${wrapped}\nPublic key: ${k}`)).status).toBe('genuine');
    expect((await ask(`Text: \`\`\`Hello\nWorld\`\`\` Signature: ${e} Public key: ${k}`)).status).toBe('genuine');
    expect((await ask('', `Document: Hello\nWorld\nSignature: ${e}\nPublic key: ${k}`)).status).toBe('genuine');
    expect((await ask(`Document: <<Hello\nWorld>> Signature: ${e.slice(0, 60)} Public key: ${k}`)).status).toBe('undetermined');
    const w = sign(null, Buffer.from('Pay\r\nBob'), ed.privateKey).toString('base64'); expect((await ask(`Document: <<Pay\nBob>> Signature: ${w} Public key: ${k}`)).status).toBe('genuine');
    const odd = sign('sha256', Buffer.from(doc), { key: rsa.privateKey, padding: constants.RSA_PKCS1_PSS_PADDING, saltLength: 17 }).toString('base64'); expect((await ask(text(doc, odd, pem(rsa.publicKey)))).status).toBe('genuine');
  });
  it('says what is wrong', async () => {
    const [, sig, key] = cases[0]!, bad = doc.replace('7741', '7742');
    expect(await ask(text(bad, sig, key))).toMatchObject({ status: 'altered', genuine: false, checksum_matches: false });
    expect((await ask(text(doc, sig, cases[2]![2]))).status).toBe('undetermined'); // a signature of RSA cannot belong to a key of ECDSA
    const other = await ask(text(doc, sig, pem(generateKeyPairSync('rsa', { modulusLength: 2048 }).publicKey))); expect(other).toMatchObject({ status: 'altered', checksum_matches: true }); expect(other.answer).toContain('the signature or the key is wrong');
    expect((await ask(text(doc, sig, '-----BEGIN PUBLIC KEY----- AAAA -----END PUBLIC KEY-----'))).status).toBe('undetermined');
  });
  it('reads an Ethereum signature in a sentence', async () => {
    const me = privateKeyToAccount(`0x${'11'.repeat(32)}`), sig = await me.signMessage({ message: doc }), q = (d: string) => `Wallet ${me.address} signed <<${d}>>. Signature: ${sig}. Genuine?`;
    expect((await ask(q(doc))).status).toBe('genuine'); expect((await ask(q(doc.replaceAll('\n', ' ')))).status).toBe('genuine'); expect((await ask(q('Pay 5'))).status).toBe('altered');
  });
  it('reads a raw Ed25519 key in hex, and the document from its own field', async () => {
    const raw = ed.publicKey.export({ type: 'spki', format: 'der' }).subarray(-32).toString('hex'), sig = sign(null, Buffer.from(doc), ed.privateKey).toString('hex');
    expect((await ask(`Signature: ${sig}. Public key (Ed25519): ${raw}`, doc)).status).toBe('genuine');
    expect((await ask(`Signature: ${sig}. Public key (Ed25519): ${raw}`, `${doc}!`)).status).toBe('altered');
  });
});
