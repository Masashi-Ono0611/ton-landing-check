/** Read every listed EVM token's symbol back from its chain. Usage: bun scripts/check-tokens.ts */
import { evm, readErc20, type Hex } from '../src/evm';
import { TOKENS } from '../src/tokens';

await Promise.all(Object.entries(TOKENS).filter(([c]) => c !== 'ton').flatMap(([chain, list]) => Object.entries(list).map(async ([symbol, address]) => {
  const client = evm(chain as Parameters<typeof evm>[0]);
  const t = await readErc20(client, address as Hex, await client.getBlockNumber()).catch((e: Error) => ({ symbol: `ERROR ${e.message.slice(0, 60)}`, decimals: 0 }));
  console.log(chain, symbol, '->', t.symbol, t.decimals);
})));
