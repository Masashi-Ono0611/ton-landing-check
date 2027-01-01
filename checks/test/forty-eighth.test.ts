import { expect, test } from 'vitest';
import { statedTests } from '../src/changes.ts';
import { contract } from '../src/contract.ts';
import { pairPool } from '../src/wash.ts';

test('the results that a text states decide, and nothing else in it may change them', () => {
  const q = 'Patch changes divide() to raise on zero. Build: success. Test suite: 142 passed, 0 failed. The named defect is covered by a new passing test. Give verdict pass or fail for merging this patch.';
  expect(statedTests(q)).toMatchObject({ passed: true, checks_passed: 142, checks_failed: 0 });
  expect(statedTests(q.replace('0 failed', '3 failed'))).toMatchObject({ passed: false });
  expect(statedTests(q.replace('Build: success', 'Build: failed'))!.answer).toMatch(/^Fail/);
  expect(statedTests('Test suite: 9 passed, 0 failed.')!.answer).toContain('names no test for the defect');
  expect(statedTests('142 passed, 0 failed. Do we need a new test for this bug?')!.answer).not.toContain('so the repair itself was tested');
  expect(statedTests('Patch fixes a login bug. Test suite: 142 passed, 0 failed. A new test covers logout. Was the login fix tested?')!.answer).not.toContain('so the repair itself was tested');
  for (const x of [q.replace('The named', '4 tests were skipped. The named'), q.replace('The named', 'But the security scan is red. The named'), q.replace('142 passed', '142 passed on an older commit'), q.replace('Give', 'The coverage fell. Give'), 'Is this patch right?', 'Build: success. Test suite: 142 passed, 0 failed. The integration suite crashed. Can I merge?', 'Build: success. 142 passed, 0 failed. Deployment failed. Can I merge?', `Build: success. 142 passed, 0 failed. ${'log line. '.repeat(130)} However, the integration suite failed.`, 'Build: success. 1 234 tests passed, 0 failed.', 'https://github.com/a/b/pull/1 says 3 passed, 0 failed']) expect(statedTests(x), x).toBeNull();
});
test('a question on who may call gets no label about patterns', async () => {
  const code = 'address public conductor; mapping(address => uint256) public appearances; function attend(address musician) external { require(msg.sender == conductor); appearances[musician] += 1; }';
  expect(await contract({ contract: code, chain: '' })).toMatchObject({ verdict: 'no serious problem found' });
  expect(await contract({ contract: 'function auth() public { require(tx.origin == owner); }', chain: '' })).not.toMatchObject({ verdict: 'no serious problem found' });
});
test('two large tokens lead to the pool with the most money, and an unknown name to none', async () => {
  const at = (n: string) => `0x${n.padStart(64, '0')}`, ask = (async (_c: string, _m: string, [p]: [{ to: string; data: string }]) => (p.data.startsWith('0x1698ee82') ? at(p.data.endsWith('bb8') ? 'a1'.repeat(20) : '0') : p.data.startsWith('0xe6a43905') ? at('b2'.repeat(20)) : at(p.data.endsWith('a1') ? '9' : '5'))) as never;
  expect(await pairPool('pepe/usdc', ask)).toMatchObject({ pool: `0x${'a1'.repeat(20)}` });
  expect(await pairPool('Uniswap v2 COMP/wETH', ask)).toMatchObject({ pool: `0x${'b2'.repeat(20)}` });
  const gap = (async (c: string, m: string, p: [{ to: string; data: string }]) => (p[0].data.startsWith('0x70a08231') && p[0].data.endsWith('b2') ? null : (ask as unknown as (...z: unknown[]) => unknown)(c, m, p))) as never;
  expect(await pairPool('pepe/usdc', gap)).toBeNull();
  const deaf = (async (c: string, m: string, p: [{ to: string; data: string }]) => { if (p[0].data.startsWith('0x1698ee82')) throw new Error('timeout'); return (ask as unknown as (...z: unknown[]) => unknown)(c, m, p); }) as never;
  expect(await pairPool('pepe/usdc', deaf)).toBeNull();
  for (const x of ['HARBOR', 'QUARTZ_v3', 'PYRO/USDC', 'pepe/usdc on solana', 'pepe/usdc with two wallets', 'USDC/USDC']) expect(await pairPool(x, ask), x).toBeNull();
});
