import { describe, expect, it } from 'vitest';
import { counted, decimals, termVector, vectors } from '../src/compare.ts';
import { askedScale, bareQuery, similar, together } from '../src/words.ts';

describe('a number that the question tells how to get', () => {
  it('counts words', () => {
    // Shared by hand: obey, the, orders, of, superiors. All words stand once in their text.
    const a = counted('Score this pair by cosine similarity of the word-count vectors (lowercase, no punctuation). Round to two decimals.', 'Soldiers must obey the orders of their superiors.', 'As a good soldier, I always obey the orders of my superiors.')!;
    expect(a.score).toBeCloseTo(5 / Math.sqrt(8 * 12), 9); expect(a.answer).toMatch(/^0\.51 is the cosine similarity of the word counts\. 5 \/ √\(8 × 12\)/);
  });
  it('counts groups of words', () => {
    const a = counted('Determine the four-decimal cosine similarity using pooled word n-gram counts for n in {1, 2, 3} over consecutive lowercase [a-z0-9]+ tokens: "red green blue" and "red green grey"', '', '')!;
    // each text: 3 + 2 + 1 groups; shared: red, green, red green
    expect(a.score).toBeCloseTo(3 / 6, 9); expect(a.answer).toMatch(/^0\.5000 is/);
  });
  it('says which of two is closer, and that a text is missing', () => {
    expect(counted('Which sentence is closer to A by cosine similarity of word counts, B or C? Give both scores to two decimals. A: a b c d. B: a b x y. C: a z q r.', '', '')!.answer).toMatch(/^B is closer to A: A and B 0\.50, A and C 0\.25\./);
    expect(counted('Which sentence is closer to A by cosine similarity of word counts, B or C?', 'a b', 'a c')!.answer).toContain('did not reach us');
  });
  it('stays away from other questions', () => { expect(counted('Do these mean the same?', 'a', 'b')).toBeNull(); expect(counted('Character n-gram cosine of "ab" and "cd"', '', '')).toBeNull(); expect(vectors('Compare [1, 2] with nothing')).toBeNull(); });
  it('compares vectors', () => {
    expect(vectors('Compute the exact cosine similarity between vectors u = [3, 4] and v = [6, 8]')!.answer).toMatch(/^The cosine similarity is 1, exactly\. Dot product: 50\..*the second is 2 times the first/);
    expect(vectors('cosine of (1, 0) and (0, 1)')!.answer).toContain('right angle'); expect(vectors('cosine of [1, 0] and [0, 0]')!.answer).toContain('not defined'); expect(vectors('cosine of [1, 0] and [-1, 0]')!.score).toBe(-1);
  });
  it('does not mix up the kinds of a number', () => {
    expect(vectors('Jaccard similarity of [1,2] and [2,3]')).toBeNull(); expect(vectors('cosine of [1,0] and [1,0.000001]')!.answer).not.toContain('exactly');
    expect(counted('Jaccard A: red B: red. Round to two decimals', '', '')!.answer).toMatch(/^1\.00 is/); expect(counted('Bigram Jaccard of "red" and "blue"', '', '')!.answer).toContain('not defined');
    expect(counted('Cosine of word counts, tokens "[a-z0-9]+", for "a b" and "a c"', '', '')!.answer).toMatch(/^0\.500 is/);
  });
  it('gives the distance, and 0 for a text without a pair of words', () => { expect(vectors('cosine distance of [1,2] and [1,2]')!.answer).toContain('distance is 1 minus this: 0.000'); expect(counted('Bigram Jaccard of "red" and "red blue"', '', '')!.answer).toMatch(/^0\.000 is/); });
  it('counts over a given vocabulary', () => {
    const q = 'Generate an embedding for the text "glaze fire glaze fire fire fire pot". Use a term-count vector over the vocabulary [glaze, pot, fire, kiln], in that order, normalised to unit length, and return the floats to 4 decimals.';
    expect(termVector(q)!.answer).toMatch(/^\[0\.4364, 0\.2182, 0\.8729, 0\.0000\]\. Counts in the order \[glaze, pot, fire, kiln\]: \[2, 1, 4, 0\]\. Length: √21/);
    expect(termVector(q.replace('normalised to unit length', 'without normalisation'))!.vector).toEqual([2, 1, 4, 0]); expect(termVector('Embed "a b"')).toBeNull();
    const v = 'term-count vector over the vocabulary';
    expect(termVector(`Cosine similarity of "cat dog" and "cat" with a ${v} [cat, dog]`)).toBeNull(); expect(termVector(`"cat cat dog", ${v} [cat, dog], L1 normalized`)).toBeNull();
    expect(termVector(`"binary binary cat", ${v} [binary, cat]`)).toMatchObject({ vector: [2, 1], normalized: false }); expect(termVector(`"don’t stop", ${v} [don’t, stop]`)!.vector).toEqual([1, 1]);
    expect(termVector(`"zebra", ${v} [cat, dog], L2`)).toMatchObject({ vector: [0, 0], normalized: false }); expect(termVector(`"cat", ${v} [cat, dog], L2`)!.normalized).toBe(true);
  });
  it('reads the wished decimals', () => { expect([decimals('to two decimals'), decimals('four-decimal score'), decimals('3 decimal places'), decimals('')]).toEqual([2, 4, 3, 3]); });
});
it('answers the question before the number', async () => {
  const q = { text: '', first: 'She purchased a new automobile.', second: 'She bought a new car.', question: 'Is semantic similarity high or low?' }, says = (r: object) => async () => ({ differences: [], relation: 'same', scale: 5, ...r });
  expect((await similar(q, says({ reply: 'High: both say that she bought a new car.', about: 'texts' }), async () => [[1, 0], [1, 0]])).answer).toMatch(/^High: both say.*Similarity of the meaning: 1 of 1/);
  // A reply that the model left out: the word that was asked for follows from the grade.
  const no = async (question: string) => (await similar({ ...q, question }, says({ reply: '', about: 'texts' }), async () => [[1, 0], [1, 0]])).answer;
  expect(await no('Is the similarity high or low?')).toMatch(/^High\. Similarity/); expect(await no('Are these equivalent?')).toMatch(/^Yes\. Similarity/); expect(await no('Do these two differ, or are they the same?')).toMatch(/^Similarity/); expect(await no('Is the semantic distance high or low?')).toMatch(/^Similarity/);
  expect((await similar({ ...q, question: 'Are these equivalent?' }, says({ reply: '', about: 'texts', relation: 'related', scale: 4 }), async () => [[1, 0], [1, 0]])).answer).toMatch(/^No\. /);
  expect((await similar({ ...q, question: 'Are these similar?' }, says({ reply: '', about: 'texts', relation: 'part', scale: 4.5 }), async () => [[1, 0], [1, 0]])).answer).toMatch(/^Yes\. /);
  expect(await similar(q, says({ reply: 'Rounding can push the dot product above 1.', about: 'method' }), async () => [[1, 0], [1, 0]])).toMatchObject({ status: 'explained', similarity: null });
});
it('keeps two different figures apart, whatever the model says', async () => {
  const says = async () => ({ differences: [], relation: 'same', scale: 5, reply: 'Yes, the same.', about: 'texts' }), near = async () => [[1, 0], [1, 0]];
  expect(await similar({ text: '', first: '10 cats', second: '20 cats', question: 'Do these mean the same?' }, says, near)).toMatchObject({ status: 'close_words_other_meaning' });
  expect(await similar({ text: '', first: 'about one hour and ten minutes', second: 'about 70 minutes', question: 'Do these mean the same?' }, says, near)).toMatchObject({ status: 'similar' });
});
it('gives the choice among three texts without a grade of two of them', async () => {
  const q = 'Which is closer to the reference, 1 or 2? Reference: "A dog runs." 1: "A hound runs." 2: "A cat sleeps."', says = async () => ({ a: 'A dog runs.', b: 'A hound runs.', differences: [], relation: 'same', scale: 5, reply: '1 is closer.', about: 'choice' });
  expect(await similar({ text: q, first: '', second: '', question: q }, says, async () => { throw new Error('no vectors are needed'); })).toMatchObject({ status: 'chosen', similarity: null, answer: expect.stringMatching(/^1 is closer\./) });
});
it('puts a third text back into the question', () => {
  const q = 'Which is closer to A by cosine similarity of word counts, B or C? Two decimals.', a = together(q, ['The director is sensitive to criticism.', 'Have you ever lost any sensitive data?', 'C: The director is not open to criticism.']);
  expect(counted(a.question, a.first, a.second)!.answer).toMatch(/^C is closer to A: A and B 0\.15, A and C 0\.77/);
  const short = together('Which is closer to A by Jaccard similarity, B or C? What is the score?', ['is', 'blue', 'is red']); expect(short.question).toContain('A: "is"\nB: "blue"\nC: "is red"');
  expect(together('Same?', ['x y', 'x z', ''])).toMatchObject({ first: 'x y', second: 'x z', question: 'Same?' });
});
it('calculates with vectors that come in fields of their own', async () => {
  expect(await similar({ text: '', first: '[1, 0]', second: 'v = [0, 1]', question: 'What is the cosine similarity of the two vectors?' }, async () => { throw new Error('no model is needed'); }, async () => [])).toMatchObject({ status: 'calculated', similarity: 0 });
});

it('brings a vector to length 1, takes a mean, and leaves the hard cases', async () => {
  const { numeric, reshaped } = await import('../src/compare.ts');
  expect(reshaped('L2-normalize the vector [3, 4].')).toMatchObject({ vector: [0.6, 0.8], normalized: true }); expect(reshaped('Compute the mean-pooled embedding of [[1,2],[3,4],[5,6]].')).toMatchObject({ vector: [3, 4], normalized: false });
  expect(reshaped('Normalize [0, 0, 0].')!.answer).toContain('divides by 0'); expect(reshaped('Mean pool [1,2] and [3,4] with the mask [1,0]')).toBe(null); expect(reshaped('Normalize [3,0] and [0,4], then average them')).toBe(null); expect(numeric('Embed "[1, 2]" as a text')).toBe(false);
});
it('calculates a cosine and does not take the number of the model', async () => {
  const says = async () => ({ differences: [], relation: 'related', scale: 2, reply: '0.99 is the cosine.', about: 'texts' }), near = async () => [[1, 0], [0.6, 0.8]], q = { text: '', first: 'Adriano was walking through the amusement park to leave.', second: 'Antonio took Rima to the amusement park.' };
  expect((await similar({ ...q, question: 'What is the cosine similarity, to two decimals?' }, says, near)).answer).toMatch(/^0\.60 is the cosine similarity of the sentence vectors \(bge-m3\)\. With counted words it is 0\.50\. Similarity of the meaning: 0\.4 of 1/);
  const a = (await similar({ ...q, question: 'Compute lexical cosine similarity (0 to 1) and relatedness' }, says, near)).answer; expect(a).toMatch(/^0\.504 is the cosine similarity of the word counts/); expect(a).not.toContain('0.99');
  expect((await similar({ ...q, question: 'Why is the cosine so low?' }, says, near)).answer).toMatch(/^0\.99/);
});
it('matches a bare query against the two texts and does not answer it', async () => {
  const q = { text: '', first: 'Instructions for returning a home router to its factory settings.', second: 'How do I reset my watch?', question: 'How do I reset my router?' }, says = async () => ({ nearer: 'first', reasons: ['It speaks of the same router; the other text is about a watch.'] });
  expect(await similar(q, says, async () => { throw new Error('no vectors are needed'); })).toMatchObject({ status: 'text_1_is_nearer', answer: expect.stringMatching(/^Text 1 is nearer in meaning to "How do I reset my router\?"/) });
  for (const s of ['Are these two sentences equivalent in meaning?', 'Same?', 'Rate 0 to 5', '두 문장이 같은 뜻인가요?', 'Is A like B?', 'Duplicates?', 'Do the descriptions conflict?']) expect(bareQuery(s), s).toBe(false);
});

it('a grade stands on the scale that was asked for', async () => {
  const model = async () => ({ a: '', b: '', differences: [], relation: 'same', scale: 4.8, reply: 'They mean the same.', about: 'texts' }), run = async (question: string) => (await similar({ text: '', first: 'A dog barks loudly.', second: 'A dog is barking loudly.', question }, model, async () => [[1, 0], [1, 0]])).answer as string;
  expect(await run('Rate meaning overlap from 0 (none) to 5 (equivalent).')).toMatch(/^4\.8 on the scale from 0 to 5\. They mean the same\. Meaning: they say the same\./);
  expect(await run('Rate the similarity on a scale of 0-100.')).toMatch(/^96 on the scale from 0 to 100\./);
  expect(await run('Give a similarity score between 0 and 1.')).toMatch(/^0\.96 on the scale from 0 to 1\./);
  expect(await run('Score them on a 1-5 scale, as an integer.')).toMatch(/^5 on the scale from 1 to 5\./);
  expect(await run('Rate the similarity from 1 (identical) to 5 (unrelated).')).toMatch(/^1\.16 on the scale from 1 \(the same\) to 5 \(nothing in common\)\./);
  expect([askedScale('Rate similarity between 1 and 2 on a 0–5 scale'), askedScale('Score similarity from 0 to 1000'), askedScale('Rate similarity (0–5)'), askedScale('Rate it from 0 (not similar) to 5 (same)'), askedScale('Score the similarity between 1 and 2')]).toEqual([[0, 5], [0, 1000], [0, 5], [0, 5], null]);
  // No scale was asked for, or the numbers belong to a text.
  for (const q of ['Is semantic similarity high or low?', 'Rate the similarity of "from 3 to 5 pm" and the other text.', 'Do both say that the shop is open from 9 to 17?']) expect(askedScale(q)).toBeNull();
});
