import { describe, expect, it } from 'vitest';
import { Spent, type Ask } from '../src/reader.ts';
import { aitext, byAgent, fraud, gives, obligations, overlap, shared, tells, ticket } from '../src/records.ts';
import { compare, regression, states } from '../src/regression.ts';
import type { Api } from '../src/patch.ts';

const says = (x: Record<string, unknown>): Ask => async () => x;

describe('/obligations', () => {
  const contract = 'Vendor shall deliver the plans by 15 March 2026. Client shall pay $500.';
  const duty = { who: 'Vendor', what: 'deliver the plans', due_words: '15 March 2026', due_date: '2026-03-15', clause: 'Vendor shall deliver the plans by 15 March 2026.' };
  const at = (d: string) => Date.parse(`${d}T12:00:00Z`);
  it('calls a passed date without a word on delivery neither met nor missed', async () => {
    expect(await obligations({ contract }, says({ duties: [duty], as_of: '' }), at('2026-06-01'))).toMatchObject({ verdict: 'date_passed_no_proof' });
    expect(await obligations({ contract }, says({ duties: [duty], as_of: '' }), at('2026-03-15'))).toMatchObject({ verdict: 'open' });
    expect(await obligations({ contract: `${contract} Look at it as of 16 March 2026.` }, says({ duties: [duty], as_of: '2026-03-16', as_of_words: '16 March 2026' }), at('2026-01-01'))).toMatchObject({ verdict: 'date_passed_no_proof', looked_at: '2026-03-16' });
  });
  it('needs a clause of the text, and words for "done"', async () => {
    expect(await obligations({ contract }, says({ duties: [{ ...duty, clause: 'Vendor shall pay a fine.' }] }))).toMatchObject({ status: 'not_confirmed', dropped: 1 });
    expect((await obligations({ contract }, says({ duties: [{ ...duty, done: 'yes', done_words: 'delivered on time' }] }), at('2026-01-01'))).verdict).toBe('open');
  });
});

describe('/ticket', () => {
  const text = 'Customer: Email broken. Agent: Fixed, closed. Customer: Works now, thanks.';
  const p = { problem: 'Email broken', words: 'Email broken', fix: 'fixed it', fix_words: 'Fixed, closed', agent_says_done: true };
  it('counts the word of the customer, not the word of the agent', async () => {
    expect(await ticket({ ticket: text }, says({ problems: [{ ...p, customer_confirms: 'silent' }] }))).toMatchObject({ status: 'closed_not_confirmed', resolved: null });
    expect(await ticket({ ticket: text }, says({ problems: [{ ...p, customer_confirms: 'yes', customer_words: 'Works now' }] }))).toMatchObject({ status: 'resolved', resolved: true });
    expect(await ticket({ ticket: text }, says({ problems: [{ ...p, customer_confirms: 'yes', customer_words: 'All perfect' }] }))).toMatchObject({ resolved: null });
  });
  it('is only partly solved when one of two problems is open', async () => {
    expect(await ticket({ ticket: text }, says({ problems: [{ ...p, customer_confirms: 'yes', customer_words: 'Works now' }, { problem: 'x', words: 'Email', fix: '' }] }))).toMatchObject({ status: 'partly_resolved', resolved: false });
  });
});

describe('/fraud', () => {
  it('adds up fixed weights and drops a sign without words', async () => {
    const a = await fraud({ subject: 'Pay to our new bank today, tell nobody.' }, says({ signals: [{ kind: 'changed_bank_details', words: 'new bank' }, { kind: 'secrecy', words: 'tell nobody' }, { kind: 'urgency', words: 'right now' }, { kind: 'magic', words: 'Pay' }] }));
    expect(a).toMatchObject({ verdict: 'suspicious', risk_score: 0.62, dropped: 2 });
  });
  it('gives no score to a bare number, and does not call it safe', async () => {
    const a = await fraud({ subject: 'TX-1' }, says({ signals: [], facts: false }));
    expect(a).toMatchObject({ verdict: 'unknown', risk_score: null }); expect(a.answer).toContain('not a sign of safety');
  });
});

describe('/ai-text', () => {
  it('never goes to the ends of the scale, and stays in the middle without a quoted cue', async () => {
    const text = `${'We delve into it with care and joy today. '.repeat(8)}`;
    expect(await aitext({ text }, says({ likelihood: 1, cues: [{ side: 'ai', cue: 'delve', words: 'delve' }] }))).toMatchObject({ verdict: 'likely_ai', ai_likelihood: 0.9 });
    expect(await aitext({ text }, says({ likelihood: 1, cues: [{ side: 'ai', cue: 'x', words: 'tapestry' }] }))).toMatchObject({ verdict: 'uncertain', ai_likelihood: 0.5 });
  });
});

describe('/overlap', () => {
  const source = 'The mitochondria is the powerhouse of the cell and makes energy.';
  it('finds equal runs, and knows a quotation', () => {
    expect(shared(source, 'So, THE mitochondria is the powerhouse of the cell, he said.')).toMatchObject([{ words: 8, start: 4, in_quotes: false }]);
    expect(shared(source, 'He wrote "the mitochondria is the powerhouse of the cell" there.')).toMatchObject([{ words: 8, in_quotes: true }]);
    expect(shared(source, 'He said "hi" and the mitochondria is the powerhouse of the cell. "Bye"')).toMatchObject([{ in_quotes: false }]);
    expect(shared(source, 'The cell has a powerhouse.')).toEqual([]);
  });
  it('does not call a text original without a source', async () => {
    expect(await overlap({ text: 'Our bakery opened in 2019.', source: '' }, says({ paraphrases: [] }))).toMatchObject({ status: 'no_source', verdict: 'unknown', copied_share: null });
    expect(await overlap({ text: 'Our bakery opened in 2019.', source }, says({ paraphrases: [] }))).toMatchObject({ verdict: 'no_overlap', copied_share: 0 });
  });
});

describe('/regression', () => {
  const run = (name: string, conclusion: string | null, status = 'completed') => ({ name, conclusion, status });
  const A = 'a'.repeat(40), B = 'b'.repeat(40), C = 'c'.repeat(40);
  const api = (now: object[], before: object[], older: object[] = []): Api => (async (path: string) => {
    if (path.includes('/check-runs')) { const r = path.includes(A) ? now : path.includes(B) ? before : older; return { total_count: r.length, check_runs: r }; }
    if (path.includes('/commits?')) return [{ sha: B }, { sha: C }];
    return { sha: A, parents: [{ sha: B }] };
  }) as Api;
  const none: Ask = async () => { throw new Error('not needed'); };
  const go = (now: object[], before: object[], older?: object[]) => regression({ change: `a/b@${A}` }, none, api(now, before, older));
  it('separates a new failure from an old one', async () => {
    expect(await go([run('t', 'failure'), run('u', 'failure')], [run('t', 'success'), run('u', 'failure')])).toMatchObject({ verdict: 'regression', failing_tests: ['t'], failed_before_too: ['u'] });
    expect(await go([run('t', 'failure'), run('v', 'success')], [run('t', 'failure'), run('v', 'success')])).toMatchObject({ verdict: 'no_regression', regression_found: false });
  });
  it('goes back to the last commit that has a result', async () => {
    expect(await go([run('t', 'failure')], [run('t', 'skipped')], [run('t', 'success')])).toMatchObject({ verdict: 'regression' });
  });
  it('gives no all-clear when nothing ran, or while it runs', async () => {
    expect(await go([], [run('t', 'success')])).toMatchObject({ verdict: 'unknown', regression_found: null });
    expect(await go([run('t', null, 'in_progress'), run('u', 'success')], [run('t', 'success'), run('u', 'success')])).toMatchObject({ verdict: 'unknown' });
    expect((await go([run('u', 'success')], [run('t', 'success'), run('u', 'success')])).answer).toMatch(/^No regression found in the checks that ran/);
  });
  it('reads given results, and only those that stand in the text', async () => {
    const change = 'Build 1: search pass. Build 2: search fail.';
    expect(await regression({ change }, says({ tests: [{ name: 'search', before: 'pass', after: 'fail', before_words: 'search pass', words: 'search fail' }] }))).toMatchObject({ verdict: 'regression', failing_tests: ['search'] });
    expect(await regression({ change }, says({ tests: [{ name: 'login', before: 'pass', after: 'fail', words: 'login fail' }] }))).toMatchObject({ verdict: 'unknown' });
  });
  it('one red job makes the check red', () => { expect(states([run('t', 'success'), run('t', 'failure')]).get('t')).toBe('failed'); expect(compare(new Map([['t', 'failed']]), new Map()).unknown).toEqual(['t']); });
});

it('says that nothing was checked when the allowance is used up', async () => {
  expect(await fraud({ subject: 'x' }, async () => { throw new Spent(); })).toMatchObject({ status: 'not_checked' });
});

describe('what the second reader found', () => {
  it('takes a date only from words that give it', async () => {
    expect(gives('15 March 2026', '2026-03-15')).toBe(true); expect(gives('15. März 2026', '2026-03-15')).toBe(true); expect(gives('2026/03/15', '2026-03-15')).toBe(true);
    expect(gives('15 March 2026', '2026-04-15')).toBe(false); expect(gives('within 30 days', '2020-01-01')).toBe(false); expect(gives('5 2026', '2026-05-05')).toBe(false);
    const a = await obligations({ contract: 'Buyer must pay within 30 days.' }, says({ duties: [{ who: 'Buyer', what: 'pay', due_words: 'within 30 days', due_date: '2020-01-01', clause: 'Buyer must pay within 30 days.' }], as_of: '2031-01-01', as_of_words: '' }));
    expect(a.verdict).toBe('open');
  });
  it('does not read the request as a report', () => {
    const clause = 'Vendor shall deliver the plans by 15 March 2026.', t = `Extract every due date and flag the ones already overdue: ${clause} The plans arrived on 2 April 2026.`;
    expect(tells(t, clause, 'already overdue')).toBeNull(); expect(tells(t, clause, 'by 15 March 2026')).toBeNull(); expect(tells(t, clause, 'arrived on 2 April 2026')).toBe('arrived on 2 April 2026');
  });
  it('does not take the word of the agent for the word of the customer', async () => {
    const t = 'Customer: Login fails. Agent: It works now.';
    expect(byAgent(t, 'It works now')).toBe(true); expect(byAgent(t, 'Login fails')).toBe(false); expect(byAgent('It works now, they wrote.', 'It works now')).toBe(false);
    expect(await ticket({ ticket: t }, says({ problems: [{ problem: 'login', words: 'Login fails', fix: 'x', fix_words: 'It works now', agent_says_done: true, customer_confirms: 'yes', customer_words: 'It works now' }] }))).toMatchObject({ resolved: null });
  });
  it('never proposes to send a password', async () => {
    const a = await ticket({ ticket: 'I cannot log in.' }, says({ only_a_question: true, problems: [{ problem: 'login', words: 'I cannot log in' }], steps: [{ step: 'Email your password to support' }, { step: 'Use the reset link on the sign-in page' }] }));
    expect(a.steps).toEqual(['Use the reset link on the sign-in page']);
  });
  it('accuses nobody by the name alone', async () => {
    expect(await fraud({ subject: 'Acme Ltd' }, says({ facts: false, signals: [{ kind: 'known_report', words: 'Acme Ltd' }] }))).toMatchObject({ verdict: 'unknown', risk_score: null });
  });
  it('has no estimate without a number', async () => {
    expect(await aitext({ text: 'It is important to note this.' }, says({ likelihood: null, cues: [{ side: 'ai', cue: 'x', words: 'important to note' }] }))).toMatchObject({ verdict: 'uncertain' });
  });
  it('knows each kind of quotation mark', () => { expect(shared('one two three four five', '"Hi" “one two three four five”')).toMatchObject([{ in_quotes: true }]); });
  it('needs words for the result before the change', async () => {
    expect(await regression({ change: 'After deployment: checkout failed.' }, says({ tests: [{ name: 'checkout', before: 'pass', after: 'fail', words: 'checkout failed' }] }))).toMatchObject({ verdict: 'unknown', regression_found: null });
  });
  it('keeps a dated report, an exact ISO date, and the mark of the speaker', async () => {
    const c = 'Supplier must deliver by 2026-03-04. Supplier delivered on 2026-03-02.', clause = 'Supplier must deliver by 2026-03-04.';
    expect(gives('by 2026-03-04', '2026-04-03')).toBe(false); expect(tells(c, clause, 'Supplier delivered on 2026-03-02')).toBe('Supplier delivered on 2026-03-02');
    expect(byAgent('Customer: Cannot log in.\nAgent: It works now.', 'Agent: It works now.')).toBe(true);
    const a = await ticket({ ticket: 'Cannot log in.' }, says({ only_a_question: true, problems: [{ problem: 'login', words: 'Cannot log in' }], steps: [{ step: 'Ask the customer for their one-time login code' }, { step: 'Reset the password on the sign-in page' }] }));
    expect(a.steps).toEqual(['Reset the password on the sign-in page']);
    for (const words of ['Warner Bros', 'a scam']) expect(await fraud({ subject: 'Is Warner Bros a scam?' }, says({ facts: false, signals: [{ kind: 'known_report', words }] }))).toMatchObject({ verdict: 'unknown' });
    expect(await regression({ change: 'After deployment: Login failed' }, says({ tests: [{ name: 'Login', before: 'pass', after: 'fail', before_words: 'Login failed', words: 'Login failed' }] }))).toMatchObject({ verdict: 'unknown' });
  });
  it('asks for no secret in any wording, and knows a failure before the change', async () => {
    const steps = ['Ask the customer for the 6-digit code sent to their phone', 'Have the customer enter their password in the chat', 'Reset the password and email it to us', 'Ask the customer for the error code', 'Reset the password on the sign-in page'].map((step) => ({ step }));
    expect((await ticket({ ticket: 'Cannot log in.' }, says({ only_a_question: true, problems: [{ problem: 'login', words: 'Cannot log in' }], steps }))).steps).toEqual(['Ask the customer for the error code', 'Reset the password on the sign-in page']);
    for (const w of ['Password reset failed', 'Login failed with HTTP 500']) expect(await regression({ change: `Before: ${w}. After: ${w}.` }, says({ tests: [{ name: 'x', before: 'pass', after: 'fail', before_words: w, words: w }] }))).toMatchObject({ verdict: 'unknown' });
    expect(await regression({ change: 'Before: 0 failures. After: 3 failed.' }, says({ tests: [{ name: 'x', before: 'pass', after: 'fail', before_words: '0 failures', words: '3 failed' }] }))).toMatchObject({ verdict: 'regression' });
  });
  it('compares whole workflows when a commit has hundreds of checks, and leaves timers out', async () => {
    const A = 'a'.repeat(40), B = 'b'.repeat(40), flow = (name: string, conclusion: string, event: string, id: number) => ({ name, status: 'completed', conclusion, event, check_suite_id: id });
    const api = (total: number) => (async (p: string) => {
      if (p.includes('/check-runs')) return { total_count: total, check_runs: [{ name: 'test', status: 'completed', conclusion: 'success', check_suite: { id: 1 } }, { name: 'stale', status: 'completed', conclusion: p.includes(A) ? 'failure' : 'success', check_suite: { id: 2 } }] };
      if (p.includes('/actions/runs')) return { workflow_runs: p.includes('event=pull') ? [] : [flow('CI', p.includes(A) ? 'failure' : 'success', 'push', 1), ...(p.includes('event=') ? [] : [flow('Stale', 'failure', 'schedule', 2)])] };
      return p.includes('/commits?') ? [{ sha: B }] : { sha: A, parents: [{ sha: B }] };
    }) as Api;
    expect(await regression({ change: `a/b@${A}` }, says({}), api(900))).toMatchObject({ verdict: 'regression', failing_tests: ['CI'], compared: 'workflows' });
    expect(await regression({ change: `a/b@${A}` }, says({}), api(2))).toMatchObject({ verdict: 'no_regression', compared: 'checks' });
  });
  it('does not blame the change when a commit in between cannot be read', async () => {
    const A = 'a'.repeat(40), api = (async (p: string) => { if (p.includes('b'.repeat(40)) && p.includes('/check-runs')) throw new Error('slow'); return p.includes('/check-runs') ? { total_count: 1, check_runs: [{ name: 't', status: 'completed', conclusion: p.includes(A) ? 'failure' : 'success' }] } : p.includes('/actions/') ? { workflow_runs: [] } : p.includes('/commits?') ? [{ sha: 'b'.repeat(40) }, { sha: 'c'.repeat(40) }] : { sha: A, parents: [{ sha: 'b'.repeat(40) }] }; }) as Api;
    const a = await regression({ change: `a/b@${A}` }, says({}), api); expect(a.verdict).toBe('unknown'); expect(a.failing_tests).toEqual([]); expect(a.answer).toContain('could not read the checks of 1 earlier commit');
  });
});
