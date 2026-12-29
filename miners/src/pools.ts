import { parseAbi } from 'viem';
import type { Hex } from './evm';
import { TOKENS } from './tokens';

/** Exchanges whose pools are found through a factory contract. */
type Factory = { name: string; address: Hex; kind: 'v2' | 'v3' | 'aero' | 'slip'; keys: number[] };
const V3 = '0x1F98431c8aD98523631AE4a59f267346ea31F984' as const;
const PANCAKE = '0x0BFbCF9fa4f9C56B0F40a671Ad40E0805A091865' as const;
const FEES = [100, 500, 3000, 10000];
const PFEES = [100, 500, 2500, 10000];
export const FACTORIES: Record<string, Factory[]> = {
  ethereum: [{ name: 'Uniswap v3', address: V3, kind: 'v3', keys: FEES }, { name: 'Uniswap v2', address: '0x5C69bEe701ef814a2B6a3EDD4B1652CB9cc5aA6f', kind: 'v2', keys: [0] }, { name: 'SushiSwap', address: '0xC0AEe478e3658e2610c5F7A4A2E1777cE9e4f2Ac', kind: 'v2', keys: [0] }, { name: 'PancakeSwap v3', address: PANCAKE, kind: 'v3', keys: PFEES }],
  base: [{ name: 'Uniswap v3', address: '0x33128a8fC17869897dcE68Ed026d694621f6FDfD', kind: 'v3', keys: FEES }, { name: 'Uniswap v2', address: '0x8909Dc15e40173Ff4699343b6eB8132c65e18eC6', kind: 'v2', keys: [0] }, { name: 'Aerodrome', address: '0x420DD381b31aEf6683db6B902084cB0FFECe40Da', kind: 'aero', keys: [0, 1] }, { name: 'Aerodrome Slipstream', address: '0x5e7BB104d84c7CB9B682AaC2F3d509f5F406809A', kind: 'slip', keys: [1, 50, 100, 200, 2000] }, { name: 'PancakeSwap v3', address: PANCAKE, kind: 'v3', keys: PFEES }],
  arbitrum: [{ name: 'Uniswap v3', address: V3, kind: 'v3', keys: FEES }, { name: 'PancakeSwap v3', address: PANCAKE, kind: 'v3', keys: PFEES }],
  optimism: [{ name: 'Uniswap v3', address: V3, kind: 'v3', keys: FEES }],
  polygon: [{ name: 'Uniswap v3', address: V3, kind: 'v3', keys: FEES }],
  bsc: [{ name: 'PancakeSwap v3', address: PANCAKE, kind: 'v3', keys: PFEES }, { name: 'PancakeSwap v2', address: '0xcA143Ce32Fe78f1f7019d7d551a6402fC5350c73', kind: 'v2', keys: [0] }, { name: 'Uniswap v3', address: '0xdB1d10011AD0Ff90774D0C6Bb92e5C5c8b4461F7', kind: 'v3', keys: FEES }],
  avalanche: [{ name: 'Uniswap v3', address: '0x740b1c1de25031C31FF4fC9A62f554A55cdC1baD', kind: 'v3', keys: FEES }],
};
export const POOL_ABI = {
  v3: parseAbi(['function getPool(address, address, uint24) view returns (address)']),
  v2: parseAbi(['function getPair(address, address) view returns (address)']),
  aero: parseAbi(['function getPool(address, address, bool) view returns (address)']),
  slip: parseAbi(['function getPool(address, address, int24) view returns (address)']),
};

const WRAPPED: Record<string, string> = { polygon: '0x0d500B1d8E8eF31E21C99d1Db9A6444d3ADf1270' };
export const wrapped = (chain: string) => (TOKENS[chain].WBNB ?? TOKENS[chain].WAVAX ?? WRAPPED[chain] ?? TOKENS[chain].WETH) as Hex;
