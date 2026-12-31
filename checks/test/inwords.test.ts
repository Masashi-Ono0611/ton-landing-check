import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { IN_WORDS, inWords } from '../src/index.ts';

const full = { status: 'similar', similarity: 1, answer: 'Yes, they say the same.' };
const ask = async (path: string, body: unknown = full, status = 200) => (await inWords(new Request(`https://x.test${path}`), Response.json(body, { status }))).json();

describe('answers in words', () => {
  it('gives the finding as one JSON string, and every field with format=json', async () => {
    expect(await ask('/similar?text1=a')).toBe('Yes, they say the same.');
    expect(await ask('/similar?text1=a&format=json')).toEqual(full);
    expect(await ask('/cve?cve=CVE-2021-44228')).toEqual(full);
  });
  it('leaves an error as it is', async () => {
    expect(await ask('/similar', { error: 'Give both texts.' }, 400)).toEqual({ error: 'Give both texts.' });
    expect(await ask('/similar', { status: 'x' })).toEqual({ status: 'x' });
  });
  it('declares a string in the settings of exactly these routes', () => {
    for (const f of readdirSync(new URL('../yaml/', import.meta.url)).filter((x) => x.endsWith('.yaml'))) {
      const y = readFileSync(new URL(`../yaml/${f}`, import.meta.url), 'utf8');
      expect(/output_schema:\n {2}type: string/.test(y), f).toBe(IN_WORDS.has(/external_path: (\S+)/.exec(y)![1]!));
    }
  });
});
