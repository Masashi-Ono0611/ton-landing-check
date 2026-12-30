/*
 * Content credentials (C2PA) in a JPEG: was the file changed after it was signed?
 * Three locks hang on each other. The hash of the picture stands in an assertion, the hash of each assertion stands in the claim, and the claim is signed.
 * We calculate all three. We do not judge who holds the key: a signature can be right and still come from anybody.
 */
export type Seal = { state: 'intact' | 'broken' | 'not_checked'; why: string; signer: string | null; picture?: boolean };
type Box = { type: string; label: string; at: number; end: number; kids: Box[] };
const latin = (b: Uint8Array) => { let s = ''; for (const x of b) s += String.fromCharCode(x); return s; };
const u32 = (b: Uint8Array, i: number) => ((b[i]! << 24) | (b[i + 1]! << 16) | (b[i + 2]! << 8) | b[i + 3]!) >>> 0;
const join = (...p: Uint8Array[]) => { const r = new Uint8Array(p.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of p) { r.set(x, i); i += x.length; } return r; };
const equal = (a: Uint8Array, b: unknown) => b instanceof Uint8Array && a.length === b.length && a.every((x, i) => x === b[i]);

/** The JUMBF block of a JPEG, which can be spread over many APP11 segments. */
export function jumbf(b: Uint8Array): Uint8Array | null {
  const parts: { box: number; no: number; head: Uint8Array; body: Uint8Array }[] = [];
  for (let i = 2; i + 4 <= b.length && b[i] === 0xff;) {
    const m = b[i + 1]!; if (m === 0xda || m === 0xd9) break; const n = (b[i + 2]! << 8) | b[i + 3]!, end = i + 2 + n; if (n < 2 || end > b.length) break;
    if (m === 0xeb && n > 18 && b[i + 4] === 0x4a && b[i + 5] === 0x50) parts.push({ box: (b[i + 6]! << 8) | b[i + 7]!, no: u32(b, i + 8), head: b.subarray(i + 12, i + 20), body: b.subarray(i + 20, end) });
    i = end;
  }
  if (!parts.length) return null; const mine = parts.filter((p) => p.box === parts[0]!.box).sort((x, y) => x.no - y.no); return join(mine[0]!.head, ...mine.map((p) => p.body));
}
export function boxes(b: Uint8Array, at = 0, end = b.length, deep = 0): Box[] {
  const out: Box[] = [];
  while (at + 8 <= end && out.length < 300) {
    const n = u32(b, at) || end - at, stop = at + n, type = latin(b.subarray(at + 4, at + 8)); if (n < 8 || stop > end) break;
    const box: Box = { type, label: '', at, end: stop, kids: type === 'jumb' && deep < 8 ? boxes(b, at + 8, stop, deep + 1) : [] }, d = box.kids[0];
    if (d?.type === 'jumd' && b[d.at + 24]! & 2) { let z = d.at + 25; while (z < d.end && b[z]) z++; box.label = latin(b.subarray(d.at + 25, z)); }
    out.push(box); at = stop;
  }
  return out;
}
/** CBOR, only what a claim uses. */
export function cbor(b: Uint8Array): unknown {
  let i = 0;
  const go = (deep: number): unknown => {
    if (deep > 30 || i >= b.length) throw new RangeError('cbor'); const c = b[i++]!, major = c >> 5, low = c & 31, open = low === 31;
    let n = low; if (low >= 24 && low <= 27) { const k = 1 << (low - 24); if (i + k > b.length) throw new RangeError('cbor'); if (major === 7 && k > 1) { i += k; return null; } n = 0; for (let j = 0; j < k; j++) n = n * 256 + b[i++]!; }
    const more = (x: number) => { if (!open) return x < n; if (i >= b.length) throw new RangeError('cbor'); if (b[i] !== 0xff) return true; i++; return false; };
    if (major === 0) return n; if (major === 1) return -1 - n;
    if (major === 2 || major === 3) { let r: Uint8Array; if (open) { const p: Uint8Array[] = []; for (let x = 0; more(x); x++) { const y = go(deep + 1); p.push(y instanceof Uint8Array ? y : new TextEncoder().encode(String(y))); } r = join(...p); } else { if (i + n > b.length) throw new RangeError('cbor'); r = b.subarray(i, i += n); } return major === 2 ? r : new TextDecoder().decode(r); }
    if (major === 4) { const r: unknown[] = []; for (let x = 0; more(x); x++) r.push(go(deep + 1)); return r; }
    if (major === 5) { const r = new Map<unknown, unknown>(); for (let x = 0; more(x); x++) { const k = go(deep + 1); r.set(k, go(deep + 1)); } return r; }
    if (major === 6) return go(deep + 1); return low === 20 ? false : low === 21 ? true : null;
  };
  return go(0);
}
const HASH: Record<string, string> = { sha256: 'SHA-256', sha384: 'SHA-384', sha512: 'SHA-512' };
const digest = async (alg: string, b: Uint8Array) => new Uint8Array(await crypto.subtle.digest(alg, b as BufferSource));
/** One DER element: where its content starts and where it ends. */
const der = (b: Uint8Array, at: number) => { let n = b[at + 1]!, i = at + 2; if (n & 128) { const k = n & 127; n = 0; for (let j = 0; j < k; j++) n = n * 256 + b[i++]!; } if (i + n > b.length) throw new RangeError('der'); return { tag: b[at]!, at, body: i, end: i + n }; };
/** The public key and the name of the holder in an X.509 certificate. */
export function certificate(b: Uint8Array): { key: Uint8Array; name: string | null } {
  const tbs = der(b, der(b, 0).body), kids: ReturnType<typeof der>[] = []; for (let i = tbs.body; i < tbs.end && kids.length < 12;) { const k = der(b, i); kids.push(k); i = k.end; }
  if (kids[0]!.tag === 0xa0) kids.shift(); const subject = kids[4]!, key = kids[5]!; let name: string | null = null, org: string | null = null;
  for (let i = subject.body; i < subject.end;) { const set = der(b, i), pair = der(b, set.body), oid = der(b, pair.body), v = der(b, oid.end), id = latin(b.subarray(oid.body, oid.end)), t = new TextDecoder().decode(b.subarray(v.body, v.end)); if (id === '\x55\x04\x03') name = t; if (id === '\x55\x04\x0a') org = t; i = set.end; }
  return { key: b.subarray(key.at, key.end), name: org ?? name };
}
/** A key that is marked "only for PSS" is a normal RSA key with another label, and WebCrypto takes only the normal label. */
const plainKey = (k: Uint8Array) => {
  const all = der(k, 0), id = der(k, all.body), oid = der(k, id.body); if (latin(k.subarray(oid.body, oid.end)) !== '\x2a\x86\x48\x86\xf7\x0d\x01\x01\x0a') return k;
  const inner = join(Uint8Array.of(0x30, 13, 6, 9, 0x2a, 0x86, 0x48, 0x86, 0xf7, 13, 1, 1, 1, 5, 0), k.subarray(id.end, all.end)), n = inner.length; return join(n < 128 ? Uint8Array.of(0x30, n) : n < 256 ? Uint8Array.of(0x30, 0x81, n) : Uint8Array.of(0x30, 0x82, n >> 8, n & 255), inner);
};
const head = (major: number, n: number) => (n < 24 ? Uint8Array.of((major << 5) | n) : n < 256 ? Uint8Array.of((major << 5) | 24, n) : n < 65536 ? Uint8Array.of((major << 5) | 25, n >> 8, n & 255) : Uint8Array.of((major << 5) | 26, n >>> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255));
const bytes = (x: Uint8Array) => join(head(2, x.length), x);
const ALG: Record<string, [RsaHashedImportParams | EcKeyImportParams | { name: string }, RsaPssParams | EcdsaParams | { name: string }]> = Object.fromEntries([[256, 32, -37, -7, 'P-256'], [384, 48, -38, -35, 'P-384'], [512, 64, -39, -36, 'P-521']].flatMap(([h, salt, ps, es, curve]) => [
  [String(ps), [{ name: 'RSA-PSS', hash: `SHA-${h}` }, { name: 'RSA-PSS', saltLength: salt }]], [String(es), [{ name: 'ECDSA', namedCurve: curve }, { name: 'ECDSA', hash: `SHA-${h}` }]]])) as never;
ALG['-8'] = [{ name: 'Ed25519' }, { name: 'Ed25519' }];

export async function seal(file: Uint8Array): Promise<Seal | null> {
  const no = (why: string): Seal => ({ state: 'not_checked', why, signer: null });
  try {
    const j = jumbf(file); if (!j) return null; const store = boxes(j).find((x) => x.label === 'c2pa'), last = store?.kids.filter((x) => x.type === 'jumb').at(-1); if (!last) return null;
    const inside = (x: Box | undefined) => { const c = x?.kids.find((k) => k.type === 'cbor'); return c ? j.subarray(c.at + 8, c.end) : null; };
    const claimBox = last.kids.find((x) => /^c2pa\.claim(?:\.v2)?$/.test(x.label)), raw = inside(claimBox), signed = inside(last.kids.find((x) => x.label === 'c2pa.signature')), shelf = last.kids.find((x) => x.label === 'c2pa.assertions')?.kids ?? [];
    if (!raw || !signed) return no('the credential has no claim or no signature that we can read');
    const claim = cbor(raw) as Map<string, unknown>, alg = String(claim.get('alg') ?? 'sha256'), links = ['assertions', 'created_assertions', 'gathered_assertions'].flatMap((k) => (Array.isArray(claim.get(k)) ? claim.get(k) as Map<string, unknown>[] : []));
    const broken: string[] = []; let signer: string | null = null, right: boolean | null = null, data = 0;
    const sign = cbor(signed) as [Uint8Array, Map<unknown, unknown>, unknown, Uint8Array], guarded = sign[0].length ? cbor(sign[0]) as Map<unknown, unknown> : new Map(), chain = guarded.get(33) ?? sign[1].get(33) ?? guarded.get('x5chain') ?? sign[1].get('x5chain'), first = (Array.isArray(chain) ? chain[0] : chain) as Uint8Array | undefined, how = ALG[String(guarded.get(1))];
    if (first && how) {
      const cert = certificate(first); signer = cert.name;
      right = await crypto.subtle.importKey('spki', plainKey(cert.key) as BufferSource, how[0], false, ['verify']).then((k) => crypto.subtle.verify(how[1], k, sign[3] as BufferSource, join(head(4, 4), head(3, 10), new TextEncoder().encode('Signature1'), bytes(sign[0]), bytes(new Uint8Array()), bytes(raw)) as BufferSource)).catch(() => null);
      if (right === false) broken.push('the signature does not fit the claim');
    }
    for (const l of links) {
      const name = String(l.get('url') ?? '').split('/').at(-1)!, box = shelf.find((x) => x.label === name), h = HASH[String(l.get('alg') ?? alg)]; if (!h) continue;
      if (!box) { broken.push(`the part "${name}" is missing`); continue; }
      if (!equal(await digest(h, j.subarray(box.at + 8, box.end)), l.get('hash'))) broken.push(`the part "${name}" was changed after the claim was made`);
    }
    for (const x of shelf.filter((k) => /^c2pa\.hash\.data(?:__\d+)?$/.test(k.label))) {
      const m = cbor(inside(x)!) as Map<string, unknown>, h = HASH[String(m.get('alg') ?? alg)]; if (!h) continue; const skip = ((m.get('exclusions') ?? []) as Map<string, number>[]).map((e) => [e.get('start') ?? 0, e.get('length') ?? 0] as const).sort((a, b) => a[0] - b[0]);
      const keep: Uint8Array[] = []; let at = 0; for (const [s, n] of skip) { if (s > at) keep.push(file.subarray(at, s)); at = Math.max(at, s + n); } keep.push(file.subarray(at)); data++;
      if (!equal(await digest(h, join(...keep)), m.get('hash'))) broken.push('the bytes of the picture are not the ones that were signed');
    }
    if (broken.length) return { state: 'broken', why: broken.slice(0, 3).join('; '), signer, picture: broken.some((x) => x.startsWith('the bytes of the picture')) };
    if (right !== true || !data) return no(right !== true ? 'the kind of its signature is not one that we can calculate' : 'the credential holds no hash of the whole file');
    return { state: 'intact', why: 'the hash of the picture, the hashes of all parts and the signature fit', signer };
  } catch { return no('the credential is not built in a way that we can read'); }
}
