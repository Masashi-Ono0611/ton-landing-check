import { expect, it } from 'vitest';
import { sameToken } from '../src/crossing';
import { filled } from '../src/filled';

const go = (question: string) => Object.fromEntries(filled('/route', new URLSearchParams({ question })));
it('reads token names in small letters', () => {
  expect(go('swap 250 usdc to weth on base')).toMatchObject({ from: 'USDC', to: 'WETH', amount: '250' }); expect(go('best way to turn 1 eth into dai')).toMatchObject({ from: 'ETH', to: 'DAI', amount: '1' });
  expect(go('How much eth do I need for 1000 usdc on Ethereum?')).not.toHaveProperty('from');
  expect(go('I want to link 2 wallets, not a swap')).not.toHaveProperty('from');
});
it('compares the contracts of one token on two chains', () => {
  expect(sameToken('Are the USDC contract addresses different on Ethereum and Polygon?')!.answer).toMatch(/^Yes, they are two contracts/);
  expect(sameToken('is usdc the same contract on ethereum and polygon')).toMatchObject({ status: 'other_address', same_contract: false }); expect(sameToken('Is the USDC price the same on ethereum?')).toBeNull();
});
