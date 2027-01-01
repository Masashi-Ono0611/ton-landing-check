import { describe, expect, it, vi } from 'vitest';
import { asker, extract, grammar, inside, places, review, Spent, type Ask } from '../src/reader.ts';
import { temperature } from '../src/weather.ts';
import type { Cities } from '../src/place.ts';

const says = (x: Record<string, unknown>): Ask => async () => x;

describe('words that must stand in the text', () => {
  it('finds whole words and whole numbers only', () => {
    expect(places('its its bits', 'its')).toEqual([0, 4]);
    expect(places('Total 118.50, tax 18.50', '18.50')).toEqual([18]);
    expect(places('Total 18.50', '18')).toEqual([]);
    expect(places('Paid 1,250', '250')).toEqual([]);
    expect(places('He said “no”', '"no"')).toEqual([8]);
    expect(places('請求書の合計は1200円です', '合計')).toEqual([4]);
    expect(places('請求書の合計は1200円です', '1200円')).toEqual([7]);
  });
  it('takes the text out of the question', () => {
    expect(inside('Check the grammar of this sentence: "He go home."')).toBe('He go home.');
    expect(inside('"He go home."')).toBe('He go home.'); // the marks belong to the question, and the positions count from the text
    expect(inside('She said "no" and left.')).toBe('She said "no" and left.');
  });
});

describe('/grammar', () => {
  it('writes the correction itself, and changes nothing else', async () => {
    const a = await grammar({ text: 'Their going  home, and he dont care.' }, says({ language: 'English', errors: [{ wrong: 'dont', right: "doesn't", near: 'he dont care', kind: 'grammar', why: 'third person' }, { wrong: 'Their', right: "They're", near: 'Their going', kind: 'spelling', why: 'sound alike' }] }));
    expect(a).toMatchObject({ status: 'errors_found', error_count: 2, corrected_text: "They're going  home, and he doesn't care." });
    expect((a.errors as { start: number }[]).map((e) => e.start)).toEqual([0, 26]);
  });
  it('uses the words around it when a word stands there twice', async () => {
    const a = await grammar({ text: 'I saw its tail. I think its cold.' }, says({ errors: [{ wrong: 'its', right: "it's", near: 'think its cold' }] }));
    expect(a.corrected_text).toBe("I saw its tail. I think it's cold.");
  });
  it('does not take a later place than the words around it say', async () => {
    const a = await grammar({ text: 'The catfish swam. A cat sleeps. The cat are asleep.' }, says({ errors: [{ wrong: 'cat', right: 'cats', near: 'The catfish swam.' }] }));
    expect(a).toMatchObject({ error_count: 0, dropped: 1 });
  });
  it('drops a remark on words that are not there, and does not call the text clean', async () => {
    const a = await grammar({ text: 'A good text.' }, says({ errors: [{ wrong: 'goood', right: 'good', near: 'A goood text' }] }));
    expect(a).toMatchObject({ status: 'unclear', error_count: 0, dropped: 1, corrected_text: 'A good text.' });
    expect(a.answer).toContain('left out');
  });
  it('does not call silence a clean text when the free allowance is used up', async () => {
    const a = await grammar({ text: 'He go.' }, async () => { throw new Spent(); });
    expect(a).toMatchObject({ status: 'not_checked', error_count: null });
  });
});

describe('/extract', () => {
  const content = 'Blue Bottle Coffee\n12/03/2026\nSubtotal 18.50\nTax 1.63\nTotal $20.13';
  it('passes on only what stands in the text', async () => {
    const a = await extract({ content, fields: 'merchant, date, total, card' }, says({ document: 'Receipt', fields: [{ name: 'merchant', value: 'Blue Bottle Coffee', line: 'Blue Bottle Coffee' }, { name: 'date', value: '2026-03-12', line: '12/03/2026' }, { name: 'total', value: '$20.13', line: 'Total $20.13', other: '18.50' }, { name: 'card', value: '' }] }));
    expect(a).toMatchObject({ status: 'partly_found', fields: { merchant: 'Blue Bottle Coffee', date: null, total: '$20.13', card: null }, missing: ['card'], not_confirmed: ['date'] });
    expect(a.answer).toContain('could also mean "18.50"');
  });
  it('says that a field is missing when the model does not speak of it', async () => {
    const a = await extract({ content, fields: 'title, total amount and tip' }, says({ fields: [{ name: 'total', value: '$20.13' }] }));
    expect(a).toMatchObject({ status: 'partly_found', missing: ['title', 'tip'], fields: { total: '$20.13', title: null, tip: null } });
    const gone = async (fields: string, name: string, value: string, text = content) => (await extract({ content: text, fields }, says({ fields: [{ name, value }] }))).missing;
    expect(await gone('subtotal, total', 'subtotal', '18.50')).toEqual(['total']);
    expect(await gone('Merchant AND Tip', 'Merchant', 'Blue Bottle Coffee')).toEqual(['Tip']);
    expect(await gone('due date, date', 'due date', '12/03/2026')).toEqual(['date']);
    expect(await gone('Invoice 123', 'Invoice number', '123', 'Invoice 123')).toEqual([]);
  });
  it('does not take the value of another label', async () => {
    const one = (text: string, name: string, value: string) => extract({ content: text, fields: name }, says({ fields: [{ name, value }] }));
    expect((await one('Subtotal: $18. Total: $20.', 'total', '$18')).fields).toEqual({ total: null });
    expect((await one('Subtotal: $18. Total: $20.', 'total', '$20')).fields).toEqual({ total: '$20' });
    expect((await one(content, 'Total', '18.50')).fields).toEqual({ Total: null });
    expect((await one('constructor: Alice', 'constructor', 'Alice')).entities).toEqual(['constructor: Alice']);
    expect((await one('Publisher: O’Reilly', 'publisher', "O'Reilly")).fields).toEqual({ publisher: 'O’Reilly' });
    expect((await one('The total cost (all in) was EUR 5', 'total (EUR)', 'EUR 5')).status).toBe('found');
  });
  it('keeps every value of a list', async () => {
    const a = await extract({ content: 'Ana and Ben met.', fields: 'names' }, says({ fields: [{ name: 'names', value: 'Ana' }, { name: 'names', value: 'Ben' }] }));
    expect(a.fields).toEqual({ names: ['Ana', 'Ben'] });
  });
});

describe('/review', () => {
  const code = 'def mean(xs):\n    return sum(xs) / len(xs)';
  it('numbers the line itself and drops a finding without a line', async () => {
    const a = await review({ code }, says({ language: 'Python', purpose: 'mean of a list', findings: [{ line: 'x = 1', severity: 'high', problem: 'invented' }, { line: 'return sum(xs) / len(xs)', severity: 'high', problem: 'An empty list divides by zero', fix: 'Return None for an empty list' }] }));
    expect(a).toMatchObject({ verdict: 'request_changes', dropped: 1 });
    expect(a.findings).toMatchObject([{ line: 2, severity: 'high' }]);
  });
  it('has no clean verdict when it threw every finding away', async () => {
    const a = await review({ code: 'const timeoutMs = 30_000;' }, says({ language: 'JS', findings: [{ line: 'timeoutMs', severity: 'high', problem: 'x' }] }));
    expect(a.verdict).toBe('inconclusive');
  });
  it('finds the line of a diff', async () => {
    const a = await review({ code: '@@ -1 +1 @@\n-a = 1\n+a = eval(x)' }, says({ language: 'Python', findings: [{ line: 'a = eval(x)', severity: 'high', problem: 'runs input' }] }));
    expect(a.findings).toMatchObject([{ line: 3 }]);
  });
  it('gives no opinion without code', async () => {
    expect((await review({ code: 'Please review my repository' }, says({ language: 'none', findings: [] }))).status).toBe('no_code');
  });
});

describe('the language model', () => {
  it('asks the second model when the first one gives no JSON', async () => {
    const used: string[] = [];
    const ask = asker({ run: async (m) => { used.push(m); return used.length === 1 ? { choices: [{ message: { content: '{"language":"English"}' } }] } : { response: 'Here: {"a":[]}' }; } });
    expect(await ask('r', 't', 'a')).toEqual({ a: [] });
    expect(used).toHaveLength(2);
  });
  it('tells a used-up allowance from a fault', async () => {
    await expect(asker({ run: async () => { throw new Error('4006: you have used up your daily free allocation of 10,000 neurons'); } })('r', 't', 'a')).rejects.toBeInstanceOf(Spent);
  });
});

describe('/temperature', () => {
  let shift = 0; // each test has a place of its own, because answers are kept for some minutes
  const now = Date.parse('2026-12-29T13:30:00Z');
  const run = async (reports: unknown, here = 10, height = 25) => {
    const cities: Cities = { zones: ['Europe/London'], rows: [['London', 51.51, -0.13 - 0.2 * shift++, 'GB', 'ENG', 8900, 0]] };
    const step = (time: string, t: number) => ({ time, data: { instant: { details: { air_temperature: t, wind_speed: 1 } } } });
    vi.stubGlobal('fetch', async (u: string) => u.includes('metar') ? Response.json(reports) : Response.json({ geometry: { coordinates: [0, 51, height] }, properties: { meta: { updated_at: 'x' }, timeseries: [step('2026-12-29T13:00:00Z', here), step('2026-12-29T14:00:00Z', here + 1)] } }));
    try { return await temperature({ location: 'London' }, cities, now); } finally { vi.unstubAllGlobals(); }
  };
  const at = (min: number, temp: number, elev = 20) => ({ icaoId: 'EGLC', obsTime: (now - min * 60_000) / 1000, temp, lat: 51.505, lon: -0.13 - 0.2 * shift, elev, name: 'London City' });
  it('takes a fresh thermometer', async () => { expect(await run([at(10, 11)])).toMatchObject({ status: 'measured', temperature_c: 11, model_c: 10.5, age_minutes: 10 }); });
  it('does not call an old report the temperature of now', async () => { expect(await run([at(200, 3)])).toMatchObject({ status: 'model_only', temperature_c: 10.5, measured: false }); });
  it('says when the two do not agree', async () => { expect(await run([at(10, 4)])).toMatchObject({ status: 'sources_differ', temperature_c: 4, difference_c: 6.5 }); });
  it('takes the middle when a far thermometer and the model do not agree', async () => {
    const far = { ...at(10, 4), lat: 51.7 };
    expect(await run([far])).toMatchObject({ status: 'estimate', temperature_c: 7.3, measured: false, station_c: 4, model_c: 10.5 });
  });
  it('does not use a thermometer on a mountain for a town below', async () => { expect(await run([at(10, 2, 900)])).toMatchObject({ status: 'model_only', temperature_c: 10.5 }); });
});

it('/review talks about a described change, but says that it saw no code', async () => {
  const code = 'Review change 3: it introduces a SQL query built by concatenating a customer filter.', r = { language: 'none', findings: [], told: 'it introduces a SQL query built by concatenating a customer filter', risk: 'SQL injection', safe_fix: 'Use a bound parameter' };
  const a = await review({ code }, async () => r); expect(a).toMatchObject({ status: 'described_only', verdict: 'not_reviewed' }); expect(a.answer).toContain('no code was sent');
  expect((await review({ code: 'Review my pull request' }, async () => ({ ...r, told: 'it drops a table without a backup' }))).status).toBe('no_code');
});
it('/review reads a public pull request, says what did not fit, and knows that one thread has no race', async () => {
  const api = (async (p: string) => (p.includes('/pulls/7/files') ? [{ filename: 'a.ts', patch: '+let n = 0;\n+n += 1;' }, { filename: 'b.ts', patch: 'x'.repeat(9000) }] : null)) as never;
  const f = (line: string, problem: string) => ({ line, problem, severity: 'low', fix: '' });
  const a = await review({ code: 'Review https://github.com/a/b/pull/7 please' }, async () => ({ language: 'TypeScript', findings: [f('let n = 0;', 'Increments can race'), f('n += 1;', 'The name says nothing')] }), api);
  expect(a.findings).toHaveLength(1); expect(a.answer).toContain('Pull request 7 of a/b'); expect(a.answer).toContain('1 file did not fit');
});

it('/review does not review a link when GitHub gives no diff', async () => {
  let asked = 0; const model = async () => { asked++; return { language: 'TypeScript', findings: [] }; };
  for (const api of [async () => null, async () => [{ filename: 'a.png' }]]) expect(await review({ code: 'https://github.com/a/b/pull/7' }, model, api as never)).toMatchObject({ status: 'not_checked', verdict: 'not_reviewed' });
  expect(asked).toBe(0);
});
