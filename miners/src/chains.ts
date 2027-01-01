import { InputError } from './errors';

export type EvmChain = { id: string; rpc: string; /** Asked only when `rpc` no longer has a transaction. */ archive: string; /** Asked when `archive` is busy. */ spare?: string; symbol: string; v3Factory?: `0x${string}` };

const V3_FACTORY = '0x1F98431c8aD98523631AE4a59f267346ea31F984' as const;

export const EVM: Record<string, EvmChain> = {
  ethereum: { id: 'ethereum', rpc: 'https://ethereum-rpc.publicnode.com', archive: 'https://eth.drpc.org', symbol: 'ETH', v3Factory: V3_FACTORY },
  base: { id: 'base', rpc: 'https://base-rpc.publicnode.com', archive: 'https://base.drpc.org', symbol: 'ETH', v3Factory: '0x33128a8fC17869897dcE68Ed026d694621f6FDfD' },
  arbitrum: { id: 'arbitrum', rpc: 'https://arbitrum-one-rpc.publicnode.com', archive: 'https://arbitrum.drpc.org', symbol: 'ETH', v3Factory: V3_FACTORY },
  optimism: { id: 'optimism', rpc: 'https://optimism-rpc.publicnode.com', archive: 'https://optimism.drpc.org', symbol: 'ETH', v3Factory: V3_FACTORY },
  polygon: { id: 'polygon', rpc: 'https://polygon-bor-rpc.publicnode.com', archive: 'https://polygon.drpc.org', symbol: 'POL', v3Factory: V3_FACTORY },
  bsc: { id: 'bsc', rpc: 'https://bsc-dataseed.bnbchain.org', archive: 'https://bsc.drpc.org', spare: 'https://bsc-rpc.publicnode.com', symbol: 'BNB' },
  avalanche: { id: 'avalanche', rpc: 'https://avalanche-c-chain-rpc.publicnode.com', archive: 'https://avalanche.drpc.org', symbol: 'AVAX' },
};

const ALIASES: [RegExp, string][] = [
  [/\b(ton|toncoin|gram|the open network)\b/i, 'ton'],
  [/\b(arbitrum|arb)\b/i, 'arbitrum'],
  [/\b(optimism|op mainnet|op)\b/i, 'optimism'],
  [/\b(polygon|matic|pol)\b/i, 'polygon'],
  [/\b(bsc|bnb|binance smart chain)\b/i, 'bsc'],
  [/\b(avalanche|avax)\b/i, 'avalanche'],
  [/\bbase\b/i, 'base'],
  [/\b(ethereum|eth|mainnet)\b/i, 'ethereum'],
];

/** Networks whose names contain a supported chain, such as "Base Sepolia". The same address exists on both. */
const OTHER_NETWORK = /\b(testnet|sepolia|goerli|holesky|kovan|ropsten|rinkeby|hoodi|amoy|mumbai|fuji|chapel|nova|zkevm|classic)\b/i;

/** Chains that we do not read. "USDC on Tron" is not a question about Ethereum. Some of these names are also tokens, so the word before or after must show that a chain is meant. */
const NAMES = 'solana|tron|sui|aptos|cardano|near|starknet|zksync(?: era)?|linea|scroll|blast|mantle|celo|gnosis|fantom|sonic|cronos|xrp ledger|xrpl|stellar|algorand|hedera|cosmos|osmosis|berachain|unichain|monad|hyperevm|hyperliquid|plasma|moonbeam|kaia|sei|injective|world chain|ink|abstract|ronin';
const FOREIGN = new RegExp(`\\b(?:on|in|for)\\s+(?:the\\s+)?(${NAMES})\\b|\\b(${NAMES})\\s+(?:chain|network|mainnet|blockchain)\\b|\\b(solana|trc-?20|spl)\\b`, 'i');
/** The chain of a question that we do not read, or null. */
export const farChain = (text: string): string | null => { const m = FOREIGN.exec(text); return m ? (m[1] ?? m[2] ?? m[3] ?? '').replace(/^trc-?20$/i, 'Tron').replace(/^spl$/i, 'Solana').replace(/^\p{Ll}/u, (c) => c.toUpperCase()) : null; };

/** The only chain of a question, when we do not read it: the word "mainnet" in "Gnosis Chain mainnet" does not mean Ethereum. */
export const farOnly = (text: string): string | null => { const far = farChain(text); if (new RegExp(`\\b(?:not|except|excluding|rather than|instead of)\\s+(?:on\\s+|in\\s+|for\\s+)?(?:the\\s+)?(?:${NAMES})\\b`, 'i').test(text)) return null; return far && !chainsIn(text.replace(/(?<![\w.])\d[\d.,]*\s*(?:ETH|ether)\b|\b(?:in|of|as) (?:ETH|ether)\b(?!\s+(?:L1|L2|mainnet|main|layer|chain|network))/g, ' ').replace(new RegExp(`\\b(?:${NAMES})(?:\\s+(?:chain|network|blockchain|opera))?(?:\\s+mainnet)?\\b`, 'gi'), ' ')).length ? far : null; };
/** Find a chain named anywhere in the text. */
export const chainsIn = (text: string): string[] => ALIASES.filter(([re]) => re.test(text)).map(([, id]) => id);
export function findChain(text: string): string | null {
  for (const [re, id] of ALIASES) if (re.test(text)) return id;
  return null;
}

export const TON_FRIENDLY = /(?<![\w-])[EUk0][Qf][\w-]{46}(?![\w-])/;
export const TON_RAW = /(?<![\w:])(?:-1|0):[0-9a-fA-F]{64}(?![0-9a-fA-F])/;
export const EVM_ADDRESS = /0x[0-9a-fA-F]{40}(?![0-9a-fA-F])/;

export function findTonAddress(text: string): string | null {
  return TON_FRIENDLY.exec(text)?.[0] ?? TON_RAW.exec(text)?.[0] ?? null;
}

/**
 * Decide the chain. The address format wins over a missing name, but a name that
 * contradicts the address is an error, never a silent guess.
 */
export function resolveChain(named: string | null, subject: string): string {
  const other = OTHER_NETWORK.exec(`${named ?? ''} ${subject}`);
  if (other) throw new InputError(`"${other[0]}" networks are not supported. Supported mainnets: ton, ${Object.keys(EVM).join(', ')}.`);
  const isTon = findTonAddress(subject) !== null;
  const isEvm = EVM_ADDRESS.test(subject);
  if (named?.trim()) {
    const chain = findChain(named);
    if (!chain) throw new InputError(`Unsupported chain "${named}". Supported: ton, ${Object.keys(EVM).join(', ')}.`);
    if (isTon && chain !== 'ton') throw new InputError(`The address is a TON address but the chain is ${chain}.`);
    if (isEvm && chain === 'ton') throw new InputError('The address is an EVM address but the chain is TON.');
    return chain;
  }
  if (isTon) return 'ton';
  const far = FOREIGN.exec(subject);
  if (far) throw new InputError(`"${far[1] ?? far[2] ?? far[3]}" is not a chain that we read here. Supported: ton, ${Object.keys(EVM).join(', ')}.`);
  return findChain(subject) ?? 'ethereum';
}
