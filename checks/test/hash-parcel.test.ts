import { describe, expect, it } from 'vitest';
import { hash } from '../src/hash.ts';
import { months, span } from '../src/news.ts';
import { fits, numbersIn, parcel } from '../src/parcel.ts';

const md5 = '84c82835a5d21bbcf75a61706d8ab549', get = (r: object | null) => async () => r as never;
describe('a file hash', () => {
  it('reports known malware', async () => { expect(await hash({ indicator: `Is ${md5} malware?` }, get({ KnownMalicious: 'malshare.com', MD5: md5.toUpperCase() }))).toMatchObject({ status: 'malicious', malicious: true, kind: 'MD5' }); });
  it('never calls an unknown hash clean', async () => { expect(await hash({ indicator: md5 }, get(null))).toMatchObject({ status: 'unknown', malicious: null }); expect(await hash({ indicator: md5 }, get({ message: 'Non existing MD5' }))).toMatchObject({ malicious: null }); });
  it('names a known file', async () => { expect(await hash({ indicator: md5 }, get({ MD5: md5, FileName: './usr/bin/ls' }))).toMatchObject({ status: 'known_file', malicious: false, known_as: 'ls' }); });
  it('does not take the answer for another hash', async () => { expect(await hash({ indicator: md5 }, get({ KnownMalicious: 'x', MD5: '0'.repeat(32) }))).toMatchObject({ status: 'unknown', malicious: null }); });
  it('gives no result when the source does not repeat the hash', async () => { expect(await hash({ indicator: md5 }, get({}))).toMatchObject({ malicious: null }); });
  it('knows the test file without the source', async () => { expect((await hash({ indicator: '44d88612fea8a8f36de82e1278abb02f' }, get(null))).status).toBe('test_file'); });
  it('needs one whole hash', async () => { await expect(hash({ indicator: md5.slice(1) }, get(null))).rejects.toThrow('No file hash'); await expect(hash({ indicator: `${md5} ${md5.replace('8', '9')}` }, get(null))).rejects.toThrow('More than one'); });
});
describe('a tracking number', () => {
  const ok = (n: string) => fits(n).map((f) => [f.carrier, f.valid]);
  it('gives no verdict on a carrier whose rule it does not know', () => { const s = (tracking_number: string, carrier: string) => parcel({ tracking_number, carrier }); expect(s('43QP358842', 'GLS')).toMatchObject({ status: 'not_checkable', carrier: 'GLS', number_valid: null }); expect(s('986578788855', 'GLS').status).toBe('not_checkable'); expect(s('986578788855', 'FedEx').status).toBe('number_valid'); expect(s('RR123456785GB', 'Evri').status).toBe('number_valid'); expect(s('TBA123456789876', 'Amazon').status).toBe('not_checkable'); expect(s('abcdefgh', 'Amazon').status).toBe('format_not_known'); expect(s('H1234567890123456', 'Evri').status).toBe('sample_number'); expect(s('RR123456789GB', 'UPS').status).toBe('sample_number'); });
  it('checks the number of a freight container', () => { const s = (n: string) => parcel({ tracking_number: n, carrier: 'Maersk' }); expect(s('CSQU3054383')).toMatchObject({ status: 'container_number', number_valid: true }); expect(s('MSKU4920187')).toMatchObject({ status: 'number_wrong', number_valid: false }); });
  it('knows the check digits', () => { expect(ok('1Z5R89390357567127')).toEqual([['UPS', true]]); expect(ok('1Z5R89390357567128')).toEqual([['UPS', false]]); expect(ok('986578788855')).toEqual([['FedEx', true]]); expect(ok('3318810025')).toEqual([['DHL Express', true]]); expect(ok('RR123456785JP')).toEqual([['the post of Japan', true]]); expect(ok('RR123456784JP')).toEqual([['the post of Japan', false]]); expect(ok('9400111202555842332669')).toEqual([['USPS', true]]); });
  it('reads a routing prefix, dots, and two numbers in one text', () => { expect(ok('4201234594000000000000000009')).toEqual([['USPS', true]]); expect(parcel({ tracking_number: '986.578.788.855', carrier: '' }).status).toBe('number_valid'); expect(() => parcel({ tracking_number: '986578788855 3318810025', carrier: '' })).toThrow('More than one'); expect(parcel({ tracking_number: '1Z999AA10123456784', carrier: 'FedEx' }).status).toBe('wrong_carrier'); });
  it('takes the number out of a sentence', () => { expect(numbersIn('Where is 1Z 5R8 939 03 5756 7127 now?')).toEqual(['1Z5R89390357567127']); expect(numbersIn('Where is my parcel?')).toEqual([]); });
  it('says what is wrong, and never a status', () => {
    const s = (tracking_number: string, carrier = '') => parcel({ tracking_number, carrier }); expect(s('1Z5R89390357567127', 'UPS')).toMatchObject({ status: 'number_valid', delivered: null }); expect(s('1Z5R89390357567128', 'UPS').status).toBe('number_wrong'); expect(s('986578788855', 'UPS').status).toBe('wrong_carrier'); expect(s('1Z999AA10123456784', 'UPS').status).toBe('sample_number'); expect(s('ABC123').status).toBe('format_not_known');
  });
});
it('reads the short name of a month beside a number', () => {
  expect(months('Sep 20 2026 and 20 Sept. 2026, Mar 3')).toBe('September 20 2026 and 20 September 2026, March 3'); expect(months('Jan Smith and Mar Vista')).toBe('Jan Smith and Mar Vista');
  const now = Date.parse('2026-12-30T00:00:00Z'), s = span('Reds and Cubs game, Sep 20 2026', now, 1); expect([s.named, new Date(s.from).toISOString().slice(0, 10), new Date(s.to).toISOString().slice(0, 10)]).toEqual([true, '2026-09-20', '2026-09-20']);
});
