import { expect, it } from 'vitest';
import { pairOf, said } from '../src/fx.ts';
import { wishIn } from '../src/index.ts';
import { ports } from '../src/ports.ts';
import { carrier } from '../src/policies.ts';
import { samples } from '../src/regression.ts';
import { extract, type Ask } from '../src/reader.ts';
import { metricOf } from '../src/sensor.ts';
import { entities, keywords, translate } from '../src/words.ts';

const says = (o: object): Ask => (async () => o) as unknown as Ask;
it('never gives the date of the invoice as the due date', async () => {
  const content = 'Invoice INV-2209 dated 3 February 2027. Total EUR 410.00.', ask = says({ document: 'invoice', fields: [{ name: 'due date', value: '3 February 2027', line: content }] });
  expect((await extract({ content, fields: 'due date' }, ask)).answer).not.toContain('due date: 3 February'); 
  const due = 'Invoice INV-1 is due on 3 February 2027.'; expect((await extract({ content: due, fields: 'due date' }, says({ fields: [{ name: 'due date', value: '3 February 2027', line: due }] }))).answer).toContain('3 February 2027');
});
it('turns the reading into the unit of the question', () => { expect(metricOf(5260, 'ft3/s', 'in cubic metres per second')).toBe(' (148.95 m³/s)'); expect(metricOf(5260, 'ft3/s', 'discharge')).toBe(''); });
it('takes "any source" as everybody', async () => {
  const a = await ports({ question: 'Our policy allows only TCP 80, TCP 443 and UDP 161 from the monitoring VLAN. The scan shows 80/tcp open, 443/tcp open, 161/udp open to any source and 23/tcp open. Which findings violate the policy?' });
  expect(a.answer).toMatch(/^Not compliant: 23\/tcp \(Telnet\) and 161\/udp \(SNMP/i);
});
it('hears a field at the top of the JSON', () => { expect(wishIn('Our importer requires a top-level JSON field called title.')).toBe('top JSON field title'); expect(wishIn('It must return JSON with a slideshow field')).toBe('JSON field slideshow'); });
it('reads 1.250,75', () => { expect(pairOf('Convert 1.250,75 Swiss francs into Japanese yen')).toEqual({ from_currency: 'CHF', to_currency: 'JPY', amount: '1250.75' }); expect(() => said('amount', '1.250,75 CHF')).not.toThrow(); expect(() => said('amount', '1.250 CHF')).not.toThrow(); });
it('compares rows with a unit behind each number', () => { const a = samples('Error rate was 0.8%, 0.9%, 0.7%, 0.8%, 0.9% in the five runs before the release and 0.9%, 0.8%, 0.8%, 0.9%, 0.7% in the five runs after. Did the release cause a regression?'); expect(a).toMatchObject({ status: 'no_change' }); expect(a!.answer).toContain('0.82 %'); });
it('knows the limits of FedEx Ground', () => {
  const q = (question: string) => carrier({ carrier: 'FedEx Ground', area: 'United States', question });
  expect(q('Will FedEx Ground accept a US domestic package that weighs 140 lb and is 110 inches long?')).toMatchObject({ serviceable: false }); expect(q('Will FedEx Ground accept a US domestic package that weighs 160 lb?')).toMatchObject({ serviceable: false }); expect(q('Will FedEx Ground accept a package that weighs 40 lb and is 30 inches long?').serviceable).toBeNull();
});
it('tells one name for two things apart', async () => {
  const text = 'Washington met Lincoln in Washington, then flew home.', a = await entities({ text }, says({ entities: [{ words: 'Washington', type: 'person', near: 'Washington met Lincoln' }, { words: 'Lincoln', type: 'person' }, { words: 'Washington', type: 'location', near: 'in Washington, then' }] })) as unknown as { entities: { type: string; start: number }[]; answer: string };
  expect(a.entities.map((e) => [e.type, e.start])).toEqual([['person', 0], ['person', 15], ['location', 26]]);
});
it('counts every word when all are asked for', async () => {
  const a = await keywords({ text: "Count how often each main word appears in: 'The cat sat on the mat. The Cat sat again. A dog sat too.'" }, says({ keywords: [{ words: 'cat' }], topic: 'cat' })); expect(a.answer).toMatch(/sat 3x, cat 2x, mat 1x, dog 1x/);
});
it('writes a German date in words for an English reader', async () => {
  const a = await translate({ text: 'Die Rechnung ist am 03.04.2027 fällig.', target_language: 'English' }, says({ translations: ['The invoice is due on 03.04.2027.'], source_language: 'German', target_language: 'English' })); expect(a.answer).toContain('due on 3 April 2027.'); expect(a.answer).not.toContain('Please check');
});
it('keeps the points of the review and five more weak answers closed', async () => {
  const { pastDay, twoPlaces } = await import('../src/index.ts'), { told } = await import('../src/bots.ts'), { fits } = await import('../src/parcel.ts'), { daySaid } = await import('../src/power.ts'), now = Date.parse('2027-01-01T12:00:00Z');
  expect(samples('Did latency regress? Before: 900ms, 910ms, 920ms. After: 1s, 1.1s, 1.2s.')).toBeNull();
  for (const q of ['What was the price of bitcoin on 1 November 2026?', 'BTC price yesterday', 'ETH on 2026-12-01']) expect(pastDay(q, now), q).toBe(true);
  for (const q of ['What is bitcoin worth now?', 'I bought 2 BTC on 1 November 2026. What are they worth now?', 'How much is 1 BTC?']) expect(pastDay(q, now), q).toBe(false);
  expect(twoPlaces('Is it colder in Oslo or in Reykjavik right now?')).toEqual(['Oslo', 'Reykjavik']); expect(twoPlaces('What is the temperature in Rio de Janeiro?')).toBeNull(); expect(twoPlaces('Temperature in Oslo now')).toBeNull();
  const s = told('An account created 3 days ago posted 900 times at even intervals. Is it a bot?'); expect(s.reduce((a, x) => a + x.points, 0)).toBeGreaterThan(0.7); expect(told('An account created 2 years ago posted 900 times.').reduce((a, x) => a + x.points, 0)).toBe(0);
  expect(fits('00340434161094042557')).toMatchObject([{ carrier: 'DHL', valid: true }]); expect(fits('00340434161094042558')).toMatchObject([{ valid: false }]);
  for (const q of ['price yesterday at 6 pm EST', 'price yesterday from 5 to 6 pm', 'price yesterday at noon UTC+2']) expect(daySaid(q, 'Europe/Berlin', now), q).toBeNull();
  expect(carrier({ carrier: 'FedEx Ground', area: 'United States', question: 'Can FedEx Ground take a 20 lb parcel 100 inches long with length plus girth of 180 inches?' }).serviceable).toBe(false);
  const v = await translate({ text: 'Installez la version 3.10.2025 du logiciel.', target_language: 'English' }, says({ translations: ['Install version 3.10.2025 of the software.'], source_language: 'French', target_language: 'English' })); expect(v.answer).toContain('3.10.2025');
});
it('keeps the second reading and six more weak answers closed', async () => {
  const { pastDay } = await import('../src/index.ts'), { told } = await import('../src/bots.ts'), { freeze } = await import('../src/contract.ts'), { returnTerms } = await import('../src/terms.ts'), { payment } = await import('../src/payment.ts'), { numberOfCompany } = await import('../src/registry.ts'), { oceanIn, hurricanes } = await import('../src/weather.ts'), now = Date.parse('2027-01-01T12:00:00Z');
  expect(pastDay('I bought 2 ETH yesterday. What are they worth now?', now)).toBe(false); expect(pastDay('What was ETH yesterday?', now)).toBe(true);
  expect(freeze('Can the owner freeze my coins?', ['addBlackList', 'pause'])).toContain('addBlackList can stop single addresses'); expect(freeze('Can the issuer freeze my tokens?', ['pause'])).toContain('did not check what it stops'); expect(freeze('Is my account currently frozen?', ['freezeAccount'])).toBe('');
  const sum = (q: string) => told(q).reduce((a, x) => a + x.points, 0);
  expect(sum('Is this account a bot? Its posts are not evenly spaced and never appear at regular intervals.')).toBe(0); expect(sum('The account was created 3 days ago and has 900 replies from other users on its only post.')).toBeLessThan(0.2); expect(told('The account was created 2 years ago and posted 900 times in the last 3 days.').some((x) => x.name === 'posts per day')).toBe(false);
  expect(carrier({ carrier: 'FedEx Ground', area: 'United States', question: 'Can FedEx Ground take a 40 lb parcel, 100 inches long, with a girth of 80 inches?' }).serviceable).toBe(false);
  const r = returnTerms('I bought shoes on 1 December 2026 and the shop gives 30 days. Can I still return them on 2 January 2027?', now)!; expect(r.returnable).toBe(false); expect(r.answer).toContain('32 days');
  expect(() => payment({ number: `0x${'5c'.repeat(32)}`, institution: '' }, null)).toThrow('blockchain transaction');
  expect(numberOfCompany('Is company number 00445790 active in the UK?')).toBe('00445790'); expect(numberOfCompany('Is Tesla registered in Delaware?')).toBeNull();
  expect([oceanIn('Are there any active hurricanes in the Atlantic?'), oceanIn('Any hurricane risk in Atlantic City?'), oceanIn('Hurricane risk in Miami today?')]).toEqual(['al', null, null]);
  const s = { id: 'al012027', name: 'Ana', classification: 'HU', intensity: '85', latitude: '25.1N', longitude: '70.2W', lastUpdate: 'x' };
  expect((await hurricanes('al', async () => ({ activeStorms: [s] }))).answer).toMatch(/^1 hurricane in the Atlantic/); expect((await hurricanes('ep', async () => ({ activeStorms: [s] }))).status).toBe('none_active'); await expect(hurricanes('al', async () => null)).rejects.toThrow();
});
it('counts an email made today next to a rented number', async () => { const { signup } = await import('../src/signup.ts'); expect((await signup({ subject: 'An applicant uses a VoIP number and an email made today.' }, async () => false)).answer).toContain('a very new account'); });
it('closes the third reading', async () => {
  const { pastDay } = await import('../src/index.ts'), { freeze } = await import('../src/contract.ts'), { windowOf } = await import('../src/terms.ts'), { oceanIn } = await import('../src/weather.ts'), { signup } = await import('../src/signup.ts'), now = Date.parse('2027-01-01T12:00:00Z');
  expect(oceanIn('Will any hurricanes hit Florida from the Atlantic in the next 48 hours?')).toBeNull(); expect(pastDay('What was the price of Bitcoin when I bought it yesterday?', now)).toBe(true); expect(pastDay('I bought 2 ETH yesterday. What are they worth now?', now)).toBe(false);
  expect(freeze('Can the owner freeze my address?', ['freezeTrading'])).toContain('did not check'); expect(windowOf('The seller gives me 30 days to pay. Can I return an item I bought 20 days ago?')).toBeNull();
  expect(carrier({ carrier: 'FedEx Ground', area: 'United States', question: 'Can FedEx Ground ship my 20 lb box? It is 100 inches long, girth is 80 inches. Does it meet the length plus girth limit?' }).serviceable).toBe(false);
  expect((await signup({ subject: 'The verification email was opened yesterday. Is this signup suspicious?' }, async () => false)).answer).not.toContain('very new account');
});
