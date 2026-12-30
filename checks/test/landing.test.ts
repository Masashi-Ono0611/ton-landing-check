import { afterEach, describe, expect, it, vi } from 'vitest';
import { asks, landing } from '../src/landing.ts';

afterEach(() => { vi.unstubAllGlobals(); });
const at = (html: string, url = 'https://news.example.org/a', file: string | null = null, type = 'text/html') => asks(html, new URL(url), file, type).trap;
const LOGIN = '<form action="/go"><input name=p type="password"></form>';

describe('/landing', () => {
  it('sees what a page asks for', () => {
    expect(at(`<title>PayPal: Log in to your account</title>${LOGIN}`)[0]).toContain('does not belong to paypal'); expect(at(`<title>PayPal: Log in</title>${LOGIN}`, 'https://www.paypal.com/signin')).toEqual([]); expect(at(`<title>My shop: log in with PayPal</title>${LOGIN}`)).toEqual([]); expect(at('<title>PayPal shares fall, says our account</title>')).toEqual([]);
    expect(at(LOGIN, 'http://news.example.org/a')[0]).toContain('without encryption'); expect(at('<p>Enter your 12-word recovery phrase</p><textarea></textarea>')[0]).toContain('secret words'); expect(at('<p>We will never ask for your recovery phrase. Enter your recovery phrase only in the app.</p><textarea></textarea>')).toEqual([]);
    expect(at('<p>Verify you are human: press Win + R, then Ctrl + V</p><script>navigator.clipboard.writeText("x")</script>')[0]).toContain('ClickFix'); expect(at(`<script>const a='<input type="password">'</script>`, 'http://news.example.org/a')).toEqual([]); expect(at('Enter a poem of 12 words<textarea></textarea>')).toEqual([]); expect(at('', undefined, 'setup.exe', 'application/octet-stream')[0]).toContain('program'); expect(at('', undefined, 'report.pdf', 'application/pdf')).toEqual([]);
  });
  const net = (pages: Record<string, () => Response>, blocked = false) => { const seen: string[] = []; vi.stubGlobal('fetch', async (u: string | URL) => { const s = String(u); seen.push(s); if (/security\.cloudflare-dns/.test(s)) return Response.json({ Status: 0, Answer: [{ type: 1, data: blocked ? '0.0.0.0' : '93.184.1.1' }] }); if (/cloudflare-dns/.test(s)) return Response.json({ Status: 0, Answer: [{ type: 1, data: '93.184.1.1' }] }); if (/cert\.pl/.test(s)) return new Response('x.example\n'.repeat(2000)); if (/rdap/.test(s)) return Response.json({ events: [{ eventAction: 'registration', eventDate: '2001-01-01' }] }); return (pages[s] ?? (() => new Response('', { status: 404 })))(); }); return seen; };
  const html = (t: string) => () => new Response(t, { headers: { 'content-type': 'text/html' } }), go = (to: string) => () => new Response('', { status: 302, headers: { location: to } });
  it('follows the link to its end, also through a page that sends the visitor on', async () => {
    net({ 'https://a-shop.com/': go('https://b-shop.com/x'), 'https://b-shop.com/x': html('<meta http-equiv="refresh" content="0; url=https://c-shop.com/y">'), 'https://c-shop.com/y': html(`<title>Netflix sign in</title>${LOGIN}`) });
    expect(await landing({ url: 'Is https://a-shop.com/ safe?' })).toMatchObject({ verdict: 'Suspicious', safe: false, detections: 1, steps: 2, final_url: 'https://c-shop.com/y' });
  });
  it('does not open a listed page or a private address, and does not call an unread page safe', async () => {
    const seen = net({ 'https://a-shop.com/': html('ok') }, true); expect(await landing({ url: 'https://a-shop.com/' })).toMatchObject({ verdict: 'Malicious', detections: 1, page_status: null }); expect(seen).not.toContain('https://a-shop.com/');
    const two = net({ 'https://a-shop.com/': go('http://10.0.0.1/admin') }); expect(await landing({ url: 'https://a-shop.com/' })).toMatchObject({ verdict: 'Unknown', safe: null, detections: 0 }); expect(two.some((x) => x.includes('10.0.0.1'))).toBe(false);
    net({ 'https://a-shop.com/': go('https://a-shop.com/') }); expect(await landing({ url: 'https://a-shop.com/' })).toMatchObject({ verdict: 'Unknown' }); net({ 'https://a-shop.com/': () => new Response('', { status: 503 }) }); expect(await landing({ url: 'https://a-shop.com/' })).toMatchObject({ verdict: 'Unknown' });
    net({ 'https://a-shop.com/': html('<p>hello</p>') }); expect(await landing({ url: 'https://a-shop.com/' })).toMatchObject({ verdict: 'Safe', safe: true, detections: 0 });
  });
});
