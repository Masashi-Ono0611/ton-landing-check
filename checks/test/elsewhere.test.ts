import { describe, expect, it } from 'vitest';
import { down, views } from '../src/down.ts';
import { elsewhere, frontDoor, placesOf, type Place } from '../src/elsewhere.ts';

const mute = async () => ({ status: 'unhealthy', reachable: false, http_status: null, answer: 'x.org/ is not healthy: no answer within 12 seconds.' }), never = () => new Promise<never>(() => {});
const P = (country: string, code: number | null): Place => ({ country, code, ms: code ? 200 : null }), ask = (question: string, places: Place[]) => down({ question }, new Map(), Date.now(), never as never, mute as never, async () => places);
describe('a second view from other places', () => {
  it('gives away only the front door of a public site', () => {
    expect(frontDoor('https://www.fsf.org/about/?token=1')).toEqual({ host: 'www.fsf.org', http: false }); expect(frontDoor('example.co.uk')).toEqual({ host: 'example.co.uk', http: false });
    for (const x of ['secret-preview.example.com', 'https://user:pw@fsf.org', 'https://fsf.org:8443', '10.0.0.1', 'localhost', 'https://payroll.lan', 'router.home', 'https://[::1]/']) expect(frontDoor(x), x).toBeNull();
  });
  it('leaves out a place whose own network failed', () => expect(placesOf([{ probe: { country: 'FI' }, result: { status: 'finished', statusCode: 200, timings: { total: 595 } } }, { probe: { country: 'US' }, result: { status: 'failed', failureSource: 'internal' } }, { probe: { country: 'JP' }, result: { status: 'failed', failureSource: 'target' } }])).toEqual([{ country: 'FI', code: 200, ms: 595 }, { country: 'JP', code: null, ms: null }]));
  it('sends the host and nothing else', async () => {
    const sent: string[] = [], get = (async (u: string, i?: RequestInit) => { sent.push(`${u} ${String(i?.body ?? '')}`); return Response.json(i?.method === 'POST' ? { id: '2Ba42HD0Jm25Ilvs' } : { status: 'finished', results: [{ probe: { country: 'FI' }, result: { status: 'finished', statusCode: 200 } }] }); }) as typeof fetch;
    expect(await elsewhere('https://www.fsf.org/about?key=abc', Date.now() + 5000, get)).toEqual([{ country: 'FI', code: 200, ms: null }]); expect(sent.join()).not.toMatch(/about|abc/);
  });
  it('uses what has come in when one place is slow', async () => {
    const get = (async (_: string, i?: RequestInit) => Response.json(i?.method === 'POST' ? { id: '2Ba42HD0Jm25Ilvs' } : { status: 'in-progress', results: [{ probe: { country: 'FI' }, result: { status: 'finished', statusCode: 200 } }, { probe: { country: 'US' }, result: { status: 'in-progress' } }] })) as typeof fetch;
    expect(await elsewhere('fsf.org', Date.now() + 1500, get)).toEqual([{ country: 'FI', code: 200, ms: null }]);
  });
  it('sends a key only when there is one', async () => {
    const seen: (string | null)[] = [], get = (async (_u: string, i: RequestInit) => { seen.push(new Headers(i.headers).get('authorization')); return new Response('', { status: 429 }); }) as unknown as typeof fetch;
    await elsewhere('fsf.org', Date.now() + 2000, get); await elsewhere('fsf.org', Date.now() + 2000, get, 'test'); expect(seen).toEqual([null, 'Bearer test']);
  });
  it('gives nothing when the service is over its limit', async () => expect(await elsewhere('fsf.org', Date.now() + 2000, (async () => new Response('', { status: 429 })) as typeof fetch)).toEqual([]));
  it('says "up" when all others get in, "down" when nobody does, and neither when they differ', async () => {
    const a = await ask('Monitor www.fsf.org', [P('FI', 200), P('US', 200), P('JP', 200)]); expect(a).toMatchObject({ status: 'up', up: true }); expect(a.answer).toMatch(/^www\.fsf\.org is up: it answers in Finland \(HTTP 200, 200 ms\)/);
    expect(await ask('Monitor www.fsf.org', [P('FI', null), P('US', null)])).toMatchObject({ status: 'down', up: false }); expect(await ask('Monitor www.fsf.org', [P('FI', 200), P('US', null)])).toMatchObject({ status: 'partly_down', up: null });
    expect(await ask('Monitor www.fsf.org', [])).toMatchObject({ status: 'no_answer_to_us', up: null }); const d = await ask('Check https://www.fsf.org/about', [P('FI', 200), P('US', 200)]); expect(d).toMatchObject({ status: 'not_known', up: null }); expect(d.answer).toContain('front page only');
    expect(await ask('Is https://www.fsf.org up right now?', [P('FI', 200), P('US', 200)])).toMatchObject({ status: 'up', up: true });
    const page = async () => ({ status: { indicator: 'none' }, components: [{ id: 'a', name: 'Actions', status: 'operational' }] }); expect(await down({ question: 'Is https://github.com up?' }, new Map(), Date.now(), page as never, mute as never, async () => [P('FI', 503), P('US', null)])).toMatchObject({ status: 'they_disagree', up: null });
  });
  it('does not wait for our own request when the others have answered', async () => expect(await views('fsf.org', never as never, async () => [P('FI', 200), P('US', 200)], 5)).toMatchObject({ places: [{ country: 'FI' }, { country: 'US' }], seen: { reachable: false } }));
  it('keeps our own silence when the others give nothing', async () => expect((await views('fsf.org', (() => new Promise((r) => setTimeout(() => void mute().then(r), 15))) as never, () => new Promise((r) => setTimeout(() => r([]), 30)), 5)).seen?.answer).toContain('no answer within'));
  it('puts the asked address before trouble in other parts of the company', async () => {
    const page = async () => ({ status: { indicator: 'minor', description: 'Partially Degraded Service' }, components: [{ id: 'a', name: 'Albuquerque', status: 'partial_outage' }, { id: 'b', name: 'CDN', status: 'operational' }], incidents: [] });
    const r = await down({ question: 'probe https://www.cloudflare.com once' }, new Map(), Date.now(), page as never, (async () => ({ status: 'healthy', reachable: true, http_status: 200, answer: 'www.cloudflare.com/ looks healthy.' })) as never); expect(r).toMatchObject({ status: 'up', up: true }); expect(r.answer).toContain('1 of 2 parts'); expect(r.answer).not.toContain('Albuquerque');
  });
  it('asks nobody else when we get an answer', async () => { let n = 0; await views('fsf.org', (async () => ({ status: 'healthy', reachable: true, answer: 'ok' })) as never, async () => { n++; return []; }, 5); expect(n).toBe(0); });
});
