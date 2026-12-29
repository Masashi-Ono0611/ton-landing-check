import { X509Certificate, createHash, createPublicKey, type KeyObject } from 'node:crypto';

/** A question can hold everything in one text: the document, its hash, the signature and the public key. This reads those parts and tests them. */
export type Pasted = { document: string; also: string[]; signature: Buffer | null; key: KeyObject | null; cert: X509Certificate | null; digest: string | null; pss: boolean | null; bad: string | null };

const b64 = (s: string) => Buffer.from(s.replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/'), 'base64');
const bytes = (s: string) => { const t = s.replace(/\s+/g, ''); return /^(?:0x)?(?:[0-9a-f]{2})+$/i.test(t) ? Buffer.from(t.replace(/^0x/i, ''), 'hex') : b64(t); };
const pem = (body: string, kind: string) => `-----BEGIN ${kind}-----\n${body.replace(/\s+/g, '').match(/.{1,64}/g)!.join('\n')}\n-----END ${kind}-----\n`;
/** A raw Ed25519 key in the wrapping that a library reads. */
const ed25519 = (raw: Buffer) => createPublicKey({ key: Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), raw]), format: 'der', type: 'spki' });

/** Base64 often comes in lines of 64 or 76 signs. A following part counts when it cannot be a word. */
const joined = (text: string, from: number, first: string) => {
  let out = first, at = from + first.length, size = first.length; if (size !== 64 && size !== 76) return out;
  for (;;) { const m = /^\s+([A-Za-z0-9+/_-]+={0,2})(?![A-Za-z0-9+/_=:-])/.exec(text.slice(at)); if (!m || m[1]!.length > size || !(m[1]!.length === size || /[\d+/=]/.test(m[1]!))) return out; out += m[1]; at += m[0].length; if (m[1]!.length < size) return out; }
};
export function readPasted(text: string, given = ''): Pasted | null {
  const block = /-----BEGIN ((?:RSA )?PUBLIC KEY|CERTIFICATE)-----([A-Za-z0-9+/=\s\\n]+?)-----END \1-----/.exec(text);
  const fence = /```([^]*?)```/.exec(text)?.[1] ?? null, loose = given && !/-----BEGIN |\bsignature\b[^:=<>]{0,80}[:=]/i.test(given) ? given : /\b(?:document|text|message)\b[^:<>\n]{0,60}:\s*([^]*?)\s*(?=\bsignature\b|\bpublic key\b|-----BEGIN )/i.exec(given || text)?.[1] ?? '';
  const quoted = /<<<?([^]*?)>>>?/.exec(text)?.[1] ?? fence;
  const rest = (block ? text.replace(block[0], ' ') : text).replace(quoted ?? '\0', ' ');
  const token = '((?:0x)?[0-9a-fA-F]{64,}|[A-Za-z0-9+/_-]{40,}={0,2})', after = (name: string) => new RegExp(`\\b${name}\\b[^:=<>]{0,80}[:=]\\s*["'\`]?${token}`, 'i').exec(rest);
  const hit = after('signature'), sig = hit && joined(rest, hit.index + hit[0].length - hit[1]!.length, hit[1]!), raw = block ? null : after('(?:public[ _-]?key|pubkey|verif(?:ying|ication)[ _-]?key)')?.[1] ?? null;
  if (!sig || !(block || raw)) return null;
  const digest = /\bsha-?256\b[^0-9a-f<>]{0,40}((?:0x)?[0-9a-f]{64})(?![0-9a-f])/i.exec(rest)?.[1]?.toLowerCase().replace(/^0x/, '') ?? null;
  let key: KeyObject | null = null, cert: X509Certificate | null = null, bad: string | null = null;
  try {
    if (block) { const p = pem(block[2]!.replace(/\\n/g, ''), block[1]!); if (block[1] === 'CERTIFICATE') { cert = new X509Certificate(p); key = cert.publicKey; } else key = createPublicKey(p); }
    else { const k = bytes(raw!); key = k.length === 32 ? ed25519(k) : createPublicKey({ key: k, format: 'der', type: 'spki' }); }
  } catch { bad = 'the public key'; }
  return { document: quoted ?? loose, also: fence !== null && quoted === fence ? [fence.replace(/^\w*\n/, ''), fence.replace(/^\w*\n/, '').replace(/\n$/, '')] : [], signature: bytes(sig), key, cert, digest: digest && sig.toLowerCase().replace(/^0x/, '') !== digest ? digest : null, pss: /\bpss\b/i.test(rest) ? true : /pkcs/i.test(rest) ? false : null, bad };
}

/** ECDSA from the DER form to the two plain numbers that WebCrypto wants. */
export function plainEc(sig: Buffer, size: number): Buffer | null {
  if (sig.length === 2 * size) return sig;
  if (sig[0] !== 0x30) return null;
  let at = sig[1]! & 0x80 ? 2 + (sig[1]! & 0x7f) : 2; const out: Buffer[] = [];
  for (let k = 0; k < 2; k++) { if (sig[at] !== 2) return null; const n = sig[at + 1]!, v = sig.subarray(at + 2, at + 2 + n); at += 2 + n; const t = v.subarray(Math.max(0, v.findIndex((x) => x !== 0))); if (t.length > size) return null; out.push(Buffer.concat([Buffer.alloc(size - t.length), t])); }
  return Buffer.concat(out);
}
/** `deep` tries each length of the salt, which a signature with RSA-PSS does not tell. */
export type Tester = (data: Buffer, deep?: boolean) => Promise<string | null>;
const CURVE: Record<string, [string, number]> = { prime256v1: ['P-256', 32], 'P-256': ['P-256', 32], secp384r1: ['P-384', 48], 'P-384': ['P-384', 48], secp521r1: ['P-521', 66], 'P-521': ['P-521', 66] };
/** Tests with WebCrypto, because the verify() of node:crypto does not work for these keys in a Worker. Null: we cannot test this kind of key. */
export async function tester(p: Pasted): Promise<Tester | null> {
  const { key, signature } = p; if (!key || !signature) return null;
  const type = key.asymmetricKeyType, spki = new Uint8Array(key.export({ type: 'spki', format: 'der' }) as Buffer), load = (a: object) => crypto.subtle.importKey('spki', spki, a as never, false, ['verify']), sig = (b: Buffer) => new Uint8Array(b);
  type Way = { name: string; run: (d: Uint8Array) => Promise<boolean> }; const ways: Way[] = [], rare: Way[] = [];
  if (type === 'ed25519') { if (signature.length !== 64) return null; const k = await load({ name: 'Ed25519' }); ways.push({ name: 'Ed25519', run: (d) => crypto.subtle.verify({ name: 'Ed25519' }, k, sig(signature), d as never) }); }
  else if (type === 'ec') {
    const c = CURVE[String((key.export({ format: 'jwk' }) as { crv?: string }).crv)]; if (!c) return null;
    const raw = plainEc(signature, c[1]), k = await load({ name: 'ECDSA', namedCurve: c[0] }); if (!raw) return null;
    for (const h of ['SHA-256', 'SHA-384', 'SHA-512']) ways.push({ name: `ECDSA with ${h}`, run: (d) => crypto.subtle.verify({ name: 'ECDSA', hash: h }, k, sig(raw), d as never) });
  } else if (type === 'rsa' && signature.length !== Math.ceil((key.asymmetricKeyDetails?.modulusLength ?? 8 * signature.length) / 8)) return null;
  else if (type === 'rsa') for (const h of ['SHA-256', 'SHA-384', 'SHA-512']) {
    if (p.pss !== true) { const k = await load({ name: 'RSASSA-PKCS1-v1_5', hash: h }); ways.push({ name: `RSA (PKCS #1 v1.5) with ${h}`, run: (d) => crypto.subtle.verify({ name: 'RSASSA-PKCS1-v1_5' }, k, sig(signature), d as never) }); }
    if (p.pss !== false) { const k = await load({ name: 'RSA-PSS', hash: h }), most = signature.length - Number(h.slice(4)) / 8 - 2; const usual = [...new Set([Number(h.slice(4)) / 8, most, 20, 16, 0])].filter((x) => x >= 0), run = (salt: number) => (d: Uint8Array) => crypto.subtle.verify({ name: 'RSA-PSS', saltLength: salt }, k, sig(signature), d as never); for (const x of usual) ways.push({ name: `RSA-PSS with ${h}`, run: run(x) }); for (let x = 0; x <= most; x++) if (!usual.includes(x)) rare.push({ name: `RSA-PSS with ${h}`, run: run(x) }); }
  } else return null;
  return async (data, deep) => { for (const w of deep ? rare : ways) if (await w.run(new Uint8Array(data))) return w.name; return null; };
}

/** A question often loses its line ends. Then a space before a capital letter can have been one. */
export function* forms(text: string): Generator<{ text: string; note: string }> {
  yield { text, note: '' };
  const t = text.trim(); if (t !== text) yield { text: t, note: ' without the spaces around it' };
  if (/\\n/.test(t)) yield { text: t.replace(/\\r/g, '\r').replace(/\\n/g, '\n'), note: ' with "\\n" read as a line end' };
  if (/\n/.test(t)) yield { text: t.replace(/\r?\n/g, '\r\n'), note: ' with the line ends of Windows' };
  if (t.includes('\r\n')) yield { text: t.replace(/\r\n/g, '\n'), note: ' with plain line ends' };
  const spots = [...t.matchAll(/ (?=[A-Z])/g)].map((m) => m.index); if (t.includes('\n') || !spots.length || spots.length > 10) return;
  for (let bits = 1; bits < 2 ** spots.length; bits++) { const c = t.split(''); spots.forEach((at, i) => { if (bits & (1 << i)) c[at] = '\n'; }); yield { text: c.join(''), note: ' with the line ends that the question lost' }; }
}
export const sha256 = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex');
