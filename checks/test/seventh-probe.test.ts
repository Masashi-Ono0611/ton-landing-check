import { expect, it } from 'vitest';
import { compared } from '../src/twins.ts';
import { liveness } from '../src/liveness.ts';
import { labelled } from '../src/words.ts';
import { writerIn } from '../src/attribution.ts';

it('does not take a space before a percent sign for a new number', () => {
  expect(compared("Original: 'Shipments fell by 3% in May.' Copy: 'Shipments fell by 3 % in May.' Is the copy faithful?")).toMatchObject({ verdict: 'same_words' });
  expect(compared("Original: 'Shipments fell by 3% in May.' Copy: 'Shipments fell by 4 % in May.' Is the copy faithful?")).toMatchObject({ verdict: 'altered' });
});
it('gives each score its own minimum', () => {
  const says = (q: string) => String(liveness({ question: q }).answer);
  expect(says('The liveness score was 0.97 and the face match 0.62. Our minimums are 0.90 and 0.80. Does the check pass?')).toMatch(/0\.62 against a limit of 0\.8\b.*0\.18 short/);
  expect(says('The face match was 0.85 and the liveness score 0.97. Our minimums are 0.80 and 0.90. Does the check pass?')).toMatch(/0\.85 against a limit of 0\.8: passed/);
  expect(says('Liveness score 0.85, face match 0.95. Our minimums are 0.80 and 0.90 for face match and liveness respectively. Does it pass?')).toMatch(/0\.85 against a limit of 0\.9: failed/);
  expect(says('The liveness score was 0.97 and the face match 0.62. The minimums are 0.90. Does the check pass?')).toMatch(/0\.62 against a limit of 0\.9/);
});
it('reads "Answer given:" as the output', () => {
  expect(labelled("Task: What is the capital of Australia? Answer given: 'Sydney.' Please grade it.")).toEqual({ task: 'Task: What is the capital of Australia?', output: 'Sydney.' });
  expect(labelled('Prompt: Write a two-sentence customer feedback request. Output: Thank you for your purchase. Please rate it from one to five.')?.output).toBe('Thank you for your purchase. Please rate it from one to five.');
});
it('names the writer of a work, and nobody for a film', () => {
  expect(writerIn('The Discourse on the Method is a philosophical and autobiographical treatise published by René Descartes in 1637. Its full name is long.')).toBe('René Descartes');
  expect(writerIn('Nineteen Eighty-Four (1949) is a dystopian novel by the English writer George Orwell. It is set in 1984.')).toBe('George Orwell');
  expect(writerIn('The Metamorphosis is a novella translated by David Wyllie and written by Franz Kafka.')).toBe('Franz Kafka');
  for (const s of ['Casablanca is a 1942 film directed by Michael Curtiz.', 'A book of old proverbs, printed by hand.', '']) expect(writerIn(s)).toBeNull();
});
