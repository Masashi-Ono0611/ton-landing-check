import { expect, it } from 'vitest';
import { native } from '../src/filled.js';

it('keeps a token that is only a part of a name apart from a token that is asked for', () => {
  expect(native('I need the native Ether holdings of the Ethereum mainnet ENS Name Wrapper at 0xD4416b13d2b3a9aBae7AcD5D6C2BbDBE25686401.', 'ENS')).toBe(true);
  for (const x of ['How much USDC does the wrapper at 0x1111111111111111111111111111111111111111 hold in addition to native ETH?', 'How much USDC does the contract at 0x1111111111111111111111111111111111111111 hold besides its native ether?']) expect(native(x, 'USDC'), x).toBe(false);
});
