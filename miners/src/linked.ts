import { createHash } from 'node:crypto';
import { InputError } from './errors';
import { pdf, type PdfSignature } from './pdf';

export type File = { bytes: Buffer; type: string; host: string; hops: number };
export type Load = (url: string) => Promise<File | string>;
const MAX = 15_000_000;

/** Only public web addresses. A private address cannot be reached from the network of Cloudflare anyway. */
function address(text: string): URL {
  let u: URL;
  try { u = new URL(text); } catch { throw new InputError('The link in "document" is not a web address.'); }
  const h = u.hostname.replace(/\.$/, '');
  if (!/^https?:$/.test(u.protocol) || u.port || u.username || u.password || !h.includes('.') || /^[\d.]+$|^\[|(^|\.)(localhost|local|internal|test|invalid|example|onion)$|\.ton-direct-miners\.workers\.dev$/.test(h)) throw new InputError('The link in "document" is not a public address that can be read.');
  return u;
}
/** A text means that the file could not be read, and says why. */
export const load: Load = async (start) => {
  let u = address(start);
  const signal = AbortSignal.timeout(25_000);
  try {
    for (let hops = 0; hops <= 5; hops++) {
      const res = await fetch(u.href, { redirect: 'manual', signal, headers: { accept: 'application/pdf, */*;q=0.5', 'user-agent': 'ton-landing-check/1.0 (+https://github.com/Masashi-Ono0611/ton-landing-check)' } });
      const next = [301, 302, 303, 307, 308].includes(res.status) && res.headers.get('location');
      if (next) { await res.body?.cancel(); u = address(new URL(next, u).href); continue; }
      if (!res.ok) { await res.body?.cancel(); return `the server answered HTTP ${res.status}`; }
      const reader = res.body?.getReader(), parts: Uint8Array[] = [];
      let size = 0;
      while (reader) { const { done, value } = await reader.read(); if (done) break; parts.push(value); size += value.length; if (size > MAX) { await reader.cancel(); return `the file is larger than ${MAX / 1e6} MB`; } }
      return { bytes: Buffer.concat(parts), type: (res.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase(), host: u.hostname, hops };
    }
    return 'the link has more than 5 redirects';
  } catch (e) {
    if (e instanceof InputError) throw e;
    return (e as Error).name === 'TimeoutError' ? 'the server did not send the file within 25 seconds' : 'the connection failed';
  }
};

/** The one link in a text, or null. An archive link holds a second address inside, and that is still one link. */
export function linkIn(text: string): string | null {
  const all = [...new Set((text.match(/https?:\/\/[^\s"'<>`“”‘’]+/gi) ?? []).map((u) => u.replace(/[).,;:!?\]}]+$/, '')))];
  return all.length === 1 ? all[0]! : null;
}

const bytes = (n: number) => `${n.toLocaleString('en-US')} bytes`;
const LIMITS = 'Not checked: whether the certificate was revoked, and whether what the document says is true.';
export type Finding = { status: string; genuine: boolean | null; kind: string; answer: string; more: object };

export async function linked(url: string, sum: string | null, get: Load = load, now = Date.now()): Promise<Finding> {
  const f = await get(url);
  if (typeof f === 'string') return { status: 'undetermined', genuine: null, kind: 'linked file', answer: `Not checked: ${f}. Nothing can be said about a document that we could not read.`, more: {} };
  const sha256 = createHash('sha256').update(f.bytes).digest('hex'), size = f.bytes.length;
  const head = `We read ${bytes(size)} from ${f.host}. SHA-256: ${sha256}.`;
  const out = (status: string, genuine: boolean | null, kind: string, answer: string, more: object = {}): Finding => ({ status, genuine, kind, answer: `${answer} ${head}`, more: { sha256, bytes: size, read_from: f.host, ...more } });
  if (sum) {
    const alg = ({ 64: 'sha256', 128: 'sha512', 96: 'sha384', 40: 'sha1', 32: 'md5' } as Record<number, string>)[sum.length]!, real = createHash(alg).update(f.bytes).digest('hex');
    if (real !== sum) return out('altered', false, 'checksum of a linked file', `The file behind this link is not the one that the ${alg.toUpperCase()} value was made from: its value is ${real}.`, { checksum_matches: false });
  }
  const same = sum ? ' The checksum that you gave fits this file.' : '', more = sum ? { checksum_matches: true } : {};
  if (!f.bytes.subarray(0, 1024).includes('%PDF-')) return out('undetermined', null, 'linked file', `Not proven: this is not a PDF${f.type ? ` (the server says ${f.type.slice(0, 60)})` : ''}, and it holds no signature that we can test.${same} That a page is on ${f.host} shows only who runs the site.`, more);
  const { signatures, problems } = pdf(f.bytes, now);
  if (!signatures.length) return out('undetermined', null, 'PDF', problems.length ? `Not proven: the PDF has a signature, but ${problems[0]}.${same}` : `Not proven: this PDF has no digital signature inside. Most PDFs have none, so this does not show that it is forged. A seal or a written signature is only a picture.${same}`, more);
  const broken = signatures.find((s) => !s.signature_ok);
  const s: PdfSignature = signatures.reduce((x, y) => (y.after < x.after ? y : x));
  const show = { signer: s.signer, issuer: s.issuer, trust_root: s.root, signing_time: s.proven_time ?? s.claimed_time, time_proven: !!s.proven_time, signed_bytes: s.covers, bytes_after_signature: s.after, signatures: signatures.length, signature_valid: s.signature_ok, root_on_trust_list: !!s.trusted, trust_list: s.trusted, hash: s.hash, revocation_checked: false, ...more };
  if (broken) return out('altered', false, 'signed PDF', `Changed: ${broken.digest_ok ? 'the signature does not fit the key of' : 'the signed bytes are not the ones signed by'} "${broken.signer}". At least one byte in the signed part is different.${same}`, { ...show, signature_valid: false });
  // Every viewer allows an end of line after the last signature.
  const extra = s.after > 0 && !/^\r?\n?$/.test(f.bytes.subarray(size - s.after).toString('latin1'));
  const who = `"${s.signer}" (certificate from ${s.issuer})`, utc = (t: string) => `${t.slice(0, 19).replace('T', ' ')} UTC`, clock = s.proven_time ? ` A time service on a trust list saw this signature at ${utc(s.proven_time)}.` : s.claimed_time ? ` The signer gives the time ${utc(s.claimed_time)}, and no trusted service confirms it.` : ' It gives no time that we could confirm.';
  const fits = `the signature of ${who} is valid for ${bytes(s.covers)}`;
  if (extra) return out('added_after_signing', null, 'signed PDF', `Not proven for the whole file: ${fits}, but ${bytes(s.after)} came after it and no signature covers them. They can be harmless, such as a time stamp, and they can also change what the page shows. A viewer can still say "signature valid".${same}`, show);
  if (!s.trusted) return out('unknown_signer', null, 'signed PDF', `Not proven who signed: ${fits}, and nothing was changed since. But ${s.self_signed ? 'the signer made the certificate alone' : s.root === s.signer ? `the certificate of the issuer "${s.issuer}" is not in the file, and it is not on the Adobe trust list` : `the root "${s.root}" is not on the two trust lists of PDF readers that we know (Adobe and the European Union)`}, and anybody can write any name into such a certificate.${same}`, show);
  if (!s.in_validity) return out('undetermined', null, 'signed PDF', `Not proven: ${fits}, but ${s.proven_time || s.claimed_time ? 'at that time the certificate was not valid' : 'the certificate is not valid today, and nothing shows that the file was signed while it was'}.${clock}${same}`, show);
  // Nobody can make a second file for a signature that exists. But who prepares both files before the signing can.
  const old = s.hash === 'sha1', late = s.expired && !s.proven_time, weak = old || late;
  return out(old ? 'genuine_weak_hash' : late ? 'genuine_time_unproven' : 'genuine', true, 'signed PDF', `${weak ? 'Likely authentic' : 'Authentic'}: ${fits}, which is the whole file${s.after ? ' without its last line end' : ''}.${clock} The certificate leads to "${s.root}", which is on the ${s.trusted} that PDF readers use.${old ? ' The weak point: it uses SHA-1. Somebody who prepared the file before it was signed could have made a second file with the same signature.' : ''}${late ? ' The weak point: the certificate has ended since, and only the signer says that the file was signed before that. Somebody who got the old key later could write any time.' : ''}${same} Check that this is the signer that you expect. ${LIMITS}`, show);
}
