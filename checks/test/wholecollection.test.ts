import { expect, it } from 'vitest';
import { REPORTS } from '../src/reports.ts';
import { everyReport, reserves } from '../src/reserves.ts';
import { hash } from '../src/hash.ts';
import { parcel, toldEvents } from '../src/parcel.ts';
import { wash } from '../src/wash.ts';

const now = Date.parse('2027-01-01T12:00:00Z');
it('every report has a day of signature after the day of its balances', () => {
  for (const r of REPORTS) { const days = (Date.parse(r.signed) - Date.parse(r.as_of)) / 864e5; expect(days).toBeGreaterThan(0); expect(days).toBeLessThan(60); }
});
it('a question about the whole collection gets every report', async () => {
  const late = await reserves({ asset: 'How many days passed between the balance date and the signature on each signed stablecoin report you hold, and which was slowest?' }, undefined, now);
  expect(late.status).toBe('collection'); expect(late.answer).toMatch(/^The longest time from the day of the balances to the signature is 30 days: USDT\. The shortest is 18 days: RLUSD\./); expect(late.answer).not.toMatch(/PAXG|XAUT/);
  const same = everyReport('Which stablecoins in your signed report collection share the same measurement date? Group them.', now)!; expect(same.answer).toMatch(/^By the day of the balances: 30 November 2026: USDC, .*; 30 September 2026: USDT\./); expect(same.reports).toHaveLength(8);
  expect(everyReport('Which feed is oldest in your collection?', now)).toBeNull(); expect(everyReport('Is the FOO stablecoin backed?', now)).toBeNull();
});
it('the list speaks first for a tiny file, also for white space', async () => {
  const md5 = '68b329da9893e34099c7d8ad5cb9c940', sha = '01ba4719c80b6fe911b091a7c05124b64eeece964e09c058ef8f9805daca546b';
  const r = await hash({ indicator: sha }, async () => ({ 'SHA-256': sha.toUpperCase(), FileName: './a/not-zip-safe', FileSize: '1' })); expect(md5).toHaveLength(32);
  expect(r.status).toBe('known_text'); expect(r.answer).toMatch(/^CIRCL hashlookup has a record of it: the file name not-zip-safe, 1 byte\. The record carries no mark as malware\. Reputation label: "no evidence of malware"/);
});
it('a postal number leads to the page of its own post, and a locker is no collection', () => {
  expect(parcel({ tracking_number: 'CP123456785BE', carrier: '' }).answer).toMatch(/track\.bpost\.cloud/);
  expect(toldEvents('Accepted on 24 December and delivery to a secure parcel locker on 31 December.')).toMatchObject({ done: false, last: expect.stringContaining('locker') });
  expect(toldEvents('Shipment information submitted on 28 December and a pickup scheduled on 30 December.')).toMatchObject({ done: false, last: 'a pickup that was only planned' });
  expect(toldEvents('It was delivered on 3 December.')).toMatchObject({ done: true });
});
it('a quiet pool is looked up by its own transfers and whole transactions', async () => {
  const P = `0x${'a'.repeat(40)}`, T = `0x${'b'.repeat(40)}`, U = `0x${'c'.repeat(40)}`, R = `0x${'d'.repeat(40)}`, pad = (a: string) => `0x${'0'.repeat(24)}${a.slice(2)}`, TR = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
  const who = (i: number) => `0x${String(i + 1).padStart(40, '7')}`, leg = (from: string, to: string, i: number) => ({ address: T, topics: [TR, pad(from), pad(to)], data: '0x64', transactionHash: `0x${i}`, blockNumber: `0x${(100 + i).toString(16)}` });
  const ask = async (_c: string, method: string, params: unknown[]) => {
    if (method === 'eth_getCode') return params[0] === P ? '0x60' + '00'.repeat(60) : '0x'; if (method === 'eth_blockNumber') return '0x20000';
    if (method === 'eth_call') { const c = params[0] as { to: string; data: string }; return c.data === '0x0dfe1681' ? pad(T) : c.data === '0xd21220a7' ? pad(U) : c.data === '0x313ce567' ? `0x${'0'.repeat(63)}2` : null; }
    const f = params[0] as { topics: (string | null)[] }; if (f.topics.length === 1) return []; return f.topics[1] ? Array.from({ length: 12 }, (_, i) => leg(P, R, i)) : [];
  };
  const r = await wash({ subject: `${P} on ethereum` }, ask as never, async (_c, l) => l.map((a) => (a === P ? `0x${'60'.repeat(60)}` : '0x')), (async (_c: string, txs: string[]) => txs.map((tx) => ({ tx, logs: [leg(P, R, Number(tx.slice(2))), leg(R, who(Number(tx.slice(2))), Number(tx.slice(2)))] }))) as never);
  expect(r.status).toBe('checked'); expect(r.wallets).toBe(12); expect(r.answer).toMatch(/We read 12 transactions, with 12 \S+( \S+)? of volume/); expect(r.answer).toMatch(/we read the whole transactions/);
});
