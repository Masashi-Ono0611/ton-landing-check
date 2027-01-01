import { afterEach, describe, expect, it, vi } from 'vitest';
import { packages, target } from '../src/packages.ts';
import { h15, rates, type Table } from '../src/rates.ts';

afterEach(() => vi.unstubAllGlobals());
const web = (rules: [string, unknown][]) => { const asked: string[] = []; vi.stubGlobal('fetch', async (u: string, i?: RequestInit) => { asked.push(`${u} ${i?.body ?? ''}`); const r = rules.find(([k]) => u.includes(k)); return !r || r[1] === 404 ? new Response('', { status: 404 }) : Response.json(r[1]); }); return asked; };

describe('PHP packages', () => {
  const smarty = { packages: { 'smarty/smarty': [{ version: 'v5.9.5' }, { version: 'v5.0.0-rc1' }, { version: 'v3.1.32' }] } };
  it('reads the name in each usual form', () => {
    for (const t of ['composer smarty/smarty 3.1.32', 'packagist:smarty/smarty@v3.1.32', 'pkg:composer/smarty/smarty@3.1.32', 'https://packagist.org/packages/smarty/smarty#3.1.32']) expect(target(t)).toMatchObject({ home: 'composer', name: 'smarty/smarty' });
    expect(target('composer/composer 2.0.0')).toEqual({ home: null, name: 'composer/composer', version: '2.0.0' });
  });
  it('finds a real one and does not call it invented', async () => {
    const asked = web([['packagist', smarty], ['osv', { vulns: [{ id: 'GHSA-1', aliases: ['CVE-1'], database_specific: { severity: 'HIGH' } }] }]]);
    expect(await packages({ target: 'Smarty/Smarty@v3.1.32' })).toMatchObject({ status: 'known_flaws', ecosystem: 'Packagist', version: 'v3.1.32', issues: ['CVE-1'] });
    expect(asked.some((u) => u.includes('deps.dev'))).toBe(false);
    expect(asked.at(-1)).toContain('"smarty/smarty"');
    expect(await packages({ target: 'smarty/smarty 9.0.0' })).toMatchObject({ status: 'no_such_version', vulnerability_count: null });
    expect(await packages({ target: 'smarty/smarty' })).toMatchObject({ version: 'v5.9.5' });
  });
  it('keeps the registry that was named', async () => {
    expect(target('composer npm/cli')).toMatchObject({ home: 'composer', name: 'npm/cli' });
    expect(target('composer smarty/smarty==3.1.32')).toMatchObject({ home: 'composer', version: '3.1.32' });
    expect(target('django==3.2.1')).toMatchObject({ home: 'pypi', name: 'django' });
    expect(target('npm php')).toMatchObject({ home: 'npm', name: 'php' });
    expect(target('Is php on npm vulnerable?')).toMatchObject({ home: 'npm', name: 'php' });
    expect(target('monolog/monolog:3.0.0')).toEqual({ home: null, name: 'monolog/monolog', version: '3.0.0' });
    expect(target('org.apache.logging.log4j:log4j-core:2.14.1')).toMatchObject({ home: 'maven', version: '2.14.1' });
    const asked = web([['systems/go', { versions: [{ versionKey: { version: 'v0.30.0' }, isDefault: true }] }], ['osv', {}]]);
    expect(await packages({ target: 'k8s.io/api' })).toMatchObject({ status: 'no_known_flaw', ecosystem: 'Go' });
    expect(await packages({ target: 'gorm.io/driver/mysql' })).toMatchObject({ ecosystem: 'Go' });
    expect(asked.some((u) => u.includes('systems/go'))).toBe(true);
  });
  it('does not call a branch or a package without releases missing', async () => {
    web([['packagist', { packages: { 'acme/tool': [] } }]]);
    expect((await packages({ target: 'acme/tool' })).answer).toMatch(/is on Packagist/);
    expect(await packages({ target: 'pkg:composer/acme/tool@dev-main' })).toMatchObject({ status: 'not_covered' });
  });
  it('says what it did not look for', async () => {
    web([]);
    expect((await packages({ target: 'nobody/nothing' })).answer).toMatch(/Packagist.*GitHub, which we did not look for/);
    expect((await packages({ target: 'nothing-here' })).answer).toMatch(/did not look in Go, Maven, NuGet or Packagist/);
    web([['packagist', { packages: {} }]]);
    await expect(packages({ target: 'a/b' })).rejects.toThrow(/Packagist/);
  });
});

describe('rates of the H.15 release', () => {
  const NOW = Date.parse('2026-12-29T07:00:00Z');
  const row = (name: string, ...v: string[]) => `<tr> <th nowrap="nowrap" class="stub">${name} <a class="foot" href="#fn2">2</a></th> ${v.map((x) => `<td class="data" nowrap="nowrap">&nbsp;${x}&nbsp;</td>`).join(' ')} </tr>`;
  const page = (day = '24') => `<table><thead><tr> <th id="instruments">Instruments</th> <th class="colhead">2026<br>Dec<br>23</th> <th class="colhead">2026<br>Dec<br>${day}</th> <th class="colhead">2026<br>Dec<br>25*</th> </tr></thead><tbody>${[
    row('Commercial Paper', '', '', ''), row('Nonfinancial', '', '', ''), row('3-month', '9.99', '9.99', '9.99'), row('Bank prime loan', '7.25', '7.25', '7.25'), row('Discount window primary credit', '4.25', '4.25', '4.25'),
    row('Treasury bills (secondary market)', '', '', ''), row('3-month', '4.34', '4.33', ''), row('Treasury constant maturities', '', '', ''), row('Nominal', '', '', ''), row('3-month', '4.45', '4.46', ''), row('10-year', '5.03', 'n.a.', ''),
    row('Inflation indexed', '', '', ''), row('10-year', '2.86', '2.87', '')].join('')}</tbody></table>`;
  const table = h15(page()), ask = (rate: string, now = NOW) => rates({ rate }, async () => table, now);
  it('keeps the sections with the same names apart, and skips a day without a value', () => {
    expect(table).toEqual({ PRIME: { pct: 7.25, date: '2026-12-25' }, DISCOUNT: { pct: 4.25, date: '2026-12-25' }, BILL3M: { pct: 4.33, date: '2026-12-24' }, CMT3M: { pct: 4.46, date: '2026-12-24' }, CMT10Y: { pct: 5.03, date: '2026-12-23' }, REAL10Y: { pct: 2.87, date: '2026-12-24' } });
    expect(h15('<html>maintenance</html>')).toEqual({}); expect(h15('x'.repeat(200_000))).toEqual({});
  });
  it('answers the usual names', async () => {
    for (const [q, n] of [['prime loan rate', 7.25], ['U.S. bank prime reference', 7.25], ['federal reserve discount rate', 4.25], ['10-year Treasury yield', 5.03], ['the ten-year US Treasury note yield', 5.03], ['3-month T-bill rate', 4.33], ['13-week Treasury bill yield', 4.46], ['What is the 10-year constant maturity yield?', 5.03], ['3-month Treasury constant maturity', 4.46], ['What is the WSJ prime rate today?', 7.25], ['10-year TIPS yield', 2.87]] as const) expect(await ask(q), q).toMatchObject({ status: 'published', rate_pct: n });
  });
  it('gives no number for what only sounds like them', async () => {
    for (const q of ['UK prime lending rate', 'South Africa prime rate', 'prime money market fund rate', 'US prime rate in 2019', '10-year minus 2-year Treasury spread', '2-year and 10-year Treasury yield', '10-year Treasury auction result', '10-year German bund yield', '30-year mortgage rate and 10-year Treasury', 'discount rate for a WACC', 'secondary credit discount rate', '4-year Treasury yield', '10-year corporate bond yield', 'prime rate next year', "Portugal's 10-year government bond yield in US dollars", 'Portuguese 10-year treasury yield', 'twenty-five-year US Treasury yield', '2- and 10-year US Treasury yields', '13-week US Treasury bill investment yield', 'Average US bank prime rate for the last 30 days', 'discount rate for a discounted cash-flow valuation', 'discount rate', 'US '.repeat(90), "What's the yield on a 10-year-old Treasury bond?", 'What are the 3-month Treasury bill rate and the Fed primary credit rate?']) expect(await ask(q), q).toMatchObject({ status: 'not_covered', rate_pct: null });
    expect(await ask('prime rate', NOW + 30 * 864e5)).toMatchObject({ status: 'stale', rate_pct: null }); await expect(ask('7-year Treasury yield')).rejects.toThrow(/no value/);
  });
});
describe('rates of Canada and of US Treasury debt', () => {
  const NOW = Date.parse('2026-12-29T07:00:00Z');
  const table: Table = { V39079: { pct: 2.75, date: '2026-12-23' }, V80691311: { pct: 4.95, date: '2026-12-16' }, 'Treasury Bills': { pct: 4.101, date: '2026-11-30' }, 'Treasury Notes': { pct: 3.451, date: '2026-11-30' }, 'Treasury Bonds': { pct: 3.495, date: '2026-11-30' } };
  const ask = (rate: string, now = NOW) => rates({ rate }, async () => table, now);
  it('keeps the policy rate apart from the prime rate', async () => {
    expect(await ask('Bank of Canada policy interest rate')).toMatchObject({ status: 'published', rate_pct: 2.75 });
    expect(await ask('Bank of Canada prime lending rate')).toMatchObject({ status: 'published', rate_pct: 4.95 });
  });
  it('still refuses their neighbours', async () => {
    for (const q of ['Term CORRA', 'CORRA index', 'Canada mortgage rate', 'Bank of Canada bond yield', 'Government of Canada treasury bill', '10-year Government of Canada bond yield', 'Treasury bond yield', 'Bank of Canada bank rate', 'Bank of Canada deposit rate', 'average of CORRA for 3 months', 'Bank of Canada inflation target', 'Canadian prime home loan rate', 'average interest rate on Canadian Treasury bills', 'average interest rate on 13-week US Treasury bills', 'average interest rate on US Treasury bills and corporate bonds', 'average rate on 90 day US Treasury bills', 'US prime rate at Canadian banks', 'Canadian policy rate on May 5, 2026', 'What is the average interest rate on French Treasury bills?', 'average interest rate on newly issued Treasury bills', 'What is the real policy rate in Canada?', 'How does the Canadian policy rate compare with SOFR?', 'prime rate for a Canadian mortgage', 'What will the Canadian policy rate be next month?', 'Canadian policy rate in 2027', 'Canadian policy rate in March 2026']) expect(await ask(q)).toMatchObject({ status: 'not_covered', rate_pct: null });
  });
  it('gives each kind of debt, and one number only for one kind', async () => {
    const all = await ask('average interest rates on Treasury Bills, Notes, and Bonds');
    expect(all).toMatchObject({ status: 'published', rate_pct: null, date: '2026-11-30' });
    expect(all.answer).toMatch(/bills 4\.101%, US Treasury notes 3\.451%, US Treasury bonds 3\.495%/);
    expect(await ask('average interest rate on Treasury Notes')).toMatchObject({ rate_pct: 3.451 });
    expect(await ask('average interest rate on Treasury Notes', NOW + 40 * 864e5)).toMatchObject({ status: 'stale', rate_pct: null });
    expect(await ask('average interest rate on Treasury Notes in November 2026')).toMatchObject({ rate_pct: 3.451 });
  });
  it('reads a date in each usual form', async () => {
    const at = (rate: string, now = NOW) => rates({ rate }, async () => ({ IUDSOIA: { pct: 3.98, date: '2026-12-28' }, SOFR: { pct: 4.2, date: '2026-12-28' }, DFR: { pct: 2.75, date: '2026-12-28' } }), now);
    for (const q of ['What was SOFR in March?', 'What was SONIA on May 5th, 2026?', 'SONIA on 5 May', 'What will SONIA be next month?', 'SOFR on 2026-12-27', 'SOFR in December 2025', 'SOFR yesterday', 'SOFR on 03/02/2026', 'average SOFR in 2026']) expect(await at(q)).toMatchObject({ status: 'not_covered', rate_pct: null });
    for (const q of ['ECB deposit rate on December 28, 2026', 'ECB deposit rate on 2026-12-28', 'SOFR in December 2026', 'What may SOFR be today?']) expect((await at(q)).status).toBe('published');
    expect((await at('SOFR on December 28, 2026', NOW + 4 * 864e5)).rate_pct).toBe(4.2); // asked in January
    expect(await ask('What is the average rate on outstanding US Treasury bills?')).toMatchObject({ rate_pct: 4.101 });
  });
  it('does not trust an odd value or date', async () => {
    const bad = (t: Table, rate: string) => rates({ rate }, async () => t, NOW);
    await expect(bad({ V39079: { pct: 2.75, date: '2026-12-30' } }, 'Bank of Canada policy rate')).rejects.toThrow(/future/);
    await expect(bad({ ...table, 'Treasury Bonds': { pct: 999, date: '2026-11-30' } }, 'average interest rates on Treasury bills and bonds')).rejects.toThrow(/missing/);
    vi.stubGlobal('fetch', async () => Response.json({ observations: [{ d: '2026-12-23', V39079: { v: null }, V80691311: { v: null } }] }));
    await expect(rates({ rate: 'Bank of Canada policy rate' }, undefined, NOW)).rejects.toThrow(/no value/);
  });
});
