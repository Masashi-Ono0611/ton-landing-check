import { createHash } from 'node:crypto';
import { Address } from '@ton/core';
import { signVerify } from '@ton/crypto';
import { recoverMessageAddress } from 'viem';
import { EVM_ADDRESS, findTonAddress } from './chains';
import { evm } from './evm';
import { InputError } from './errors';
import { MethodError, parseTonAddress, withTon } from './ton';
import type { Answer } from './services';
import { forms, readPasted, sha256, tester } from './pasted';
import { linked, linkIn, load, type Load } from './linked';

export type SignedQuery = { document: string; signature: string; signer: string; domain: string; timestamp: string; checksum: string; /** The whole request, when there is one. */ question?: string };
/** Reads the public key that controls a wallet. `off` means that the owner has switched the key off (wallet v5 can do that). */
export type KeyOf = (wallet: Address) => Promise<{ key: Buffer; off: boolean } | 'unknown' | null>;

/**
 * Code hashes of the usual wallets: v5r1, v4r2 and v3r2 (each seen at work on chain, December 2026).
 * Any contract can answer get_public_key with a key that does not control its coins, so an unknown contract proves nothing.
 */
const WALLETS = new Set(['20834b7b72b112147e1b2fb457b84e74d1a30f04f737d4f62a668e9552d2b72f', 'feb5ff6820e2ff0d9483e7e0d62c817d846789fb4ae580c878866d959dabd5c0', '84dafa449f98a6987789ba232358072bc0f76dc4524002a5d0918b9a75d2d599']);

const sha = (...b: Uint8Array[]) => createHash('sha256').update(Buffer.concat(b)).digest();
const utf8 = (s: string) => Buffer.from(s, 'utf8');
const u32 = (n: number, little = false) => { const b = Buffer.alloc(4); if (little) b.writeUInt32LE(n); else b.writeUInt32BE(n); return b; };
const u64 = (n: bigint, little = false) => { const b = Buffer.alloc(8); if (little) b.writeBigUInt64LE(n); else b.writeBigUInt64BE(n); return b; };
const place = (a: Address) => { const w = Buffer.alloc(4); w.writeInt32BE(a.workChain); return Buffer.concat([w, a.hash]); };
const PREFIX = Buffer.from([0xff, 0xff]);

/** What a wallet signs for TON Connect "signData" with text or bytes (ton-connect/spec/rpc.md). */
export const signDataHash = (a: Address, domain: string, time: bigint, kind: 'txt' | 'bin', data: Buffer) =>
  sha(PREFIX, utf8('ton-connect/sign-data/'), place(a), u32(utf8(domain).length), utf8(domain), u64(time), utf8(kind), u32(data.length), data);

/** What a wallet signs for a TON Connect sign-in, "ton_proof" (ton-connect/spec/connect.md). Here the numbers are little-endian. */
export const proofHash = (a: Address, domain: string, time: bigint, payload: string) =>
  sha(PREFIX, utf8('ton-connect'), sha(utf8('ton-proof-item-v2/'), place(a), u32(utf8(domain).length, true), utf8(domain), u64(time, true), utf8(payload)));

export function signatureBytes(text: string): Buffer {
  const t = text.trim();
  if (/^(0x)?([0-9a-fA-F]{2}){64,65}$/.test(t)) return Buffer.from(t.replace(/^0x/, ''), 'hex');
  if (/^[\w+/-]{86,88}={0,2}$/.test(t)) return Buffer.from(t.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
  throw new InputError('"signature" is not a 64 or 65 byte signature in hex or base64.');
}

const readKey: KeyOf = (wallet) => withTon(async (ton) => {
  const st = (await ton.state(wallet)).state?.storage.state;
  if (st?.type !== 'active') return null;
  if (!st.state.code || !WALLETS.has(st.state.code.hash().toString('hex'))) return 'unknown';
  try {
    const key = (await ton.get(wallet, 'get_public_key')).readBigNumber();
    const allowed = await ton.get(wallet, 'is_signature_allowed').then((r) => r.readBoolean(), (e) => { if (e instanceof MethodError) return true; throw e; });
    return { key: Buffer.from(key.toString(16).padStart(64, '0'), 'hex'), off: !allowed };
  } catch (e) {
    if (e instanceof MethodError) return null;
    throw e;
  }
});

const record = (v: unknown): Record<string, any> | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, any>) : null);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const seconds = (v: unknown): bigint | null => { const t = typeof v === 'number' ? String(v) : str(v); return /^\d{9,11}$/.test(t) ? BigInt(t) : null; };

type ByContract = (address: `0x${string}`, text: string, signature: `0x${string}`) => Promise<'accepted' | 'refused' | 'no contract' | 'not read'>;
const askContract: ByContract = async (address, text, signature) => {
  try {
    const node = evm('ethereum'), code = await node.getCode({ address });
    if (!code || code === '0x') return 'no contract';
    if (await node.verifyMessage({ address, message: text, signature })) return 'accepted';
    return code.startsWith('0xef0100') ? 'no contract' : 'refused'; // 0xef0100 is a normal account that borrows code, so its own key decides too
  } catch { return 'not read'; }
};

/** Wallet data has its own rules below. */
const tonLike = (q: SignedQuery) => /^\s*\{/.test(q.document) || !!findTonAddress(q.signer) || EVM_ADDRESS.test(q.signer);

export async function signed(q: SignedQuery, keyOf: KeyOf = readKey, byContract: ByContract = askContract, now = Date.now(), get: Load = load): Promise<Answer> {
  if (q.document.length > 20_000) throw new InputError('"document" is too long.');
  // "consisting of precisely three uppercase ASCII letters ABC with no newline": the count and the letters must agree.
  if (!q.document && !/\bUTF-?(?:16|32)|\bUCS-?\d|\bEBCDIC\b|\bbase-?64\b|\bhex\w*|\bwith (?:an? |the )?(?:BOM|byte order mark)\b/i.test(q.question ?? '') && /\b[0-9a-f]{32,128}\b/i.test(q.checksum || q.question || '')) { const w = /\b(?:exactly|precisely|only|just)\s+(?:the\s+)?(one|two|three|four|five|six|seven|eight|nine|ten|\d{1,2})\s+(?:(?:upper|lower)[- ]?case\s+|ASCII\s+|plain\s+)*(?:letters?|characters?|digits?)\s*[:,]?\s+([A-Za-z0-9]{1,40})\b/i.exec(q.question ?? ''), n = w ? ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'].indexOf(w[1]!.toLowerCase()) + 1 || Number(w[1]) : 0; if (w && w[2]!.length === n && !/\b(?:followed by|ending with|plus|and) (?:a |one )?(?:newline|line feed|line break)\b/i.test(q.question!)) q = { ...q, document: w[2]!, checksum: q.checksum || q.question! }; }
  // "contains exactly the lowercase ASCII letters bar without spaces": no count, so the sentence must say where the text ends.
  if (!q.document && !/\bUTF-?(?:16|32)|\bUCS-?\d|\bEBCDIC\b|\bencod\w*|\bbase-?64\b|\bhex\w*/i.test(q.question ?? '') && /\b[0-9a-f]{32,128}\b/i.test(q.checksum || q.question || '')) { const w = [...(q.question ?? '').matchAll(/\b(?:exactly|precisely|only|just)\s+(?:the\s+)?(?:(?:(upper|lower)[- ]?case|ASCII|plain)\s+)+(?:letters?|characters?|digits?|text|word)\s*:?\s+([A-Za-z0-9]{1,40})(?=,?\s+(?:without|with no|and no|and nothing)\b)/gi)]; if (w.length === 1 && !/\b(?:followed by|ending with|plus|and) (?:a |one )?(?:newline|line feed|line break)\b/i.test(q.question!) && (!/lower/i.test(w[0]![0]) || w[0]![2] === w[0]![2]!.toLowerCase()) && (!/upper/i.test(w[0]![0]) || w[0]![2] === w[0]![2]!.toUpperCase())) q = { ...q, document: w[0]![2]!, checksum: q.checksum || q.question! }; }
  const as_of = new Date(now).toISOString();
  const out = (status: string, genuine: boolean | null, kind: string, answer: string, more: object = {}): Answer =>
    ({ status, genuine, kind, ...more, source: 'computed from the data sent, and for TON wallets from the public key in the wallet contract. Only for an Ethereum contract wallet, the hash of the text and the signature go to a public node, because the contract itself must check them', as_of, answer });
  const age = (t: bigint) => Math.floor(now / 1000) - Number(t);
  const when = (t: bigint) => `${new Date(Number(t) * 1000).toISOString().slice(0, 19).replace('T', ' ')} UTC`;
  const NOT_MORE = 'A valid signature shows who signed and that nothing changed. It does not show that the words are true.';

  // 1. Telegram Mini App login data. It works as a login, so a service that asks for it teaches people to give it away.
  if (/(^|&|\?|#)auth_date=\d/.test(q.document) && /(^|&)(signature|hash)=/.test(q.document)) {
    return out('not_accepted', null, 'Telegram Mini App login data', 'Not checked, on purpose: this text lets anybody who holds it sign in as that user until the bot treats it as expired. Never send it to another service, and do not store it. The bot can check it at home, without its secret token: remove "hash" and "signature", sort the other fields, join them with line ends under the line "<bot id>:WebAppData", and test the Ed25519 "signature" with the public key that Telegram publishes at core.telegram.org/bots/webapps. Then refuse data with an old "auth_date".');
  }

  // The same with the address of an Ethereum wallet in place of the key.
  const long = /(?<![0-9a-z])0x[0-9a-f]{130}(?![0-9a-z])/i.exec(q.checksum)?.[0], from = [...new Set([...q.checksum.matchAll(/(?<![0-9a-z])0x[0-9a-f]{40}(?![0-9a-z])/gi)].map((m) => m[0].toLowerCase()))], inside = /<<<?([^]*?)>>>?/.exec(q.checksum)?.[1] ?? q.document;
  if (long && from.length === 1 && inside && !q.signature && !q.signer) for (const f of forms(inside)) { const by = await recoverMessageAddress({ message: f.text, signature: long as `0x${string}` }).catch(() => null); if (by?.toLowerCase() === from[0]) { q = { ...q, document: f.text, signature: long, signer: from[0]!, checksum: '' }; break; } }
  if (long && from.length === 1 && inside && !q.signature && !q.signer) q = { ...q, document: inside, signature: long, signer: from[0]!, checksum: '' };
  // The whole question can stand in one field: the document between << and >>, its hash, the signature and the public key.
  const tagged = (name: string, v: string) => (/\s/.test(v.trim()) || !v.trim() ? v : `${name}: ${v}`), all = [q.checksum, tagged('Signature', q.signature), tagged('Public key', q.signer), q.document].filter((v, i, l) => v.trim() && l.indexOf(v) === i).join('\n');
  const p = tonLike(q) ? null : readPasted(all, q.document);
  if (p) {
    const kind = 'signature with its public key', who = p.cert ? ` The certificate names ${clean(p.cert.subject.replace(/\n/g, ' '))}, given out by ${p.cert.issuer === p.cert.subject ? 'itself, so nobody else confirms that name' : clean(p.cert.issuer.replace(/\n/g, ' '))}, valid from ${new Date(p.cert.validFrom).toISOString().slice(0, 10)} to ${new Date(p.cert.validTo).toISOString().slice(0, 10)}. We did not follow the chain or ask if it was withdrawn.` : '';
    if (p.bad || !p.key) return out('undetermined', null, kind, 'Not checked: the public key in the question could not be read. Send it as PEM, or as 32 bytes in hex for Ed25519.');
    if (!p.document) return out('undetermined', null, kind, 'Not checked: the signed text was not found. Put it between << and >>.');
    const test = await tester(p).catch((e) => { console.log(`key not usable: ${e instanceof Error ? e.name : 'error'}`); return null; });
    if (!test) return out('undetermined', null, kind, 'Not checked: the signature has a length or a form that does not fit this kind of key, so it may be cut off, or we cannot test this kind. That is no sign of a forgery. RSA, ECDSA on P-256, P-384 and P-521, and Ed25519 work.');
    let found: { text: string; note: string; by: string } | null = null, hashed: string | null = null;
    const all_ = [p.document, ...p.also].flatMap((d, i, l) => (l.indexOf(d) === i ? [...forms(d)] : [])), deep: typeof all_ = all_.slice(0, 1);
    for (const f of all_) { if (p.digest && sha256(f.text) === p.digest) { hashed = f.note || ' as it stands'; deep.push(f); } const by = await test(Buffer.from(f.text, 'utf8')); if (by) { found = { ...f, by }; break; } }
    if (!found) for (const f of deep) { const by = await test(Buffer.from(f.text, 'utf8'), true); if (by) { found = { ...f, by }; break; } }
    const day = /no (?:trusted )?time-?\s?stamp|claims? signing on|signed on|signing date/i.test(all) ? ' The date of signing is only a claim: a signature holds no proof of its time without a stamp from a trusted time service.' : '', money = /bank|iban|account|payment|payee|invoice|treasury/i.test(all) ? ' Do not change payment details because of this alone. Call the partner on a number that you already had.' : '';
    if (found) return out('genuine', true, kind, `The signature is valid: ${found.by}, made with the private key of the given public key, over exactly this text (${utf8(found.text).length} bytes, SHA-256 ${sha256(found.text)})${found.note}. Nothing in it was changed after the signing. What this does not prove is who holds the key: it came together with the message, and a stranger can make a key too. Compare it with the key that you got from the signer by another way.${who}${day}${money}`, { computed: sha256(found.text), checksum_matches: p.digest ? sha256(found.text) === p.digest : null });
    return out('altered', false, kind, `Not genuine: the signature does not fit this text and this public key. ${p.digest ? (hashed ? `The SHA-256 of the text${hashed === ' as it stands' ? '' : hashed} is the one given, so the text is whole, and the signature or the key is wrong.` : `The SHA-256 of the text as it reached us is ${sha256(p.document)}, not ${p.digest}, so the text itself was changed.`) : 'The text was changed, or another key made the signature.'} One different space or line end is enough for that.${who}${day}${money}`, { computed: sha256(p.document), checksum_matches: p.digest ? !!hashed : null });
  }

  // The official question gives "the document, or a link to it". A signature for a text that holds a link is a question about the text.
  const link = q.signature.trim() || /^\s*\{/.test(q.document) ? null : linkIn(q.document);
  if (link) {
    const sums = new Set([...`${q.checksum} ${q.document}`.replaceAll(link, ' ').matchAll(/(?<![0-9a-z])(?:0x)?([0-9a-f]{128}|[0-9a-f]{96}|[0-9a-f]{64}|[0-9a-f]{40}|[0-9a-f]{32})(?![0-9a-z])/gi)].map((m) => m[1]!.toLowerCase()));
    if (sums.size > 1) throw new InputError('The question holds more than one checksum. Send only the one that belongs to the document.');
    const f = await linked(link, [...sums][0] ?? null, get, now);
    return { ...out(f.status, f.genuine, f.kind, f.answer, f.more), source: 'the file behind the link, the certificates inside it, and the trust lists of PDF readers (Adobe and European Union)' };
  }

  let whole: Record<string, any> | null = null;
  if (/^\s*\{/.test(q.document)) try { whole = record(JSON.parse(q.document)); } catch { /* it is plain text */ }
  const result = record(whole?.result) ?? whole;

  // 2. and 3. TON Connect: a sign-in proof, or a signed text
  const proof = record(result?.proof) ?? (record(result?.domain) && result?.signature ? result : null);
  const tonSigner = findTonAddress(q.signer) ?? (typeof result?.address === 'string' ? result.address : null) ?? (typeof record(result?.account)?.address === 'string' ? result!.account.address : null);
  const isData = !proof && typeof result?.signature === 'string' && record(result?.payload) && result?.timestamp;
  if ((proof || isData) && q.signer.trim() && !findTonAddress(q.signer)) throw new InputError('"signer" is not a TON address, but the document was signed by a TON wallet.');
  if (proof || isData || (tonSigner && q.signature)) {
    const kind = proof ? 'TON Connect sign-in proof' : 'message signed by a TON wallet';
    if (!tonSigner) return out('undetermined', null, kind, 'Not checked: send "signer", the address of the TON wallet.');
    const wallet = parseTonAddress(tonSigner);
    if (q.signer && str(result?.address) && !parseTonAddress(str(result!.address)).equals(wallet)) return out('wrong_signer', false, kind, `Not genuine as claimed: the data names the wallet ${parseTonAddress(str(result!.address))}, not ${wallet}.`);
    const domain = str(proof ? record(proof.domain)?.value : isData ? result?.domain ?? q.domain : q.domain);
    const time = seconds(proof ? proof.timestamp : isData ? result!.timestamp : q.timestamp);
    const sig = signatureBytes(str(proof ? proof.signature : isData ? result!.signature : q.signature));
    if ((proof || isData) && q.signature.trim() && !signatureBytes(q.signature).equals(sig)) throw new InputError('"signature" is not the one inside "document". Send only one of them.');
    if ((proof || isData) && q.timestamp && seconds(q.timestamp) !== time) throw new InputError('"timestamp" is not the one inside "document". Send only one of them.');
    if (!domain || !time) return out('undetermined', null, kind, 'Not checked: a TON wallet signs the site name and the time together with the text. Send "domain" and "timestamp" as the wallet returned them.');
    const payload = isData ? record(result?.payload) : null; // otherwise the document itself is what was signed
    if (!proof && payload && !['text', 'binary'].includes(str(payload.type))) return out('undetermined', null, kind, 'Not checked: this service reads signed text and bytes, not signed cells.');
    // JSON can hold the number 7 where the wallet signed the text "7". That is another document.
    const field = proof ? proof.payload : payload ? (payload.type === 'binary' ? payload.bytes : payload.text) : q.document;
    if (typeof field !== 'string') throw new InputError('The signed part of "document" must be a text.');
    const isBytes = !proof && payload?.type === 'binary';
    const data = isBytes ? Buffer.from(field, 'base64') : utf8(field);
    if (isBytes && data.toString('base64').replace(/=+$/, '') !== field.replace(/=+$/, '').replace(/-/g, '+').replace(/_/g, '/')) throw new InputError('The signed bytes in "document" are not correct base64.');
    const hashes = proof ? [proofHash(wallet, domain, time, field)] : [signDataHash(wallet, domain, time, isBytes ? 'bin' : 'txt', data)];
    const owner = await keyOf(wallet);
    if (!owner) return out('undetermined', null, kind, `Not checked: ${wallet} gives no public key. A TON wallet gets its contract with its first outgoing payment, and until then the chain does not know its key.`);
    if (owner === 'unknown') return out('undetermined', null, kind, `Not checked: the contract at ${wallet} is not one of the usual wallets (v3r2, v4r2, v5r1). Any contract can publish a key, so its key does not prove who controls it.`);
    if (sig.length !== 64 || !hashes.some((h) => signVerify(h, sig, owner.key))) return out('altered', false, kind, `Not genuine: the signature does not fit this ${proof ? 'proof' : 'text'}, site, time and wallet ${wallet}. At least one of them was changed.`);
    if (owner.off) return out('key_switched_off', null, kind, `The signature fits the key of ${wallet}, but the owner has switched off signing with that key, so it no longer controls the wallet.`, { signer: wallet.toString() });
    const site = q.domain && q.domain.toLowerCase() !== domain.toLowerCase();
    if (site) return out('wrong_site', false, kind, `The signature is real, but the wallet signed it for the site "${clean(domain)}" and not for "${clean(q.domain)}". This is what a stolen sign-in looks like.`, { signer: wallet.toString() });
    return out('genuine', true, kind, `Genuine: the wallet ${wallet} signed ${proof ? 'this sign-in' : `these ${data.length} bytes${isBytes ? '' : ' of text'}`} for the site "${clean(domain)}" at ${when(time)}, and nothing in the signed part was changed. Anything else in the document was not signed. The signature does not end by itself: ${proof ? 'accept a sign-in only if it is fresh and holds the code that your server gave out' : 'check that the time is recent enough for you'}. ${NOT_MORE}`, { signer: wallet.toString(), domain: clean(domain), signed_at: when(time), age_seconds: age(time) });
  }

  // 4. Ethereum personal message
  const evmSigner = EVM_ADDRESS.exec(q.signer)?.[0];
  if (q.signature && evmSigner) {
    const evm = evmSigner;
    const kind = 'message signed by an Ethereum wallet', long = /^(0x)?((?:[0-9a-fA-F]{2}){1,2048})$/.exec(q.signature.trim())?.[2]; // several owners of one wallet sign more than 65 bytes
    const sig = long ? Buffer.from(long, 'hex') : signatureBytes(q.signature), hex = `0x${sig.toString('hex')}` as const;
    const by = sig.length === 65 ? await recoverMessageAddress({ message: q.document, signature: hex }).catch(() => null) : null;
    const same = by?.toLowerCase() === evm.toLowerCase();
    if (same) return out('genuine', true, kind, `Genuine: ${by} signed exactly this text. The signature holds no time and no site, so it can be used again. ${NOT_MORE}`, { signer: by });
    // A contract wallet decides by its own code (ERC-1271), so ask it before saying no. The same address can be a contract on another chain.
    const contract = await byContract(evm as `0x${string}`, q.document, hex);
    if (contract === 'accepted') return out('genuine', true, kind, `Genuine: the contract wallet ${evm} on Ethereum accepts this signature for exactly this text. ${NOT_MORE}`, { signer: evm });
    if (contract !== 'no contract') return out('undetermined', null, kind, contract === 'refused' ? `Not confirmed: ${evm} is a contract wallet on Ethereum, and it does not accept this signature now. The text was changed, or the owners of the wallet have changed since, or it was signed for another chain.` : 'Not confirmed: the signature does not fit the plain key of this address, and Ethereum could not be read to see if the address is a contract wallet.');
    return out('altered', false, kind, `Not genuine: the key of ${evm} did not sign this text. The text was changed, or somebody else signed. The address is not a contract wallet on Ethereum. Other chains were not checked.`);
  }

  // 5. Plain Ed25519
  if (q.signature && /^(0x)?[0-9a-fA-F]{64}$/.test(q.signer.trim())) {
    const sig = signatureBytes(q.signature);
    const ok = sig.length === 64 && signVerify(utf8(q.document), sig, Buffer.from(q.signer.trim().replace(/^0x/, ''), 'hex'));
    return out(ok ? 'genuine' : 'altered', ok, 'Ed25519 signature', ok ? `Genuine: the holder of this public key signed exactly this text. Whose key it is was not checked. ${NOT_MORE}` : 'Not genuine: this public key did not sign this text.');
  }

  // 6. A checksum
  // The network can put the whole question here. Then take the one value in it that has the length of a checksum.
  const sentence = q.checksum.trim().split(/\s+/).length > 2;
  // The question can quote the document, which can hold values and names of its own. Only the quotation is left out.
  const rest = ['""', "''", '“”', '``'].reduce((t, [open, close]) => (q.document && !/^(?:sha-?\d+|md5)$/i.test(q.document.trim()) ? t.replaceAll(open + q.document + close, ' "" ') : t), q.checksum);
  const values = new Set([...rest.matchAll(/(?<=^|[\s"'`“‘(\[:=])(?:0x)?([0-9a-f]{128}|[0-9a-f]{96}|[0-9a-f]{64}|[0-9a-f]{40}|[0-9a-f]{32})(?=["'`”’)\].,;:?!]*(?:\s|$))/gi)].map((m) => m[1].toLowerCase()));
  if (sentence && values.size > 1) throw new InputError('"checksum" holds more than one value. Send only the one that belongs to the document.');
  const names = new Set([...rest.matchAll(/\b(?:sha-?(?:1|256|384|512)|md5)\b/gi)].map((m) => m[0].toLowerCase().replace('-', '')));
  if (sentence && names.size > 1) throw new InputError('"checksum" names more than one kind of checksum. Send only the value.');
  const said = /^([a-z][a-z0-9-]*)\s*[:=\s]/i.exec(q.checksum.trim())?.[0];
  const label = sentence ? (names.size === 1 ? [...names][0] : undefined) : said?.toLowerCase().replace(/[^a-z0-9]/g, '');
  const sum = sentence ? ([...values][0] ?? 'none') : q.checksum.trim().slice(said?.length ?? 0).trim().toLowerCase().replace(/^0x/, '');
  if (sum && q.document) {
    const name = ({ 64: 'sha256', 128: 'sha512', 40: 'sha1', 32: 'md5', 96: 'sha384' } as Record<number, string>)[sum.length];
    if (!name || !/^[0-9a-f]+$/.test(sum)) throw new InputError('"checksum" is not a SHA-256, SHA-512, SHA-384, SHA-1 or MD5 value in hex.');
    if (label && label !== name) throw new InputError(`"checksum" says ${label.toUpperCase().slice(0, 20)}, but its length is that of ${name.toUpperCase()}. SHA-256, SHA-512, SHA-384, SHA-1 and MD5 can be checked.`);
    // "a file containing exactly one zero-valued byte, hexadecimal 00": the words describe the bytes, and are not the bytes.
    const one = /\b(?:exactly|only|just)\s+(?:one|a single|1)\s+(?:(zero|null|NUL)(?:-valued)?\s+byte|(?:(?:ASCII|space|tab|blank)\s+){0,2}byte\b[^.?!]{0,40}?\b(?:0x|hex(?:adecimal)?\s+)([0-9a-f]{2})\b)/i.exec(`${q.question ?? ''} ${q.document} ${q.checksum}`);
    if (one) { const b = one[1] ? 0 : parseInt(one[2]!, 16), h = createHash(name).update(new Uint8Array([b])).digest('hex'), hx = b.toString(16).padStart(2, '0'); return h === sum ? out('unchanged', null, 'checksum', `Yes, it matches: the ${name.toUpperCase()} of one byte with the value ${hx} (hex) is ${h}. That is the byte itself: an empty file and the character \"${b === 0 ? '0' : hx}\" have other checksums. This shows only that the bytes are the same, and not who made the file.`, { computed: h, checksum_matches: true }) : out('altered', false, 'checksum', `No: the ${name.toUpperCase()} of one byte with the value ${hx} (hex) is ${h}, not the value given.`, { computed: h, checksum_matches: false }); }
    const real = createHash(name).update(utf8(q.document)).digest('hex'), weak = name === 'sha1' || name === 'md5';
    // "A file containing zero bytes", said in the document itself and not only asked beside it: the words describe the file, and the value is the one that every empty file has.
    const size = /^\s*(?:an?\s+)?(?:zero|0|no|empty|nothing)(?:[- ]?(?:bytes?|length|file))*\s*$/i.test(q.document), told = size ? (/\b(?:word|words|literal\w*|text|string|characters?|letters?)\b/i.test(q.question ?? '') ? '' : `${/byte|length/i.test(q.document) ? q.document : ''} ${`${q.question ?? ''} ${q.checksum}`.replace(/\b(?:of|as|like|for|to|than)\s+(?:an?|the|any)\s+(?:\w+\s+)?(?:empty|zero-byte|zero-length)\b/gi, ' ')}`) : q.document;
    if (real !== sum && createHash(name).digest('hex') === sum && /\b(?:zero|0|no) bytes?\b|\bzero-(?:byte|length)\b|\b(?:is|was|completely|an?) empty\b/i.test(told) && !/\b(?:not|never|isn['’]t|wasn['’]t) (?:an? )?empty\b|\bnon-?empty\b/i.test(told)) return out('unchanged', null, 'checksum', `Yes, it matches: ${sum} is the ${name.toUpperCase()} of zero bytes, so every empty file has it. If your file really holds zero bytes, it is the file that the value stands for. One space or line end in it would give another value. This shows only that the bytes are the same: it does not show who made the file, or that it was meant to be empty.`, { computed: sum, checksum_matches: true });
    // "the lowercase ASCII alphabet abc... without a newline" came whole as the text. Equal values are no accident, so the part that has the given value is the text, if the words around it only describe it.
    const core = real === sum ? null : within(q.document, (t) => createHash(name).update(utf8(t)).digest('hex') === sum);
    // A text in quotation marks in the question that has exactly the given value is the text that is meant. Equal values are no accident.
    // Only when our own reading took the text out of the question: a document that the caller sends apart is the one to test.
    const asked_ = q.question ?? '', ours = !!asked_ && asked_.includes(q.document.trim()) && !/\b(?:original\w*|current\w*|my (?:copy|document|version)|edited|modified|now reads)\b/i.test(asked_), bareEnd = /\b(?:without|no|not?)\b[^.?!]{0,40}\b(?:newline|line[- ](?:break|feed|end\w*)|LF)\b/i.test(asked_);
    const marked = !ours ? [] : [...asked_.matchAll(/["“]([^"”]{1,2000})["”]|(?<![\p{L}\p{N}])['‘]([^'’]{1,2000})['’](?![\p{L}\p{N}])|`([^`]{1,2000})`/gu)].map((m) => m[1] ?? m[2] ?? m[3]!), line = marked.flatMap((t) => [{ t, end: '' }, ...(bareEnd ? [] : [{ t: `${t}\n`, end: ', with one line feed behind it' }])]).find((x) => createHash(name).update(utf8(x.t)).digest('hex') === sum), cited = real === sum || core || marked.includes(q.document) ? null : line ?? null;
    if (cited) return out('unchanged', null, 'checksum', `Yes, it matches: the ${name.toUpperCase()} of "${cited.t.length > 121 ? `${cited.t.slice(0, 120)}…` : cited.t.replace(/\n$/, '')}" (${utf8(cited.t).length} bytes, ${cited.end ? cited.end.slice(2) : 'without quotation marks and without a line end'}) is ${sum}, the value given.${weak ? ` But ${name.toUpperCase()} is broken: two different texts can share a value.` : ''} This shows only that the bytes are the same, and not who made the file.`, { computed: sum, checksum_matches: true });
    if (core) return out('unchanged', null, 'checksum', `Yes, it matches: the ${name.toUpperCase()} of "${core.length > 120 ? `${core.slice(0, 120)}…` : core}" (${utf8(core).length} bytes, no line end) is ${sum}, the value given.${weak ? ` But ${name.toUpperCase()} is broken: two different texts can share a value.` : ''} This shows only that the bytes are the same, and not who made the file.`, { computed: sum, checksum_matches: true });
    // Words of the question that describe a file are not the file: "exactly 64 lowercase letters a". A false alarm is worse than no answer, so only a text in quotation marks, a single word or a document that was sent apart is called changed.
    // "Precisely three uppercase letters ABD" names the letters themselves.
    const spelled = new RegExp(`\\b(?:letters?|characters?|digits?|word|text|string)\\s+${q.document.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'u').test(asked_);
    if (real !== sum && ours && !spelled && !marked.includes(q.document) && !marked.includes(q.document.trim()) && (/\b(?:contain\w*|consist\w*|holds?|made (?:up )?of|composed of|stores?)\b[^.?!]{0,90}\b(?:bytes?|letters?|characters?|digits?|lines?|rows?|zeros?|spaces?|values?)\b/i.test(asked_)) && !/\b(?:does|is|are|did|whether)\s+/i.test(asked_.slice(Math.max(0, asked_.indexOf(q.document.trim()) - 9), asked_.indexOf(q.document.trim())))) return out('undetermined', null, 'checksum', `Not compared: your question describes the file, and we could not rebuild its exact bytes from the words. So this says neither "unchanged" nor "changed". Hash the file itself, for example with "shasum -a 256 file", and compare the value letter by letter with the one that was given, or send the exact text in quotation marks.`);
    if (real !== sum) return out('altered', false, 'checksum', `Changed: the ${name.toUpperCase()} of this text is ${real}, not the value given. One different space or line end is enough for that.`, { computed: real, checksum_matches: false });
    return out('unchanged', null, 'checksum', `The text is the one that the ${name.toUpperCase()} value was made from.${weak ? ` But ${name.toUpperCase()} is broken: two different texts can share a value.` : ''} A checksum does not show who wrote it. Whoever can change the text can also change a checksum that is kept next to it. So this shows "unchanged", not "genuine".`, { computed: real, checksum_matches: true });
  }
  return out('undetermined', null, 'unknown', `Not checked: ${q.signature ? 'the signature came without a signer that can be checked' : 'there is no signature and no checksum here to test'}. A look, a seal picture or a name in the text proves nothing. Send the exact text with its signature and the signer (a TON or Ethereum address, or an Ed25519 public key), or with its checksum. For a PDF, the signature is inside the file, so open the file itself in a PDF program that checks signatures. This service cannot do that.`);
}

const KIND = '(?:text|string|words?|letters?|characters?|digits?|alphabet|phrase|sentence|line|message|bytes?)', SORT = '(?:the|an?|of|exactly|only|just|precisely|solely|lower-?case|upper-?case|ascii|utf-?8|plain|literal|english|latin|one|two|three|four|five|six|seven|eight|nine|ten|contain(?:s|ing)?|hold(?:s|ing)?)';
/** What may stand in front: a description that names a kind of text. What may stand behind: "without a newline", "and nothing else", or a quotation mark. */
const LEAD = new RegExp(`^\\s*(?:${SORT}\\s+){0,8}${KIND}(?:\\s+(?:is|are|reads?|says?))?\\s*:?\\s*["'“‘\`]?$`, 'i'), TAIL = /^["'”’`]?[\s.,;:!?]*(?:(?:(?:without|with no|and no|and nothing|not followed by)\b)(?:\s+(?:an?|any|else|trailing|final|added|extra|new ?lines?|line (?:breaks?|ends?|endings?|feeds?)|spaces?|quotes?|quotation marks?|or|and)\b)*[\s.]*)?$/i;
/** The run of words inside a text for which a test holds, when all other words only describe it. */
export function within(text: string, fits: (part: string) => boolean): string | null {
  if (text.length > 600) return null; const w = [...text.matchAll(/\S+/g)].slice(0, 60);
  for (let i = 0; i < w.length; i++) for (let j = w.length - 1; j >= i; j--) {
    if ((i === 0 ? j === w.length - 1 : !LEAD.test(text.slice(0, w[i]!.index))) || !TAIL.test(text.slice(w[j]!.index + w[j]![0].length))) continue;
    const part = text.slice(w[i]!.index, w[j]!.index + w[j]![0].length); for (const t of new Set([part, part.replace(/[.,;:!?]+$/, ''), part.replace(/^["'“‘`]+|["'”’`]+[.,;:!?]*$/g, '')])) if (t && fits(t)) return t;
  }
  return null;
}

/** Odd characters become a visible mark. Dropping them would show the name of another site. */
const clean = (s: string) => s.replace(/[^\p{L}\p{N}._:-]/gu, '\ufffd').slice(0, 253);
