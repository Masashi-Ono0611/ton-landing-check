import { expect, it } from 'vitest';
import { coinIn, filled } from '../src/index.ts';

// The model can be silent or used up. The question alone must still reach the check.
const silent = async () => { throw new Error('no model'); };
const ask = async (path: string, question: string) => Object.fromEntries((await filled(path, new URLSearchParams({ question }), silent as never)).entries());
it('finds the one coin of a question', () => {
  for (const [q, c] of [['How much is one bitcoin right now?', 'BTC'], ['What is the price of ether?', 'ETH'], ['price of bitcoin cash', 'BCH'], ['BTC price', 'BTC'], ['What is $SOL at?', 'SOL'], ['What is the price of UNI in USDC?', 'UNI'], ['Is USDC at one dollar?', 'USDC'], ['Price of TON today?', 'TON']] as const) expect(coinIn(q), q).toBe(c);
  for (const q of ['What is the price of a coin near me?', 'BTC or ETH?', 'I weigh 5 gram more', 'How much is a link to my site?', 'Which one goes up?', 'What is the price of Wrapped Bitcoin?', 'How much is one Peruvian sol worth in USD?', 'What is the price of btc in ETH?']) expect(coinIn(q), q).toBeNull();
});
it('fills the fields without a model', async () => {
  expect(await ask('/macro', 'What was inflation in Japan in 2024?')).toMatchObject({ indicator: 'inflation rate', country: 'Japan', year: '2024' });
  expect(await ask('/macro', 'What is the unemployment rate in Germany?')).toMatchObject({ indicator: 'unemployment rate', country: 'Germany' });
  for (const q of ['How many people died in Japan in 2022?', 'What was youth unemployment in France in 2022?']) expect((await ask('/macro', q)).indicator, q).toBeUndefined();
  expect((await ask('/power', 'What was the NP15 electricity price yesterday at noon?')).node_or_zone).toContain('NP15');
  expect(await ask('/registry', 'Is Siemens AG an active company in Germany?')).toMatchObject({ company: 'Siemens AG', jurisdiction: 'Germany' });
  expect((await ask('/profile', 'What does Stripe do and where is it based?')).company).toBe('Stripe');
  expect((await ask('/sla', 'Did GitHub Actions keep its SLA in the last 30 days?')).period).toBe('last 30 days');
  expect((await ask('/carrier', 'Does UPS deliver to Greenland?')).area).toBe('Greenland');
  expect((await ask('/registry', 'Which company is it?')).company).toBeUndefined();
});
it('takes wallets as a sign only when the trades go between them', async () => {
  const { wash } = await import('../src/wash.ts');
  expect((await wash({ subject: 'I split my holdings between four wallets and placed orders of the same size on an exchange. Is that wash trading?' })).verdict).not.toBe('likely_wash_trading');
  expect((await wash({ subject: 'All trades are between just two wallets and have the same size. Is this wash trading?' })).verdict).toBe('likely_wash_trading');
  expect((await wash({ subject: 'Every transaction is between four wallets. Is this wash trading?' })).verdict).toBe('suspicious');
  expect((await wash({ subject: 'A token trades 40 million dollars a day between 3 wallets of the same size. Is it wash trading?' })).verdict).toBe('likely_wash_trading');
});
