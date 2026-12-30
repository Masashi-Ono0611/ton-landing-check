import { beforeEach, describe, expect, it } from 'vitest';
import { forget } from '../src/price.ts';
import { parsed, type Ask } from '../src/reader.ts';
import { awsOpen, down, googleOpen, guessed, siteOf } from '../src/down.ts';
import { measure, rewrite, signed, write } from '../src/draft.ts';
import { picture } from '../src/senses.ts';

const turns = (...x: Record<string, unknown>[]): Ask => { let i = 0; return async () => x[Math.min(i++, x.length - 1)]!; };
const d = (what: string, min: number | null, max: number | null, words = '') => ({ what, min, max, words });

it('reads a line break inside a JSON string', () => { expect(parsed('{\n"a": "one\ntwo \\"x\\"\n", "b": [1]\n}')).toEqual({ a: 'one\ntwo "x"\n', b: [1] }); expect(() => parsed('{"a": \n')).toThrow(); });
describe('/write', () => {
  it('counts', () => {
    const t = 'One two three. Is it 3.5 km? Yes!\n\n- a\n- b';
    expect(measure(t, [d('words', 1, 12), d('sentences', 5, 5), d('paragraphs', 2, 2), d('bullets', 2, 2), d('include', null, null, 'TWO'), d('avoid', null, null, 'km'), d('mood', 1, 1)]).map((k) => [k.found, k.met])).toEqual([['10', true], ['5', true], ['2', true], ['2', true], ['it is there', true], ['it is there', false]]);
  });
  it('writes again when a count is wrong, and says what is still not met', async () => {
    const one = { demands: [d('words', 3, 3)], text: 'Just two' };
    expect(await write({ prompt: 'Write exactly 3 words' }, turns(one, { text: 'Now three words' }))).toMatchObject({ status: 'written', text: 'Now three words', rewritten: true });
    const r = await write({ prompt: 'Write exactly 3 words' }, turns(one)); expect(r).toMatchObject({ status: 'demand_not_met', text: 'Just two' }); expect(r.answer).toContain('NOT met (2)');
    expect((await write({ prompt: 'hello there' }, turns({ text: '' }))).status).toBe('not_written');
  });
  it('counts no list number as a sentence, and looks at the title too', async () => {
    expect(measure('1. Hello.\n2. Bye.', [d('sentences', 2, 2)])[0]).toMatchObject({ met: true });
    expect(await write({ prompt: 'Write a mail without the word sale' }, turns({ demands: [d('avoid', null, null, 'sale')], title: 'Sale', text: 'Hello' }))).toMatchObject({ status: 'demand_not_met' });
  });
  it('drops a demanded word that the order does not hold', async () => { expect((await write({ prompt: 'Write a haiku' }, turns({ demands: [d('include', null, null, 'moon')], text: 'Snow' }))).checks).toEqual([]); });
});
describe('/rewrite', () => {
  const q = { prompt: 'Make this friendly: "The invoice of 450 euros is due on 12 March."', target: 'friendly' }, edge = { first: 'The invoice of 450', last: 'due on 12 March.' };
  it('finds a changed number and asks again', async () => {
    expect(await rewrite(q, turns({ ...edge, text: 'Please pay 540 euros by 12 March.' }, { ...edge, text: 'Please pay 450 euros by 12 March.' }))).toMatchObject({ status: 'written', rewritten: true, numbers_missing: [] });
    expect(await rewrite(q, turns({ ...edge, text: 'Please pay 540 euros by 12 March.' }))).toMatchObject({ status: 'check_the_numbers', numbers_missing: [450], numbers_added: [540] });
  });
  it('knows a sign and a length', async () => {
    expect([...signed('from -5 to 5, 3-4, minus 7')].sort((a, b) => a - b)).toEqual([-7, -5, 3, 4, 5]);
    expect([...signed('x=-5')]).toEqual([-5]); expect([...signed('$-5')]).toEqual([-5]); expect(measure('今日は晴れです。明日は雨です。', [d('sentences', 2, 2)])[0]).toMatchObject({ met: true }); expect(measure('1. First\n2. Second', [d('words', 2, 2)])[0]).toMatchObject({ met: true });
    expect(await rewrite({ prompt: 'Rewrite in between 20 and 30 words: We sold 5 units.', target: '' }, turns({ first: 'We sold 5 units.', last: 'We sold 5 units.', text: 'We sold 5 units in 20 days.' }))).toMatchObject({ numbers_added: [20] });
    expect(await rewrite({ prompt: 'Rewrite in 20 words: We sold 5 units.', target: '' }, turns({ first: 'We sold 5 units.', last: 'We sold 5 units.', text: 'We sold 5 units in 20 days.' }))).toMatchObject({ numbers_added: [20] });
  });
  it('gives only the text when nothing is wrong, and the remarks beside it', async () => {
    const r = await rewrite({ prompt: 'Write a slogan for tea', target: '' }, turns({ first: '', last: '', text: 'Sip slowly.' })); expect(r.answer).toBe('Sip slowly.'); expect(r.note).toContain('no text of its own');
    const w = await write({ prompt: 'Write one sentence' }, turns({ demands: [{ what: 'sentences', min: 1, max: 1, words: '' }], title: '', text: 'We are away 3\u20117 May.', open: [] })); expect(w.answer).toBe('We are away 3-7 May.'); expect(w.note).toContain('exactly 1 sentences (1)');
  });
  it('finds a letter that must not be there', () => { const d = [{ what: 'without_letter', min: null, max: null, words: 'O' }]; expect(measure('A busy market in May', d)[0]).toMatchObject({ met: true }); expect(measure('A busy town, only stalls', d)[0]).toMatchObject({ met: false, found: 'it is in: town, only' }); });
});
describe('/down', () => {
  beforeEach(forget);
  const page = (x: object) => async () => ({ status: { indicator: 'none' }, components: [{ id: 'a', name: 'Actions', status: 'operational' }, { id: 'b', name: 'Pages', status: 'operational' }], incidents: [], ...x }), now = Date.parse('2026-12-30T10:00:00Z');
  const probe = (status: string, reachable: boolean) => async () => ({ status, reachable, answer: `probe ${status}.` });
  it('reads the page', async () => {
    expect(await down({ question: 'Is GitHub down?' }, new Map(), now, page({}))).toMatchObject({ status: 'up', up: true });
    forget(); const r = await down({ question: 'Is GitHub Actions down?' }, new Map(), now, page({ status: { indicator: 'major' }, components: [{ id: 'a', name: 'Actions', status: 'major_outage' }, { id: 'b', name: 'Pages', status: 'operational' }], incidents: [{ name: 'Runs fail', status: 'investigating', impact: 'major', created_at: '2026-12-30T09:00:00Z' }] }));
    expect(r).toMatchObject({ status: 'down', up: false, part: 'Actions' }); expect(r.answer).toContain('1 hour');
    forget(); expect((await down({ question: 'Is GitHub down?' }, new Map(), now, page({ status: { indicator: 'minor' }, components: [{ id: 'a', name: 'Actions', status: 'partial_outage' }, { id: 'b', name: 'Pages', status: 'operational' }] }))).status).toBe('up_with_problems');
  });
  it('shows both when the green page and our request disagree', async () => {
    expect(await down({ question: 'Is https://github.com up?' }, new Map(), now, page({}), probe('unhealthy', true))).toMatchObject({ status: 'they_disagree', up: null });
    forget(); expect(await down({ question: 'Is GitHub up?' }, new Map(), now, async () => ({}))).toMatchObject({ status: 'source_not_available', up: null }); forget();
    expect(await down({ question: 'Is example.com up?' }, new Map(), now, page({}), probe('undetermined', true))).toMatchObject({ status: 'up', up: true });
    expect(await down({ question: 'Is example.com up?' }, new Map(), now, page({}), async () => ({ status: 'unhealthy', reachable: true, http_status: 503, answer: 'x' }))).toMatchObject({ status: 'down', up: false });
    expect(await down({ question: 'Is my server up?' }, new Map(), now)).toMatchObject({ status: 'not_known', up: null });
  });
  it('reads the open events of the clouds', () => {
    const e = (arn: string, status: string) => ({ arn, date: '1772369485', status, region_name: 'UAE', service_name: 'EC2', summary: 'Errors' });
    expect(awsOpen([e('arn:aws:health:me-central-1::event/A', '3'), e('arn:aws:health:us-east-1::event/B', '0')], null)).toHaveLength(1); expect(awsOpen([e('arn:aws:health:me-central-1::event/A', '3')], 'us-east-1')).toEqual([]);
    expect(googleOpen([{ begin: '2026-12-30T01:00:00Z', external_desc: 'Errors', status_impact: 'SERVICE_OUTAGE' }, { begin: '2026-12-01T01:00:00Z', end: '2026-12-01T02:00:00Z', external_desc: 'Old', status_impact: 'x' }])).toHaveLength(1);
  });
  it('guesses an address from a name, and says so', async () => {
    expect(['Is Slack down?', 'Is the server down?', 'Is my site up?', 'Check if Netflix is down'].map(guessed)).toEqual(['slack.com', null, null, 'netflix.com']);
    expect((await down({ question: 'Is Slack down?' }, new Map(), now, page({}), probe('healthy', true))).answer).toContain('we asked slack.com'); expect((await down({ question: 'Is Slack down?' }, new Map(), now, page({}), probe('unhealthy', false))).status).toBe('not_known');
  });
  it('takes an address for no service, and a described case for no address to ask', async () => {
    const never = async () => { throw new Error('asked'); };
    expect(await down({ question: 'Check https://x.vercel.app/api/health now' }, new Map(), now, never, probe('healthy', true))).toMatchObject({ status: 'up', service: 'https://x.vercel.app/api/health' });
    expect(await down({ question: 'A monitor in one city reports timeouts to https://news.example.com, five other cities see 200. What is right?' }, new Map(), now, never, never)).toMatchObject({ status: 'not_known' });
    for (const x of ['Is example.com up?', 'Is https://example.com currently online and responding to requests from the public internet?', 'Is github.io down?']) expect((await down({ question: x }, new Map(), now, never, probe('healthy', true))).status).toBe('up');
  });
  it('does not call a site down that is only silent to us', async () => {
    const r = await down({ question: 'Monitor www.fsf.org' }, new Map(), now, page({}), async () => ({ status: 'unhealthy', reachable: false, answer: 'www.fsf.org/ is not healthy: no answer within 12 seconds.' }), async () => []); expect(r).toMatchObject({ status: 'no_answer_to_us', up: null }); expect(r.answer).toContain('does not settle it');
  });
  it('says that the samples are missing, and gives the arithmetic', async () => {
    const never = async () => { throw new Error('asked'); }, ask = (question: string) => down({ question }, new Map(), now, never, never);
    const r = await ask('From these paired samples, compute the mean setup latency for cdn.oakline.example in US West (Oregon) on 14 September 2026. Show the arithmetic you used.');
    expect(r).toMatchObject({ status: 'no_samples', up: null }); expect(r.answer).toContain('holds none of their values'); expect(r.answer).toContain('the number of pairs');
    expect((await ask('Compute the average of these samples: 12, 14 and 19 ms')).status).toBe('not_known');
    for (const x of ['Calculate the mean of these samples taken at 12:30 UTC.', 'Calculate the mean of these 5 samples.']) expect((await ask(x)).status).toBe('no_samples');
    expect((await ask('Calculate the mean of these samples: 2000 ms, 2010 ms.')).status).toBe('not_known'); expect((await ask('Calculate the maximum of these samples.')).answer).not.toContain('mean =');
    expect((await ask('Three probes failed. What does this mean for these readings? Calculate nothing: 503, 200')).status).toBe('not_known');
  });
  it('answers a report line by line, and leaves out trouble elsewhere', async () => {
    const look = (status: string, http_status: number) => async () => ({ status, reachable: true, http_status, response_ms: [37, 38], answer: `x is so: HTTP ${http_status}. Time to the first byte: 37 ms and 38 ms. One moment.` });
    const r = await down({ question: 'probe https://www.somesite.org once and report availability, status code, latency and any error you hit' }, new Map(), now, page({}), look('healthy', 200));
    expect(r.answer).toContain('Status code: 200. Latency to the first byte: 37 ms (a second request right after: 38 ms). Error: none.'); expect(r.answer.match(/37 ms/g)).toHaveLength(1);
    forget(); const g = await down({ question: 'Probe https://github.com and report status code and latency' }, new Map(), now, page({ status: { indicator: 'minor', description: 'Partly' }, components: [{ id: 'a', name: 'Actions', status: 'partial_outage' }, { id: 'b', name: 'Pages', status: 'operational' }] }), look('healthy', 200));
    expect(g).toMatchObject({ status: 'up' }); expect(g.answer).not.toContain('trouble elsewhere'); expect(g.affected).toHaveLength(1);
    forget(); expect((await down({ question: 'Probe https://github.com and report status code and latency' }, new Map(), now, page({}), look('unhealthy', 404))).answer).toMatch(/^Two answers: .*Status code: 404/); forget();
    expect((await down({ question: 'Check uptime and latency for https://x.vercel.app/api/health' }, new Map(), now, page({}), look('unhealthy', 402))).answer).toContain('Status code: 402. Latency to the first byte: 37 ms (a second request right after: 38 ms). Error: yes.');
  });
  it('shows times in UTC', async () => { expect((await down({ question: 'Is GitHub down?' }, new Map(), now, page({ incidents: [{ name: 'x', status: 'investigating', impact: 'minor', created_at: '2026-12-29T09:00:00-08:00' }] }))).answer).toContain('2026-12-29 17:00 UTC'); });
  it('finds the address', () => { expect(siteOf('Is https://a.dev/x?y=1. up')).toBe('https://a.dev/x?y=1'); expect(siteOf('ping example.co.uk now')).toBe('example.co.uk'); expect(siteOf('write to ann@example.com')).toBe(null); expect(siteOf('99.9 percent')).toBe(null); expect(siteOf('Is example.company down')).toBe(null); });
});
describe('/picture', () => {
  const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 2, 0, 0, 0, 2, 8, 2, 0, 0, 0, 0, 0, 0, 0]);
  it('never calls a picture fake from a look', async () => {
    const r = await picture({ image_url: 'https://a.com/x.png', question: 'Does this show a cat?' }, { run: async () => ({ response: { shows: 'A dog', claim: 'a cat', fits: 'no', because: 'it is a dog', signs: ['six legs on the dog'], words: '' } }) }, async () => ({ bytes: png, type: 'image/png', cut: false }));
    expect(r).toMatchObject({ status: 'claim_does_not_fit', verdict: 'Inconclusive', claim_fits: 'no' }); expect(r.answer).toContain('not a proof');
  });
  it('says when there is no link', async () => { expect((await picture({ image_url: 'a photo of a flood', question: '' }, undefined)).status).toBe('no_image'); });
});
