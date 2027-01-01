import { describe, expect, it, vi } from 'vitest';
import type { Ask } from '../src/reader.ts';
import { answer, docText, factcheck, passages, strangers, summarize, telegraph, usage } from '../src/wiki.ts';
import { circles, edges, wash, type Node } from '../src/wash.ts';
import { media, read } from '../src/media.ts';
import { profile, subject } from '../src/business.ts';

/** One reply for each call, in order. */
const turns = (...x: Record<string, unknown>[]): Ask => { let i = 0; return async () => x[Math.min(i++, x.length - 1)]!; };
const page = [{ title: 'Eiffel Tower', url: 'https://en.wikipedia.org/wiki/Eiffel_Tower', text: 'The Eiffel Tower is 330 metres tall. It was finished in 1889.' }], shelf = async () => page;

describe('/factcheck', () => {
  const claim = 'The Eiffel Tower is 500 metres tall.', plan = { claim, kind: 'fact', searches: ['Eiffel Tower'] };
  it('says false only with a sentence of the page against the claim', async () => {
    expect(await factcheck({ claim }, turns(plan, { evidence: [{ page: 1, words: 'The Eiffel Tower is 330 metres tall.', side: 'against' }], verdict: 'false', reason: 'It is 330 metres.' }), shelf)).toMatchObject({ verdict: 'false', sources: [page[0]!.url] });
    expect(await factcheck({ claim }, turns(plan, { evidence: [{ page: 1, words: 'The tower is only 330 metres.', side: 'against' }], verdict: 'false', reason: '' }), shelf)).toMatchObject({ verdict: 'unproven', dropped: 1 });
    expect(await factcheck({ claim }, turns(plan, { evidence: [{ page: 1, words: 'It was finished in 1889.', side: 'against' }], verdict: 'true', reason: '' }), shelf)).toMatchObject({ verdict: 'unproven' });
  });
  it('says partly true only with proof for both sides', async () => {
    const good = { page: 1, words: 'The Eiffel Tower is 330 metres tall.', side: 'for' };
    expect((await factcheck({ claim }, turns(plan, { evidence: [good, { page: 1, words: 'It is not finished.', side: 'against' }], verdict: 'mixed', reason: '' }), shelf)).verdict).toBe('unproven');
    expect((await factcheck({ claim }, turns(plan, { evidence: [good, { page: 1, words: 'It was finished in 1889.', side: 'against' }], verdict: 'mixed', reason: '' }), shelf)).verdict).toBe('mixed');
  });
  it('gives no verdict on the future and without a page', async () => {
    expect((await factcheck({ claim: 'x will win' }, turns({ claim: 'x will win', kind: 'future', searches: [] }), shelf)).verdict).toBe('not_checkable');
    expect((await factcheck({ claim }, turns(plan), async () => [])).verdict).toBe('unproven');
  });
});

describe('/answer', () => {
  it('needs words of the given text', async () => {
    const q = { question: 'Context: Labour is covered for 12 months. Question: How long?' };
    expect(await answer(q, turns({ basis: 'text', answer: '12 months', brief: '12 months', words: 'covered for 12 months', searches: [] }), shelf)).toMatchObject({ status: 'answered', basis: 'given_text' });
    expect(await answer(q, turns({ basis: 'text', answer: '24 months', words: 'covered for 24 months', searches: [] }), shelf)).toMatchObject({ status: 'not_shown' });
  });
  it('does not take a name from the memory of the model', async () => {
    const r = await answer({ question: 'who built it' }, turns({ basis: 'logic', answer: 'It was built by Gustave Eiffel', searches: [] }, { evidence: [], answer: '' }), shelf);
    expect(r).toMatchObject({ status: 'not_found', basis: 'pages' });
    expect((await answer({ question: 'What is 2 and 2?' }, turns({ basis: 'logic', answer: 'It is 4.', searches: [] }), shelf)).basis).toBe('reasoning');
  });
  it('warns of a number that no quote has', async () => {
    const r = await answer({ question: 'How tall?' }, turns({ basis: 'facts', searches: ['a'] }, { evidence: [{ page: 1, words: 'The Eiffel Tower is 330 metres tall.' }], answer: 'It is 330 metres or 1083 feet.' }), shelf);
    expect(r.answer).toContain('Take care: 1083');
  });
});

describe('/telegraph', () => {
  it('leaves another telegraph alone and quotes the page', async () => {
    expect((await telegraph({ question: 'Who invented the telegraph?' }, turns({ about: false, pages: [] }), shelf)).status).toBe('other_subject');
    let asked: string[] = [];
    await telegraph({ question: 'How long is an epoch?' }, turns({ about: true, pages: ['miners/yaml-config', 'no/such-page'] }, { evidence: [], answer: '' }), async (n) => { asked = n; return page; });
    expect(asked).toEqual(['miners/yaml-config', 'protocol/how-it-works']);
  });
  it('keeps a table row on one line', () => expect(docText('<main><script>x</script><table><tr><th>Name</th><td>21,000 <b>M</b></td></tr></table><p>A &amp; B</p></main>')).toBe('Name | 21,000 M\nA & B'));
  it('takes the sentences that fit the question', () => expect(passages('Nothing at all is said here about it. More of the same without a use. One more line that is not wanted. The bond for a miner is one dollar today.', 'bond of a miner', 60)).toContain('bond'));
});

describe('/summary', () => {
  const text = 'Acme earned 48 million dollars. Dana Holt sees weak demand in Europe.';
  it('takes out a sentence with a number or a name that the text does not have', async () => {
    const points = [{ says: 'Acme earned 48 million', words: 'Acme earned 48 million dollars' }];
    expect(await summarize({ text }, turns({ summary: 'Acme earned 48 million dollars. The rival Globex earned 90 million.', points }))).toMatchObject({ summary: 'Acme earned 48 million dollars.' });
    // A wrong number in a point does not come back through the points.
    expect((await summarize({ text }, turns({ summary: 'Acme earned 90 million dollars.', points: [{ says: 'Acme earned 90 million', words: 'Acme earned 48 million dollars' }] }))).status).toBe('not_confirmed');
    expect(strangers('The board sees weak European demand, says Dana Holt.', text)).toEqual([]);
    expect((await summarize({ text: 'Summarize https://a.com' }, turns({ summary: 'It is about cats.', points: [{ says: 'cats', words: 'cats sleep' }] }))).status).toBe('no_text');
  });
});

describe('/usage', () => {
  it('calculates by code and leaves out a value that is not there', async () => {
    const r = await usage({ metrics: 'web CPU %: 10, 20, 90' }, turns({ series: [{ resource: 'web', metric: 'cpu', unit: '%', values: ['10', '20', '90', '99'], limit: '' }] }));
    expect(r).toMatchObject({ verdict: 'at_risk', dropped: 1, series: [{ mean: 40, peak: 90, peak_share: 90, state: 'tight' }] });
  });
  it('does not make a machine smaller from a mean, or when a limit is missing', async () => {
    const mean = await usage({ metrics: 'web CPU average 10%' }, turns({ series: [{ resource: 'web', metric: 'cpu', unit: '%', values: ['10'], limit: '100', label: 'average' }] }));
    expect(mean).toMatchObject({ verdict: 'unknown' }); expect(mean.answer).toContain('the peak of cpu is not known');
    const open = await usage({ metrics: 'web CPU max 20%, memory 15 GiB' }, turns({ series: [{ resource: 'web', metric: 'cpu', unit: '%', values: ['20'], limit: '100', label: 'maximum' }, { resource: 'web', metric: 'memory', unit: 'GiB', values: ['15'], limit: '' }] }));
    expect(open.answer).toContain('do not change the size yet, the limit of memory');
  });
  it('reads two venues in a text, and names what is wrong with a short address', async () => {
    const none = async () => { throw new Error('no call'); };
    expect(await wash({ subject: 'Binance ETHUSDT=$1564.14 (vol 273563.5 ETH) vs Kraken ETH/USD=$1562.73 (vol 36876.4 ETH)' }, none as never)).toMatchObject({ status: 'numbers_only', verdict: 'undetermined', signals: ['price gap 0.09%', 'volume ratio 7.4'] }); expect((await wash({ subject: '0xee4di4 (batch_v2_13)' }, none as never)).status).toBe('not_an_address');
    for (const t of ['Alpha BTC/USD = 100 (vol 10) Beta ETH/USD = 100 (vol 20)', 'Alpha BTC/USD = 1,2 (vol 10) Beta BTC/USD = 12 (vol 20)']) expect((await wash({ subject: t }, none as never)).status).toBe('address_needed');
  });
  it('joins an average with its peak, and compares Mi with Gi and millicores with cores', async () => {
    const pod = { resource: 'pod', metric: 'memory', unit: 'Mi', request: '4', request_unit: 'Gi', limit: '' }, r = await usage({ metrics: 'The pod requests 4Gi memory. It uses 600Mi on average, peak 900Mi.' }, turns({ series: [{ ...pod, values: ['600'], label: 'average' }, { ...pod, values: ['900'], label: 'peak' }] }));
    expect((r.series as unknown[]).length).toBe(1); expect((r.series as object[])[0]).toMatchObject({ mean: 600, peak: 900, limit: 4096, against: 'request', state: 'oversized' }); expect(r.answer).toContain('of the requested 4096');
    const cpu = await usage({ metrics: 'api limit 2 cores, peak 1900m' }, turns({ series: [{ resource: 'api', metric: 'cpu', unit: 'm', values: ['1900'], limit: '2', limit_unit: 'cores', label: 'peak' }] })); expect((cpu.series as object[])[0]).toMatchObject({ limit: 2000, state: 'tight' });
    const odd = await usage({ metrics: 'api limit 2 cores, peak 900Mi' }, turns({ series: [{ resource: 'api', metric: 'memory', unit: 'Mi', values: ['900'], limit: '2', limit_unit: 'cores', label: 'peak' }] })); expect((odd.series as object[])[0]).toMatchObject({ limit: null });
  });
  it('has no numbers of its own', async () => expect((await usage({ metrics: 'How much CPU do I use?' }, turns({ series: [{ resource: 'x', metric: 'cpu', unit: '%', values: ['55'] }] }))).status).toBe('no_measurements'));
});

const A = `0x${'a'.repeat(40)}`, B = `0x${'b'.repeat(40)}`, C = `0x${'c'.repeat(40)}`, P = `0x${'d'.repeat(40)}`, word = (a: string) => `0x${'0'.repeat(24)}${a.slice(2)}`;
const log = (tx: number, from: string, to: string, n: number) => ({ topics: ['0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef', word(from), word(to)], data: `0x${n.toString(16)}`, transactionHash: `0x${tx}`, blockNumber: '0x1' });
describe('/wash', () => {
  it('sees through a router and counts the way back', () => {
    expect(edges([log(1, A, C, 100), log(1, C, B, 100)])).toMatchObject([{ from: A, to: B, amount: 100 }]);
    expect(circles(edges([log(1, A, B, 100), log(2, B, A, 100)]), () => false).share).toBe(100);
    expect(circles(edges([log(1, A, B, 100), log(2, B, C, 100)]), () => false).share).toBe(0);
    // The first payer never pays for another one, and new tokens are no payment.
    const D = `0x${'e'.repeat(40)}`, Z = `0x${'0'.repeat(40)}`;
    expect(edges([log(1, A, B, 1), log(1, C, B, 99), log(1, A, D, 99)]).map((e) => [e.from, e.to, e.amount])).toEqual([[A, B, 1], [C, B, 99], [A, D, 99]]);
    expect(edges([log(1, A, Z, 100), log(1, Z, B, 100)])).toEqual([]); expect(edges([log(1, A, B, 5), log(1, B, A, 5)])).toEqual([]);
    // One amount counts once, in the ring or in the pair.
    expect(circles(edges([log(1, A, B, 100), log(2, B, C, 100), log(3, C, A, 100), log(4, B, A, 100)]), () => false).share).toBe(75);
    const ring = circles(edges([log(1, A, B, 100), log(2, B, C, 99), log(3, C, A, 98)]), () => false); expect(ring.rings).toHaveLength(1); expect(ring.share).toBe(100);
  });
  const node = (logs: unknown[]): Node => (async (_c: string, m: string, p: unknown[]) => (m === 'eth_getLogs' ? logs : m === 'eth_blockNumber' ? '0xffff' : m === 'eth_getCode' ? (p[0] === P ? `0x${'60'.repeat(60)}` : '0x') : null)) as Node;
  it('calls two wallets that only trade with each other a strong pattern, and a few transfers not enough', async () => {
    const many = Array.from({ length: 40 }, (_, i) => (i % 2 ? log(i, A, B, 100) : log(i, B, A, 100)));
    const codes = async (_c: string, l: string[]) => l.map((a) => (a === P ? `0x${'60'.repeat(60)}` : '0x'));
    // Without the codes a pool looks like a wallet, so there is no verdict.
    expect((await wash({ subject: `${P} on base` }, node(many), async () => { throw new Error('busy'); })).status).toBe('node_not_available');
    expect(await wash({ subject: `${P} on base` }, node(many), codes)).toMatchObject({ verdict: 'likely_wash_trading', wash_volume_pct: 100, chain: 'base' });
    expect((await wash({ subject: `${P} on base` }, node(many.slice(0, 4)), codes)).status).toBe('not_enough_data');
    expect((await wash({ subject: 'PEPE' }, node([]))).status).toBe('address_needed');
    expect((await wash({ subject: `${A} on base` }, node([]))).status).toBe('no_contract');
  });
  it('does not call normal payments wash trading', async () => {
    const codes = async (_c: string, l: string[]) => l.map((a) => (a === P ? `0x${'60'.repeat(60)}` : '0x'));
    const pay = Array.from({ length: 40 }, (_, i) => log(i, `0x${(i + 1000).toString(16).padStart(40, '1')}`, `0x${(i + 5000).toString(16).padStart(40, '2')}`, 100));
    expect(await wash({ subject: `${P} on base` }, node(pay), codes)).toMatchObject({ verdict: 'no_clear_sign', wash_volume_pct: 0 });
  });
});

const text = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0)), num = (n: number) => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const png = (...chunks: [string, Uint8Array][]) => Uint8Array.from([0x89, ...text('PNG\r\n\x1a\n'), ...([['IHDR', Uint8Array.from([...num(64), ...num(32), 8, 2, 0, 0, 0])], ...chunks, ['IEND', new Uint8Array()]] as [string, Uint8Array][]).flatMap(([k, d]) => [...num(d.length), ...text(k), ...d, 0, 0, 0, 0])]);
/** A small camera block with make, software and time. */
const tiff = (tags: [number, string][]) => { const n = tags.length, head = 8 + 2 + n * 12 + 4; let at = head; const dir: number[] = [], data: number[] = []; for (const [t, v] of tags) { const s = [...text(`${v}\0`)]; dir.push(t >> 8, t & 255, 0, 2, ...num(s.length), ...num(at)); data.push(...s); at += s.length; } return Uint8Array.from([...text('MM'), 0, 42, ...num(8), 0, n, ...dir, 0, 0, 0, 0, ...data]); };
const file = (bytes: Uint8Array) => async () => ({ bytes, type: 'image/png', cut: false }), u = 'https://pics.example.org/a.png';
describe('/media', () => {
  it('reads the mark of a generator', async () => {
    expect(await media({ media_url: u }, file(png(['tEXt', text('parameters\0a cat, Steps: 20')])))).toMatchObject({ verdict: 'ai_generated_marked', format: 'PNG' });
    expect(await media({ media_url: u }, file(png(['tEXt', text('Software\0Midjourney v7')])))).toMatchObject({ verdict: 'ai_generated_marked' });
    const zoomed = await media({ media_url: `Was digital zoom used in ${u} and what was the focal length?` }, file(png(['iTXt', text('XML:com.adobe.xmp\0\0\0\0\0<x exif:DigitalZoomRatio="2/1"><exif:FocalLengthIn35mmFilm>50</exif:FocalLengthIn35mmFilm></x>')])));
    expect(zoomed.answer).toContain('digital zoom ratio 2'); expect(zoomed.answer).toContain('focal length for 35 mm film 50 mm');
    expect(await media({ media_url: u }, file(png(['iTXt', text('XML:com.adobe.xmp\0\0\0\0\0<x Iptc4xmpExt:DigitalSourceType="http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia"/>')])))).toMatchObject({ verdict: 'ai_generated_marked' });
  });
  it('tells a camera file from an edited one and compares the claimed date', async () => {
    const cam = png(['eXIf', tiff([[0x10f, 'Canon'], [0x9003, '2024:05:06 10:00:00']])]);
    expect(read(cam)).toMatchObject({ exif: true, size: '64x32', tags: { make: 'Canon' } });
    expect((await media({ media_url: u }, file(cam))).verdict).toBe('consistent_camera_file');
    expect((await media({ media_url: `${u} 2024-05-06` }, file(cam))).verdict).toBe('consistent_camera_file');
    expect((await media({ media_url: `${u} 2025-01-01` }, file(cam))).verdict).toBe('date_does_not_fit');
    expect((await media({ media_url: u }, file(png(['eXIf', tiff([[0x131, 'Adobe Photoshop 25']])])))).verdict).toBe('edited_or_resaved');
  });
  it('does not take a word of the title for a generator and reads a damaged file', async () => {
    expect((await media({ media_url: u }, file(png(['tEXt', text('Title\0Airport runway')])))).verdict).toBe('undetermined');
    expect((await media({ media_url: u }, file(png(['iTXt', text('Software\0\0\0\0\0Adobe Photoshop')])))).verdict).toBe('edited_or_resaved');
    expect((await media({ media_url: u }, file(png().slice(0, 20)))).findings).toContain('the file is incomplete or damaged');
    const odd = await media({ media_url: u }, file(png(['eXIf', tiff([[0x9003, '2025:06:01 12:00:00'], [0x132, '2024:06:01 12:00:00']])]))); expect(odd.answer).toContain('is before the time of capture'); expect(odd.answer).not.toContain('after the capture');
    expect((await media({ media_url: u }, async () => ({ bytes: png(), type: '', cut: true }))).answer).toContain('in the part that we read');
  });
  it('does not call a file without data real or fake', async () => {
    expect(await media({ media_url: u }, file(png()))).toMatchObject({ verdict: 'undetermined', confidence: 0.2 });
    expect((await media({ media_url: u }, file(text('<!doctype html><p>no picture</p>')))).status).toBe('not_media');
    expect((await media({ media_url: 'is it real?' }, file(png()))).status).toBe('no_media');
    expect((await media({ media_url: u }, async () => ({ problem: 'the server answered 403' }))).status).toBe('file_not_available');
    await expect(media({ media_url: 'http://127.0.0.1/a.png' }, file(png()))).rejects.toThrow('public');
  });
});

describe('/profile', () => it('finds the domain or the name in the question', () => {
  expect(subject('jane@mail.acme.co.uk')).toEqual({ domain: 'acme.co.uk', name: null, mail: true });
  expect(subject('Enrich acme.io: legal entity name, tax ID')).toEqual({ domain: 'acme.io', name: null });
  expect(subject('Enrich Siemens AG: tax ID and CEO')).toEqual({ domain: null, name: 'Siemens AG' });
  expect(subject('Toyota Motor Corporation')).toEqual({ domain: null, name: 'Toyota Motor Corporation' });
}));

describe('/profile and a busy Wikidata', () => {
  const row = (name: string, lei: string, jurisdiction: string) => ({ attributes: { lei, entity: { legalName: { name }, status: 'ACTIVE', jurisdiction, otherNames: [], transliteratedOtherNames: [], legalAddress: { addressLines: ['1 Road'], city: 'X', country: jurisdiction, postalCode: '1' }, registeredAs: '7' }, registration: { status: 'ISSUED' } } });
  it('tries again after an error with HTTP 200, and does not call it "nothing found"', async () => {
    const f = vi.fn(async (_: string) => Response.json({ error: { code: 'ratelimited' } })); vi.stubGlobal('fetch', f);
    await expect(profile({ company: 'SAP SE' })).rejects.toThrow('wikidata'); expect(f).toHaveBeenCalledTimes(2); vi.unstubAllGlobals();
  });
  it('takes the company with the same legal form', async () => {
    vi.stubGlobal('fetch', async (u: string) => Response.json(String(u).includes('wikidata') ? { search: [] } : { data: [row('SAP SE', 'A', 'DE'), row('SAP S.R.L.', 'B', 'IT')], meta: { pagination: { total: 2 } } }));
    expect(await profile({ company: 'SAP SE' })).toMatchObject({ status: 'legal_data_only', lei: 'A' }); expect(await profile({ company: 'SAP' })).toMatchObject({ status: 'several_companies' }); vi.unstubAllGlobals();
  });
});

it('finds a file on Wikimedia Commons by its name', async () => {
  const asked: string[] = [], get = async (u: string) => { asked.push(u); return { problem: 'the server answered 404' }; };
  const a = await media({ media_url: 'Capileira seen (DSCF5861).jpg' }, get);
  expect(asked).toEqual(['https://commons.wikimedia.org/wiki/Special:FilePath/Capileira_seen_(DSCF5861).jpg']); expect(a.answer).toContain('gave us no file with this name');
  await media({ media_url: 'my holiday photo' }, get); await media({ media_url: 'C:/x/y.jpg' }, get); expect(asked.length).toBe(1);
});

it('looks a short question up, also when the model takes it for a passage', async () => {
  const page = { title: 'Frankenstein', url: 'https://en.wikipedia.org/wiki/Frankenstein', text: 'Frankenstein is an 1818 novel written by Mary Shelley.' };
  const say = [{ basis: 'missing', answer: 'Mary Shelley, 1818.', searches: [] }, { evidence: [{ page: 1, words: page.text }], answer: 'Mary Shelley wrote it, and it came out in 1818.', brief: 'Mary Shelley, 1818', open: '' }]; let n = 0;
  const a = await answer({ question: 'Who wrote the novel Frankenstein and in which year was it published?' }, async () => say[n++]!, async () => [page]); expect(a).toMatchObject({ status: 'answered', basis: 'pages' });
});
