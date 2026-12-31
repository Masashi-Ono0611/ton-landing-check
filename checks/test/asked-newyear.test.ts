import { currencyOf } from '../src/fx.ts';
import { final } from '../src/game.ts';
import { lock } from '../src/lock.ts';
import { credit } from '../src/credit.ts';
import { spot } from '../src/packages.ts';
import { accountsIn, masked, worth } from '../src/index.ts';
import { describe, expect, it } from 'vitest';
import { ledger, order } from '../src/books.ts';
import { carrier } from '../src/policies.ts';
import { calldata } from '../src/txrisk.ts';
import { parcel } from '../src/parcel.ts';
import { targetIn } from '../src/uptime.ts';
import { readScan } from '../src/ports.ts';
import { sayer } from '../src/attribution.ts';
import { topics } from '../src/evidence.ts';
import { measure } from '../src/draft.ts';
import { bodyIn } from '../src/index.ts';
import { givenRecords, headers } from '../src/mail.ts';
import { keys, pick } from '../src/news.ts';
import { nobelIn } from '../src/office.ts';
import { oddOne } from '../src/wiki.ts';
import { wish } from '../src/papers.ts';
import { script } from '../src/records.ts';
import { disputes } from '../src/signup.ts';

describe('mail headers inside a sentence', () => {
  const m = "Check this. Headers: From: boss@shop.example, Return-Path: b@mail.other.example, Authentication-Results: spf=pass (smtp.mailfrom=other.example); dkim=none; dmarc=fail.";
  it('reads each header', () => { const h = headers(m); expect([h.from, h.path, h.spf, h.dkim, h.dmarc, h.many_from]).toEqual(['shop.example', 'mail.other.example', 'pass', 'none', 'fail', false]); });
  it('leaves real headers as they are', () => { const h = headers('From: A <a@one.example>\nSubject: From: b@two.example\nReply-To: c@one.example\n\nbody'); expect([h.from, h.reply]).toEqual(['one.example', 'one.example']); });
  it('reads the records that the caller wrote down', () => {
    expect(givenRecords("x TXT: 'v=spf1 ip4:192.0.2.1 -all', _dmarc.x TXT: 'v=DMARC1; p=reject; adkim=s; aspf=s'.")).toEqual({ policy: 'reject', aspf: 's', adkim: 's', all: '-all', any: true, pct: 100 });
    expect(givenRecords(m).any).toBe(false);
    expect(givenRecords('From: a@b.example\n\nOur page shows v=DMARC1; p=reject;').any).toBe(false);
  });
});

describe('a share of chargebacks', () => {
  it('compares with the limit in the text', () => {
    expect(disputes('The chargeback ratio is 1.6% (above the 0.9% threshold) for three consecutive months.')).toMatchObject({ weight: 0.65, words: expect.stringContaining('1.78 times the limit of 0.9%') });
    expect(disputes('The chargeback rate is 0.2%, and the limit is 0.9%.')).toBeNull();
    expect(disputes('The chargeback rate is 0.2%.')).toBeNull();
    for (const s of ['Chargeback rate is .5% (threshold 1%)', 'Chargeback rate threshold is 2%; actual rate is 0.2%.', 'The chargeback rate has never reached 3%.', 'No chargeback rate above 2% was observed.', 'Chargeback rate fell from 3% to 0.2%.']) expect(disputes(s), s).toBeNull();
    expect(disputes('Chargeback rate target is 0.5%. Actual chargeback rate is 4%.')?.words).toMatch(/^4%/); expect(disputes('Chargeback rate is 1.4%. Refunds have a 5% threshold.')?.weight).toBe(0.55); expect(disputes('Chargeback rate is 0.8% (limit 0%).')?.words).toContain('limit of 0%');
    expect(disputes('Fraud rate is 2%. Chargebacks are zero.')?.sign).toBe('a high share of fraud');
    expect(disputes('The account has existed for six months. Chargeback rate today is 1.4%.')?.weight).toBe(0.55);
    expect(disputes('We give a discount of 5%.')).toBeNull();
  });
});

describe('the topic inside a request', () => {
  it('papers: the topic and the first year', () => {
    expect(wish('Materials scholarly query: locate a peer-reviewed article (2022+) studying perovskite solar cells, including exact DOI, title and journal.')).toEqual({ text: 'perovskite solar cells', since: 2022, reviewed: true });
    expect(wish('graphene batteries published after 2020').since).toBe(2021);
    expect(wish('query optimization in databases')).toEqual({ text: 'query optimization in databases', since: null, reviewed: false });
    expect(wish('Find papers on graphene with authors based in Japan').text).toContain('Japan'); expect(wish('Find papers published from 2020 to 2022 on graphene').since).toBeNull();
    expect(wish('changes in Arctic ice since 1990').since).toBeNull();
    expect(wish('Find papers on depression with links to childhood trauma').text).toBe('depression with links to childhood trauma');
    expect(wish('10.1000/xyz123')).toEqual({ text: '10.1000/xyz123', since: null, reviewed: false });
  });
  it('evidence: the words of the order are no topic', () => expect(topics('Provide a comprehensive research synthesis on stateless client compression.')).toEqual(['stateless', 'client', 'compression']));
  it('evidence: a word of the subject stays', () => expect(topics('Provide a pediatric safety review of aspirin')).toEqual(expect.arrayContaining(['pediatric', 'safety', 'aspirin'])));
  it('headlines: a region finds its lands and its own name', () => { const line = (text: string) => pick([{ day: '2026-12-30', category: 'x', story: '', text, url: 'https://a.example', paper: 'A' }], ['southasia']).length; expect([line('Indiana governor signs budget'), line('Indian rail strike ends'), line('South Asia faces record heat')]).toEqual([0, 1, 1]); });
  it('headlines: a region is one topic', () => { expect(keys('East Asia')).toEqual(['eastasia']); expect(keys('Southeast Asian elections')[0]).toBe('southeastasia'); expect(keys('Asia')).toEqual(['asia']); });
});

it('"9 a.m. to 11 a.m." ends no sentence', () => expect(measure('Water is off on Tuesday from 9 a.m. to 11 a.m. due to a repair. We are sorry.', [{ what: 'sentences', min: 2, max: 2, words: '' }] as never)[0]).toMatchObject({ met: true }));
it('a new sentence after p.m. still counts', () => expect(measure('We close at 5 p.m. Come early.', [{ what: 'sentences', min: 2, max: 2, words: '' }] as never)[0]).toMatchObject({ met: true }));

it('knows two tricks whose steps are always the same', () => {
  expect(script('Hi mum, I dropped my phone, this is my new number. Can you pay a bill of 780 pounds?')?.words).toBe('dropped my phone');
  expect(script('This is your bank. Please move your savings to a safe account now.')?.why).toMatch(/no bank/);
  for (const s of ['Hi mum, I dropped my phone, this is my new number. See you on Sunday!', 'We will never ask you to move money to a safe account.', 'Please pay the invoice by Friday.']) expect(script(s), s).toBeNull();
});
it('"Proofread:" is the order and not the text', () => { expect(bodyIn('Proofread: The list of items are on the desk.')).toBe('The list of items are on the desk.'); expect(bodyIn('Check in: noon')).toBe('Check in: noon'); });

it('finds the odd day by code', () => {
  expect(oddOne('Requests per day: Mon 1200, Tue 1260, Wed 1180, Thu 4,900, Fri 1230. Which day is odd, and by how much?')).toMatchObject({ odd_label: 'Thu', odd_value: 4900, usual_level: 1215, difference: 3685 });
  expect(oddOne('Mon 1200, Tue 1260, Wed 1180, Fri 1230. Any outlier?')?.status).toBe('nothing_odd');
  expect(oddOne('web-1 CPU 12, 18, 71, 15')).toBeNull(); expect(oddOne('Mon 1200, Tue 1260, Wed 1180, Thu 4900: is the server big enough?')).toBeNull();
});
it('reads the field and the year of a Nobel Prize', () => {
  expect(nobelIn('Who won the 2026 Nobel Prize in Physics, and for what?')).toEqual({ field: 'phy', year: 2026 });
  for (const s of ['Who won the Nobel Prize in Physics?', 'Who won the 2024 Nobel Prizes in physics and chemistry?', 'What is the prize money of the 2026 Nobel Peace Prize?', 'Who won the 2026 World Cup?']) expect(nobelIn(s), s).toBeNull();
});

it('reads European amounts, joined lines, arrivals and the seller', async () => {
  expect(await ledger({ invoice: 'Rechnung 2291 Summe 3.450,00 EUR', ledger: 'Zahlung 3.450,00 EUR', tolerance: '' })).toMatchObject({ reconciled: true, invoice_total: 3450 });
  expect(await ledger({ invoice: 'Invoice A-7 total 1.200,50 EUR', ledger: 'ledger entry 1,200.50 EUR', tolerance: '' })).toMatchObject({ reconciled: true });
  expect(await ledger({ invoice: 'Invoice A-7 total 25,50 EUR', ledger: 'ledger entry 25.50 EUR', tolerance: '' })).toMatchObject({ reconciled: true });
  expect(await ledger({ invoice: 'Invoice 301: 4 x 25.00 and 1 x 10.00, tax 10%, total 121.00', ledger: 'paid 121.00', tolerance: '' })).toMatchObject({ reconciled: true });
  expect(await ledger({ invoice: 'INV-881: 3 x 19.99 and 2 x 5.50, tax 8%, total 76.65', ledger: 'paid 76.65', tolerance: '' })).toMatchObject({ reconciled: true });
  const short = await order({ po_number: '', vendor: '', order: 'PO 4410, vendor Globex, 12 monitors at 180.00, total 2160.00', invoice: 'invoice bills 12 monitors at 180.00, total 2160.00', received: '10 monitors arrived', limit: '' }); expect(short.verified).toBe(false); expect(short.answer).toMatch(/12.*10/);
  expect((await order({ po_number: 'PO-9', vendor: 'Initech', order: 'PO-9 Initech 5 licences at 40 each total 200', invoice: 'Invoice from Initrode for 5 licences total 200', received: '', limit: '' })).answer).toContain('comes from Initrode');
  expect((await order({ po_number: 'PO-9', vendor: 'Initech', order: 'PO-9 Initech 5 licences at 40 each total 200', invoice: 'Invoice from Initech Inc for 5 licences total 200', received: '', limit: '' })).verified).toBe(true);
});
it('knows the US territories, a burn address, a DHL piece number and the target of a question', async () => {
  expect(carrier({ carrier: 'USPS', area: 'Guam' }).answer).not.toMatch(/International/);
  expect(calldata(`0xa9059cbb${'dead'.padStart(64, '0')}${'f4240'.padStart(64, '0')}`).signs[0]?.why).toContain('burn'); expect(calldata(`0xa9059cbb${'beef'.padStart(64, '0')}${'f4240'.padStart(64, '0')}`).signs).toEqual([]);
  expect(await parcel({ tracking_number: 'JD014600003828067123', carrier: 'DHL', event: '' } as never)).toMatchObject({ status: 'not_checkable', carrier: 'DHL' });
  expect(targetIn('Our SLA is 99.9% monthly. The API was down 44 minutes.')).toBe('99.9'); expect(targetIn('Uptime was 99.95% against a 99.99% SLO')).toBe('99.99'); expect(targetIn('Uptime was 99.95%')).toBe('');
  expect(readScan('Nmap shows 22/tcp open ssh, 3306/tcp open mysql and 443/tcp open https on our web server.').map((p) => p.banner)).toEqual([null, null, null]); expect(readScan('22/tcp open ssh OpenSSH 7.4 and 80/tcp open http')[0]?.banner).toBe('OpenSSH 7.4');
});

it('takes the speaker from the source under a line', () => {
  expect(sayer({ page: 'Fear', note: 'Franklin D. Roosevelt, inaugural address (March 4, 1933); in The Public Papers' })).toBe('Franklin D. Roosevelt');
  for (const note of ['Inaugural address, 1961', 'Speech in Berlin, 1963', 'It stands under the heading 1933.', 'The New York Times, 4 May 1950']) expect(sayer({ page: 'Fear', note }), note).toBeNull();
});

it('keeps a short invoice number apart from the amount', async () => {
  expect(await ledger({ invoice: 'Invoice 9 for 500 USD', ledger: 'paid 500 USD', tolerance: '' })).toMatchObject({ reconciled: true, invoice_total: 500 });
});

it('keeps the points of the third review closed', async () => {
  expect(targetIn('SLA measured 99.5% against the required 99.9%. Did we pass?')).toBe('99.9');
  expect(disputes('Chargeback rate is 6% (.5% threshold).')?.words).toContain('12 times'); expect(disputes('The chargeback threshold is 2%. The chargeback rate is 1.4%.')).toBeNull(); expect(disputes('Chargeback rate hit 1.4% yesterday, after zero disputes for three months.')?.words).not.toContain('months');
  expect(script('Hi Mom, this is my new number. Please send me the family photos.')).toBeNull(); expect(script('Hi Mum, this is my new number. Can you transfer 200 pounds for my rent?')).not.toBeNull();
  expect(script('Please send the monthly statement to my secure account inbox.')).toBeNull(); expect(script('Your bank here: move your savings to this safe account today.')).not.toBeNull();
  expect(nobelIn('Who nominated Barack Obama for the 2009 Nobel Peace Prize?')).toBeNull(); expect(sayer({ page: 'Freedom', note: 'New York Times, March 4, 1933' })).toBeNull();
  expect(oddOne('Mon 0, Tue 0, Wed 0, Thu 50000: any spikes?')).toMatchObject({ odd_label: 'Thu' }); expect(oddOne('Mon 100, Tue 100, Wed 100, Thu 100, Fri -9000: which is unusual?')).toMatchObject({ odd_label: 'Fri' }); expect(oddOne('Mon 1 GB, Tue 1 GB, Wed 1 GB, Thu 1000 MB: which is odd?')).toBeNull(); expect(oddOne('Mon 0.001, Tue 0.001, Wed 0.001, Thu 0.004: which is unusual?')).toMatchObject({ difference: 0.003 });
  const none = await order({ po_number: '', vendor: '', order: 'PO 4410, 10 widgets at 5.00, total 50.00', invoice: 'invoice bills 10 widgets at 5.00, total 50.00', received: '10 widgets have not arrived', limit: '' }); expect(none.verified).toBe(false); expect(none.answer).toContain('not arrived');
  expect(measure('The meeting ended at 5 p.m. 12 people attended.', [{ what: 'sentences', min: 2, max: 2, words: '' }] as never)[0]).toMatchObject({ met: true });
});

it('keeps the points of the fourth review closed', async () => {
  expect(script('Move 5000 USD to a safe account.')).not.toBeNull(); expect(script('Hi Mom, my new number is here. Can you send me 500 CAD now?')).not.toBeNull(); expect(script('Hi Mom, this is my new number. I paid the rent yesterday.')).toBeNull();
  expect(script('A caller says he is from Microsoft, found a virus on my PC and wants me to install AnyDesk and pay 299 dollars in Steam cards.')?.words).toBe('AnyDesk'); expect(script('Our IT support uses TeamViewer for remote help on Windows.')).toBeNull();
  expect(disputes('Fraud cap 0.2%. Chargeback rate 0.8%.')).toBeNull(); expect(disputes('Chargeback limit 2%. Current chargeback limit 0.9%. Chargeback rate 1.5%.')?.words).toContain('0.9%');
  expect(sayer({ page: 'Etiquette', note: 'Emily Post, Etiquette (1922)' })).toBe('Emily Post'); expect(sayer({ page: 'War', note: 'Washington Post, 4 May 1950' })).toBeNull();
  expect(oddOne('Which is odd? Mon 10 Tue 100 Wed 10 Thu 10 Fri 10 Sat 10 Sun 10')).toMatchObject({ odd_label: 'Tue' }); expect(oddOne('Which is odd? Mon -1 s, Tue -1 s, Wed -1 s, Thu -1000 milliseconds')).toBeNull();
  const some = await order({ po_number: '', vendor: '', order: 'PO 4410, 10 widgets at 5.00, total 50.00', invoice: 'invoice bills 10 widgets at 5.00, total 50.00', received: '8 widgets received, 2 widgets have not arrived', limit: '' }); expect(some.answer).toMatch(/has 10 and the receipt has 8/);
  expect(targetIn('The contract allowed 95% of users to opt out.')).toBe('');
});

it('keeps the faults of the second probe closed', () => {
  const half = '\n| visitor = A\n| home = B\n| date = {{Start date|2024|02|11}}\n| visitor_qtr1 = 0\n| visitor_qtr2 = 10\n| visitor_qtr3 = 0\n| visitor_qtr4 = 9\n| home_qtr1 = 0\n| home_qtr2 = 3\n| home_qtr3 = 10\n| home_qtr4 = 6\n';
  expect(final('Super Bowl LVIII', `${half}| visitor_qtr5 = 3\n| home_qtr5 = 6\n`)).toMatchObject({ hs: 25, as: 22, extra: 'after overtime' }); expect(final('Super Bowl X', half)).toMatchObject({ hs: 19, as: 19, extra: null });
  const now = Date.parse('2026-12-31T18:00:00Z'), two = lock({ question: 'At 09:00 UTC on 31 December 2026 my agent confirmed a fare guarantee for 90 minutes and a seat hold for 36 hours. Until when is each valid?' }, now);
  expect(two.status).toBe('partly_held'); expect(two.answer).toContain('2026-12-31 10:30'); expect(two.answer).toContain('2027-01-01 21:00');
  const both = credit({ question: 'Can a VantageScore 3.0 be 880? And can a FICO Bankcard Score 8 be 880?' }); expect(both.answer).toMatch(/880 is NOT possible .*Vantage.*880 is possible .*Bankcard/);
  expect(accountsIn('Is GB29 NWBK 6016 1331 9268 19 a valid IBAN? And FR14 2004 1010 0505 0001 3M02 607?')).toEqual(['GB29 NWBK 6016 1331 9268 19', 'FR14 2004 1010 0505 0001 3M02 607']);
  expect(worth('What is 2.5 ETH worth in euros right now?', 'ETH')).toEqual({ amount: 2.5, to: 'EUR' }); expect(worth('What is the price of BTC?', 'BTC')).toBeNull(); expect(worth('Is 1 ETH above 2000 euros?', 'ETH')).toBeNull();
  expect(spot('Is Maven org.apache.logging.log4j:log4j-core 2.14.1 affected?')).toBe('maven:org.apache.logging.log4j:log4j-core@2.14.1');
});

it('keeps the points of the fifth review closed', () => {
  expect(masked('4111 1111 1111 1111')).toBe('card ending in 1111'); expect(masked('GB29 NWBK 6016 1331 9268 19')).toBe('IBAN GB29…19');
  expect(worth('What is -2 ETH worth in euros?', 'ETH')).toBeNull(); expect(worth('What is 0,5 BTC worth in euros?', 'BTC')).toEqual({ amount: 0.5, to: 'EUR' }); expect(worth('What is .05 BTC worth in euros?', 'BTC')).toEqual({ amount: 0.05, to: 'EUR' }); expect(worth('What is 1,500 ETH worth in Indian rupees?', 'ETH')).toEqual({ amount: 1500, to: 'INR' });
  expect(currencyOf('Is this a real price in real time?')).toBe('USD'); expect(currencyOf('in Swiss francs')).toBe('CHF'); expect(currencyOf('What is it in €?')).toBe('EUR');
  const now = Date.parse('2026-12-31T18:00:00Z'); expect(lock({ question: 'Departure is 10:00 UTC on 5 January 2027. Fare guarantee for 90 minutes and seat hold for 36 hours. When do they expire?' }, now).answer).not.toContain('2027-01-05 11:30');
  expect(credit({ question: 'Is a FICO score of 750 possible? Is a Canadian score of 880 possible? Is 999 possible on either scale?' }).scale).not.toContain(';'); // three questions are not two
  const box = (o: string) => `\n| visitor = A\n| home = B\n| date = {{Start date|2024|02|11}}\n${['visitor', 'home'].map((t) => [7, 7, 0, 7].map((n, i) => `| ${t}_qtr${i + 1} = ${n}`).join('\n')).join('\n')}\n${o}\n`;
  expect(final('Super Bowl X', box('| visitor_ot = 3\n| visitor_qtr5 = 3\n| home_ot = 0\n| home_qtr5 = 0'))).toMatchObject({ as: 24, hs: 21 }); expect(final('Super Bowl X', box('| visitor_ot = 0\n| home_ot = 0'))).toMatchObject({ extra: null });
});
