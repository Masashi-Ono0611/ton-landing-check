import { afterEach, expect, it, vi } from 'vitest';
import { ABI, evm } from '../src/evm';
import { EVM } from '../src/chains';

afterEach(() => vi.unstubAllGlobals());

it('stops asking a busy node, so that a question stays inside its request limit', async () => {
  const asked = { main: 0, second: 0 };
  vi.stubGlobal('fetch', async (url: string) => {
    if (String(url).startsWith(EVM.ethereum.rpc)) { asked.main++; return new Response('busy', { status: 429 }); }
    asked.second++;
    return new Response('{}', { status: 500 });
  });
  const token = '0xdAC17F958D2ee523a2206206994597C13D831ec7';
  for (let i = 0; i < 4; i++) await evm('ethereum', undefined, 'busy-test', 1000).readContract({ address: token, abi: ABI, functionName: 'decimals' }).catch(() => null);
  expect(asked.main).toBe(1);
  await evm('ethereum', undefined, 'another-question', 1000).readContract({ address: token, abi: ABI, functionName: 'decimals' }).catch(() => null);
  expect(asked.main).toBe(2);
  expect(asked.second).toBeGreaterThanOrEqual(4);
});
