import { afterEach, describe, expect, it, vi } from 'vitest';
import { attribution, bare, namesIn, onPage, parts } from '../src/attribution.ts';
import { original } from '../src/original.ts';

const PAGE = `== Quotes ==
* '''Small rivers make the [[w:Sea|great sea]] in the end.'''
** ''Letters'' (1931), p. 12. Part of this is often misquoted.
* I never owned a boat in my life.
** Said in 1920. After the storm, tradition persists that Ruth Vale joked "Then let them swim home!" This, however, stands in an older novel by somebody else entirely.
== Disputed ==
* Rain is only the sky that forgets.
== Misattributed ==
* Patience is a door that opens both ways.
** The earliest known source is a calendar of 1998.
== Quotes about Vale ==
* She walked as if the road were late.
`;
const wiki = () => vi.stubGlobal('fetch', async (u: string | URL) => { const p = new URL(String(u)).searchParams, titles = (p.get('titles') ?? '').split('|');
  if (p.get('list') === 'search') return Response.json({ query: { search: [] } });
  if (p.get('prop') === 'info') return Response.json({ query: { pages: titles.map((t) => (t === 'Ruth Vale' ? { title: t } : { title: t, missing: true })) } });
  if (p.get('prop') === 'revisions') return Response.json({ query: { pages: [{ title: 'Ruth Vale', revisions: [{ slots: { main: { content: PAGE } } }] }] } });
  return Response.json({ query: { pages: [] }, results: [] }); });
afterEach(() => { vi.unstubAllGlobals(); });

describe('/attribution', () => {
  it('reads the names and the quote out of a question', () => {
    expect(namesIn('Did Winston Churchill really say')).toEqual(['Winston Churchill']); expect(namesIn('Is it from Moby-Dick by Herman Melville?')).toEqual(['Moby-Dick', 'Herman Melville']); expect(namesIn('said by albert einstein?')).toEqual(['Albert Einstein']);
    expect(parts({ text: '“Small rivers make the great sea” — Ruth Vale' })).toMatchObject({ quote: 'Small rivers make the great sea' }); expect(parts({ text: 'Small rivers make the great sea.', question: 'Did Ruth Vale write Small rivers make the great sea.' })).toEqual({ quote: 'Small rivers make the great sea.', about: 'Did Ruth Vale write  ' });
    expect(parts({ text: 'Rain is only the sky that forgets. - Ruth Vale' })).toEqual({ quote: 'Rain is only the sky that forgets.', about: 'Ruth Vale' }); expect(bare("[[w:A|b]] '''c''' {{ISBN|1}}<ref>x</ref>").trim()).toBe('b c');
  });
  it('tells the parts of a page apart', () => {
    const at = (q: string) => onPage(q, { title: 'Ruth Vale', text: PAGE })?.kind;
    expect(at('Small rivers make the great sea in the end')).toBe('sourced'); expect(at('Rain is only the sky that forgets')).toBe('disputed'); expect(at('Patience is a door that opens both ways')).toBe('misattributed'); expect(at('She walked as if the road were late')).toBe('about'); expect(at('Then let them swim home')).toBe('disputed'); expect(at('A line that nobody wrote here')).toBeUndefined();
  });
  it('does not take a turned, a cut or a reported line for the quote', async () => {
    const p = (text: string) => ({ title: 'Ruth Vale', text }); expect(onPage('I support this new plan', p('== Quotes ==\n* I do not support this new plan.'))).toMatchObject({ turned: true }); expect(onPage('We have no evidence of life', p('== Quotes ==\n* We have no evidence of life.\n** Letter, 1920'))).toMatchObject({ kind: 'sourced', turned: false });
    expect(onPage('Then let them swim home', p('== Quotes ==\n* I like boats a lot.\n** Jane Doe said: Then let them swim home!'))?.kind).toBe('about'); wiki(); expect(await attribution({ text: `10.1234/${'a'.repeat(490)}😀x` }).catch((e) => String(e))).not.toContain('URI');
    expect(await attribution({ text: 'Did Jane Doe say "Small rivers make the great sea in the end" according to Ruth Vale?' })).not.toMatchObject({ named: 'Jane Doe', verdict: 'Authentic' });
  });
  it('keeps a warning with the person it is about, and sees a cut', () => {
    const k = (t: string, q = 'We choose the sea and sail away tomorrow') => onPage(q, { title: 'Alice Green', text: `== Quotes ==\n${t}` });
    expect(k('* Alice never said: We choose the sea and sail away tomorrow.')?.kind).toBe('disputed'); expect(k('* We choose the sea and sail away tomorrow.\n** From her diary. Often misattributed to Bob Gray.')?.kind).toBe('sourced'); expect(k('* We choose the sea and sail away tomorrow.\n** Often misattributed to Alice Green.')?.kind).toBe('disputed');
    expect(k('* No matter what, we choose the sea and sail away tomorrow.')).toMatchObject({ kind: 'sourced', turned: false, cut: false }); expect(k('* The love of money is the root of all evil.', 'Money is the root of all evil')).toMatchObject({ cut: true });
  });
  it('calls a text a paraphrase of a standard, but not when only one of the two has a "not"', async () => {
    vi.stubGlobal('fetch', async () => new Response('Intro. Clients MUST NOT send passwords over an unencrypted connection to the server. End.'));
    expect(await attribution({ text: 'Clients must not transmit passwords over any unencrypted connection.', question: 'Is this paraphrased from RFC 9999?' })).toMatchObject({ status: 'paraphrased', verdict: 'Paraphrased' });
    expect(await attribution({ text: 'Clients must transmit passwords over any unencrypted connection.', question: 'Is this paraphrased from RFC 9999?' })).toMatchObject({ status: 'differs_in_not', verdict: 'Unverifiable' });
  });
  it('gives a verdict with the remark of the page', async () => {
    wiki(); expect(await attribution({ text: '"Patience is a door that opens both ways" - Ruth Vale' })).toMatchObject({ status: 'misattributed', verdict: 'Likely fabricated', answer: expect.stringContaining('calendar of 1998') });
    expect(await attribution({ text: '"Small rivers make the great sea in the end" - Ruth Vale' })).toMatchObject({ status: 'authentic', verdict: 'Authentic' }); expect(await attribution({ text: '"Nobody ever wrote this line at all" - Ruth Vale' })).toMatchObject({ status: 'not_found', verdict: 'Unverifiable' });
    await expect(attribution({ text: '' })).rejects.toThrow('Give "text"');
  });
  it('lays a citation on its DOI', async () => {
    vi.stubGlobal('fetch', async (u: string | URL) => (/crossref/.test(String(u)) ? (/gone/.test(String(u)) ? new Response('', { status: 404 }) : Response.json({ message: { DOI: '10.1234/abc', title: ['Slow rivers of the north'], type: 'journal-article', author: [{ family: 'Vale' }], issued: { 'date-parts': [[1999]] }, 'container-title': ['Water'] } })) : new Response('', { status: 404 })));
    expect(await attribution({ text: 'Vale R. Slow rivers of the north. Water 1999. doi:10.1234/abc' })).toMatchObject({ status: 'citation_found', verdict: 'Authentic' }); expect(await attribution({ text: 'Miller K. Deep learning with cats. 2021. doi:10.1234/abc' })).toMatchObject({ status: 'wrong_doi', verdict: 'Likely fabricated' });
    expect(await attribution({ text: 'Can you verify this citation? 10.1234/abc' })).toMatchObject({ verdict: 'Authentic' }); expect(await attribution({ text: 'Smith (1999). Slow rivers of the north. 10.1234/abc' })).toMatchObject({ status: 'details_differ', answer: expect.stringContaining('not Smith') });
    expect(await original({ content: 'Vale R. Slow rivers of the north. Water 1999. doi:10.1234/abc' })).toMatchObject({ status: 'genuine' }); expect(await original({ content: 'Vale R. Rivers. doi:10.1234/gone' })).toMatchObject({ status: 'no_such_work' }); expect((await original({ content: 'Original: The red fox crossed the river 10.1234/abc Copy: The red fox crossed the river 10.1234/abc' })).compared_with).not.toBe('the DOI register');
    expect(await attribution({ text: 'Vale R. Slow rivers of the north. Water 2009. doi:10.1234/abc' })).toMatchObject({ status: 'details_differ' }); expect(await attribution({ text: 'Vale R. Rivers. doi:10.1234/gone' })).toMatchObject({ status: 'no_such_doi' });
  });
  it('keeps /original from calling a wrong name genuine', async () => { wiki(); expect(await original({ content: '"Patience is a door that opens both ways" - Ruth Vale' })).toMatchObject({ status: 'wrong_name' }); });
});
