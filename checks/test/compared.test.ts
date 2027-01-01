import { describe, expect, it } from 'vitest';
import { after, settle } from '../src/asks.ts';
import { fixed, fixesIn } from '../src/cve.ts';
import { lead, truly } from '../src/pairs.ts';
describe('a direct yes or no for two things', () => {
  it('goes by the order of the question, and not by the larger one', () => {
    expect(truly('Does Japan have a larger population than Germany?', ['Japan', 'Germany'], 123, 83)).toBe('Yes: '); expect(truly('Does Germany have a larger population than Japan?', ['Japan', 'Germany'], 123, 83)).toBe('No: '); expect(truly('Is AAPL cheaper than MSFT?', ['MSFT', 'AAPL'], 456, 337)).toBe('Yes: ');
  });
  it('says nothing when the question says more', () => { for (const q of ['Is NVDA worth twice more than AAPL?', 'Is NVDA not worth more than AAPL?', 'Which is higher, NVDA or AAPL?', 'Is NVDA 5% higher than AAPL?', 'Is INTC worth more than AAPL?']) expect(truly(q, ['NVDA', 'AAPL'], 135, 337)).toBe(''); expect(truly('Is NVDA worth more than AAPL?', ['NVDA', 'AAPL'], 5, 5)).toBe(''); });
  it('stands in front of the comparison', () => { expect(lead('Is NVDA worth more per share than AAPL?', ['NVDA', 'AAPL'], 135, 337, 'higher per share', (n) => `$${n}`)).toBe('No: AAPL is higher per share: $337 against $135 for NVDA. '); });
  it('compares the weather of two towns', () => { const a = { status: 'measured', answer: 'It is 7°C warmer in Rome, IT than in Paris, FR now.' }; expect(after('/temperature', 'Is it warmer in Rome than in Paris now?', a).answer).toMatch(/^Yes\. /); expect(after('/temperature', 'Is it warmer in Paris than in Rome?', a).answer).toMatch(/^No\. /); expect(after('/temperature', 'Is it warmer in Oslo than in Rome?', a).answer).toBe(a.answer); });
});
describe('the version that carries the fix', () => {
  const r = { containers: { cna: { affected: [{ product: 'Log4j2', versions: [{ version: '2.0', status: 'affected', lessThan: 'log4j-core*', changes: [{ at: '2.3.1', status: 'unaffected' }, { at: '2.4', status: 'affected' }, { at: '2.15.0', status: 'unaffected' }] }] }, { product: 'curl', versions: [{ version: '7', status: 'affected', lessThan: '8.4.0' }, { version: '8.4.0', status: 'unaffected' }] }] } } };
  it('reads the record', () => { expect(fixesIn(r)).toMatch(/Log4j2 2\.3\.1, 2\.15\.0; curl 8\.4\.0/); expect(fixesIn({ containers: { cna: { affected: [{ product: 'n/a', versions: [{ version: 'n/a', status: 'affected' }] }] } } })).toBe(''); expect(fixesIn(null)).toBe(''); });
  it('is given only when asked, and never invented', async () => { const a = { status: 'scored', cve: 'CVE-2021-44228', answer: 'Score 10.' }; expect((await fixed(a, 'How bad is it?', async () => r)).answer).toBe('Score 10.'); expect((await fixed(a, 'Which version fixes it?', async () => r)).answer).toMatch(/^Fixed in/); expect((await fixed(a, 'Which version fixes it?', async () => { throw new Error('x'); })).answer).toMatch(/could not be read/); expect((await fixed(a, 'Which version fixes it?', async () => ({}))).answer).toMatch(/names no fixed version/); });
});
describe('small questions with a plain answer', () => {
  it('knows the code of a carrier, and keeps no old copy of a page', () => { expect(settle('/carrier', 'What is the SCAC code of Maersk?')?.scac).toBe('MAEU'); expect(settle('/carrier', 'Which line has the SCAC HLCU?')?.carrier).toBe('Hapag-Lloyd'); expect(settle('/landing', 'Did https://example.com change since last week?')?.status).toBe('no_earlier_copy'); expect(settle('/landing', 'Is https://example.com safe?')).toBeNull(); });
  it('reads the scale of VantageScore', () => { expect(after('/credit', 'Is a VantageScore of 700 good?', { status: 'numbers_checked', answer: '700 is possible on the scale of the VantageScore 3.0 and 4.0, and lies in the range "prime".' }).answer).toMatch(/^Yes: "prime"/); });
});
