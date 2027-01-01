import { expect, it } from 'vitest';
import { receipt } from '../src/receipt.js';

it('works out what a receipt in words cost', () => {
  const q = 'My Ethereum wallet successfully paid 0.12 ETH to mint a concert admission NFT. The receipt records an ERC-721 Transfer from the zero address to me for token 903. Gas used was 150,000 at an effective 14 gwei. What did I receive and spend?';
  expect(receipt(q)).toMatchObject({ fee_eth: 0.0021, total_eth: 0.1221 }); expect(receipt(q)!.answer).toContain('token 903 is new');
  const r = 'My Ethereum wallet successfully claimed farming rewards. The receipt shows 35000000000000000000 base units of an existing 18-decimal token transferred from the rewards contract to me. I attached zero ETH and used 105,000 gas at 14 gwei. What should I record?'; expect(receipt(r)).toMatchObject({ fee_eth: 0.00147, tokens: 35, value_eth: 0 });
  for (const x of [q.replace('paid 0.12 ETH', 'paid 0.12 ETH and got 0.02 ETH back'), q.replace('successfully paid', 'tried and failed to pay'), q.replace('Ethereum wallet', 'Arbitrum wallet'), r.replace('I attached zero ETH and used', 'I used'), q.replace('150,000 at an effective 14 gwei', '150,000'), 'Ethereum receipt: used 100,000 gas at 10 gwei. Bob sent me 2 ETH. How much did I spend?', 'Ethereum receipt: used 100,000 gas at 10 gwei. I paid 0.001 ETH for gas alone. How much did I spend?']) expect(receipt(x), x).toBeNull();
  expect(receipt('Ethereum receipt: used 100,000 gas at 10 gwei. I sent 1.0 ETH. How much did I spend?')).toMatchObject({ total_eth: 1.001 });
  expect(receipt('Ethereum receipt: used 100,000 gas at 10 gwei. Zero ETH attached. Token 42 came from Alice, not from the zero address. Was it minted?')!.answer).not.toContain('is new'); expect(receipt('Ethereum receipt: used 100,000 gas at 10 gwei. Zero ETH attached. I received 80 USDC and no other tokens. What should I record?')!.answer).not.toContain('No token moved');
});
