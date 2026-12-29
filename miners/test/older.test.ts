import { afterEach, expect, it, vi } from 'vitest';
import { older } from '../src/verify';

afterEach(() => { vi.unstubAllGlobals(); });
const hash = `0x${'5'.repeat(64)}` as const;
const who = `0x${'1'.repeat(40)}`;

it.each([false, true])('asks a second node for an old transaction when the first is busy or has only a half (%s)', async (half) => {
  const asked: string[] = [];
  vi.stubGlobal('fetch', async (input: string | Request, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' ? input : input.url).host;
    asked.push(url);
    if (url === 'bsc.drpc.org' && !half) return new Response('busy', { status: 500 });
    const calls = JSON.parse(String(init?.body ?? await (input as Request).text()));
    const mine = (method: string) => !half || (url === 'bsc.drpc.org') === (method === 'eth_getTransactionByHash');
    const answer = (c: { id: number; method: string }) => ({ jsonrpc: '2.0', id: c.id, result: !mine(c.method) ? null : c.method === 'eth_getTransactionByHash'
      ? { hash, blockNumber: '0x5', blockHash: hash, transactionIndex: '0x0', from: who, to: who, value: '0x0', input: '0x', nonce: '0x1', gas: '0x1', gasPrice: '0x1', type: '0x0' }
      : { transactionHash: hash, blockNumber: '0x5', blockHash: hash, transactionIndex: '0x0', from: who, to: who, status: '0x1', logs: [], gasUsed: '0x1', cumulativeGasUsed: '0x1', effectiveGasPrice: '0x1', type: '0x0', contractAddress: null } });
    return Response.json(Array.isArray(calls) ? calls.map(answer) : answer(calls));
  });
  const found = await older('bsc', hash);
  expect(found?.receipt?.status).toBe('success');
  expect(found?.tx?.blockNumber).toBe(5n);
  expect(found?.via).toBe('bsc-dataseed.bnbchain.org');
  expect(asked[0]).toBe('bsc.drpc.org');
}, 15_000);
