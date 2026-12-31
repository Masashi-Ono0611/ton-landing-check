import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { account } from '../src/bots.ts';
import { frame, keys } from '../src/news.ts';
import { carrier, delivery } from '../src/policies.ts';
import { beyond, reserves } from '../src/reserves.ts';
import { nameIn, sanctions, type Lists } from '../src/sanctions.ts';
import { subject } from '../src/business.ts';
import { spot, target } from '../src/packages.ts';
import { power, zone } from '../src/power.ts';
import { offered } from '../src/quote.ts';
import { core, whole } from '../src/registry.ts';

// The real lists file: a rule about names is worth only what it does on the names that are there.
const lists = JSON.parse(readFileSync(new URL('../yaml/lists.json', import.meta.url), 'utf8')) as Lists, now = Date.parse(lists.read) + 3_600_000;
const seek = (name: string, list = '') => sanctions({ name, list }, lists, now);

describe('sanctions: a weak likeness is not a yes, and a true match is not lost', () => {
  it('says "no exact entry" when one word differs by a consonant and the listed name is longer', () => {
    const a = seek('Alex Morgan');
    expect(a.answer).toMatch(/^No exact entry/); expect(a.answer).not.toMatch(/^Yes/); expect(a.answer).not.toMatch(/born/);
    expect(a).toMatchObject({ matched: null, listed: null, match_level: 'weak_likeness' });
  });
  it.each(['Vladimir Putin', 'Vladmir Putin', 'Ramzan Kadirov', 'Yevgeny Prigojin', 'Muammar Gaddafi', 'Osama bin Ladin', 'Nicolas Maduro', 'Hezbollah', 'Hizbullah', 'Bashar al-Asad', 'Sergey Lavrov', 'Alexander Lukashenko', 'Kim Yo Jong', 'Ali Khamenei', 'Viktor Bout', 'Oleg Deripaska', 'Igor Sechin', 'Ismail Haniyeh', 'Hassan Nasrallah', 'Wagner Group', 'Sberbank', 'Alex Saab'])('still finds %s', (n) => {
    const a = seek(n); expect(a.answer).toMatch(/^Yes/); expect(a.matched).toBe(true);
  });
  it.each(['John Smith', 'Emma Johnson', 'Michael Brown', 'David Miller', 'Sarah Wilson', 'James Taylor', 'Laura Martin', 'Daniel Lee', 'Sophie Turner', 'Peter Hansen', 'Anna Schmidt', 'Carlos Mendez', 'Robert Clark', 'Wei Chen', 'Olga Ivanova', 'Thomas Anderson', 'Chris Evans', 'Kevin Moran', 'Ivan Petrov'])('gives no yes for %s', (n) => {
    const a = seek(n); expect(a.answer).not.toMatch(/^Yes/); expect(a.matched).not.toBe(true);
  });
  it('says first that a list is not held, and that no clearance follows', () => {
    for (const l of ['Is Vladimir Putin on the Canadian sanctions list?', 'Australia DFAT', 'Singapore MAS list', 'Screen Vladimir Putin against the New Zealand Russia sanctions register']) { const a = seek('Vladimir Putin', l); expect(a.status).toBe('undetermined'); expect(a.answer).toMatch(/^Not checked: the list you named is not held here, so this is no clearance/); }
    expect(seek('Sberbank', 'Is Sberbank on the Japanese sanctions list or the EU one?').answer).toMatch(/^Not checked against the list you named, because it is not held here, so nothing here clears/);
    // A country that is the home of the customer, or a programme, is no list.
    expect(seek('Jean Dupont', 'A French customer named Jean Dupont wants an account. Check the EU list.').status).toBe('no_match');
    expect(seek('Vladimir Putin', 'Is Vladimir Putin on the Russia-related sanctions programme of OFAC?').answer).toMatch(/^Yes/);
  });
  it('names the other list when the asked one has no entry, and gives the date of the list', () => {
    const a = seek('Kim Jong Un', 'Search the UK sanctions list specifically.');
    expect(a.status).toBe('no_match'); expect(a.answer).toMatch(/Another list that we hold does have this name: KIM, Jong Un on the OFAC SDN list/); expect(a.answer).toMatch(/Searched: the UK Sanctions List of \d{4}-\d\d-\d\d/);
    expect(seek('Vladimir Vladimirovich Putin', 'US OFAC SDN').answer).toMatch(/A name match alone does not show that it is the same person.*Searched: the OFAC SDN list of \d{4}/);
  });
  it('never clears the name of a list', () => {
    for (const n of ['OFAC sanctions list', 'SDN list', 'the UN Security Council list', 'EU consolidated list']) expect(seek(n)).toMatchObject({ status: 'not_checked', listed: null, matched: null });
  });
  it('finds the name inside a whole question', () => {
    expect(nameIn('Vladimir Putin', lists)).toBeNull();
    expect(nameIn('Screen Vladimir Vladimirovich Putin against the US OFAC SDN list by name. Which entry and sanctions programme are relevant?', lists)).toBe('Vladimir Vladimirovich Putin');
    expect(seek('Our onboarding paperwork gives the name Kim Jong Un, with no birth date or nationality. Search the UK sanctions list specifically. Is there a matching listed name or alias?').answer).toMatch(/"Kim Jong Un" does not match any entry on the UK Sanctions List.*OFAC SDN/);
    expect(seek('Is Alex Morgan on any sanctions list?').answer).toMatch(/^No exact entry: "Alex Morgan"/);
    expect(seek('A new customer in Germany called Anna Schmidt wants to open an account in March. Is she sanctioned?').answer).toMatch(/^No: "Anna Schmidt"/);
    expect(seek('Can we pay Sberbank of Russia from our UK account?').answer).toMatch(/^Yes, "Sberbank of Russia"/);
  });
});

describe('reserves: a report of one day proves no redemption, solvency or cover of today', () => {
  it('sees what the question wants the report to prove', () => {
    expect(beyond('Does your evidence justify that every USDT holder can redeem immediately at par?')).toBe('that any holder can redeem');
    expect(beyond('Does the latest USDC attestation prove that Circle is solvent?')).toBe('that the issuer is solvent');
    expect(beyond('Does the WBTC proof of reserve guarantee that I get my bitcoin back?')).toBe('a guarantee');
    expect(beyond('Does the report prove that USDC is fully covered today?')).toBe('the cover of today');
    expect(beyond('Is USDC backed by reserves?')).toBeNull(); expect(beyond('How large were the USDT reserves in the latest report?')).toBeNull();
  });
  it('starts with No and gives the figures after', async () => {
    const a = await reserves({ asset: 'USDT', question: 'Our risk committee wants to write that every USDT holder can redeem immediately at par because the latest reserve report shows more assets than tokens. Does your evidence justify that statement?' });
    expect(a.answer).toMatch(/^No, the report does not show that any holder can redeem\. It is a picture of one day/); expect(a.answer).toMatch(/What it does show: as of /); expect(a.claim_supported).toBe(false);
    expect((await reserves({ asset: 'Does the latest USDC attestation prove that Circle is solvent?' })).answer).toMatch(/^No, the report does not show that the issuer is solvent/);
    expect((await reserves({ asset: 'USDC', question: 'Is USDC backed by reserves?' })).answer).toMatch(/^(?:Yes|No), as of /);
  });
});

describe('news and search: the frame of a request is not its subject', () => {
  it.each([
    ['Search your recent news index for the keywords Ukraine and Kyiv. Which matching reports can I read? Give the date, publisher and direct article link for each.', 'ukraine kyiv'],
    ["I'm preparing an international business briefing. Find recent news matching both Toyota and production, and show me the publication and date of each source so I can check it myself.", 'toyota production'],
    ['We are writing a market note. Is there any news on Boeing deliveries? Include links.', 'boeing deliveries'],
    ['Please search the news for Nvidia export controls, with dates.', 'nvidia export controls'],
    ['Show me articles that mention both Samsung and strike.', 'samsung strike'],
    ['Look for reports about the earthquake in Japan and list the outlets.', 'earthquake japan'],
    ['OpenAI funding round', 'openai funding round'],
  ])('%s', (q, k) => expect(keys(frame(q)).join(' ')).toBe(k));
  it('keeps the subject of a search for a sentence', () => {
    expect(frame('Find source sentences stating which city hosted the 1992 Summer Olympics. Give the exact wording, a source link and the date associated with the result.')).toBe('city hosted the 1992 Summer Olympics');
    expect(frame('I need evidence for a software-history timeline. Find a source entry or exact sentence documenting when Python 3.12.0 was first released, with the source link and date.')).toBe('when Python 3.12.0 was first released');
    expect(frame('Who won the 2022 FIFA World Cup?')).toBe('Who won the 2022 FIFA World Cup'); expect(frame('Find Toyota')).toBe('Toyota'); expect(frame('Give me the date.')).toBe('Give me the date.');
  });
});

describe('carrier and delivery', () => {
  it('reads the weight from the question, and a weight over the limit is a No even without a country', () => {
    const a = carrier({ carrier: 'UPS Ground', area: 'the delivery area', question: 'Can UPS Ground accept one ordinary domestic US parcel weighing 160 lb and measuring 30 × 24 × 20 inches? It contains only books.' });
    expect(a).toMatchObject({ status: 'not_served', serviceable: false }); expect(a.answer).toMatch(/^No, by the published rules\. The parcel has 72\.57 kg \(160 lb\), and the highest published limit is 68 kg \(150 lb\)/);
    expect(carrier({ carrier: 'UPS', area: 'Chicago to Dallas', question: 'Will UPS take a 200 lb crate from Chicago to Dallas?' }).answer).toMatch(/^No, by the published rules\. The parcel has 90\.72 kg/);
  });
  it('does not answer for an international product from the page of the domestic one', () => {
    const a = carrier({ carrier: 'DHL Paket International', area: 'Germany to France', question: 'The carton weighs 3 kg and measures 40 × 30 × 20 cm.' });
    expect(a.status).toBe('page_not_read'); expect(a.serviceable).toBeNull(); expect(a.answer).toMatch(/another product than the domestic one/);
  });
  it('does not open with a plain yes for goods that carriers limit, and counts length plus girth', () => {
    expect(carrier({ carrier: 'USPS Priority Mail', area: 'Texas', question: 'Can I send a laptop with lithium batteries? It weighs 5 lb.' }).answer).not.toMatch(/^Yes/);
    expect(carrier({ carrier: 'USPS Priority Mail', area: 'Texas', question: 'Two power banks, 1 lb.' }).answer).not.toMatch(/^Yes/);
    expect(carrier({ carrier: 'USPS Ground Advantage', area: 'Texas', question: 'paperback books, weighing 8 lb and measuring 16 by 12 by 8 inches' }).answer).toMatch(/length plus girth is 142 cm \(56 in\)/);
  });
  it('gives a verdict on a claimed time, and no guarantee for a route from a range', () => {
    const a = delivery({ carrier: 'UPS Ground', route: 'Seattle to Miami', question: 'UPS Ground Seattle to Miami in 2 days, plausible?' });
    expect(a.answer).toMatch(/^Not shown: 2 days is inside the published range of 1 to 5 business days/); expect(a.answer).not.toMatch(/The carrier guarantees this time\./); expect(a.claim).toBe('not_shown');
    expect(delivery({ carrier: 'USPS Priority Mail', route: 'Denver to Dallas', question: 'Can it arrive in 1 day?' }).answer).toMatch(/^No: 1 day is shorter than the shortest published time of 2 days/);
    expect(delivery({ carrier: 'USPS Ground Advantage', route: 'Boston to Philadelphia', question: 'Will it be there within 7 days?' }).answer).toMatch(/^Yes, that is plausible/);
    expect(delivery({ carrier: 'UPS Ground', route: 'contiguous United States' }).answer).toMatch(/the range is no guarantee for your route/);
  });
});

describe('bot: the platform can stand anywhere in the question', () => {
  it.each([['Review the recent public Hacker News activity of user dang. What do the intervals suggest?', 'dang'], ['Hacker News user dang', 'dang'], ['dang, Hacker News', 'dang'], ['Is pg on Hacker News a bot?', 'pg'], ['Does the account called tptacek on HN look automated?', 'tptacek'], ["Is 'dang' a bot? He posts on Hacker News a lot", 'dang']])('%s', (t, name) => expect(account(t)).toMatchObject({ place: 'hacker-news', name }));
  it('makes no name out of a small word', () => expect(account('some account on Hacker News posts every 5 minutes').name).toBeNull());
});

describe('power: the zone and the hour of a plain question', () => {
  it('knows the letters and the names of the NYISO zones', () => {
    expect(zone('Zone A, West')).toMatchObject({ grid: 'NYISO', id: 'WEST' }); expect(zone('Zone J, New York City')).toMatchObject({ grid: 'NYISO', id: 'N.Y.C.' }); expect(zone('NYISO Zone K')).toMatchObject({ id: 'LONGIL' });
    expect(zone('the west of Texas')).toBeNull();
  });
  it('takes a full time out of the question, and says "not published yet" beyond the day-ahead market, with no request sent', async () => {
    const now = Date.parse('2026-12-31T12:00:00Z'), a = await power({ node_or_zone: 'Zone A, West', interval_start: 'the hour', question: 'Has NYISO published an actual day-ahead price for Zone A, West, for the hour starting 2027-02-15T09:00:00-05:00?' }, new Map(), now);
    expect(a).toMatchObject({ status: 'not_published_yet', interval_start: '2027-02-15T14:00:00.000Z', lmp_usd_per_mwh: null }); expect(a.answer).toMatch(/^Not published yet: NYISO zone WEST has no day-ahead price.*come out on the day before delivery/);
    expect((await power({ node_or_zone: 'What will the CAISO day-ahead price at NP15 be for the hour starting 2027-03-01T10:00:00-08:00?', interval_start: '' }, new Map(), now)).interval_start).toBe('2027-03-01T18:00:00.000Z');
  });
});

describe('company: one legal form in several spellings, and the name inside a request', () => {
  it('reads S.à r.l. as SARL', () => {
    expect(whole('Amazon EU S.à r.l.')).toBe(whole('AMAZON EU SARL')); expect(core('Amazon EU S.a.r.l.')).toBe('amazon eu'); expect(whole('Nestlé S. A.')).toBe(whole('Nestlé SA')); expect(whole('Acme GmbH')).not.toBe(whole('Acme AG'));
  });
  it('takes the name out of the frame and leaves the description', () => {
    expect(subject('Build a public-register profile for Microsoft Corporation, the US software company. I need its legal name and LEI.').name).toBe('Microsoft Corporation');
    expect(subject('Microsoft Corporation, the US software company').name).toBe('Microsoft Corporation');
    expect(subject("The only name on a prospective supplier record is 'Mercury'. We have no country or website.").name).toBe('Mercury');
    expect(subject('Our vendor master has Nintendo Co., Ltd., the video game company headquartered in Kyoto, Japan.').name).toBe('Nintendo Co., Ltd');
    expect(subject('Siemens AG').name).toBe('Siemens AG'); expect(subject('stripe.com')).toMatchObject({ domain: 'stripe.com' });
  });
});

describe('quote: a sum that is sold is no second rate', () => {
  it('reads the one rate beside two sums', () => {
    expect(offered('Two customers receive the same quote of 1.20 USD per EUR. One sells €1,000 for dollars and the other buys €1,000 with dollars.', 'EUR')?.rate).toBeCloseTo(1 / 1.2, 6);
    expect(offered('My bank gave me 9.10 SEK for 1 USD', 'SEK')?.rate).toBeCloseTo(9.1, 6);
  });
});

describe('packages: the package, version and registry of a plain sentence', () => {
  it.each([
    ['Our dependency register lists npm minimist 1.2.8. Was this exact version published, and does it include the fix associated with CVE-2021-44906?', 'npm:minimist@1.2.8'],
    ['For our Python maintenance report, verify that requests 2.32.4 exists on PyPI and check whether the remediation for CVE-2024-47081 is included.', 'pypi:requests@2.32.4'],
    ['An automated inventory claims we installed npm express version 4.999.777. Can you validate that exact release?', 'npm:express@4.999.777'],
    ['We still run lodash 4.17.20 from npm. Is CVE-2021-23337 fixed in it?', 'npm:lodash@4.17.20'],
    ['Is the crate serde 1.0.190 on crates.io affected by anything?', 'cargo:serde@1.0.190'],
  ])('%s', (q, t) => { expect(spot(q)).toBe(t); const [home, rest] = t.split(':'), [name, version] = rest!.split('@'); expect(target(spot(q)!)).toMatchObject({ home, name, version }); });
  it('finds none where no version stands beside a package', () => { expect(spot('Is version 2.0 of the plan safe to publish on Monday?')).toBeNull(); expect(spot('How do I install packages from npm?')).toBeNull(); });
});
