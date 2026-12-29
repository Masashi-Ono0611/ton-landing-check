import { describe, expect, it } from 'vitest';
import { chainsIn, circle, crossing, packet, routeIn } from '../src/crossing';

const word = (n: number | bigint, bytes: number) => n.toString(16).padStart(bytes * 2, '0');
describe('crossing', () => {
  it('reads the chains in the order of the text', () => {
    expect(chainsIn('from Base to OP Mainnet')).toEqual(['base', 'optimism']);
    expect(chainsIn('Ethereum mainnet, Arbitrum One')).toEqual(['ethereum', 'arbitrum']);
    expect(chainsIn('the base fee on BNB Smart Chain')).toEqual(['bsc']);
    expect(chainsIn('Arbitrum Nova')).toEqual([]);
  });
  it('takes a direction only from words that give one', () => {
    expect(routeIn('Base to Ethereum')).toEqual(['base', 'ethereum']);
    expect(routeIn('from arbitrum -> optimism')).toEqual(['arbitrum', 'optimism']);
    expect(routeIn('Base, Ethereum')).toBe(null);
  });
  it('reads a LayerZero packet', () => {
    const p = packet(`0x01${word(77, 8)}${word(30184, 4)}${word(5, 32)}${word(30110, 4)}${word(9, 32)}${word(3, 32)}ff`);
    expect(p).toMatchObject({ nonce: 77n, from: 30184, to: 30110 });
    expect(p!.receiver).toBe(`0x${word(9, 32)}`);
    expect(packet('0x02')).toBe(null);
  });
  it('reads a Circle message', () => {
    expect(circle(`0x${word(0, 4)}${word(6, 4)}${word(3, 4)}${word(12, 8)}`)).toEqual({ version: 0, from: 6, to: 3, nonce: 12n });
    expect(circle(`0x${word(2, 4)}${word(6, 4)}${word(3, 4)}${word(12, 8)}`)).toBe(null);
  });
  it('says nothing about an arrival without a transaction', async () => {
    expect(await crossing({ reference: 'Did my transfer arrive?', chains: 'ethereum to base' })).toMatchObject({ status: 'undetermined', consistent: null });
    await expect(crossing({ reference: 'x', chains: 'Base Sepolia' })).rejects.toThrow(/Test networks/);
    await expect(crossing({ reference: '', chains: 'base' })).rejects.toThrow(/reference/);
  });
});
