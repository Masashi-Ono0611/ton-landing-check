import { expect, it, vi } from 'vitest';
import { orNext } from '../src/evm';

it('leaves a node that never answers, and does not ask it again for a minute', async () => {
  const asked: string[] = [];
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => { asked.push(String(url)); return String(url) === 'https://a.test' ? new Promise((_, no) => init!.signal!.addEventListener('abort', () => no(new DOMException('late', 'TimeoutError')))) : Promise.resolve(new Response('ok')); });
  const go = orNext('https://a.test', 'https://b.test', 30);
  expect(await (await go('https://a.test')).text()).toBe('ok');
  expect(await (await go('https://a.test')).text()).toBe('ok');
  expect(asked).toEqual(['https://a.test', 'https://b.test', 'https://b.test']);
  vi.unstubAllGlobals();
});
