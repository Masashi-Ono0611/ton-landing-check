import { X509Certificate, createHash, verify, constants, type KeyObject } from 'node:crypto';
import { AATL } from './aatl';
import { EUTL } from './eutl';
import { InputError } from './errors';

/**
 * A signed PDF names the bytes that its signature covers. Three things go wrong with "the signature is valid":
 * bytes can be added after the signed part, anybody can write any name into a certificate, and a signature says nothing about the text.
 */
type Node = { tag: number; from: number; to: number; body: number; end: number; kids: Node[] };
/** One DER or BER value. `to` is the end with its two closing zeros, `end` is the end of the content. */
function node(b: Buffer, at: number, limit = b.length, depth = 0): Node {
  if (depth > 40 || at + 2 > limit) throw new Error('bad ASN.1');
  const tag = b[at]!;
  if ((tag & 31) === 31) throw new Error('bad ASN.1 tag');
  let p = at + 1, len = b[p++]!;
  const open = len === 0x80;
  if (open && !(tag & 32)) throw new Error('bad ASN.1 length');
  if (!open && len > 0x80) { let n = len & 127; if (n > 4 || p + n > limit) throw new Error('bad ASN.1 length'); len = 0; while (n--) len = len * 256 + b[p++]!; }
  const body = p, stop = open ? limit : body + len, kids: Node[] = [];
  if (stop > limit) throw new Error('bad ASN.1 end');
  if (!(tag & 32)) return { tag, from: at, to: stop, body, end: stop, kids };
  while (p < stop) {
    if (open && b[p] === 0 && b[p + 1] === 0) return { tag, from: at, to: p + 2, body, end: p, kids };
    const k = node(b, p, stop, depth + 1); kids.push(k); p = k.to;
  }
  if (open) throw new Error('bad ASN.1: no end');
  return { tag, from: at, to: stop, body, end: stop, kids };
}
const hex = (b: Buffer, n: Node | undefined) => (n ? b.subarray(n.body, n.end).toString('hex') : '');
const HASH: Record<string, string> = { '608648016503040201': 'sha256', '608648016503040202': 'sha384', '608648016503040203': 'sha512', '2b0e03021a': 'sha1' };
/** The name of a signature method can fix the hash. */
const METHOD: Record<string, string> = { '2a864886f70d010105': 'sha1', '2a864886f70d01010b': 'sha256', '2a864886f70d01010c': 'sha384', '2a864886f70d01010d': 'sha512', '2a8648ce3d0401': 'sha1', '2a8648ce3d040302': 'sha256', '2a8648ce3d040303': 'sha384', '2a8648ce3d040304': 'sha512' };
const MESSAGE_DIGEST = '2a864886f70d010904', SIGNING_TIME = '2a864886f70d010905', PSS = '2a864886f70d01010a', TIME_TOKEN = '2a864886f70d010910020e';
const octets = (b: Buffer, n: Node): Buffer => (n.kids.length ? Buffer.concat(n.kids.map((k) => octets(b, k))) : b.subarray(n.body, n.end));

type Trust = 'Adobe Approved Trust List' | 'European Union Trusted Lists' | null;
export type PdfSignature = {
  covers: number; after: number; digest_ok: boolean; signature_ok: boolean; hash: string;
  signer: string; issuer: string; root: string; self_signed: boolean; trusted: Trust; claimed_time: string | null; /** From a time service on a trust list. */ proven_time: string | null; in_validity: boolean; expired: boolean;
};
const name = (dn: string) => { const get = (k: string) => new RegExp(`^${k}=(.+)$`, 'm').exec(dn)?.[1]; return (get('CN') ?? get('O') ?? dn.replace(/\n/g, ', ')).replace(/[\u0000-\u001f\u007f<>]/g, ' ').slice(0, 100); };

/** The parts of a certificate that must fit byte by byte. */
function parts(c: X509Certificate) {
  const b = Buffer.from(c.raw), k = node(b, 0).kids[0]!.kids, o = k[0]!.tag === 0xa0 ? 1 : 0, raw = (n: Node) => b.subarray(n.from, n.to);
  const ext = (oid: string) => { const e = k.find((x) => x.tag === 0xa3)?.kids[0]?.kids.find((x) => hex(b, x.kids[0]) === oid); return e ? octets(b, e.kids.at(-1)!) : null; };
  // A critical rule that we cannot follow, such as a limit on names, means that the path is not proven.
  const strange = (k.find((x) => x.tag === 0xa3)?.kids[0]?.kids ?? []).some((x) => x.kids.length === 3 && b[x.kids[1]!.body] !== 0 && !['551d0f', '551d13', '551d20', '551d25', '551d1f'].includes(hex(b, x.kids[0]))) || !!ext('551d1e');
  const basic = ext('551d13'), rule = basic ? node(basic, 0).kids : [], length = rule.find((x) => x.tag === 2), id = ext('551d0e'), use = ext('551d0f'), bits = use ? octets(use, node(use, 0)) : null, special = ext('551d25');
  return { strange, serial: hex(b, k[o]!), issuer: raw(k[o + 2]!), subject: raw(k[o + 4]!), below: length ? parseInt(hex(basic!, length), 16) : Infinity, id: id ? octets(id, node(id, 0)) : null,
    // Allowed uses: a signer needs "digital signature" or "non-repudiation", and an authority needs "sign certificates". The first byte only counts unused bits.
    signs: !bits || !!((bits[1] ?? 0) & 0xc0), issues: !bits || !!((bits[1] ?? 0) & 0x04),
    // A certificate only for web servers, web clients, programs, time stamps or status answers is not for documents.
    stamps: !!special && node(special, 0).kids.some((x) => hex(special, x) === '2b06010505070308'),
    documents: !special || node(special, 0).kids.some((x) => !['2b06010505070301', '2b06010505070302', '2b06010505070303', '2b06010505070308', '2b06010505070309'].includes(hex(special, x))) };
}
let roots: X509Certificate[] | null = null, eu: Set<string> | null = null;
/** Follows the certificates in the file up to a root of the trust list, and checks each signature, date and allowed length on the way. */
function climb(leaf: X509Certificate, inside: X509Certificate[], when: number, service = false): { top: X509Certificate; trusted: Trust } {
  roots ??= AATL.flatMap((c) => { try { return [new X509Certificate(Buffer.from(c, 'base64'))]; } catch { return []; } });
  eu ??= new Set(EUTL);
  const pins = new Set(roots.map((c) => c.fingerprint256)), alive = (c: X509Certificate) => Date.parse(c.validFrom) <= when && when <= Date.parse(c.validTo);
  let top = leaf;
  if (parts(leaf).strange || !parts(leaf).signs || !(service || parts(leaf).documents)) return { top, trusted: null };
  for (let above = 0; above < 8; above++) {
    if (pins.has(top.fingerprint256)) return { top, trusted: 'Adobe Approved Trust List' };
    if ((above || service) && eu.has(Buffer.from(top.fingerprint256.replace(/:/g, ''), 'hex').toString('base64'))) return { top, trusted: 'European Union Trusted Lists' };
    const from = parts(top).issuer;
    // `above` counts the authorities between this issuer and the signer.
    const up = [...roots, ...inside].find((c) => { try { return c.fingerprint256 !== top.fingerprint256 && c.ca && alive(c) && parts(c).subject.equals(from) && (pins.has(c.fingerprint256) || !parts(c).strange) && parts(c).issues && parts(c).below >= above && top.verify(c.publicKey); } catch { return false; } });
    if (!up) break;
    top = up;
  }
  return { top, trusted: null };
}

/** Reads one CMS message and checks its only signer. `plain` is the signed content when it is not inside the message. */
function check(der: Buffer, top: Node, plain: (inner: Buffer | null) => Buffer[]) {
  const signed = top.kids[1]?.kids[0];
  if (hex(der, top.kids[0]) !== '2a864886f70d010702' || !signed) throw new Error('the signature has another format');
  const certs = (signed.kids.find((k) => k.tag === 0xa0)?.kids ?? []).filter((k) => k.tag === 0x30).flatMap((k) => { try { return [new X509Certificate(der.subarray(k.from, k.to))]; } catch { return []; } });
  const info = signed.kids.at(-1)?.tag === 0x31 ? signed.kids.at(-1)!.kids : [];
  if (info.length !== 1) throw new Error('the signature does not have exactly one signer');
  const f = info[0]!.kids, sid = f[1]!, hash = HASH[hex(der, f[2]!.kids[0])];
  if (!hash) throw new Error('the signature uses a hash that we do not know');
  const attrs = f[3]?.tag === 0xa0 ? f[3] : null, rest = f.slice(attrs ? 4 : 3), alg = rest[0]!, value = octets(der, rest[1]!);
  // Two authorities can use the same serial number, so the name of the issuer must fit too.
  const cert = certs.find((x) => { try { const p = parts(x); return sid.tag === 0x30 ? p.serial === hex(der, sid.kids[1]) && p.issuer.equals(der.subarray(sid.kids[0]!.from, sid.kids[0]!.to)) : !!p.id?.equals(octets(der, sid)); } catch { return false; } });
  if (!cert) throw new Error('the certificate of the signer is not in the file');
  const box = signed.kids[2]?.kids[1]?.kids[0], inner = box ? octets(der, box) : null, content = plain(inner), digest = content.reduce((h, x) => h.update(x), createHash(hash)).digest();
  const attr = (oid: string) => attrs?.kids.filter((k) => hex(der, k.kids[0]) === oid) ?? [], md = attr(MESSAGE_DIGEST);
  // With attributes, the signature covers them, and one of them holds the hash of the content.
  const digest_ok = attrs ? md.length === 1 && octets(der, md[0]!.kids[1]!.kids[0]!).equals(digest) : true;
  const message = attrs ? Buffer.concat([Buffer.from([0x31]), der.subarray(attrs.from + 1, attrs.to)]) : Buffer.concat(content);
  const key: KeyObject = cert.publicKey, method = hex(der, alg.kids[0]), pss = method === PSS;
  let signature_ok = false;
  try { signature_ok = verify(METHOD[method] ?? hash, message, pss ? { key, padding: constants.RSA_PKCS1_PSS_PADDING, saltLength: constants.RSA_PSS_SALTLEN_AUTO } : key, value); } catch { throw new Error('the signature uses a method that we cannot check'); }
  // This method has settings of its own. We know only the usual ones, so a failure is not a proof of a change.
  if (pss && digest_ok && !signature_ok) throw new Error('the signature uses a method that we cannot check');
  return { type: hex(der, signed.kids[2]?.kids[0]), cert, certs, inner, value, attr, digest_ok, signature_ok: digest_ok && signature_ok, hash: METHOD[method] === 'sha1' ? 'sha1' : hash, open: rest.slice(2).flatMap((k) => k.kids) };
}
const clock = (raw: string) => { const m = /^(\d{2}|\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(?:\.\d+)?Z$/.exec(raw); return m ? Date.parse(`${m[1]!.length === 2 ? (Number(m[1]) < 50 ? '20' : '19') + m[1] : m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}Z`) : NaN; };
/** The time that a time service on a trust list gave to this signature, or null. It proves that the signature existed then. */
function stamped(der: Buffer, open: Node[], value: Buffer): number | null {
  try {
    const token = open.find((k) => hex(der, k.kids[0]) === TIME_TOKEN)?.kids[1]?.kids[0];
    if (!token) return null;
    const c = check(der, token, (inner) => { if (!inner) throw new Error('the signature is empty'); return [inner]; }), t = node(c.inner!, 0).kids, imprint = t[2]!.kids, alg = HASH[hex(c.inner!, imprint[0]!.kids[0])], at = clock(c.inner!.subarray(t[4]!.body, t[4]!.end).toString('latin1'));
    if (!c.signature_ok || c.type !== '2a864886f70d0109100104' || c.hash === 'sha1' || !alg || alg === 'sha1' || t[4]!.tag !== 0x18 || Number.isNaN(at) || !createHash(alg).update(value).digest().equals(octets(c.inner!, imprint[1]!)) || !parts(c.cert).stamps) return null;
    return Date.parse(c.cert.validFrom) <= at && at <= Date.parse(c.cert.validTo) && climb(c.cert, c.certs, at, true).trusted ? at : null;
  } catch { return null; }
}

/** `null` for a time stamp of the whole file: it shows when, and not who. */
function one(file: Buffer, r: number[], place: number, now: number): PdfSignature | null {
  const [a, b, c, d] = r as [number, number, number, number];
  if (a !== 0 || b <= 0 || c <= b || d < 0 || c + d > file.length || file[b] !== 0x3c || file[c - 1] !== 0x3e) throw new Error('the signed range is not well formed');
  // The gap must be the signature of the same PDF object that names the range, and nothing else.
  const base = Math.max(0, b - 100_000), blank = (s: string) => s.replace(/\((?:\\[^]|[^\\()])*\)/g, (x) => ' '.repeat(x.length)), before = blank(file.subarray(base, b).toString('latin1')), open = [...before.matchAll(/\d[\s\0]+\d+[\s\0]+obj(?![a-z])/g)].at(-1), from = open ? base + open.index : -1, stop = file.indexOf('endobj', c);
  if (from < 0 || stop < 0 || before.slice(from - base).includes('endobj') || /\d[\s\0]+obj(?![a-z])/.test(blank(file.subarray(c, stop).toString('latin1')))) throw new Error('the signed range does not belong to the signature');
  if (!/\/Contents\s*$/.test(file.subarray(Math.max(0, b - 30), b).toString('latin1')) || place < from || place > stop) throw new Error('the signed range does not belong to the signature');
  if (file.subarray(from, b).includes('ETSI.RFC3161') || file.subarray(c, stop).includes('ETSI.RFC3161')) return null;
  const text = file.subarray(b + 1, c - 1).toString('latin1').replace(/\s+/g, '');
  if (!/^([0-9a-fA-F]{2})+$/.test(text)) throw new Error('the signature is not hex');
  const der = Buffer.from(text, 'hex'), top = node(der, 0);
  if (der.subarray(top.to).some((x) => x)) throw new Error('the signature has other bytes behind it');
  // The usual form signs the bytes of the file. An older form puts the SHA-1 value of the file inside, and signs that value.
  const kind = /\/SubFilter\s*\/([\w.]+)/.exec(before.slice(from - base) + file.subarray(c, stop).toString('latin1'))?.[1] ?? '', range = [file.subarray(0, b), file.subarray(c, c + d)];
  const s = check(der, top, (inner) => { if (!(inner ? kind === 'adbe.pkcs7.sha1' : /^(adbe\.pkcs7|ETSI\.CAdES)\.detached$/.test(kind))) throw new Error('the signature has another format'); return inner ? [inner] : range; });
  const { cert, certs } = s, digest_ok = s.digest_ok && (!s.inner || s.inner.equals(range.reduce((h, x) => h.update(x), createHash('sha1')).digest()));
  const t = s.attr(SIGNING_TIME)[0]?.kids[1]?.kids[0], time = t ? clock(der.subarray(t.body, t.end).toString('latin1')) : NaN, proof = s.signature_ok ? stamped(der, s.open, s.value) : null;
  const at = proof ?? (Number.isNaN(time) ? now : time), { top: root, trusted } = climb(cert, certs, at);
  return {
    covers: b + d, after: file.length - (c + d), digest_ok, signature_ok: digest_ok && s.signature_ok, hash: s.inner ? 'sha1' : s.hash, signer: name(cert.subject), issuer: name(cert.issuer), root: name(root.subject), self_signed: cert.subject === cert.issuer, trusted,
    claimed_time: Number.isNaN(time) ? null : new Date(time).toISOString(), proven_time: proof === null ? null : new Date(proof).toISOString(), in_validity: Date.parse(cert.validFrom) <= at && at <= Date.parse(cert.validTo), expired: Date.parse(cert.validTo) < now,
  };
}

export type PdfReport = { signatures: PdfSignature[]; problems: string[]; stamps: number };
export function pdf(file: Buffer, now = Date.now()): PdfReport {
  if (!file.subarray(0, 1024).includes('%PDF-')) throw new InputError('This is not a PDF.');
  const out: PdfReport = { signatures: [], problems: [], stamps: 0 }, text = file.toString('latin1');
  for (const m of [...text.matchAll(/\/ByteRange\s*\[\s*(\d{1,10})\s+(\d{1,10})\s+(\d{1,10})\s+(\d{1,10})\s*\]/g)].slice(0, 12)) {
    try { const s = one(file, m.slice(1, 5).map(Number), m.index, now); if (s) out.signatures.push(s); else out.stamps++; } catch (e) { out.problems.push(/^the (signature|signed|certificate)/.test((e as Error).message) ? (e as Error).message : 'the signature cannot be read'); }
  }
  return out;
}
