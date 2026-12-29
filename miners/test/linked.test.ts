import { execFileSync } from 'node:child_process';
import { X509Certificate, createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { AATL } from '../src/aatl';
import { linkIn, load, type Load } from '../src/linked';
import { pdf } from '../src/pdf';
import { signed } from '../src/signed';

const dir = mkdtempSync(join(tmpdir(), 'pdf-')), at = (f: string) => join(dir, f);
const ssl = (...a: string[]) => execFileSync('openssl', a, { cwd: dir, stdio: ['ignore', 'pipe', 'ignore'] });
const key = (id: string, cn: string) => ssl('req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', `${id}.key`, '-out', `${id}.pem`, '-days', '30', '-subj', `/O=Test/CN=${cn}`);
key('known', 'Known Office'); key('nobody', 'Government Publishing Office');
AATL.push(new X509Certificate(readFileSync(at('known.pem'))).raw.toString('base64'));

/** A small PDF with a real signature, in the way that PDF programs make one. */
function make(id: string, md = 'sha256', old = false): Buffer {
  const room = 8000, start = `%PDF-1.7\n1 0 obj\n<</Type/Sig/SubFilter/adbe.pkcs7.${old ? 'sha1' : 'detached'}/Reason(endobj 2 0 obj)/Contents`, range = '/ByteRange[0 AAAAAAAAAA BBBBBBBBBB CCCCCCCCCC]', tail = '>>\nendobj\n(Pay 100 dollars)\n%%EOF\n';
  const b = start.length, c = b + room + 2;
  const end = (range + tail).replace('AAAAAAAAAA', String(b).padEnd(10)).replace('BBBBBBBBBB', String(c).padEnd(10)).replace('CCCCCCCCCC', String((range + tail).length).padEnd(10));
  // The old form signs the SHA-1 value of the file, and keeps that value inside.
  writeFileSync(at('in.bin'), old ? createHash('sha1').update(start + end, 'latin1').digest() : start + end);
  const more = id !== 'known' && id !== 'nobody' ? ['-certfile', `${id}.more`] : [];
  ssl('cms', '-sign', '-binary', ...(old ? ['-nodetach'] : []), ...more, '-md', md, '-signer', `${id}.pem`, '-inkey', `${id}.key`, '-outform', 'DER', '-in', 'in.bin', '-out', 'out.der');
  return Buffer.from(`${start}<${readFileSync(at('out.der')).toString('hex').padEnd(room, '0')}>${end}`, 'latin1');
}
const ask = (bytes: Buffer | string, document = 'https://a.gov/x.pdf', checksum = '') =>
  signed({ document, signature: '', signer: '', domain: '', timestamp: '', checksum }, undefined, undefined, Date.now(), (async () => (typeof bytes === 'string' ? bytes : { bytes, type: 'application/pdf', host: 'a.gov', hops: 0 })) as Load);

/** A signer below two authorities. The file does not hold the root, as with many real ones. */
function chain(id: string, limit: string, use = '') {
  writeFileSync(at(`${id}.ca`), `basicConstraints=critical,CA:TRUE${limit}\n`); writeFileSync(at(`${id}.end`), `basicConstraints=CA:FALSE\n${use}`);
  const issue = (name: string, by: string, ext: string, serial: string) => { ssl('req', '-newkey', 'rsa:2048', '-nodes', '-keyout', `${name}.key`, '-out', `${name}.csr`, '-subj', `/CN=${name}`); ssl('x509', '-req', '-in', `${name}.csr`, '-CA', `${by}.pem`, '-CAkey', `${by}.key`, '-set_serial', serial, '-days', '20', '-extfile', ext, '-out', `${name}.pem`); };
  issue(`${id}-a`, 'known', `${id}.ca`, '7'); issue(`${id}-b`, `${id}-a`, `${id}.ca`, '7'); issue(id, `${id}-b`, `${id}.end`, '7');
  writeFileSync(at(`${id}.more`), Buffer.concat([readFileSync(at(`${id}-b.pem`)), readFileSync(at(`${id}-a.pem`))]));
}
chain('office', ''); chain('short', ',pathlen:0'); chain('letters', '', 'keyUsage=critical,keyEncipherment\n'); chain('server', '', 'extendedKeyUsage=serverAuth\n');

describe('a linked document', () => {
  const good = make('known');
  it('accepts a whole signed file and nothing else', async () => {
    expect(await ask(good)).toMatchObject({ status: 'genuine', genuine: true, signer: 'Known Office', bytes_after_signature: 0, revocation_checked: false });
    const changed = Buffer.from(good); changed.write('900', changed.indexOf('100 dollars'));
    expect(await ask(changed)).toMatchObject({ status: 'altered', genuine: false });
    // The signature stays valid, and the new part can show another amount.
    const added = await ask(Buffer.concat([good, Buffer.from('2 0 obj\n(Pay 900 dollars)\nendobj\n%%EOF')]));
    expect(added).toMatchObject({ status: 'added_after_signing', genuine: null, signature_valid: true }); expect(added.answer).toContain('no signature covers');
    expect((await ask(Buffer.concat([good, Buffer.from('\n')]))).status).toBe('genuine');
    expect((await ask(Buffer.concat([good, Buffer.from([0xa0])]))).genuine).toBeNull();
    const pad = Buffer.from(good); pad.write('1', pad.lastIndexOf('0>'));
    expect((await ask(pad)).genuine).toBeNull();
  });
  it('does not believe a name in a homemade certificate, and not SHA-1', async () => {
    const a = await ask(make('nobody'));
    expect(a).toMatchObject({ status: 'unknown_signer', genuine: null, signature_valid: true, root_on_trust_list: false }); expect(a.answer).toContain('anybody can write any name');
    const weak = await ask(make('known', 'sha1')); expect(weak.status).toBe('genuine_weak_hash'); expect(weak.answer).toContain('Likely authentic');
  });
  it('follows the path to a root outside the file, and stops at a path that is too long', async () => {
    expect(await ask(make('office'))).toMatchObject({ status: 'genuine', signer: 'office', trust_root: 'Known Office' });
    for (const id of ['short', 'letters', 'server']) expect((await ask(make(id))).genuine, id).toBeNull();
  });
  it('wants the range inside the signature object', async () => {
    const text = good.toString('latin1'), moved = text.replace('/Contents<', '/Contentz<');
    expect((await ask(Buffer.from(moved, 'latin1'))).genuine).toBeNull();
    expect((await ask(Buffer.from(text.replace('adbe.pkcs7.detached', 'ETSI.RFC3161       '), 'latin1'))).genuine).toBeNull();
  });
  it('reads the old form with a SHA-1 value inside, and does not judge a form that it does not know', async () => {
    const old = make('known', 'sha256', true), bad = Buffer.from(old); bad.write('900', bad.indexOf('100 dollars'));
    expect(await ask(old)).toMatchObject({ status: 'genuine_weak_hash', genuine: true, hash: 'sha1' });
    expect(await ask(bad)).toMatchObject({ status: 'altered', genuine: false });
    expect((await ask(Buffer.from(old.toString('latin1').replace('pkcs7.sha1', 'x509.rsa_s'), 'latin1'))).genuine).toBeNull();
  });
  it('takes the time from a service that it can check, and only for this signature', () => {
    // The parts of a time stamp are tested on a real gazette by hand. Here: a claimed time is never called proven.
    const [s] = pdf(good).signatures; expect(s).toMatchObject({ proven_time: null, trusted: 'Adobe Approved Trust List' }); expect(s!.claimed_time).toMatch(/^20/);
  });
  it('says what is missing without calling it a forgery', async () => {
    expect(await ask(Buffer.from('%PDF-1.4\nhello'))).toMatchObject({ status: 'undetermined', genuine: null, kind: 'PDF' });
    expect(await ask(Buffer.from('<html>'))).toMatchObject({ status: 'undetermined', genuine: null });
    expect((await ask('the server answered HTTP 404')).answer).toContain('404');
    expect((await ask(Buffer.from('%PDF-1.4 /ByteRange[0 10 20 30] /ByteRange [0 5 9 1]'))).status).toBe('undetermined');
  });
  it('compares the checksum in the question with the file', async () => {
    const sum = createHash('sha256').update(good).digest('hex');
    expect(await ask(good, 'https://a.gov/x.pdf', `Is its SHA-256 ${sum}?`)).toMatchObject({ status: 'genuine', checksum_matches: true });
    expect(await ask(good, `Is https://a.gov/x.pdf the file with SHA-256 ${'ab'.repeat(32)}?`)).toMatchObject({ status: 'altered', genuine: false, checksum_matches: false });
    expect((await ask(good, 'https://a.gov/x.pdf', 'State the scope of verification, and examine its source. SHA-256 please.')).status).toBe('genuine');
  });
  it('finds one link, also inside an archive address, and reads only public places', async () => {
    const old = 'https://web.archive.org/web/20260815032426id_/https://www.govinfo.gov/content/pkg/x.pdf';
    expect(linkIn(`The document is ${old}; check it.`)).toBe(old);
    expect(linkIn('https://a.gov/1 or https://a.gov/2')).toBeNull();
    for (const u of ['http://127.0.0.1/x', 'http://localhost/x', 'http://a.gov:8080/x', 'http://u:p@a.gov/', 'http://[::1]/']) await expect(load(u), u).rejects.toThrow(/public/);
    vi.stubGlobal('fetch', async () => new Response(null, { status: 302, headers: { location: 'http://10.0.0.1/' } }));
    await expect(load('https://a.gov/x')).rejects.toThrow(/public/);
    vi.unstubAllGlobals();
  });
});
