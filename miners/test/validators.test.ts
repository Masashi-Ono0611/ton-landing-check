import { afterEach, expect, it, vi } from 'vitest';
import { validator } from '../src/validator';

afterEach(() => vi.unstubAllGlobals());
it('takes up to three validators in one question, and a number with commas as one', async () => {
  const asked: string[] = [];
  vi.stubGlobal('fetch', async (url: string) => { asked.push(String(url)); return new Response('{}', { status: 404 }); });
  await validator({ validator: '11700573,13108204', chain: 'ethereum' }).catch(() => null);
  expect(asked.some((u) => u.includes('11700573')) && asked.some((u) => u.includes('13108204'))).toBe(true);
  asked.length = 0;
  await validator({ validator: '1,234,567', chain: 'ethereum' }).catch(() => null);
  expect(asked.some((u) => u.includes('1234567'))).toBe(true);
  asked.length = 0;
  await validator({ validator: '1,234 and 56', chain: 'ethereum' }).catch(() => null);
  expect(asked.filter((u) => /validators\/(1234|56)$/.test(u))).toHaveLength(2);
  expect(asked.some((u) => /validators\/(1|234)$/.test(u))).toBe(false);
  asked.length = 0;
  const key = `0x${'ab'.repeat(48)}`;
  await validator({ validator: `1,234, ${key}`, chain: 'ethereum' }).catch(() => null);
  expect(asked.filter((u) => u.endsWith('validators/1234') || u.endsWith(`validators/${key}`))).toHaveLength(2);
  expect(asked.some((u) => /validators\/(1|234)$/.test(u))).toBe(false);
  await expect(validator({ validator: `1,234,${key}`, chain: 'ethereum' })).rejects.toThrow('comma and a space');
  await expect(validator({ validator: '1000001, 1000002, 1000003 and 1000004', chain: 'ethereum' })).rejects.toThrow('three');
  await expect(validator({ validator: '1000001, abc', chain: 'ethereum' })).rejects.toThrow('index');
  asked.length = 0;
  await validator({ validator: 'Ethereum validator index 12345 performance', chain: null }).catch(() => null);
  await validator({ validator: key.slice(2), chain: null }).catch(() => null);
  expect(asked.map((u) => u.split('/').at(-1))).toEqual(['12345', key]);
});
