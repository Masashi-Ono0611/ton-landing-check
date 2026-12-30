import { describe, expect, it } from 'vitest';
import { asksAboutVectors, asksForList, empty, general, named, plain } from '../src/plain.ts';
import { sentences, usage } from '../src/wiki.ts';
const none = { status: 'no_audio', transcript: null, answer: 'Not transcribed.' }, says = (o: object) => async () => ({ parts: ['x'], ...o });
it('answers a request that needs no file, and says so', async () => {
  const a = await plain('/speech', 'What is the difference between WER and CER?', none, says({ kind: 'explain', answer: 'WER counts words and CER counts letters.' })); expect(a).toMatchObject({ status: 'explained', transcript: null }); expect(a.answer).toMatch(/^WER counts.*no file was read/);
  expect(await plain('/speech', 'Transcribe my meeting of today', none, says({ kind: 'needs_file', answer: 'Hello everybody' }))).toBe(none);
  expect(await plain('/caption', 'Describe the attached photo', none, says({ kind: 'explain', answer: 'I saw a dog in the attached photo.' }))).toBe(none);
  expect(await plain('/speech', 'hello', none, says({ kind: 'explain', answer: 'x' }))).toBe(none);
});
it('tells a question about vectors from a text to embed', () => {
  for (const s of ['Why do we normalize embeddings?', 'What is the dimension of bge-m3 vectors?', 'How is cosine similarity different from the dot product?']) expect(asksAboutVectors(s)).toBe(true);
  for (const s of ['Generate an embedding for "The quick brown fox"', 'The quick brown fox', 'What is the embedding of "cat"?', 'How are you?', 'Embed: why vectors matter', 'Can you generate embeddings for ["cat","dog"]?']) expect(asksAboutVectors(s)).toBe(false);
});
it('cuts sentences at the end and not at a date or a title', () => {
  expect(sentences('Sales reached 12. We hired Alice.')).toHaveLength(2); expect(sentences('Vom 3. bis 17. Februar 2027. Danach nicht.')).toHaveLength(2); expect(sentences('Mr. Smith came. He left.')).toHaveLength(2);
});
it('puts a real limit before a request', async () => {
  const s = (metric: string, values: string[], o: object) => ({ resource: 'web', metric, unit: '%', values, limit: '', label: 'peak', ...o });
  const a = await usage({ metrics: 'web memory peak 4.4 GiB of a limit of 4 GiB, cpu peak 2 cores of 1 requested' }, async () => ({ series: [s('cpu', ['2'], { unit: 'cores', request: '1', request_unit: 'cores' }), s('memory', ['4.4'], { unit: 'GiB', limit: '4', limit_unit: 'GiB' })] }));
  expect(a.answer).toContain('Fix first: memory at 110%, then cpu at 200%');
});
it('reads a request again only when the check had nothing', async () => {
  const a = (status: string) => ({ status, answer: 'x' });
  expect(empty('/bot', a('not_read'))).toBe(true); expect(empty('/bot', a('likely_bot'))).toBe(false); expect(empty('/price', a('not_checked'))).toBe(false); expect(empty('/event', { status: 'unresolved', answer: 'Not settled: the prices are too near.' })).toBe(false);
  expect(asksForList('Extract the indicators of compromise and defang them: evil.com')).toBe(true); expect(asksForList('Is 1.2.3.4 a known malicious IP?')).toBe(false); expect(asksForList('Is example.com malicious? Do not defang it.')).toBe(false);
  expect(await plain('/vendor', 'Is Siemens AG a registered company?', none, says({ kind: 'needs_fact', answer: '' }), async () => ({ status: 'active', answer: 'Yes.' }))).toMatchObject({ status: 'active' });
  expect(await plain('/vendor', 'Is Siemens AG a registered company?', none, says({ kind: 'needs_fact', answer: 'Yes, it is.' }))).toBe(none);
});
it('tells a general question from one about a case', () => {
  for (const s of ['What are the three most common reasons for a container delay?', 'How is a delay risk measured?', 'Why do shipments from Asia come late?']) expect(general(s)).toBe(true);
  for (const s of ['What is the delay risk for my container?', 'Will the MSC Anna be late in Rotterdam?', 'Why is this parcel late?', 'Explain the delay risk for shipment ABC123']) expect(general(s)).toBe(false);
});

it('sees a question about vectors behind a long introduction, and still embeds a quoted text', () => {
  expect(asksAboutVectors('A benchmark uses dot(q, d) while the vectors are not normalized. What goes wrong?')).toBe(true);
  expect(asksAboutVectors('Generate an embedding for: Why is the sky blue?')).toBe(false); expect(asksAboutVectors('Embed the text "How do vectors and embeddings differ?"')).toBe(false);
});

describe('a case that nobody described', () => {
  const none = { status: 'not_read', answer: 'We read no account.' }, says = (facts: string[]) => async () => ({ parts: ['age'], facts, kind: 'explain', answer: 'Probably genuine: the account shows a realistic age and varied posting times.' });
  it('gives no judgement on signs that the request does not hold', async () => {
    expect(await plain('/bot', 'local Chicago nurse. Assessment?', none, says(['local Chicago nurse']))).toBe(none);
    expect(await plain('/bot', 'local Chicago nurse. Assessment?', none, says(['realistic age']))).toBe(none);
  });
  it('still weighs described signs and explains how it works', async () => {
    expect(await plain('/bot', 'The account posts every 60 seconds with identical text. Assessment?', none, says(['posts every 60 seconds with identical text']))).toMatchObject({ status: 'explained' });
    expect(await plain('/bot', 'How likely is this account to be a bot?', none, says([]))).toBe(none);
    expect(await plain('/bot', 'How do I tell a bot from a person?', none, says([]))).toMatchObject({ status: 'explained' });
  });
});
it('repeats no remembered rule of a named seller', async () => {
  const none = { status: 'not_known', answer: 'We do not know this fare.' }, says = async () => ({ parts: ['x'], facts: [], kind: 'explain', answer: 'The change fee is 30 euros.' });
  for (const q of ['Eurostar Standard. What is the change fee for a Eurostar Standard ticket?', 'Is an Amtrak Flex fare refundable?']) expect(await plain('/fare', q, none, says)).toBe(none);
  for (const q of ['What does a non-refundable Basic Economy fare mean?', 'How does EU261 compensation work for a flight from Paris to Rome?', 'Why do airlines charge change fees?', 'How do New York flight refunds work?']) { expect(named(q), q).toBe(false); expect(await plain('/fare', q, none, says)).toMatchObject({ status: 'explained' }); }
});
