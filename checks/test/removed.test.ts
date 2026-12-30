import { afterEach, expect, it, vi } from 'vitest';
import { packages } from '../src/packages.ts';
afterEach(() => vi.unstubAllGlobals());
it('reports the malware of a version that its registry removed, when the name exists in several registries', async () => {
  vi.stubGlobal('fetch', async (u: string | URL | Request, init?: RequestInit) => {
    const url = u instanceof Request ? u.url : String(u), body = String(init?.body ?? '');
    if (url.includes('deps.dev')) return Response.json({ versions: [{ versionKey: { version: '4.0.1' }, isDefault: true }] });
    return Response.json(body.includes('"npm"') ? { vulns: [{ id: 'GHSA-mh6f-8j2x-4483', summary: 'Malicious code', database_specific: { severity: 'CRITICAL', cwe_ids: ['CWE-506'] } }] } : {});
  });
  const a = await packages({ target: 'event-stream 3.3.6' }); expect(a).toMatchObject({ status: 'malicious', ecosystem: 'npm', verdict: 'Insecure' }); expect(a.answer).toContain('Do not install it');
});
it('says that the records of malware were not read, and does not only say that the version is missing', async () => {
  vi.stubGlobal('fetch', async (u: string | URL | Request) => ((u instanceof Request ? u.url : String(u)).includes('deps.dev') ? Response.json({ versions: [{ versionKey: { version: '4.0.1' }, isDefault: true }] }) : Response.json({ code: 13 })));
  for (const target of ['event-stream 3.3.6', 'npm event-stream 3.3.6']) expect(await packages({ target })).toMatchObject({ status: 'no_such_version', answer: expect.stringContaining('could not be read just now') });
});
