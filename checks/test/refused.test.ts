import { describe, expect, it, vi } from 'vitest';
import { Checker } from '../src/index.ts';
import { payment } from '../src/payment.ts';

describe('a value that we cannot use', () => {
  it('gives a result that says what is missing, and an empty call stays a wrong call', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const c = new Checker(undefined, {} as never), r = await c.fetch(new Request('https://x.test/vessel?vessel=%3F')), b = (await r.json()) as Record<string, unknown>;
    expect(r.status).toBe(200); expect(b.status).toBe('not_checked'); expect(b.answer).toMatch(/neither a yes nor a no/);
    expect((await c.fetch(new Request('https://x.test/vessel?vessel='))).status).toBe(400);
  });
  it('names the bank code of an IBAN', async () => { const a = await payment({ number: 'DE33250501800000142000' } as never, (async () => null) as never); expect(a.bank_code).toBe('25050180'); });
});
