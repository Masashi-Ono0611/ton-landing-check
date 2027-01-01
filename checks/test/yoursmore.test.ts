import { expect, it } from 'vitest';
import { weighted } from '../src/asks.ts';
import { bare, wanted, measure } from '../src/draft.ts';
import { spot } from '../src/packages.ts';
import { nonces, offset, spfRedirect } from '../src/yours.ts';

it('a record with "all" ignores its redirect', () => {
  const q = "Our DNS holds 'v=spf1 ip4:192.0.2.18 -all redirect=example.net'. The destination publishes 'v=spf1 ip4:198.51.100.17 -all'. Would 198.51.100.17 pass, and does the redirect use a lookup?", a = spfRedirect(q)!;
  expect(a.spf_results).toEqual([{ ip: '198.51.100.17', result: 'fail' }]); expect(a.dns_lookup_mechanisms).toBe(0);
  expect(spfRedirect(q.replace('ip4:192.0.2.18 -all redirect=example.net', 'redirect=example.net ~all'))?.spf_results).toEqual([{ ip: '198.51.100.17', result: 'softfail' }]);
  expect(spfRedirect(q.replace(' -all redirect', ' redirect'))).toBeNull(); expect(spfRedirect(q.replace('ip4:192.0.2.18', 'mx'))).toBeNull(); expect(spfRedirect(`${q} And what if -all were removed?`)).toBeNull();
});
it('a batch total does not clear a single invoice', () => {
  const q = 'A supplier invoiced us VS71 at $450 before 8% tax and VS72 at $750 before 8% tax. The ledger records VS71 at $490 and VS72 at $806 including tax. Does the matching total justify clearing both?', a = offset(q)!;
  expect(a.status).toBe('mismatch'); expect(a.answer).toMatch(/^No: the batch total fits/); expect(a.differences).toEqual([{ id: 'VS71', due: 486, booked: 490, difference: 4 }, { id: 'VS72', due: 810, booked: 806, difference: -4 }]);
  expect(offset(q.replace('$490', '$486').replace('$806', '$810'))?.status).toBe('reconciled'); expect(offset(q.replace('$806', '$900'))?.answer).toMatch(/^No: neither/);
  expect(offset(`${q} A credit of $4 is open.`)).toBeNull(); expect(offset(q.replace('VS72 at $806', 'VS73 at $806'))).toBeNull();
});
it('another nonce is another message', () => {
  const q = 'Can I mark a CCTP v1 transfer as settled? Ethereum finalized MessageSent with source domain 0, destination domain 7 and nonce 86421. Polygon reports usedNonces equal to 1 for source domain 0 and nonce 86412.', a = nonces(q)!;
  expect(a.answer).toContain('source domain 0 and nonce 86421'); expect(a.answer).toContain('nothing here shows a failure'); expect(nonces(q.replace('86412', '86421'))).toBeNull();
});
it('periods in words, each with a weight', () => {
  const a = weighted('A network guarantees 99.95% availability over exactly 21 days. It had a six-minute blackout and three separate twelve-minute periods of degraded service, each counted at 25% severity. With no exclusions, which calculations satisfy the guarantee?')!;
  expect(a.weighted_minutes).toBe(15); expect(a.full_minutes).toBe(42); expect(a.allowed_minutes).toBe(15.12); expect(a.status).toBe('depends_on_the_rule');
});
it('"once" counts one word, and a forgotten number of words is counted', () => {
  const d = wanted([{ what: 'sentences', min: 1, max: 1, words: '' }, { what: 'words', min: 1, max: 1, words: 'tunnel' }, { what: 'words', min: 0, max: 0, words: 'snow' }], "A postcard in exactly 6 words. Use 'tunnel' once, no 'snow'.");
  expect(d.map((x) => x.what)).toEqual(['words', 'sentences', 'times', 'avoid']); expect(measure('The tunnel was dark and long.', d).every((k) => k.met)).toBe(true); expect(measure('A tunnel, then a tunnel, snow.', d).filter((k) => !k.met)).toHaveLength(2);
  expect(wanted([], 'Three sentences with exactly 8 words each.')).toEqual([]); expect(wanted([{ what: 'words', min: 38, max: 38, words: '' }], 'exactly 38 words')).toHaveLength(1);
});
it('a package "at version"', () => { expect(spot('Our Python list includes Django REST framework under the PyPI distribution name djangorestframework at version 3.14.0. Can you verify it?')).toBe('pypi:djangorestframework@3.14.0'); });
it('a report above the piece is no part of it', () => { expect(bare('Words: 38, Sentences: 3\n\nGreetings from the high rails, where the train whistles.', 'show the counts')).toBe('Greetings from the high rails, where the train whistles.'); expect(bare('Words: 3 of them matter here, and we say why.', '')).toContain('Words: 3'); });
it('the verb before a word decides if it must be there', () => {
  const order = "Use the words 'tunnel' and 'valley' once each, exclude 'snow' and 'delay', and mention 'rain'.", d = (w: string) => wanted([{ what: 'include', min: null, max: null, words: w }], order)[0]!.what;
  expect(['tunnel', 'valley', 'snow', 'delay', 'rain'].map(d)).toEqual(['include', 'include', 'avoid', 'avoid', 'include']);
});
it('leaves a case alone that holds more than the parts that we read', () => {
  expect(offset('We bought two units of A1 at $100 before 10% tax and three units of B2 at $50 before 10% tax. We booked A1 at $110 and B2 at $55 including tax. Does this reconcile?')).toBeNull();
  expect(nonces('CCTP MessageSent shows nonce 12,345. I checked usedNonces for nonce 13,456. Has my transfer settled?')?.sent_nonce).toBe('12345');
  expect(weighted('Did we meet 99.9% availability over 10 days with two six-minute blackouts and a twelve-minute degradation weighted at 25%?')?.weighted_minutes).toBe(15);
  expect(weighted('Did we meet 99.9% availability over 10 days with a six-minute blackout and seven twelve-minute periods of degraded service, each counted at 25% severity?')?.weighted_minutes).toBe(27);
  expect(weighted('Did we meet 99.9% availability over 10 days with several six-minute blackouts and a twelve-minute degradation weighted at 25%?')).toBeNull();
  expect(wanted([{ what: 'include', min: 1, max: 1, words: 'hope' }], "Avoid jargon. End the story on the word 'hope'.")[0]!.what).toBe('include');
});
it('reads no more into a question than it holds', () => {
  expect(offset('We have A1 for $100 before 10% tax and A2 for $200 before 10% tax. Our ledger, not including tax, shows A1 at $100 and A2 at $200. Do they reconcile?')).toBeNull();
  expect(nonces('CCTP MessageSent has nonce 0x2a. Destination usedNonces returns 1 for nonce 42. Are these the same message?')).toBeNull();
  expect(weighted('Did we meet 99.9% availability over 30 days with two 5-minute outages per day and 20 minutes of degradation at 50% severity?')).toBeNull();
  const d = (order: string, w: string) => wanted([{ what: 'include', min: 1, max: 1, words: w }], order)[0]!.what;
  expect(d("Avoid jargon and add the word 'tunnel' once.", 'tunnel')).toBe('include'); expect(d("Do not use 'snow', 'ice' or 'delay'.", 'delay')).toBe('avoid'); expect(d('Write it without the word snow.', 'snow')).toBe('avoid');
  expect(bare('Words: 3\nTwo sisters and their father reunite after ten years.', "Begin with 'Words: 3'.")).toContain('Words: 3');
});
