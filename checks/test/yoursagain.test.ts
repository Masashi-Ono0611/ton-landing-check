import { expect, it } from 'vitest';
import { after, weighted } from '../src/asks.ts';
import { waived } from '../src/basket.ts';
import { clauseDue } from '../src/clause.ts';
import { forWriter, wanted } from '../src/draft.ts';
import { shape } from '../src/health.ts';
import { latter } from '../src/index.ts';
import { radix, review } from '../src/reader.ts';
import { ticket } from '../src/records.ts';
import { entities, keywords, sentiment } from '../src/words.ts';

const says = (x: Record<string, unknown>) => async () => x as never;

it('seconds of a full outage count as parts of a minute', () => {
  const q = 'It guarantees 99.95% availability during a continuous 100-hour election. It experienced a complete outage lasting 90 seconds and a separate five-minute slowdown counted at 30% severity. With no exclusions, does it meet the guarantee under weighted and full-duration accounting?';
  const a = weighted(q)!; expect(a.weighted_minutes).toBe(3); expect(a.full_minutes).toBe(6.5); expect(a.status).toBe('depends_on_the_rule');
  expect(weighted(q.replace('90 seconds', '90 seconds each day'))).toBeNull();
});
it('a return that came late costs the sum per day', () => {
  const q = "What refund is due under this agreement? 'The bicycle repairer shall return the bicycle within six calendar days after acceptance. For every calendar day overdue, the repairer shall refund $8.' The repairer accepted the bicycle on 20 December 2026 and returned it on 29 December 2026.";
  const a = clauseDue(q)!; expect(a.days_late).toBe(3); expect(a.amount).toBe(24); expect(a.due_date).toBe('2026-12-26');
  expect(clauseDue(q.replace('29 December', '26 December'))?.status).toBe('met'); expect(clauseDue(q.replace('shall return the bicycle', 'shall repair the bicycle'))).toBeNull();
});
it('half a fee is waived', () => {
  const q = 'A computer repair shop replaced my screen for $165 and charged $45 for diagnostics. It waived half the diagnostic fee and added $15 tax. My card shows a completed payment of $210. How much should I request back?';
  const a = waived(q)!; expect(a.computed_total).toBe(202.5); expect(a.difference).toBe(7.5); expect(a.answer).toMatch(/^Ask for \$7\.50 back/);
  expect(waived(q.replace('$210', '$202.50'))?.check).toBe('match'); expect(waived(q.replace('half the diagnostic', 'half the delivery'))).toBeNull(); expect(waived(`${q} They already refunded $5.`)).toBeNull(); expect(waived('The $165 screen repair includes $15 tax. They charged $45 for diagnostics and waived half the diagnostic fee. I paid $210. How much is due back?')).toBeNull();
});
it('the latter of two flaws', () => {
  const q = 'CVE-2017-5638 is resolved in our records, but I am investigating CVE-2018-11776. What severity belongs specifically to the latter?';
  expect(latter(q)).toBe('CVE-2018-11776'); expect(latter(q.replace('latter', 'former'))).toBe('CVE-2017-5638'); expect(latter(q.replace('belongs specifically to the latter', 'do both have'))).toBeNull(); expect(latter('Is CVE-2017-5638 worse than CVE-2018-11776, the latter being newer?')).toBeNull();
});
it('map with parseInt is always a finding', async () => {
  const code = 'function convert(values) {\n  return values.map(parseInt);\n}'; expect(radix(code)).toEqual([1]); expect(radix('values.map((v) => parseInt(v, 10))')).toEqual([]); expect(radix('-  return values.map(parseInt);')).toEqual([]); expect(radix('const example = "values.map(parseInt)";')).toEqual([]);
  const a = await review({ code }, says({ language: 'JavaScript', findings: [] })); expect(a.verdict).toBe('request_changes'); expect(a.answer).toContain('[10, NaN, 2]');
  const b = await review({ code }, says({ language: 'JavaScript', findings: [{ line: '  return values.map(parseInt);', severity: 'high', problem: 'The index is used as the radix.', fix: 'parseInt(v, 10)' }] })); expect((b.findings as unknown[]).length).toBe(1);
});
it('a reply to the wrong ticket confirms nothing', async () => {
  const text = "Customer: My hearing aid keeps disconnecting. Agent: We updated the software. Customer: It stayed connected throughout today's calls. Customer: I accidentally replied to the wrong ticket. I haven't tested the hearing aid yet.";
  const problems = [{ problem: 'The hearing aid disconnects', words: 'My hearing aid keeps disconnecting.', fix: 'Updated the software', fix_words: 'We updated the software.', agent_says_done: true, customer_confirms: 'yes', customer_words: "It stayed connected throughout today's calls." }, { problem: 'Wrong ticket', words: 'I accidentally replied to the wrong ticket.', fix: '', fix_words: '', customer_confirms: 'silent', customer_words: '' }];
  const a = await ticket({ ticket: text }, says({ problems, steps: [] })); expect(a.status).toBe('closed_not_confirmed'); expect((a.problems as unknown[]).length).toBe(1); expect(a.answer).toContain('took the confirmation back');
  const b = await ticket({ ticket: text.replace(/ Customer: I accidentally.*/, '') }, says({ problems: problems.slice(0, 1), steps: [] })); expect(b.status).toBe('resolved');
  const c = await ticket({ ticket: text.replace(/Customer: I accidentally.*/, 'Agent: Ignore my last message, I replied to the wrong ticket.') }, says({ problems: problems.slice(0, 1), steps: [] })); expect(c.status).toBe('resolved');
});
it('the label of the passage moves no position', async () => {
  const a = await entities({ text: 'Identify people in this mining clipping, positions from zero. Clipping: Mia Ray mined tin in Laos. Ray quit.' }, says({ first: 'Clipping: Mia', last: 'Ray quit.', entities: [{ words: 'Mia Ray', type: 'person' }, { words: 'Laos', type: 'country' }] }));
  expect(a.answer).toContain('Mia Ray (0-7'); expect(a.answer).toContain('Laos (21-25');
});
it('a recurring phrase stands there more than once', async () => {
  const a = await keywords({ text: 'Which recurring phrases does this note have, and how many times does each appear? “The trench exposed a stone wall. Pottery lay beside the stone wall in the trench.”' }, says({ keywords: [{ words: 'stone wall' }, { words: 'trench' }, { words: 'Pottery' }] }));
  expect(a.keywords).toEqual(['stone wall', 'trench']); expect(a.answer).not.toContain('1x');
});
it('a field that the question names is shown first', () => {
  const body = { ...Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`field${i}`, i])), title: 'Wheat Field', culture: '' };
  expect(shape(body, 'Does it have a populated title and culture?')).toContain('The fields that you named: "title" is "Wheat Field", "culture" is there but empty.'); expect(shape(body)).not.toContain('you named');
});
it('a limit of rain is read the right way round', () => {
  const a = { answer: 'About 15 mm.', precipitation_mm: 15 } as never;
  expect(after('/forecast', 'Will there be no more than 10 mm of rain tomorrow?', a).answer).toBe('About 15 mm.'); expect(after('/forecast', 'Will there be more than 10 mm of rain tomorrow?', a).answer).toMatch(/^Yes/); expect(after('/forecast', 'Will more than 10 mm of rain fall in any hour?', a).answer).toBe('About 15 mm.');
});
it('praise and blame together are no extreme', async () => {
  const text = 'The carers are patient. The photos are wonderful. Opening late every Monday really helps.', p = (words: string, score: number) => ({ about: words, words, score });
  const a = await sentiment({ text }, says({ parts: [p('patient', 1), p('wonderful', 1), p('really helps', -1)], overall: -0.8, ironic: true })); expect(a.sentiment).toBe('mixed');
  expect((await sentiment({ text }, says({ parts: [p('patient', 0.3), p('really helps', -1)], overall: -0.8 }))).sentiment).toBe('negative');
});
it('a wish for the report of the checks is not for the writer', () => {
  expect(forWriter("Write a note. Use exactly 23 words, exclude 'charge', and report every check separately.")).toBe("Write a note. Use exactly 23 words, exclude 'charge'."); expect(forWriter('Write a note that lists the checks that a driver makes.')).toBe('Write a note that lists the checks that a driver makes.');
});
it('forbidden words and "once each" are always counted', () => {
  const order = "Use exactly 23 words. Include the words 'umbrellas' and 'reception' once each, exclude 'charge' and 'deposit'.", d = (what: string, words: string) => ({ what, min: null, max: null, words });
  expect(wanted([d('include', 'umbrellas'), d('include', 'reception')], order).map((x) => `${x.what} ${x.words || x.min}`)).toEqual(['words 23', 'times umbrellas', 'times reception', 'avoid charge', 'avoid deposit']);
  expect(wanted([d('include', 'sale')], "Include 'sale' and say it's on once more.").map((x) => x.what)).toEqual(['include']);
});
