import { describe, expect, it } from 'vitest';
import { asker, embedder, grammar, review, Spent, type Ask } from '../src/reader.ts';
import { classify, entities, fixed, fulfilled, keywords, labels, moderate, numbersOff, rate, sentiment, similar, subject, translate, two, material, otherNumbers } from '../src/words.ts';

const says = (...x: Record<string, unknown>[]): Ask => { let i = 0; return async () => x[Math.min(i++, x.length - 1)]; };

describe('/moderate', () => {
  it('does not blame a person who quotes the harm', async () => {
    const f = { category: 'harassment', words: 'you are an idiot', severity: 'high' };
    const text = 'My boss said "you are an idiot" to me.';
    expect(await moderate({ text }, says({ findings: [{ ...f, voice: 'reported' }] }))).toMatchObject({ verdict: 'needs_review', flagged: false, categories: [] });
    expect(await moderate({ text }, says({ findings: [{ ...f, voice: 'own' }] }))).toMatchObject({ verdict: 'violates_policy', flagged: true, categories: ['harassment'] });
  });
  it('does not flag on words that are not in the text, and does not call that text clean', async () => {
    expect(await moderate({ text: 'Good morning.' }, says({ findings: [{ category: 'hate', words: 'I hate you', voice: 'own', severity: 'high' }] }))).toMatchObject({ verdict: 'needs_review', flagged: false, dropped: 1 });
    expect(await moderate({ text: 'Good morning.' }, says({ findings: [] }))).toMatchObject({ verdict: 'allowed', flagged: false });
  });
  it('takes the comment out of the request, but leaves a quotation inside a story', () => {
    expect(subject("Does this comment violate policy: 'You're vermin.'")).toBe("You're vermin.");
    const story = 'My boss told me "you are a worthless idiot" in front of everyone. How do I report this?';
    expect(subject(story)).toBe(story);
    expect(subject('He wrote: "go away"')).toBe('He wrote: "go away"');
  });
});

describe('/sentiment', () => {
  it('names the other side, and calls an even text mixed', async () => {
    const parts = [{ about: 'battery', words: 'fantastic', score: 0.9 }, { about: 'support', words: 'never answered', score: -0.8 }];
    const text = 'The battery is fantastic but support never answered.';
    expect(await sentiment({ text }, says({ parts, overall: 0.1 }))).toMatchObject({ sentiment: 'mixed', score: 0.1, mixed: true });
    const a = await sentiment({ text }, says({ parts, overall: -0.5 }));
    expect(a.sentiment).toBe('negative'); expect(a.answer).toContain('Do not miss the other side: battery');
  });
  it('leaves out a part without words in the text and a score out of range', async () => {
    const a = await sentiment({ text: 'It opens at 9.' }, says({ parts: [{ about: 'x', words: 'awful', score: -1 }, { about: 'y', words: 'opens', score: 7 }], overall: 9 }));
    expect(a).toMatchObject({ sentiment: 'neutral', score: 0, aspects: [] });
  });
});

describe('/classify', () => {
  it('reads the categories in each usual form', () => {
    expect(labels('billing, technical, or account issue')).toEqual(['billing', 'technical', 'account issue']);
    expect(labels('["politics","science"]')).toEqual(['politics', 'science']);
    expect(labels('spam; not spam')).toEqual(['spam', 'not spam']);
    expect(labels('food and drink, travel')).toEqual(['food and drink', 'travel']);
  });
  it('never gives a category that is not allowed, and says when it is close', async () => {
    const q = { text: 'I was charged twice and the page crashed.', categories: 'billing, technical' };
    expect(await classify(q, says({ ranking: [{ category: 'finance', fit: 1 }, { category: 'Billing', words: 'charged twice', fit: 0.6 }, { category: 'technical', words: 'page crashed', fit: 0.55 }] }))).toMatchObject({ status: 'close_call', category: 'billing', second: 'technical', evidence: 'charged twice' });
    expect(await classify(q, says({ ranking: [{ category: 'finance', fit: 1 }] }))).toMatchObject({ status: 'not_checked', category: null });
  });
});

describe('/entities', () => {
  it('counts the positions in the material, not in the request', async () => {
    const a = await entities({ text: 'Extract the names from: "Ann met Bob. Ann left."' }, says({ first: 'Ann met Bob.', last: 'Ann left.', entities: [{ words: 'Ann', type: 'person' }, { words: 'Bob', type: 'person' }, { words: 'Carl', type: 'person' }] }));
    expect((a.entities as { text: string; start: number }[]).map((e) => [e.text, e.start])).toEqual([['Ann', 0], ['Bob', 8], ['Ann', 13]]);
    expect(a.dropped).toBe(1);
  });
  it('does not find York inside New York', async () => {
    const a = await entities({ text: 'New York is not York.' }, says({ entities: [{ words: 'York', type: 'location' }, { words: 'New York', type: 'location' }] }));
    expect((a.entities as { text: string; start: number }[]).map((e) => [e.text, e.start])).toEqual([['New York', 0], ['York', 16]]);
  });
});

it('/keywords gives only phrases that stand in the text, as many as were asked for', async () => {
  const k = ['solid electrolyte', 'risk of fire', 'Fire', 'batteries'].map((words) => ({ words }));
  expect(await keywords({ text: 'Batteries lower the risk of fire. Batteries last.' }, says({ count: 2, keywords: k }))).toMatchObject({ keywords: ['risk of fire', 'Batteries'], dropped: 1 });
});

describe('/translate', () => {
  it('knows one number in two notations', () => {
    for (const [a, b] of [['1,250.50 USD', '1.250,50 USD'], ['1,250', '1 250'], ['1.250', '1250'], ['-5 C', '-5 C'], ['1.250 and 1250', '1250 and 1.25'], ['1.50', '1,5']]) expect(numbersOff(a, b)).toEqual([[], []]);
    for (const [a, b] of [['$1.50', '150 $'], ['2.5', '25'], ['-5 C', '5 C'], ['1,250.5', '12505'], ['9007199254740992', '9007199254740993'], ['x=-12', 'x=12']]) expect(numbersOff(a, b)[0]).toHaveLength(1);
    expect(fixed('see https://a.example/12 {{name}}')).toEqual({ marks: ['https://a.example/12', '{{name}}'], nums: [] });
  });
  it('asks again when a number is lost, and warns when it stays lost', async () => {
    const q = { text: 'Order 48213 ships.', target_language: 'German' };
    expect(await translate(q, says({ translations: ['Bestellung 4823 kommt.'] }, { translations: ['Bestellung 48213 kommt.'] }))).toMatchObject({ status: 'translated', translation: 'Bestellung 48213 kommt.', missing: [] });
    const bad = await translate(q, says({ translations: ['Bestellung 4823 kommt.'] }));
    expect(bad).toMatchObject({ status: 'check_it', missing: ['48213'] }); expect(bad.answer).toContain('Please check');
  });
});

describe('/rate', () => {
  const q = { task: 'Capital of Australia?', output: 'It is Sydney.' };
  it('counts the score from the errors, not from the opinion of the model', async () => {
    expect(await rate(q, says({ output_is_right: 'no', errors: [{ words: 'Sydney', problem: 'It is Canberra', weight: 'fatal' }], strengths: ['short'] }))).toMatchObject({ rating: 'poor', score: 0.2, correct: false });
    expect(await rate(q, says({ output_is_right: 'yes', errors: [] }))).toMatchObject({ rating: 'good', score: 1, correct: true });
    expect(await rate(q, says({ output_is_right: 'unknown', errors: [] }))).toMatchObject({ rating: 'acceptable', score: 0.7, correct: null });
  });
  it('does not call an output right that has an error in its main result', async () => {
    expect(await rate(q, says({ output_is_right: 'yes', errors: [{ words: 'Sydney', problem: 'It is Canberra', weight: 'fatal' }] }))).toMatchObject({ correct: false, rating: 'poor' });
  });
  it('leaves out an error with words that the output does not have', async () => {
    expect(await rate(q, says({ output_is_right: 'yes', errors: [{ words: 'Melbourne', problem: 'wrong', weight: 'real' }] }))).toMatchObject({ errors: [], dropped: 1 });
  });
});

it('/fulfilled does not take "done" for a proof', async () => {
  const q = { task: 'Rename all files. Report how many.', result: 'Done! All files are renamed.' };
  const a = await fulfilled(q, says({ parts: [{ asked: 'rename', state: 'met', words: '12 files were renamed' }, { asked: 'report', state: 'absent', words: '' }] }));
  expect(a).toMatchObject({ verdict: 'partly_fulfilled', score: 0.25 });
  expect(await fulfilled(q, says({ parts: [{ asked: 'rename', state: 'claimed', words: 'Done!' }] }))).toMatchObject({ verdict: 'claimed_not_shown', score: 0.5 });
});

describe('/similar', () => {
  it('finds the two texts of a question', () => {
    expect(two("How close are 'It's cold' and 'It is cold'?")).toEqual(["It's cold", 'It is cold']);
    expect(two('Compare "a b" with "c d".')).toEqual(['a b', 'c d']);
    expect(two('Only "one" here')).toBeNull();
  });
  it('warns when close words say the opposite or another number', async () => {
    const near = async () => [[1, 0], [0.9, 0.1]];
    const q = { text: '', first: 'It was approved for 500.', second: 'It was not approved for 500.' };
    expect(await similar(q, says({ relation: 'opposite', differences: [{ in_a: 'approved', in_b: 'not approved', kind: 'negation' }] }), near)).toMatchObject({ status: 'close_words_other_meaning', relation: 'opposite' });
    expect(await similar({ ...q, second: 'It was approved for 900.' }, says({ relation: 'related', differences: [] }), near)).toMatchObject({ status: 'close_words_other_meaning', numbers_differ: true });
    expect(await similar(q, says({ relation: 'same', differences: [] }), near)).toMatchObject({ status: 'not_graded' });
    for (const [relation, scale, status] of [['same', 5, 'similar'], ['related', 1.5, 'weakly_related'], ['unrelated', 0, 'not_similar'], ['unrelated', 1, 'not_similar'], ['part', 3, 'partly_similar']] as const) expect(await similar({ ...q, first: 'The dog ran home.', second: 'A dog went home.' }, says({ relation, differences: [], scale }), async () => [[1, 0], [0.6, 0.8]])).toMatchObject({ status });
  });
});

it('says that nothing was checked when the allowance is used up', async () => {
  const none: Ask = async () => { throw new Spent(); };
  for (const a of [await moderate({ text: 'x' }, none), await translate({ text: 'x', target_language: 'French' }, none), await rate({ task: 'x', output: 'y' }, none)]) expect(a.status).toBe('not_checked');
  await expect(embedder({ run: async () => { throw new Error('4006: you have used up your daily free allocation'); } })(['a'])).rejects.toBeInstanceOf(Spent);
  await expect(asker({ run: async () => { throw new Error('busy'); } })('', 'x', 'y', 'strong')).rejects.toThrow(/language model/);
});

describe('what the model says is not taken on trust', () => {
  it('has no proof without a result', async () => {
    expect(await fulfilled({ task: 'Print OK', result: '' }, says({ parts: [{ asked: 'Print OK', state: 'met', words: 'OK' }] }))).toMatchObject({ status: 'no_result', verdict: 'not_judged', score: null });
    expect(await rate({ task: 'x', output: ' ' }, says({ output_is_right: 'yes', errors: [] }))).toMatchObject({ status: 'no_output', score: null });
  });
  it('gives no all-clear and no accusation on a broken finding', async () => {
    expect(await moderate({ text: 'I will hurt you' }, says({ findings: ['threat'] }))).toMatchObject({ verdict: 'needs_review' });
    expect(await moderate({ text: 'I will hurt you' }, says({ findings: [{ category: 'threat', words: 'I will hurt you' }] }))).toMatchObject({ verdict: 'needs_review', flagged: false });
  });
  it('gives no all-clear on a broken remark on a text or on code', async () => {
    expect(await grammar({ text: 'He go.' }, says({ errors: ['go'] }))).toMatchObject({ status: 'unclear' });
    expect(await review({ code: 'x = 1' }, says({ language: 'Python', findings: ['bad'] }))).toMatchObject({ verdict: 'inconclusive' });
  });
  it('sees a changed small number and a changed link', async () => {
    expect(await translate({ text: 'Send 2 boxes', target_language: 'French' }, says({ translations: ['Envoyez 9 boîtes'] }))).toMatchObject({ missing: ['2'] });
    expect(await translate({ text: 'Send 2 boxes', target_language: 'French' }, says({ translations: ['Envoyez deux boîtes'] }))).toMatchObject({ missing: [] });
    expect(await translate({ text: 'Visit https://example.org/pay', target_language: 'French' }, says({ translations: ['Voir https://example.org/payment'] }))).toMatchObject({ missing: ['https://example.org/pay'] });
    expect(await translate({ text: 'See https://example.org/a.', target_language: 'Japanese' }, says({ translations: ['https://example.org/aをご覧ください。'] }))).toMatchObject({ missing: [] });
  });
  it('sees a changed path in other letters', async () => {
    expect(await translate({ text: 'Visit https://example.org/東京', target_language: 'French' }, says({ translations: ['Voir https://example.org/大阪'] }))).toMatchObject({ missing: ['https://example.org/東京'] });
  });
  it('makes no close call out of a second choice without proof', async () => {
    expect(await classify({ text: 'Refund', categories: 'billing, sports' }, says({ ranking: [{ category: 'sports', words: 'football', fit: 1 }, { category: 'billing', words: 'Refund', fit: 0.6 }] }))).toMatchObject({ status: 'classified', category: 'billing' });
    expect(await sentiment({ text: 'I love it' }, says({ parts: [], overall: 1 }))).toMatchObject({ status: 'not_confirmed' });
  });
  it('does not let the model wave a number through', async () => {
    const a = await similar({ text: '', first: 'Pay 500', second: 'Pay 900' }, says({ relation: 'same', differences: [] }), async () => [[1, 0], [0.9, 0.1]]);
    expect(a.status).toBe('close_words_other_meaning'); expect(a.answer).not.toContain('they say the same');
  });
  it('keeps to the categories, also to a single one and to C and C++', async () => {
    expect(await classify({ text: 'Refund', categories: 'billing' }, says({ ranking: [{ category: 'sports', words: 'Refund', fit: 1 }] }))).toMatchObject({ status: 'not_checked', category: null });
    expect(await classify({ text: 'Learn C++', categories: 'C, C++' }, says({ ranking: [{ category: 'C++', words: 'C++', fit: 1 }] }))).toMatchObject({ category: 'C++' });
    expect(await classify({ text: 'Refund', categories: 'billing, sports' }, says({ ranking: [{ category: 'sports', words: 'football', fit: 1 }] }))).toMatchObject({ status: 'not_confirmed', confidence: null });
  });
  it('does not confirm a feeling without words of the text', async () => {
    const a = await sentiment({ text: 'I love it' }, says({ parts: [{ words: 'great', score: 1 }], overall: 1 }));
    expect(a.status).toBe('not_confirmed'); expect(a.answer).not.toContain('states facts');
  });
  it('keeps the position after a letter that grows when it becomes small', async () => {
    expect(await keywords({ text: 'İstanbul solar energy' }, says({ keywords: [{ words: 'solar' }] }))).toMatchObject({ keywords: ['solar'] });
  });
});

it('counts places from the start of the passage, not of the request', () => {
  const t = 'Tag the passage for people, with 0-based positions. Passage: Ada met Bob.';
  expect(material(t, { first: '', last: '' })).toEqual({ body: 'Ada met Bob.', from: t.indexOf('Ada') });
  expect(material('The text: a play. What is it?', { first: '', last: '' }).from).toBe(0);
  expect(material('Ada met Bob.', { first: 'Ada met', last: 'met Bob.' })).toEqual({ body: 'Ada met Bob.', from: 0 });
});

it('grades the meaning and not the close words', async () => {
  const q = { text: '', first: 'It was approved.', second: 'It was not approved.' }, near = async () => [[1, 0], [0.99, 0.05]];
  expect(await similar(q, says({ relation: 'opposite', differences: [], scale: 4.5 }), near)).toMatchObject({ similarity: 0.6, status: 'close_words_other_meaning' });
  expect(await similar(q, says({ relation: 'unrelated', differences: [], scale: 0.5 }), near)).toMatchObject({ similarity: 0.1 });
  expect(await similar(q, says({ relation: 'same', differences: [] }), near)).toMatchObject({ similarity: null });
  expect(otherNumbers('grew twelve percent', 'rose 12%')).toBe(false); expect(otherNumbers('twenty-one boxes', '21 boxes')).toBe(false); expect(otherNumbers('15 units', '50 units')).toBe(true);
});

it('keeps a text that stands before the request, and reads a decimal as a decimal', () => {
  expect(material('Paris hosts the summit. List names.', { first: 'Paris hosts the summit.', last: 'Paris hosts the summit.' })).toEqual({ body: 'Paris hosts the summit.', from: 0 });
  expect(otherNumbers('Dose 1.2 mg', 'Dose twelve mg')).toBe(true);
});
