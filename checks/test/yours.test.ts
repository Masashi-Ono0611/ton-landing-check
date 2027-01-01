import { expect, it } from 'vitest';
import { allowance } from '../src/asks.ts';
import { inUtc, lock } from '../src/lock.ts';
import { allowedIn, readScan } from '../src/ports.ts';
import { baseUnits, oldest, operatorSet, spfPair, tier, volume } from '../src/yours.ts';

it('the sign before an SPF include decides', () => {
  const q = "Our policy reads 'v=spf1 -include:example.net ~all'. The included policy is 'v=spf1 ip4:192.0.2.38 -all'. What do 192.0.2.38 and 192.0.2.39 get?";
  expect(spfPair(q)?.spf_results).toEqual([{ ip: '192.0.2.38', result: 'fail' }, { ip: '192.0.2.39', result: 'softfail' }]);
  expect(spfPair(q.replace('-include', 'include'))?.spf_results).toEqual([{ ip: '192.0.2.38', result: 'pass' }, { ip: '192.0.2.39', result: 'softfail' }]);
  expect(spfPair(q.replace('ip4:192.0.2.38', 'mx'))).toBeNull(); expect(spfPair(q.replace('ip4:192.0.2.38', 'ip4:192.0.2.0/24'))).toBeNull();
});
it('base units use the places of their own token', () => {
  expect(baseUnits('The Ethereum receipt shows 12000000000000000000 base units of genuine DAI. Our importer assumes six places. What do we credit?')?.amount).toBe('12');
  expect(baseUnits('The Ethereum receipt shows 1500000 base units of USDC. How much is it?')?.amount).toBe('1.5');
  expect(baseUnits('The BNB Chain receipt shows 1500000 base units of USDT. How much is it?')).toBeNull();
});
it('an operator gets one collection', () => {
  const a = operatorSet('My Ethereum wallet executed setApprovalForAll. The event records approved as true, and 46,000 gas was used at 20 gwei. What changed?')!;
  expect(a.fee_eth).toBe(0.00092); expect(a.answer).toContain('this one collection'); expect(operatorSet('setApprovalForAll with approved false. What changed?')).toBeNull();
});
it('the oldest report of the collection', () => { expect(oldest('Among the assets covered by signed reports, which has the oldest measurement date, and how old was it on 1 January 2027?')).toMatchObject({ reserves_as_of: '2026-09-30', age_days: 93 }); expect(oldest('Is the USDC report the oldest of the reports?')).toBeNull(); });
it('a limit of price is no price', () => {
  const t = 'Returns costing over $200 require a $20 fee. My unused $260 tent arrived.';
  expect(tier(t)).toBe('Returns require a $20 fee. My unused $260 tent arrived.'); expect(tier(t.replace('$260', '$150'))).not.toContain('$20 fee'); expect(tier('My $260 tent has a $20 fee.')).toBe('My $260 tent has a $20 fee.');
});
it('a limit of volume is checked', () => {
  const a = { status: 'served', answer: 'Yes, by the published rules. Up to 22 kg, 105 cm long; 0.25 cubic metres.' };
  expect(volume('It measures 55 × 32 × 28 cm.', a)).toMatchObject({ status: 'served', volume_m3: 0.04928 }); expect(volume('It measures 105 x 55 x 50 cm.', a).answer).toMatch(/^No: the parcel is too big by its volume/);
});
it('two days and one town', () => {
  const now = Date.parse('2027-01-01T05:00:00Z'), q = (town: string) => `An operator in ${town} reserves my seat until 00:20 local time on 2 January 2027 and guarantees the fare until 23:50 local time on 1 January. At 13:25 UTC on 1 January, my ticket is unissued. How much time remains?`;
  expect(inUtc(q('Guam'))).toMatch(/14:20/); expect(JSON.stringify(lock({ question: q('Nowhereville') }, now))).not.toMatch(/10 hours and 55 minutes/);
});
it('an approval to get tokens back', () => { expect(allowance('The service wants an ERC-20 approval for 5,000 USDT before recovering tokens worth 200 USDT. It keeps the allowance. What are the risks?')?.risk_level).toBe('high'); });
it('a question behind a scan is no name of a service', () => {
  const t = 'The scanner is approved solely for encrypted web administration on TCP 443. Its audit lists 443/tcp open https, 5353/udp open mdns and 1900/udp open upnp. What should the manager change to fit it?', all = readScan(t), ok = allowedIn(t)!;
  expect(JSON.stringify(all)).not.toContain('manager'); expect(ok.list).toEqual(['443/tcp']); expect(all.filter((p) => !ok.fits(p)).map((p) => p.port).sort()).toEqual([1900, 5353]);
});
it('denies nothing that the text does not rule out', () => {
  expect(operatorSet('My transaction called setApprovalForAll with approved=true and also transferred NFT #42 to another wallet. What changed?')).toBeNull();
  expect(operatorSet('My setApprovalForAll transaction had approved=true, a limit of 100000 gas, used 45000 units at 20 gwei. What changed?')?.answer ?? '').not.toContain('100000 gas');
  const a = allowance('A site wants me to approve 1000 USDC to claim 100 USDC. Is this safe?')!; expect(a.risk_level).toBe('high'); expect(a.answer).not.toMatch(/900|approve only/);
  expect(inUtc('In Tokyo, my booking expires at 00:20 local time on 1 January 2027. I paid at 23:50 local time on 31 December the previous evening.')).toContain('14:50 UTC on 31 Dec 2026');
});
it('keeps out of what it cannot know', () => {
  expect(operatorSet('My transaction called setApprovalForAll with approved true and then safeTransferFrom for token 42 to Alice. What changed?')).toBeNull();
  expect(operatorSet('On Ethereum, setApprovalForAll with approved true used 50000 gas with a priority fee of 2 gwei. What changed?')?.fee_eth).toBeNull();
  expect(allowance('I approved 1000 USDC to unlock my collateral by paying 100 USDC. How much allowance remains?')).toBeNull();
  expect(spfPair("Our SPF is 'v=spf1 include:mail.example.net -all'. Another domain, unrelated.example.org, has 'v=spf1 ip4:192.0.2.10 -all'. Does 192.0.2.10 pass ours?")).toBeNull();
  expect(baseUnits('On Ethereum, what are 1500000 base units of WBTC? Would six decimals be correct?')?.answer).toContain('read as 1.5 WBTC');
});
