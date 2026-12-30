import { afterEach, describe, expect, it, vi } from 'vitest';
import { forget } from '../src/price.ts';
import { amazon, changes, findPage, google, length, period, sla } from '../src/sla.ts';

const NOW = Date.parse('2026-12-29T12:00:00Z'), DAY = 86_400_000, at = (s: string) => Date.parse(s);
const web = (table: [string, unknown][]) => (forget(), vi).stubGlobal('fetch', async (url: string) => { const hit = table.find(([k]) => url.includes(k)); return !hit || hit[1] === 404 ? new Response('', { status: 404 }) : hit[1] === 500 ? new Response('', { status: 500 }) : Response.json(hit[1]); });
afterEach(() => vi.unstubAllGlobals());
const ask = (service: string, p: string) => sla({ service, period: p }, new Map(), NOW);

describe('sla', () => {
  it('reads a period out of a text', () => {
    const show = (t: string) => { const p = period(t, NOW); return [new Date(p.from).toISOString().slice(0, 16), new Date(p.to).toISOString().slice(0, 16)]; };
    expect(show('last 30 days')).toEqual(['2026-11-29T12:00', '2026-12-29T12:00']);
    expect(show('Did GitHub keep 99.9% over the past week?')).toEqual(['2026-12-22T12:00', '2026-12-29T12:00']);
    expect(show('last month')).toEqual(['2026-11-01T00:00', '2026-12-01T00:00']);
    expect(show('November 2026')).toEqual(['2026-11-01T00:00', '2026-12-01T00:00']);
    expect(show('Q3 2026')).toEqual(['2026-07-01T00:00', '2026-10-01T00:00']);
    expect(show('Q4')).toEqual(['2026-10-01T00:00', '2026-12-29T12:00']);
    expect(show('2026-12-01 to 2026-12-15')).toEqual(['2026-12-01T00:00', '2026-12-16T00:00']);
    expect(period('2026-11', NOW).label).toBe('November 2026');
    expect(period('Is it up?', NOW).assumed).toBe(true);
    expect(() => period('January 2027', NOW)).toThrow(/future/);
    expect(() => period('2026-12-15 to 2026-12-01', NOW)).toThrow(/ends before/);
  });
  it('counts a minute once', () => {
    expect(length([[0, 60_000], [30_000, 90_000], [200_000, 260_000]], 0, 230_000)).toBe(120);
  });
  it('finds the service, and the longest name wins', () => {
    expect(findPage('Did Google Cloud Storage meet its SLA?')?.label).toBe('Google Cloud Storage');
    expect(findPage('AWS S3 last 30 days')?.label).toBe('Amazon S3');
    expect(findPage('Acme Hosting')).toBeNull();
  });

  const parts = { page: { name: 'GitHub' }, components: [{ id: 'pr', name: 'Pull Requests', showcase: true }, { id: 'git', name: 'Git Operations', showcase: true }] };
  const days = (outages: Record<string, object>) => Array.from({ length: 90 }, (_, i) => { const date = new Date(at('2026-10-01') + i * DAY).toISOString().slice(0, 10); return { date, outages: outages[date] ?? {} }; });
  it('says that the answer depends on the counting when a partial outage decides it', async () => {
    web([['components.json', parts], ['uptime_showcase', { timelines: { pr: { component: { name: 'Pull Requests' }, days: days({ '2026-12-10': { p: 6000 } }) }, git: { component: { name: 'Git Operations' }, days: days({}) } } }]]);
    const a = await ask('GitHub', 'last 30 days');
    expect(a).toMatchObject({ status: 'depends', compliant: null, sla_target_pct: 99.9, outage_minutes: { partial: 100 } });
    expect(a.uptime_pct as number).toBeGreaterThan(99.9); expect(a.uptime_if_partial_counts_fully_pct as number).toBeLessThan(99.9);
    expect(a.answer).toContain('It depends on how you count');
    expect(await ask('GitHub Git Operations', 'last 30 days')).toMatchObject({ status: 'met', compliant: true, uptime_pct: 100 });
    expect(await ask('GitHub', 'last 30 days, 99.99%')).toMatchObject({ status: 'missed', compliant: false, sla_source: 'the question' });
    expect(await ask('GitHub', 'December 2025')).toMatchObject({ status: 'record_too_short', uptime_pct: null });
    const year = await ask('GitHub', 'this year');
    expect(year.answer).toContain('90 days only');
  });
  it('does not round up to 100%', async () => {
    web([['components.json', parts], ['uptime_showcase', { timelines: { pr: { component: { name: 'Pull Requests' }, days: days({ '2026-12-10': { m: 2 } }) } } }]]);
    expect((await ask('GitHub Pull Requests', 'last 30 days')).uptime_pct).toBe(99.999);
  });

  const all = [{ id: 'a', name: 'API' }, { id: 'b', name: 'Web' }], w = { from: at('2026-12-01'), to: at('2026-12-31') };
  const change = (code: string, new_status: string) => ({ code, name: code, old_status: 'operational', new_status });
  it('follows a part through the updates of an incident', () => {
    const i = { name: 'x', impact: 'major', created_at: '2026-12-05T10:00:00Z', resolved_at: '2026-12-05T13:00:00Z', incident_updates: [
      { created_at: '2026-12-05T13:00:00Z', affected_components: [change('a', 'operational')] }, { created_at: '2026-12-05T11:00:00Z', affected_components: [change('a', 'partial_outage')] }, { created_at: '2026-12-05T10:00:00Z', affected_components: [change('a', 'major_outage')] }] };
    const none = { ...i, incident_updates: [{ created_at: '2026-12-05T10:00:00Z', affected_components: [] }] };
    const s = changes([i, none], all, w, at('2026-12-31'));
    expect(s.parts).toMatchObject([{ name: 'API', full: 3600, part: 7200 }, { name: 'Web', full: 0, part: 0 }]);
    expect(s.unnamed).toBe(1);
    // An open incident runs until now, and a list that was not read to its end shortens the period.
    const open = changes([{ ...i, resolved_at: null, incident_updates: [{ created_at: '2026-12-30T00:00:00Z', affected_components: [change('b', 'major_outage')] }] }], all, w, at('2026-12-31'), false);
    expect(open.parts[1]).toMatchObject({ full: 86_400 }); expect(open.from).toBe('2026-12-05'); expect(open.short).toBeTruthy();
  });
  it('gives the worst region of Google and Amazon, and does not call their small events an outage', () => {
    const g = google([{ begin: '2026-12-02T00:00:00Z', end: '2026-12-02T02:00:00Z', status_impact: 'SERVICE_OUTAGE', affected_products: [{ title: 'Google BigQuery' }], previously_affected_locations: [{ id: 'us-east1' }] }, { begin: '2026-12-03T00:00:00Z', end: '2026-12-03T01:00:00Z', status_impact: 'SERVICE_DISRUPTION', affected_products: [{ title: 'Google BigQuery' }], previously_affected_locations: [{ id: 'us-west1' }] }], 'Google BigQuery', w, NOW);
    expect(g!.parts).toMatchObject([{ name: 'us-east1', full: 7200 }, { name: 'us-west1', full: 0, slight: 3600 }]);
    const t = (s: string) => at(s) / 1000;
    const a = amazon({ 'multipleservices-us-east-1': [{ date: String(t('2026-12-04')), status: '3', event_log: [], impacted_service_status_changes: [{ service: 'ec2-us-east-1', current_status: '3', timestamp: at('2026-12-04T00:00:00Z') }, { service: 'ec2-us-east-1', current_status: '0', timestamp: at('2026-12-04T03:00:00Z') }, { service: 's3-us-east-1', current_status: '1', timestamp: at('2026-12-04T00:00:00Z') }] }], 'ec2-us-west-2': [{ date: '1', status: '1', event_log: [{ timestamp: t('2026-12-05'), status: '1' }, { timestamp: t('2026-12-05') + 60, status: '0' }] }] }, 'ec2', w, NOW);
    expect(a!.parts).toMatchObject([{ name: 'us-east-1', full: 10_800, slight: 0 }, { name: 'us-west-2', full: 0, slight: 60 }]);
  });
  it('gives no number without a record, and an error when the record is silent', async () => {
    web([]);
    expect(await ask('Acme Hosting', 'last 30 days')).toMatchObject({ status: 'not_covered', uptime_pct: null, compliant: null });
    web([['components.json', 500]]);
    await expect(ask('GitHub', 'last 30 days')).rejects.toThrow(/githubstatus/);
    await expect(ask('', 'last 30 days')).rejects.toThrow(/service/);
  });
  it('reads the pages that list impacts', async () => {
    web([['components.json', { components: [{ id: '01JVCV8YSWZFRSM1G5CVP253SK', name: 'Realtime' }] }], ['component_impacts', { component_impacts: [{ component_id: '01JVCV8YSWZFRSM1G5CVP253SK', start_at: '2026-12-10T00:00:00Z', end_at: '2026-12-10T10:00:00Z', status: 'degraded_performance' }] }]]);
    const a = await ask('OpenAI', 'last 30 days');
    expect(a).toMatchObject({ uptime_pct: 100, compliant: true, outage_minutes: { smaller: 600 } });
    expect(a.answer).toContain('10 hours of smaller trouble that the company does not call an outage');
  });

  // Each of these gave a confident wrong answer in the first version.
  const two = (pr: object[], git: object[]) => web([['components.json', parts], ['uptime_showcase', { timelines: { pr: { component: { name: 'Pull Requests' }, days: pr }, git: { component: { name: 'Git Operations' }, days: git } } }]]);
  it('is never "met" without a full record of the part', async () => {
    two([], days({}));
    expect(await ask('GitHub Pull Requests', 'last 30 days')).toMatchObject({ status: 'no_record', uptime_pct: null, compliant: null });
    expect(await ask('GitHub', 'last 30 days')).toMatchObject({ status: 'depends', compliant: null });
    two(days({}).filter((d) => d.date !== '2026-12-15'), days({}));
    expect((await ask('GitHub Pull Requests', 'last 30 days')).status).toBe('no_record');
  });
  it('compares a short record with the time that the whole period allows', async () => {
    two(days({ '2026-12-28': { m: 100 } }), days({}));
    expect(await ask('GitHub', 'this year')).toMatchObject({ status: 'depends', compliant: null });
    two(days({ '2026-12-28': { m: 50_000 } }), days({}));
    expect(await ask('GitHub', 'this year')).toMatchObject({ status: 'missed', compliant: false });
  });
  it('looks at every part for both ways of counting', async () => {
    two(days({ '2026-12-28': { p: 200 } }), days({ '2026-12-28': { m: 100 } }));
    expect(await ask('GitHub', '2026-12-28')).toMatchObject({ status: 'missed', service: 'GitHub' });
  });
  it('does not use a whole day for the last hour, and compares before it rounds', async () => {
    web([['components.json', parts], ['uptime_showcase', { timelines: { pr: { days: days({ '2026-12-29': { m: 600 } }) } } }], ['incidents.json', { incidents: [] }]]);
    expect(await ask('GitHub', 'last hour')).toMatchObject({ status: 'met', uptime_pct: 100 });
    two(days({ '2026-12-28': { m: 10 } }), days({}));
    expect(await ask('GitHub', 'last 90 days 99.9998%')).toMatchObject({ compliant: true, uptime_pct: 99.999 });
    two(days({}), days({}));
    expect((await ask('GitHub', 'last 30 days 100%')).answer).toContain('allows no time at all');
  });
  it('uses the old state when the first update is already the recovery', () => {
    const i = { name: 'x', impact: 'major', created_at: '2026-12-05T10:00:00Z', resolved_at: '2026-12-05T12:00:00Z', incident_updates: [{ created_at: '2026-12-05T12:00:00Z', affected_components: [{ code: 'a', name: 'a', old_status: 'major_outage', new_status: 'operational' }] }] };
    expect(changes([i], all, w, NOW).parts[0]).toMatchObject({ full: 7200 });
    expect(() => changes([{ ...i, created_at: 'soon' }], all, w, NOW)).toThrow(/time/);
    expect(() => changes([{ ...i, incident_updates: [{ created_at: '2026-12-05T12:00:00Z', affected_components: [change('a', 'on_fire')] }] }], all, w, NOW)).toThrow(/state/);
  });
  it('an outage of AWS without an end is still open, and a global one counts in each region', () => {
    const t = (s: string) => at(s) / 1000, e = (summary: string, status: string) => ({ summary, date: String(t('2026-03-01')), status, event_log: [{ timestamp: t('2026-12-01'), status }] });
    expect(amazon({ 'ec2-me-central-1': [e('Region Availability', '3')], 'ec2-us-east-1': [e('[RESOLVED] Error Rates', '1')] }, 'ec2', { from: at('2026-12-28'), to: at('2026-12-29') }, NOW)!.parts).toMatchObject([{ name: 'me-central-1', full: 86_400 }]);
    expect(amazon({ 'ec2-us-east-1': [] }, 'lambda', w, NOW)).toBeNull();
    const G = (id: string, begin: string, end: string) => ({ begin, end, status_impact: 'SERVICE_OUTAGE', affected_products: [{ title: 'Google BigQuery' }], previously_affected_locations: [{ id }] });
    expect(google([G('global', '2026-12-02T00:00:00Z', '2026-12-02T02:00:00Z'), G('us-east1', '2026-12-02T01:00:00Z', '2026-12-02T03:00:00Z')], 'Google BigQuery', w, NOW)!.parts.find((p) => p.name === 'us-east1')).toMatchObject({ full: 10_800 });
    expect(() => google([{}] as never, 'Google BigQuery', w, NOW)).toThrow(/new form/);
  });
  it('does not take another product or another month', async () => {
    expect(findPage('Google Cloud BigQuery')?.label).toBe('BigQuery');
    expect(findPage('AWS CloudFront')).toBeNull();
    expect(findPage('Did AWS keep its SLA in us-east-1 last month?')?.label).toBe('Amazon EC2');
    expect(findPage('ChatGPT')?.sla).toBeUndefined();
    const show = (t: string) => new Date(period(t, NOW).from).toISOString().slice(0, 10);
    expect(show('2025 Q3')).toBe('2025-07-01'); expect(show('last 1000 days')).toBe('2024-04-03');
    expect(period('May I check GitHub uptime?', NOW).assumed).toBe(true); expect(show('May 2026')).toBe('2026-05-01'); expect(show('in May')).toBe('2026-05-01');
    expect(() => period('2026-02-30', NOW)).toThrow(/date/);
    two(days({ '2026-12-10': { m: 30_000 } }), days({}));
    expect(await ask('GitHub', 'last 30 days, 49%')).toMatchObject({ sla_target_pct: 49, compliant: true });
    await expect(ask('GitHub', 'last 30 days, 150%')).rejects.toThrow(/percentage/);
  });
  it('does not follow a redirect of a page that the caller named', async () => {
    const seen: RequestInit[] = [];
    vi.stubGlobal('fetch', async (_: string, init: RequestInit) => { seen.push(init); return new Response('', { status: 302, headers: { location: 'http://169.254.169.254/' } }); });
    expect((await ask('status.acme-host.com', 'last 30 days')).status).toBe('not_covered');
    expect(seen).toHaveLength(1); expect(seen[0]!.redirect).toBe('manual');
  });
  it('second review: gaps at the edges, hidden parts, other providers', async () => {
    two(days({}).slice(0, -1), days({}).slice(0, -1));
    expect((await ask('GitHub', 'last 30 days')).compliant).toBeNull(); // noon in UTC, so today must be there
    const early = Date.parse('2026-12-29T05:00:00Z');
    const night = () => sla({ service: 'GitHub', period: 'last 30 days' }, new Map(), early), bars = ['uptime_showcase', { timelines: { git: { days: days({}).slice(0, -1) }, pr: { days: days({}).slice(0, -1) } } }] as [string, unknown];
    // The bars end the day before. Without the list of incidents, the five hours of today are unknown.
    expect(await night()).toMatchObject({ status: 'depends', compliant: null });
    web([['components.json', parts], bars, ['incidents.json', { incidents: [] }]]); expect(await night()).toMatchObject({ status: 'met' });
    web([['components.json', parts], bars, ['incidents.json', { incidents: [{ name: 'x', impact: 'critical', created_at: '2026-12-29T01:00:00Z', resolved_at: '2026-12-29T04:00:00Z', incident_updates: [{ created_at: '2026-12-29T01:00:00Z', affected_components: [change('pr', 'major_outage')] }] }] }]]); expect((await night()).compliant).not.toBe(true);
    two(days({ '2026-11-29': { m: 3600 } }), days({}));
    // The outage was that day, perhaps before the period began. So no "missed", and no "met" either.
    expect(await ask('GitHub', 'last 30 days')).toMatchObject({ status: 'depends', uptime_pct: 100, days: { from: '2026-11-30' } });
    const hidden = { components: [parts.components[1], { id: 'pr', name: 'Pull Requests', showcase: false }] }, line = ['uptime_showcase', { timelines: { git: { days: days({}) } } }] as [string, unknown];
    web([['components.json', hidden], line, ['incidents.json', { incidents: [{ name: 'x', impact: 'critical', created_at: '2026-12-05T10:00:00Z', resolved_at: '2026-12-05T13:00:00Z', incident_updates: [{ created_at: '2026-12-05T10:00:00Z', affected_components: [change('pr', 'major_outage')] }] }] }]]);
    expect(await ask('GitHub', 'last 30 days')).toMatchObject({ status: 'missed', service: 'GitHub' });
    const id = '01JVCV8YSWZFRSM1G5CVP253SK', io = (name: string, since: string) => web([['components.json', { components: [{ id, name }] }], ['component_impacts', { component_impacts: [], component_uptimes: [{ component_id: id, data_available_since: since }] }]]);
    io('Realtime', '2026-12-20T00:00:00Z'); expect(await ask('OpenAI', 'November 2026')).toMatchObject({ status: 'no_record', compliant: null });
    io('Conversations', '2024-01-01T00:00:00Z'); expect(await ask('OpenAI API', 'November 2026')).toMatchObject({ status: 'no_record' });
    const aws = (e: object) => web([['historyevents.json', { 'ec2-us-east-1': [{ date: String(at('2026-01-01') / 1000), status: '1', event_log: [] }, { date: String(at('2026-11-02') / 1000), event_log: [], ...e }] }]]);
    aws({ status: '3' }); expect(await ask('EC2 us-east-1', 'last month')).toMatchObject({ compliant: null });
    aws({ status: '3', summary: '[RESOLVED] x', event_log: [{ timestamp: at('2026-11-02') / 1000, status: '3' }] }); expect((await ask('EC2 us-east-1', 'last month')).answer).toContain('without its start or end');
    await expect(ask('EC2 us-central1', 'last month')).rejects.toThrow(/region/);
  });
});
