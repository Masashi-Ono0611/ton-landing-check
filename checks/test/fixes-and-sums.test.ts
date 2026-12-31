import { expect, it } from 'vitest';
import { lineSum } from '../src/index.ts';
import { fixes } from '../src/patch.ts';

const RECORD = { affected: [{ package: { name: 'org.apache.logging.log4j:log4j-core', ecosystem: 'Maven' }, ranges: [{ type: 'ECOSYSTEM', events: [{ introduced: '2.13.0' }, { fixed: '2.15.0' }] }] }, { package: { name: 'other-pack', ecosystem: 'Maven' }, ranges: [{ type: 'ECOSYSTEM', events: [{ introduced: '0' }, { fixed: '9.9.9' }] }] }] };
it('gives the fixed versions of a flaw from its record', async () => {
  const a = await fixes('Which version fixes CVE-2021-44228 in log4j-core?', async (id) => (id.startsWith('CVE') ? { aliases: ['GHSA-x'] } : RECORD));
  expect(a!.answer).toContain('log4j-core 2.15.0 (for versions from 2.13.0)'); expect(a!.answer).not.toContain('9.9.9');
  expect((await fixes('Which OpenSSL version fixes CVE-2014-0160?', async () => ({ affected: [] })))!.status).toBe('no_fixed_version');
  for (const q of ['Did the last CI run pass for vercel/next.js?', 'Is CVE-2021-44228 dangerous?', 'Does owner/repo patch CVE-2021-44228?']) expect(await fixes(q, async () => RECORD), q).toBeNull();
});
it('adds the lines of an order without a currency', () => {
  expect(lineSum('Order: 2 coffee at 3.50, 1 cake at 4.20, 10% discount. Total?')).toMatchObject({ computed_total: 10.08, currency: null });
  expect(lineSum('Order: 2 coffee at 3.50, 1 cake at 4.20, 10% discount. Total?')!.answer).not.toContain('USD');
  for (const q of ['2 coffees at 3.50, 1 cake at 4.20, tax included at 10%. Total?', '2 coffees at 3.50, 1 cake at 4.20, 10% discount on cake. Total?', '2 coffees at 3.50, 1 cake at 4.20, plus a 15% tip. Total?']) expect(lineSum(q), q).toBeNull();
  expect(lineSum('Is order PO-77 approved?')).toBeNull();
});
it('tells a record that was not read from one without a fix, and names each home', async () => {
  expect((await fixes('Which version fixes CVE-2021-44228 in log4j-core?', async () => null))!.status).toBe('source_not_available');
  const two = { affected: ['Debian:11', 'Debian:12'].map((ecosystem, i) => ({ package: { name: 'openssl', ecosystem }, ranges: [{ type: 'ECOSYSTEM', events: [{ introduced: '0' }, { fixed: `${i + 1}.0` }] }] })) };
  expect((await fixes('Which version of openssl fixes CVE-2022-3602?', async () => two))!.answer).toContain('openssl in Debian:11 1.0; openssl in Debian:12 2.0');
});
