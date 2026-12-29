import { tokenByName } from '../src/tokens';
import { beginCell } from '@ton/core';
import { conflicts, describesTx, succeeded } from '../src/verify';
import { describe, expect, it, vi } from 'vitest';
import { findChain, findTonAddress, resolveChain } from '../src/chains';
import { units } from '../src/num';
import { blockIn, rangeIn, gas, gasUnits, nextBaseFee, readGasPrice, sqrtToPrice, valueMany, valuePool } from '../src/services';
import { isStable, tokenBySymbol } from '../src/tokens';

const TON = 'EQCxE6mUtQJKFnGfaROTKOt1lZbDiiX1kCixRv7Nw2Id_sDs';
const EVM = '0xdAC17F958D2ee523a2206206994597C13D831ec7';

describe('resolveChain', () => {
  it('uses the address format when no chain is named', () => {
    expect(resolveChain(null, TON)).toBe('ton');
    expect(resolveChain('', EVM)).toBe('ethereum');
  });
  it('accepts the old and new names of TON', () => {
    for (const n of ['TON', 'Toncoin', 'GRAM', 'The Open Network']) expect(resolveChain(n, TON)).toBe('ton');
  });
  it('refuses a name that contradicts the address', () => {
    expect(() => resolveChain('ethereum', TON)).toThrow(/TON address/);
    expect(() => resolveChain('ton', EVM)).toThrow(/EVM address/);
  });
  it('refuses an unknown chain instead of guessing', () => {
    expect(() => resolveChain('solana', 'x')).toThrow(/Unsupported chain/);
  });
  it('does not find a chain inside another word', () => {
    expect(findChain('Washington')).toBeNull();
    expect(findChain('database')).toBeNull();
  });
});

it('finds TON addresses in text, and not in longer strings', () => {
  expect(findTonAddress(`supply of ${TON} on TON`)).toBe(TON);
  expect(findTonAddress(`${TON}abc`)).toBeNull();
});

it('converts units exactly', () => {
  expect(units(1429976002510000n, 6)).toBe('1429976002.51');
  expect(units(1n, 18)).toBe('0.000000000000000001');
  expect(units(0n, 9)).toBe('0');
  expect(units(5n, 0)).toBe('5');
  expect(units(-15n, 1)).toBe('-1.5');
});

it('reads the gas price with and without the flat prefix', () => {
  const price = 4369067n; // 66.67 * 65536
  const plain = beginCell().storeUint(0xde, 8).storeUint(price, 64).endCell();
  const flat = beginCell().storeUint(0xd1, 8).storeUint(100, 64).storeUint(1, 64).storeUint(0xde, 8).storeUint(price, 64).endCell();
  expect(readGasPrice(plain)).toBe(price);
  expect(readGasPrice(flat)).toBe(price);
  expect(() => readGasPrice(beginCell().storeUint(1, 8).endCell())).toThrow();
});

it('turns sqrtPriceX96 into a whole-token price', () => {
  expect(sqrtToPrice(2n ** 96n, 6, 6)).toBe(1);
  expect(sqrtToPrice(2n * 2n ** 96n, 18, 18)).toBe(4);
  expect(sqrtToPrice(2n ** 96n, 18, 6)).toBe(1e12);
});

describe('a whole question in one field', () => {
  it('reads the block number, asks for now, or refuses another time', () => {
    expect(blockIn('What does gas cost on this network at the moment?')).toBe('');
    expect(blockIn('Base fee in block 19,000,000 on Ethereum')).toBe('19,000,000');
    expect(blockIn('19000000')).toBe('19000000');
    expect(blockIn('latest')).toBe('');
    expect(blockIn('block 19000000')).toBe('19000000');
    expect(() => blockIn('What was the average from block 19,000,000 to block 19,000,100?')).toThrow(/one range|last number/);
    expect(() => blockIn('What was gas last Friday?')).toThrow(/another time/);
    for (const t of ['What was the gas price two days ago?', 'gas price on 2024-03-01 please', 'the average gas price this year']) expect(() => blockIn(t)).toThrow(/another time/);
  });
  it('reads a range of blocks', () => {
    for (const t of ['What was the average from block 19,000,000 to block 19,000,100?', '19000000-19000100', 'blocks 19000000 to 19000100', 'average base fee between blocks 19000100 and 19000000', 'between block 19000000 and block 19000100', 'blocks 19000000..19000100', 'L2 gas for blocks 19000000 to 19000100 (EIP-1559)']) expect(rangeIn(t)).toEqual([19_000_000n, 19_000_100n]);
    for (const t of ['19000000', '19,000,000', 'block 19000000', 'latest', '', '2024-03-01', 'the gas price from 5 to 6 pm', 'Compare blocks 19,000,000 and 19,000,100', '5-6 gwei at block 19,000,000?', 'between 5 and 6 gwei per block', 'Compare block 19000000 to block 19000500']) expect(rangeIn(t)).toBeNull();
    expect(rangeIn('100-100')).toEqual([100n, 100n]);
    for (const t of ['Blocks 19,000,000 to 19,000,010 and block 500', 'block 19000000 to 19000100 at 5 gwei']) expect(() => rangeIn(t)).toThrow(/one range|last number/);
    for (const t of ['Compare blocks 19,000,000 and 19,000,100', 'blocks 1, 2', 'Compare block 19000000 to block 19000500']) expect(() => blockIn(t)).toThrow(/at a time|last number/);
    expect(blockIn('5-6 gwei at block 19,000,000?')).toBe('19,000,000');
  });
  it('finds a token by its full name', () => {
    expect(tokenByName('ethereum', 'Tether Gold')).toBe('XAUT');
    expect(tokenByName('ethereum', 'Tether')).toBe('USDT');
    expect(tokenByName('ethereum', 'Coinbase Wrapped Staked ETH')).toBe('CBETH');
    expect(tokenByName('arbitrum', 'the supply of UnlistedCoin')).toBe(null);
    expect(tokenByName('ethereum', 'Pancakeswap')).toBe(null);
  });
  it('values a pool of many tokens only when it can', () => {
    const side = (usd: number | null) => ({ symbol: 'X', address: '0x', amount: 1, usd });
    expect(valueMany([side(null), side(20)], [0.8, 0.2]).usd).toBeCloseTo(100);
    expect(valueMany([side(1), side(2), side(3)], null).usd).toBe(6);
    expect(() => valueMany([side(null), side(2)], null)).toThrow(/priced/);
  });
});

describe('valuePool', () => {
  const side = (usd: number | null) => ({ symbol: 'X', address: 'x', amount: 1, usd });
  it('adds, doubles, or refuses', () => {
    expect(valuePool([side(10), side(20)]).usd).toBe(30);
    expect(valuePool([side(null), side(20)]).usd).toBe(40);
    expect(() => valuePool([side(null), side(null)])).toThrow(/priced/);
  });
});

it('prices stablecoins by address, not by symbol', () => {
  expect(isStable('ethereum', EVM.toLowerCase())).toBe(true);
  expect(isStable('ethereum', '0x0000000000000000000000000000000000000001')).toBe(false);
  expect(tokenBySymbol('ton', 'USD₮')).toBe(TON);
});

describe('receipts without a status', () => {
  it('reads success from the gas, and does not guess when all gas was used', () => {
    expect(succeeded({ status: 'reverted', gasUsed: 1n }, { gas: 2n }, true)).toBe(false);
    expect(succeeded({ status: 'success', gasUsed: 2n }, { gas: 2n }, false)).toBe(true);
    expect(succeeded({ status: null, gasUsed: 21000n }, { gas: 21000n }, true)).toBe(true);
    expect(succeeded({ status: null, gasUsed: 50000n }, { gas: 90000n }, false)).toBe(true);
    // A contract called with exactly 21000 gas has none left to run with, so this can be a failure.
    expect(succeeded({ status: null, gasUsed: 21000n }, { gas: 21000n }, false)).toBe(null);
  });
});

it('refuses networks that only sound like a supported one', () => {
  expect(() => resolveChain('Base Sepolia', '')).toThrow(/not supported/);
  expect(() => resolveChain(null, 'USDC on Arbitrum Nova')).toThrow(/not supported/);
  expect(resolveChain('Base', '')).toBe('base');
  for (const q of ['USDC on Tron', 'USDT TRC-20', 'WETH on zkSync', 'USDC on the Sui network', 'usdc solana']) expect(() => resolveChain(null, q), q).toThrow(/not a chain that we read/);
  for (const q of ['Mantle', 'What is the supply of NEAR?', 'BLAST token']) expect(resolveChain(null, q), q).toBe('ethereum');
});

it('accepts a claim about the transaction itself, but not a wrong payment claim', () => {
  const tx = { from: '0xa', to: '0xtoken', value: '0', symbol: 'ETH', ok: true };
  const same = (a: string, b: string) => a === b;
  expect(describesTx({}, tx, same)).toBe(true);
  expect(describesTx({ from: '0xa', to: '0xtoken', amount: '0.0', token: 'eth' }, tx, same)).toBe(true);
  expect(describesTx({ to: '0xb' }, tx, same)).toBe(false);
  expect(describesTx({ from: '0xc' }, tx, same)).toBe(false);
  expect(describesTx({ to: '0xtoken', amount: '10', token: 'USDT' }, tx, same)).toBe(false);
  expect(describesTx({ amount: '10' }, tx, same)).toBe(false);
});

it('works out the next base fee as EIP-1559 does', () => {
  expect(nextBaseFee(1000n, 15n, 30n)).toBe(1000n);
  expect(nextBaseFee(1000n, 30n, 30n)).toBe(1125n);
  expect(nextBaseFee(1000n, 0n, 30n)).toBe(875n);
});

it('refuses an amount whose unit names another token', () => {
  expect(conflicts('ethereum', 'USDT', 'USDC')).toBe(true);
  expect(conflicts('ethereum', 'USDT', EVM)).toBe(false);
  expect(conflicts('ethereum', 'USDC', EVM)).toBe(true);
  expect(conflicts('ton', 'TON', 'GRAM')).toBe(false);
  expect(conflicts('ton', 'USDT', TON)).toBe(false);
  expect(conflicts('ethereum', 'USDC', '')).toBe(false);
});

it('reads the amount of gas in a question', async () => {
  for (const [t, n] of [['cost for an Aave v3 supply transaction (190,000 gas)?', 190000n], ['gas limit 250000', 250000n], ['a 150k gas swap', 150000n], ['gas price now', null], ['block 20000000', null], ['gas price of block 20000000', null], ['5000 gas', null], ['gas: 21000 gwei', null], ['gas is 25000 wei', null], ['-21000 gas', null], ['gas limit 190k', 190000n], ['190,000 gas', 190000n]] as const) expect(gasUnits(t), t).toBe(n);
  await expect(gas({ chain: 'ethereum', block: 'What did 190000 gas cost yesterday?' })).rejects.toThrow();
});
it('refuses a malformed block instead of using the latest one', async () => {
  for (const block of ['#', '20#23', '1,2', 'abc']) await expect(gas({ chain: 'ethereum', block })).rejects.toThrow(/not a block number/);
});

it('never answers for a chain that it does not read with the number of Ethereum', async () => {
  const { supply } = await import('../src/services'), asked: string[] = [];
  vi.stubGlobal('fetch', async (u: string) => { asked.push(String(u)); return new Response('', { status: 500 }); });
  for (const [token, chain] of [['USDC on Solana', null], ['USDT', 'Solana'], ['USDT on Tron', null], ['EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', null]] as const) await expect(supply({ token, chain }), token).rejects.toThrow(/not a chain|Unsupported chain|Unknown token/);
  expect(asked).toHaveLength(0);
  vi.unstubAllGlobals();
});
