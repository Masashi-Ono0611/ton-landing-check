import { parseAmount } from '../src/route';
import { compared } from '../src/index';
import { describe, expect, it } from 'vitest';
import { filled } from '../src/filled';
import { each } from '../src/index';
import { blocksIn, rangeIn, usualGas } from '../src/services';
import { normalHash, rounded } from '../src/verify';
import { pickGrowth } from '../src/yields';

const fill = (path: string, q: Record<string, string>) => Object.fromEntries(filled(path, new URLSearchParams(q)));

describe('several blocks in one question', () => {
  it('reads each block that is named', () => {
    expect(blocksIn('What was the base fee at block 25,000,000, and what was it at block 25000100?')).toEqual([25000000n, 25000100n]);
    expect(blocksIn('Compare blocks 100, 150 and 200')).toEqual([100n, 150n, 200n]);
  });
  it('leaves a range, an average and one block to the other readers', () => {
    for (const s of ['blocks 100 to 200', 'blocks 100-200', 'between block 100 and block 200', 'average over blocks 100 and 200', 'block 99,150,083: what was it?', 'gas now', 'block 20000000 with 21000 gas', 'blocks 20000000, 20000001 and 20000002-20000005']) expect(blocksIn(s)).toBeNull();
    expect(rangeIn('blocks 100 to 200')).toEqual([100n, 200n]);
  });
});

describe('the main value stands only in the question', () => {
  it('takes the block from the question when the chain came alone', () => {
    expect(fill('/gas', { chain: 'Polygon PoS', question: 'Polygon PoS, block 99,150,083: what was the base fee there?' }).block).toBe('99150083');
  });
  it('never replaces a value that the caller sent', () => {
    expect(fill('/gas', { chain: 'ethereum', block: '5', question: 'the base fee at block 9?' }).block).toBe('5');
    expect(fill('/gas', { chain: 'ethereum', question: 'the base fee on Polygon at block 9?' }).chain).toBe('ethereum');
    expect(fill('/verify', { tx_hash: 'x', question: `did 0x${'a'.repeat(64)} arrive?` }).tx_hash).toBe('x');
  });
});

it('knows the usual gas of a swap, and nothing for other words', () => {
  expect(usualGas('How expensive is a Uniswap swap now?')?.units).toBe(150_000n);
  for (const s of ['What is the gas price now?', 'a USDC transfer, excluding swaps', 'a three-hop swap across three pools']) expect(usualGas(s), s).toBeNull();
  expect(blocksIn('Compare the base fee at block 20000000 with 30 gwei')).toBeNull();
});

it('names call data that was sent as a hash', () => {
  const to = '1'.repeat(40);
  expect(() => normalHash(`0xa9059cbb${'0'.repeat(24)}${to}${'0'.repeat(63)}5`)).toThrow(new RegExp(`call data of an ERC-20 "transfer" of 5 base units to 0x${to}`));
  expect(() => normalHash(`0xa9059cbb${'f'.repeat(64)}${'0'.repeat(64)}`)).toThrow(/looks like a piece/);
  expect(() => normalHash('0xa9059cbb')).toThrow(/piece of call data/);
  expect(normalHash(`0x${'ab'.repeat(32)}`)).toBe('ab'.repeat(32));
});

it('sees a claim that is only the rounded amount', () => {
  expect(rounded('654.383', '654.38')).toBe(true); expect(rounded('654.387', '654.39')).toBe(true); expect(rounded('654.387', '654.38')).toBe(true);
  expect(rounded('654.383', '654.4')).toBe(true); expect(rounded('654.383', '655')).toBe(false); expect(rounded('0.004', '0')).toBe(false); expect(rounded('5', '5.0')).toBe(false); expect(rounded('1.99', '1')).toBe(false);
});
it('knows USDY as the token of Ondo', () => { expect(pickGrowth('Ondo', 'USDY')[0]?.symbol).toBe('USDY'); expect(pickGrowth('', 'USDC').some((g) => g.symbol === 'USDY')).toBe(false); });

describe('small units, sizes and two chains', () => {
  it('asks each chain that the question names', async () => {
    const seen: (string | null)[] = [], one = async (c: string | null) => { seen.push(c); return { gas_price_gwei: c === 'base' ? 0.01 : 0.02, answer: `On ${c}.` }; };
    const a = await each(new URLSearchParams({ question: 'What is the gas price on Arbitrum and Base right now in gwei?', chain: 'arbitrum' }), one, 'gas_price_gwei');
    expect(seen.sort()).toEqual(['arbitrum', 'base']); expect(a.answer).toMatch(/^Lowest on base/); expect(a.answer).toContain('On arbitrum.'); expect(a.gas_price_gwei).toBeUndefined();
    seen.length = 0; await each(new URLSearchParams({ question: 'Gas price on Ethereum only, not Base', chain: 'ethereum' }), one, 'gas_price_gwei'); expect(seen).toEqual(['ethereum']);
    seen.length = 0; await each(new URLSearchParams({ question: 'What is the base fee on Ethereum?', chain: 'ethereum' }), one, 'gas_price_gwei'); expect(seen).toEqual(['ethereum']);
    seen.length = 0; await each(new URLSearchParams({ question: 'Gas on Base, a layer 2 on Ethereum?', chain: 'base' }), one, 'gas_price_gwei'); expect(seen).toEqual(['base']);
  });
  it('keeps both blocks beside an amount of gas', () => { expect(blocksIn(filled('/gas', new URLSearchParams({ question: 'What did 21000 gas cost at block 20000000 and block 20000001 on Ethereum?' })).get('block') ?? '')?.length).toBe(2); });
  it('takes the size of a machine out of the question', () => { expect(filled('/hashprice', new URLSearchParams({ question: 'How much does 250 TH/s earn per day at 17.5 J/TH?' })).get('unit')).toBe('250 TH/s'); });
});
describe('the second probe', () => {
  it('reads an amount with a comma, and keeps thousands', () => { expect(parseAmount('1,5').size).toBe('1.5'); expect(parseAmount('0,125').size).toBe('0.125'); expect(parseAmount('1.234,50').size).toBe('1234.50'); expect(parseAmount('1,500').size).toBe('1500'); expect(parseAmount('250,000 USDC').size).toBe('250000'); });
  it('finds the parts of a sentence', () => {
    const f = (p: string, question: string) => filled(p, new URLSearchParams({ question }));
    expect(f('/dns', 'TXT record of _dmarc.github.com?').get('name')).toBe('_dmarc.github.com');
    expect(f('/crossing', `Does Ethereum block 15537393 have hash 0x${'a'.repeat(64)}?`).get('reference')).toContain('block 15537393'); expect(f('/crossing', `Did transaction 0x${'a'.repeat(64)} arrive on Base?`).get('reference')).toBe(`0x${'a'.repeat(64)}`);
    const r = f('/route', 'How much USDC do I get for 0.5 ETH on Ethereum?'); expect([r.get('from'), r.get('to'), r.get('amount')]).toEqual(['ETH', 'USDC', '0.5']);
  });
  it('ties each protocol to its own chain', () => { expect(compared('Compare the USDT supply rate on Aave V3 on Arbitrum and Compound V3 on Ethereum.', '')).toEqual([{ protocol: 'Aave V3', asset: 'USDT', chain: 'arbitrum' }, { protocol: 'Compound V3', asset: 'USDT', chain: 'ethereum' }]); expect(compared('Is Aave better than Compound for USDC?', '')).toBeNull(); expect(compared('Compare USDC on Aave V3 on Arbitrum and DAI on Compound V3 on Ethereum.', '')).toBeNull(); });
  it('names a chain that it does not read', async () => {
    const { farChain } = await import('../src/chains');
    for (const [q, c] of [['What is the total supply of USDT on Tron?', 'Tron'], ['SOL balance on Solana of X', 'Solana'], ['gas on the Aptos network', 'Aptos'], ['TRC20 USDT supply', 'Tron']] as const) expect(farChain(q), q).toBe(c);
    for (const q of ['What is the total supply of USDT?', 'near Ethereum block 5', 'balance of vitalik.eth on Base']) expect(farChain(q), q).toBeNull();
  });
  it('finds a pool by its pair, a past supply and a block that may be final', () => {
    const f = (p: string, question: string) => filled(p, new URLSearchParams({ question }));
    expect(f('/liquidity', 'Can I sell 500 ETH for USDC on Uniswap v3 without moving the price more than 1%?').get('pool')).toBe('ETH/USDC'); expect(f('/liquidity', 'How deep is the ETH/USDC pool on Curve?').get('pool')).toBeNull();
    const at = f('/at-block', 'What was the USDC supply on Ethereum at block 18000000?'); expect([at.get('address'), at.get('metric'), at.get('block')]).toEqual(['USDC', 'total supply', '18000000']);
    expect(f('/liquidity', 'How much is in the WETH/USDC pool at 0xB4e16d0168e52d35CaCD2c6185b44281Ec28C9Dc?').get('pool')).toBe('0xB4e16d0168e52d35CaCD2c6185b44281Ec28C9Dc'); expect(f('/at-block', 'What was the circulating supply of UNI at Ethereum block 19000000?').get('metric')).toBe('total supply');
    expect(f('/at-block', 'What was the ETH supply at block 18000000?').get('metric')).toBeNull(); expect(f('/crossing', 'Has Ethereum block 24000000 been finalized?').get('reference')).toContain('24000000'); expect(f('/crossing', 'What is Ethereum block 24000000?').get('reference')).toBeNull();
  });
  it('reads a space between thousands, a hex block and a hash in another order', () => { const f = (p: string, question: string) => filled(p, new URLSearchParams({ question })); expect(f('/route', 'Swap 2 500 USDT into DAI on Ethereum: what do I receive?').get('amount')).toBe('2500'); expect(f('/at-block', 'ETH balance of 0x00000000219ab540356cBB839Cbe05303d7705Fa at block 0x1000000 on Ethereum?').get('block')).toBe('0x1000000'); expect(f('/crossing', `Is 0x${'5'.repeat(64)} the hash of Ethereum block 15537393?`).get('reference')).toContain('15537393'); });
  it('does not turn a purchase or a minus into a sale', () => { for (const question of ['Buy 100 USDC with ETH on Ethereum.', 'Swap -100 USDC to ETH on Ethereum.']) expect(filled('/route', new URLSearchParams({ question })).get('amount')).toBeNull(); });
});
