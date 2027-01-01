import { expect, it } from 'vitest';
import { distinct } from '../src/names.js';
import { verdictOn } from '../src/said.js';

it('counts different names, without capitals, final dots and repeats', () => {
  expect(distinct('NS', ['ns1.a.org.', 'NS1.a.org', 'ns2.a.org.'])).toBe('2 different name servers'); expect(distinct('MX', ['10 mx.a.org.', '20 mx.a.org.'])).toBe('1 different mail server');
  expect(distinct('MX', ['0 .'])).toBe(''); expect(distinct('TXT', ['a', 'b'])).toBe(''); expect(distinct('NS', [])).toBe('');
});
it('puts the count first when the question asks for it', () => {
  const a = { answer: 'archive.org has these DNS records.', records: [{ type: 'NS', value: 'ns1.a.org.' }, { type: 'NS', value: 'NS1.a.org' }, { type: 'NS', value: 'ns2.a.org.' }] };
  for (const q of ['Which nameserver hostnames does archive.org return, and how many distinct names are in the answer?', 'List the NS records and the number of unique hostnames.']) expect(verdictOn('/dns', q, a)?.answer, q).toMatch(/^2 different name servers\. /);
  for (const q of ['Which nameservers does it use?', 'How many MX records does it have, and who runs the nameservers?']) expect(String(verdictOn('/dns', q, a)?.answer ?? ''), q).not.toContain('different name server');
});
