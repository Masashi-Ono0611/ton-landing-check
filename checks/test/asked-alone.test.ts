import { describe, expect, it } from 'vitest';
import { cve, readRecord, triage, type Cve, type Sources } from '../src/cve.ts';
import { airportsIn, bodyIn, filled, hoursIn, wishIn } from '../src/index.ts';
import { keywords, quotedBody } from '../src/words.ts';
import { changes, compared, twins } from '../src/twins.ts';
import { returnTerms } from '../src/terms.ts';
import { stale } from '../src/stale.ts';
import { texts } from '../src/senses.ts';
import { rates } from '../src/rates.ts';
import { write } from '../src/draft.ts';
import { credit } from '../src/credit.ts';

/** A person who tries a service sends one sentence and no other field. These parts read what they need out of it. */
describe('a question alone', () => {
  it('finds the text that a request is about', () => {
    expect(bodyIn('Proofread this sentence for grammar only: The crates was sealed.')).toBe('The crates was sealed.');
    expect(bodyIn('The meeting is at 10:30 in room B.')).toBe('The meeting is at 10:30 in room B.');
    expect(quotedBody("How often is each named: 'Dark mode came first. Then dark mode came back.' Count both.")).toBe('Dark mode came first. Then dark mode came back.');
    expect(quotedBody("Compare 'one two three four five six' with 'one two three four five seven'")).toBeNull(); // two texts have no single body
  });
  it('reads a number of hours, a wished field and two airports', () => {
    expect(hoursIn('Will it rain in the next six hours?')).toBe('6');
    expect(hoursIn('Will it rain today?')).toBe('');
    expect(wishIn('Our client expects a JSON object with a slideshow field.')).toBe('JSON field slideshow');
    expect(wishIn('Is the page up?')).toBe('');
    expect(airportsIn('', 'We fly from Seattle (SEA) to San Francisco (SFO) today.')).toBe('SEA to SFO');
  });
  it('counts the word that the question names, and no other form of it', async () => {
    const ask = async () => ({ keywords: [{ words: 'crate', why: '' }], topic: 'crates' });
    const a = await keywords({ text: "Count whole words in this note: 'A crate arrived. Two crates followed. The crate held a crate label.' How often does 'crate' occur?" }, ask);
    expect(a.answer).toMatch(/^"crate" stands 3 times/);
  });
});

describe('a quotation next to its original', () => {
  it('sees one lost word that turns the meaning around', () => {
    const a = compared("Does this excerpt repeat the resolution? Original: 'The directors did not authorize the sale.' Published excerpt: 'The directors did authorize the sale.'")!;
    expect(a.verdict).toBe('altered');
    expect(a.answer).toContain('"not" was left out');
    expect(a.answer).toContain('turn the meaning around');
  });
  it('confirms equal texts, and says that the source itself was not checked', () => {
    const a = compared("Original minutes: 'The committee approved the budget.' Proposed quotation: 'The committee approved the budget.' Is it exact?")!;
    expect(a.verdict).toBe('word_for_word');
    expect(a.answer).toContain('If the original itself is right, we did not check.');
  });
  it('stays silent when it is not clear which text is the original', () => {
    expect(twins("Is 'one two three four' like 'one two three five'?")).toBeNull();
    expect(compared('Is the quote right: "To be or not to be"?')).toBeNull();
  });
  it('lists what was changed, added and left out', () => {
    expect(changes('up to ten hours of playback', 'up to twelve hours of continuous playback').list).toEqual([{ kind: 'changed', original: 'ten', copy: 'twelve' }, { kind: 'added', original: '', copy: 'continuous' }]);
  });
});

const none: Cve = { id: 'CVE-2020-0001', state: 'published', title: '', scores: [], seen: null };
const from = (r: Partial<Cve>, epss = 0.5): Sources => ({ record: async (id) => ({ ...none, ...r, id }), nvd: async () => [{ by: 'NVD', version: '3.1', score: 7.5, severity: 'high' }, { by: 'NVD', version: '2.0', score: 5, severity: 'medium' }], kev: async () => new Map(), epss: async (ids) => Object.assign(new Map(ids.map((i) => [i, epss])), { day: '2026-12-30' }) });
describe('CVE numbers', () => {
  it('names the CVE that took the place of a rejected one', async () => {
    const r = readRecord('CVE-2023-5129', { cveMetadata: { cveId: 'CVE-2023-5129', state: 'REJECTED' }, containers: { cna: { rejectedReasons: [{ value: 'Rejected. Duplicate of CVE-2023-4863.' }] } } });
    expect(r.now).toBe('CVE-2023-4863');
    expect((await cve({ cve: 'CVE-2023-5129', version: '' }, from(r))).answer).toContain('a duplicate of CVE-2023-4863');
  });
  it('puts the asked version first, keeps the others, and dates the EPSS value', async () => {
    const a = await cve({ cve: 'CVE-2020-0001', version: '2.0' }, from({}));
    expect(a.score).toBe(5);
    expect(a.answer).toContain('Other scores exist: 7.5');
    expect(a.answer).toContain('EPSS of 2026-12-30 gives 0.5');
  });
  it('leaves out a broken number and says so', async () => {
    const a = await triage({ cves: 'CVE-2020-0001, CVE-2020-0001 and CVE-2020-0001X' }, from({}));
    expect(a.order).toEqual(['CVE-2020-0001']);
    expect(a.answer).toContain('Not a valid CVE number, so left out and not guessed: CVE-2020-0001X');
    expect(a.answer).toContain('is counted once');
  });
});

it('does not count the checks that a model writes below its own text', async () => {
  const ask = async () => ({ demands: [{ what: 'words', min: 5, max: 5, words: '' }], title: '', text: 'Our library reopens on Monday.\n\nConstraint checks:\n- Words: 5 (exact)', open: [] });
  const a = await write({ prompt: 'Write a notice of exactly 5 words. Show the checks separately.' }, ask);
  expect(a.status).toBe('written');
  expect(a.answer).toContain('Counted by a program: exactly 5 words (5)');
  expect(a.text).toBe('Our library reopens on Monday.');
});

describe('terms and times in the question itself', () => {
  const now = Date.parse('2026-12-31T07:00:00Z');
  it('works out a return by the terms of a shop that we do not know', () => {
    const a = returnTerms('Returns are allowed through day 30 after delivery, excluding delivery day. Opened appliances are accepted with a 15% restocking fee. Original shipping is nonrefundable. I paid $240 plus $18 shipping, received it on 10 December 2026 and opened it. What do I get back on 31 December 2026?', now)!;
    expect(a).toMatchObject({ status: 'inside_terms', refund_amount: 204 });
    expect(a.answer).toContain('$18.00 for shipping stays with the shop');
    expect(returnTerms('Unused items can go back within 21 calendar days after delivery, with the day after delivery as day 1. It arrived 14 December 2026. Can I return it on 31 December 2026?', now)!.answer).toContain('so 4 are left');
  });
  it('calls a value by its age, and not a current price', () => {
    expect(stale('Our feed promises an update every five minutes. It is now 14:00 UTC, and the most recent SOL/USD observation is from 12:40 UTC today. What current price?')).toMatchObject({ status: 'old_value', age_minutes: 80 });
    expect(stale('We cached MSFT at $420.50 at 16:00 New York time on 30 December 2026. The report is prepared at 08:00 New York time on 31 December 2026. Is it current?')).toMatchObject({ age_minutes: 960 });
    expect(stale('What is the SOL price now?')).toBeNull();
    expect(stale('Cached at 16:00 New York time, now it is 12:00 UTC. Current?')).toBeNull(); // two clocks: we do not guess
  });
  it('gives each quoted text its own vector', () => {
    expect(texts("The test has two inputs: 'Refund approved', 'Refund not approved'. Return an embedding for each.")).toEqual(['Refund approved', 'Refund not approved']);
  });
  it('finds the newest value for a day that has none yet, and since when it holds', async () => {
    const read = async () => ({ IUDBEDR: { pct: 4, date: '2026-12-29', since: '2026-11-05' } });
    const a = await rates({ rate: 'Our UK treasury dashboard needs the Bank of England Bank Rate in force on 31 December 2026' }, read, now);
    expect(a.rate_pct).toBe(4); expect(a.answer).toContain('took effect on 2026-11-05');
    expect((await rates({ rate: 'Bank of England Bank Rate on 1 March 2024' }, read, now)).status).toBe('not_covered');
  });
});

it('keeps what the second reader of this code found', async () => {
  const now = Date.parse('2026-12-31T07:00:00Z');
  expect(returnTerms('30-day return policy. Delivered 5 days ago. Returning a $100 item. Deduct a $5 handling fee and $10 shipping from the refund.', now)!.refund_amount).toBe(85);
  expect(stale('Cached price at 10:00, now 10:01. Updates every 15 minutes. Is it fresh?')).toMatchObject({ status: 'inside_interval', age_minutes: 1 });
  expect(stale('Cached price at 23:55, now 00:05. Updates every 15 minutes. Is it fresh?')).toBeNull();
  expect(stale('Cached price at 10:00, now 10:30. Updates every 0 minutes.')!.answer).not.toContain('Infinity');
  expect(compared('Original: "The temperature was -20 degrees." Copy: "The temperature was 20 degrees."')!.verdict).toBe('altered');
});

it('counts two equal payments of one kind', () => {
  const text = 'Gross monthly income $5000. Rent $1200. Car payment $400. Second car payment $400.';
  expect(credit({ question: text }).answer).toMatch(/\b40(?:\.0)?%/);
});

it('reads the question a second time when the first reading lost the place', async () => {
  let n = 0; const next = await filled('/temperature', new URLSearchParams({ question: 'Our office is in downtown Phoenix, Arizona. How warm is it?' }), async () => ({ fields: n++ ? [{ name: 'location', value: 'Phoenix, Arizona' }] : [] }));
  expect([n, next.get('location')]).toEqual([2, 'Phoenix, Arizona']);
});
