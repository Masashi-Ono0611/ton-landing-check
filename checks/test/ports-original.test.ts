import { afterEach, describe, expect, it, vi } from 'vitest';
import { lay, original, split } from '../src/original.ts';
import { ports, readScan } from '../src/ports.ts';

const no = async () => null;
describe('/ports without a host', () => {
  it('explains', async () => {
    expect((await ports({ question: 'What is the difference between a filtered and a closed port in nmap?' })).answer).toContain('RST'); expect((await ports({ question: 'Which ports should a public web server expose, and which never?' })).status).toBe('explained'); await expect(ports({ question: 'Is it open?' })).rejects.toThrow();
  });
});
describe('open ports', () => {
  it('says that a scan is missing', async () => { expect(await ports({ question: 'How many TCP ports are open on db-primary.internal.example in this scan from 2026-11-04?' })).toMatchObject({ status: 'no_scan', open_ports: null }); expect(await ports({ question: 'How many ports are open on a.example in this scan: 22/tcp open ssh' })).toMatchObject({ open_ports: [22] }); });
  it('reads the table of a scan, also on one line', () => {
    expect(readScan('22/tcp open ssh OpenSSH 7.4\n3306/tcp open mysql MySQL 5.7\n8080/tcp filtered http-proxy').map((p) => [p.port, p.state, p.service, p.banner])).toEqual([[22, 'open', 'ssh', 'OpenSSH 7.4'], [3306, 'open', 'mysql', 'MySQL 5.7'], [8080, 'filtered', 'http-proxy', null]]);
    expect(readScan('22/tcp open ssh, 443/tcp closed https').map((p) => [p.port, p.state])).toEqual([[22, 'open'], [443, 'closed']]);
  });
  it('gives each state to the numbers of its own part', () => { expect(readScan('Host 203.0.113.5 has ports 22, 80 and 3389 open but 23 is closed. Is that safe?').map((p) => [p.port, p.state])).toEqual([[22, 'open'], [23, 'closed'], [80, 'open'], [3389, 'open']]); });
  it('does not take a question for a scan', () => { expect(readScan('Is port 22 open on github.com?')).toEqual([]); expect(readScan('Which ports are open on 8.8.8.8?')).toEqual([]); });
  it('names the danger', async () => { const a = await ports({ question: 'Open ports: 21 (vsftpd 2.3.4), 6379 (Redis 5.0.7)' }, no); expect(a.status).toBe('high_risk'); expect(a.open_ports).toEqual([21, 6379]); expect(a.checked_live).toBe(false); });
  it('tries only what was named, and at most three', async () => {
    const tried: number[] = [], dial = async (_: string, p: number) => { tried.push(p); return p === 22 ? { greeting: 'SSH-2.0-x' } : null; };
    const a = await ports({ question: 'Is port 22 open on github.com?' }, dial); expect(tried).toEqual([22]); expect(a.status).toBe('review');
    await expect(ports({ question: 'Are ports 1, 2, 3 and 4 open on github.com?' }, dial)).rejects.toThrow('permission'); await expect(ports({ question: 'open ports of 192.168.1.1?' }, dial)).rejects.toThrow('not a public address'); expect(tried).toEqual([22]);
  });
  it('checks a scan against a policy', async () => {
    const say = async (question: string) => { const a = await ports({ question }, no); return [a.status, a.compliant]; };
    expect(await say('Policy for files40.example.org allows only 23, 25, 53, 110. Scan shows open 23, 110. Compliant?')).toEqual(['compliant', true]); expect(await say('Policy allows only 22, 443. Scan shows open 22, 443, 3306. Compliant?')).toEqual(['not_compliant', false]);
  });
  it('keeps the policy apart from the scan', async () => {
    const say = async (question: string) => { const a = await ports({ question }, no); return [a.compliant, a.open_ports]; };
    expect(await say('Ports 22 and 443 are open under a policy allowing only 443.')).toEqual([false, [22, 443]]); expect(await say('53/udp open domain. Policy allows 53/tcp.')).toEqual([false, [53]]); expect(await say('22/tcp open ssh. Do not allow 22.')).toEqual([null, [22]]);
  });
  it('says what to do, the most urgent first', async () => { const a = String((await ports({ question: '3389/tcp open ms-wbt-server\n2375/tcp open docker' }, no)).answer); expect(a).toMatch(/^The host exposes 2 open ports .* high-risk exposure, above all because of Docker API/); expect(a).toContain('Windows Remote Desktop'); expect(a.indexOf('Remediation: close the Docker API')).toBeGreaterThan(0); expect(a.indexOf('VPN')).toBeGreaterThan(a.indexOf('Docker API')); expect((await ports({ question: '2375/tcp open ssh' }, no)).answer).not.toContain('Docker'); expect((await ports({ question: '2222/tcp open ssh' }, no)).answer).toContain('allow only keys'); expect(readScan('80/tcp open constructor')[0]!.service).toBe('constructor'); });
  it('reads rows with bars, and counts TCP and UDP apart', async () => { const a = await ports({ question: 'How many TCP ports are open? proto|port|state tcp|22|open udp|161|open tcp|80|closed' }, no); expect(a.open_ports).toEqual([22, 161]); expect(a.answer).toContain('(1 TCP and 1 UDP)'); });
  it('reads a server that is said to expose ports', () => { expect(readScan('How should an analyst interpret a server exposing ports 23 (Telnet), 445 (SMB) and 3389 (RDP)?').map((p) => [p.port, p.service])).toEqual([[23, 'Telnet'], [445, 'SMB'], [3389, 'RDP']]); });
  it('says where the answer about an address of Cloudflare comes from', async () => { const a = await ports({ question: 'Is port 80 of 104.19.169.40 reachable?' }, no); expect([a.status, a.checked_live]).toEqual(['expected', false]); });
  it('does not call a silent port closed', async () => { const a = await ports({ question: 'Is port 22 open on github.com?' }, no); expect(a.status).toBe('no_connection'); expect(a.answer).toContain('a firewall'); });
});
describe('the original of a text', () => {
  afterEach(() => vi.unstubAllGlobals());
  const page = 'Opening remarks. Four score and seven years ago our fathers brought forth on this continent, a new nation, conceived in Liberty, and dedicated to the proposition. More words follow here.';
  it('names the one word that is not equal', () => { expect(lay('Four score and ten years ago our fathers brought forth on this continent', page)!.changes).toEqual([{ kind: 'changed', here: 'ten', original: 'seven' }]); });
  it('names what is left out and what was added', () => { expect(lay('our fathers brought forth on this continent a nation conceived in liberty and in peace dedicated to the proposition', page)!.changes).toEqual([{ kind: 'missing', here: '', original: 'new' }, { kind: 'added', here: 'in peace', original: '' }]); });
  it('sees a change of the first and of the last word', () => { expect(lay('Five score and seven years ago our mothers', page)!.changes).toEqual([{ kind: 'changed', here: 'Five', original: 'Four' }, { kind: 'changed', here: 'mothers', original: 'fathers' }]); });
  it('does not lay a strange text on a page', () => { expect(lay('The supplier delivers the goods within thirty days of the order', page)).toBeNull(); });
  it('takes the text out of the question', () => { expect(split("Is this genuine: 'It's a new nation, conceived in liberty'?").text).toBe("It's a new nation, conceived in liberty"); expect(split('Original: We meet at nine in the hall. Copy: We meet at ten in the hall.')).toMatchObject({ other: 'We meet at nine in the hall.', text: 'We meet at ten in the hall.' }); });
  it('compares two versions without any page', async () => { const a = await original({ content: 'Original: We meet at nine in the hall. Copy: We meet at ten in the hall.' }); expect(a.status).toBe('altered'); expect(a.answer).toContain('"ten" stands where the source has "nine"'); });
  it('compares two given versions from end to end', async () => {
    const say = async (content: string) => { const a = await original({ content }); return [a.status, a.original, (a.differences as { here: string; original: string }[]).map((d) => [d.here, d.original])]; };
    expect(await say('Original: Never send money by mail. Copy: Send money by mail.')).toEqual(['altered', 'Never send money by mail', [['', 'Never']]]);
    expect(await say('Original: We meet at nine. Copy: We meet at ten.')).toEqual(['altered', 'We meet at nine', [['ten', 'nine']]]);
    expect((await say('Original: one two three four five. Copy: one red three blue five.'))[2]).toEqual([['red', 'two'], ['blue', 'four']]);
    expect((await say('Original: Visit https://example.com for more information today. Copy: Visit for more information today.'))[0]).toBe('altered');
  });
  it('does not take another page when the named one cannot be read', async () => { const seen: string[] = []; vi.stubGlobal('fetch', async (u: string) => { seen.push(u); return new Response('', { status: 404 }); }); const a = await original({ content: 'https://www.example.com/missing "Four score and seven years ago our fathers"' }); expect(a.status).toBe('not_verified'); expect(seen).toHaveLength(1); });
  it('finds the word that was put into a public notice', async () => {
    vi.stubGlobal('fetch', async (u: string) => (u.includes('documents.json') ? Response.json({ results: [{ title: 'Sunshine Act Meeting', raw_text_url: 'https://www.federalregister.gov/x.txt', html_url: 'https://www.federalregister.gov/x' }] }) : u.includes('x.txt') ? new Response('<html><pre>The meeting will be\nwebcast on the Commission&#39;s website at www.sec.gov.</pre></html>') : Response.json({ query: { search: [] } })));
    const a = await original({ content: "The meeting will not be webcast on the Commission's website at www.sec.gov." }); expect(a.status).toBe('altered'); expect(a.differences).toEqual([{ kind: 'added', here: 'not', original: '' }]);
  });
  it('says that it does not know when no page has the text', async () => { vi.stubGlobal('fetch', async () => new Response('{"query":{"search":[]}}')); const a = await original({ content: 'The supplier delivers the goods within thirty days of the order.' }); expect(a.status).toBe('not_verified'); });
  it('tells when a library was not read', async () => { vi.stubGlobal('fetch', async () => { throw new Error('down'); }); const a = await original({ content: 'The supplier delivers the goods within thirty days of the order.' }); expect(a.answer).toMatch(/Not read: .*Wikisource/); });
});

describe('a question about a policy', () => {
  const none = async () => { throw new Error('no connection'); };
  it('gets a short answer', async () => { const a = await ports({ question: 'Policy for files40.example.org allows only 23, 25, 53, 110. Scan shows open 23, 110. Compliant?' }, none as never); expect(a.answer).toMatch(/^Compliant: /); expect(a.answer).toContain('Telnet on port 23 is a high risk that the policy itself allows'); expect(a.answer).not.toContain('Remediation'); });
  it('gets the repair when it asks for it', async () => { const a = await ports({ question: 'Policy allows only port 22.\n22/tcp open ssh\nWhat remediation is recommended?' }, none as never); expect(a.answer).toContain('Remediation'); });
});
it('reads the short form of a policy', async () => {
  expect(await ports({ question: 'Policy: only 443 and 53/udp. Scan: 443/tcp open, 53/udp open. Does it comply?' })).toMatchObject({ compliant: true });
  const a = await ports({ question: 'Policy: only 80 and 443. Scan: 80/tcp open, 443/tcp open, 8443/tcp open. Does the host comply?' }); expect(a).toMatchObject({ compliant: false, open_ports: [80, 443, 8443] }); expect(a.answer).toMatch(/^Not compliant: .*8443/);
});
