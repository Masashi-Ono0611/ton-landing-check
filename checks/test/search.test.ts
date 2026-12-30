import { afterEach, describe, expect, it, vi } from 'vitest';
import type { news } from '../src/news.ts';
import { core, namesIn, search } from '../src/search.ts';

const now = Date.UTC(2026, 11, 30), none = (async () => ({ status: 'none_found', answer: '' })) as unknown as typeof news, page = (title: string, text: string) => ({ title, url: `https://en.wikipedia.org/wiki/${title.replace(/ /g, '_')}`, text });
const web = (r: Record<string, unknown>) => vi.stubGlobal('fetch', vi.fn(async (u: string | URL | Request) => { const k = Object.keys(r).find((x) => String(u instanceof Request ? u.url : u).includes(x)); return k ? Response.json(r[k]) : new Response('no', { status: 404 }); }));
afterEach(() => vi.unstubAllGlobals());
describe('/search', () => {
  it('finds the names and the words that count', () => { expect(namesIn('Who is the current CEO of Boeing?')).toEqual(['CEO of Boeing']); expect(core('What is the boiling point of tungsten?')).toEqual(['boiling', 'point', 'tungsten']); expect(core('weather in New York')).toEqual(['weather', 'new', 'york']); expect(core('the new phone')).toEqual(['phone']); });
  it('quotes the page, and names what no source speaks of', async () => {
    web({}); const a = await search({ query: 'boiling point of tungsten in Klingon' }, now, async () => [page('Tungsten', 'It has the highest boiling point of all metals, at 5,930 degrees.'), page('Webb', 'Webb may refer to: a boiling point of tungsten.')], none);
    expect(a).toMatchObject({ status: 'found', result_count: 1, sources: ['https://en.wikipedia.org/wiki/Tungsten'] }); expect(a.answer).toContain('5,930 degrees'); expect(a.answer).toContain('No source speaks of: klingon');
  });
  it('reads a version from the table of the product, for the line that was asked', async () => {
    web({ '/products/python': { result: { releases: [{ name: '3.14', latest: { name: '3.14.11', date: '2026-12-08' }, eolFrom: '2030-10-31' }, { name: '3.9', isEol: true, eolFrom: '2025-10-31', latest: { name: '3.9.25', date: '2025-10-31' } }] } }, '/api/v1/products': { result: [{ name: 'python', label: 'Python' }] } });
    expect((await search({ query: 'Is Python 3.9.1 still supported?' }, now, async () => [], none)).brief).toContain('3.9.25'); const a = await search({ query: 'Is Python 3.9 still supported?' }, now, async () => [page('Indian python', 'A large snake that is still found in Asia, Python molurus 3.9 metres.')], none); expect(a).toMatchObject({ result_count: 1 }); expect(a.brief).toContain('3.9.25'); expect(a.brief).toContain('no longer supported since 2025-10-31');
  });
  it('matches whole words, cuts no word in two, and claims no place that it did not search', async () => {
    web({}); expect(await search({ query: 'Java' }, now, async () => [page('JavaScript', 'JavaScript is a language of the web, and JavaScript runs in the browser.')], none)).toMatchObject({ status: 'none_found' });
    const a = await search({ query: 'search for thermodynamics' }, now, async () => [], none); expect(a.query).toBe('thermodynamics'); expect(a.answer).toContain('in Wikipedia.'); expect((await search({ query: 'Google Maps' }, now, async () => [], none)).query).toBe('Google Maps');
  });
  it('says that nothing was found, and never takes a failure for that', async () => {
    web({ 'hn.algolia': { hits: [] } }); expect(await search({ query: 'qwzx blorfing nonsense' }, now, async () => [], none)).toMatchObject({ status: 'none_found', result_count: 0 }); await expect(search({ query: 'Lagos' }, now, async () => { throw new Error('down'); }, none)).rejects.toThrow(); await expect(search({ query: 'what is it' }, now, async () => [], none)).rejects.toThrow();
  });
});
