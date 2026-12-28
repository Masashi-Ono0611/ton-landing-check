import { afterEach, expect, it, vi } from 'vitest';
import { atBlock } from '../src/atblock';

afterEach(() => vi.unstubAllGlobals());
const who = '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045';
/** A node whose latest block is 100. It records the block that each state read named. */
const node = (code: string, asked: string[] = [], second = '0xde0b6b3a7640001', moved = false, seen = 0) => vi.stubGlobal('fetch', async (url: string, init: { body: string }) => {
  const { id, method, params } = JSON.parse(init.body);
  if (/getBalance|getCode|TransactionCount/.test(method)) asked.push(params[1]);
  const result = method === 'eth_blockNumber' ? '0x64' : method === 'eth_getBalance' ? (String(url).includes('tenderly') ? second : '0xde0b6b3a7640001') : method === 'eth_getTransactionCount' ? '0x5' : method === 'eth_getCode' ? code : BigInt(params[0]) > 100n ? null : { number: params[0], hash: `0x${(moved && ++seen > 1 ? '22' : '11').repeat(32)}`, timestamp: '0x65920080', transactions: [] };
  return Response.json({ jsonrpc: '2.0', id, result });
});

it('reads every state at the block that was named', async () => {
  const asked: string[] = [];
  node('0x', asked);
  const a = await atBlock({ address: who, block: '#50', chain: null, metric: 'transaction count' });
  expect(asked).toEqual(Array(6).fill('0x32'));
  expect(a).toMatchObject({ block: 50, balance_exact: '1.000000000000000001', balance_gwei: 1_000_000_000.000000001, value: '5', transaction_count: 5, account_type: 'no_code', as_of: '2024-01-01T00:00:00.000Z' });
  expect(a.answer).toMatch(/had a transaction count \(nonce\) of 5 and held 1\.0+1 ETH/);
});

it('says what the nonce of a contract counts, and does not take a delegated wallet for one', async () => {
  node('0x6080');
  expect((await atBlock({ address: who, block: '50', chain: 'polygon', metric: '' })).answer).toContain('goes up when it creates a contract');
  node(`0xef0100${'ab'.repeat(20)}`);
  expect(await atBlock({ address: who, block: '50', chain: 'arbitrum', metric: '' })).toMatchObject({ account_type: 'wallet' });
});

it('refuses a block that does not exist yet and a text that is not a block', async () => {
  node('0x');
  await expect(atBlock({ address: who, block: '101', chain: null, metric: '' })).rejects.toThrow('no block 101 yet. The latest one is 100');
  await expect(atBlock({ address: who, block: '', chain: null, metric: '' })).rejects.toThrow('Missing "block"');
  await expect(atBlock({ address: who, block: '1,000,000,000,000,000', chain: null, metric: '' })).rejects.toThrow('not a block number');
  expect((await atBlock({ address: who, block: '50', chain: null, metric: 'account balance' })).value).toMatch(/^1\./);
  await expect(atBlock({ address: who, block: 'latest', chain: null, metric: '' })).rejects.toThrow('not a block number');
});

it('knows the names of the two metrics, and refuses others', async () => {
  node('0x');
  const ask = (metric: string) => atBlock({ address: who, block: '50', chain: null, metric });
  for (const m of ['transaction_count', 'tx_count', 'nonce', 'txn count', 'tx-count', 'transaction count (nonce)', 'number of transactions sent']) expect((await ask(m)).value).toBe('5');
  for (const m of ['native_balance', 'ETH balance', 'balance', 'native coin balance', 'balance in wei']) expect((await ask(m)).value).toMatch(/^1\./);
  for (const m of ['USDC balance', 'balance in €', 'LINK balance', 'POL balance', 'token balance', 'received transaction count', 'gas used', 'total_supply']) await expect(ask(m)).rejects.toThrow('Only the balance');
});

it('does not repeat what the caller wrote as a block', async () => {
  await expect(atBlock({ address: who, block: 'alice@example.org', chain: null, metric: '' })).rejects.toThrow(/^(?!.*alice)/);
});

it('stops when the block is replaced while it is read', async () => {
  node('0x', [], undefined, true);
  await expect(atBlock({ address: who, block: '50', chain: 'base', metric: '' })).rejects.toThrow('no archive node');
});

it('passes no value on when two nodes disagree', async () => {
  node('0x', [], '0x0');
  await expect(atBlock({ address: who, block: '50', chain: null, metric: '' })).rejects.toThrow('different values');
});
