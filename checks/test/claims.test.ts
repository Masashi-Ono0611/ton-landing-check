import { expect, it } from 'vitest';
import { judge, plan } from '../src/claims.ts';
import { upptime } from '../src/upptime.ts';

const S = { max: 16, min: 9, mm: 0.6, estimate: true, wet: true, snow: false, storm: false, fog: false };
const v = (q: string, s = S, cc = 'AU') => judge(q, s, cc)?.verdict ?? null;
it('compares the forecast in the question with the record', () => {
  expect(judge('The forecast for Sydney on 2025-08-08 called for a high of 20°C. Did it verify?', S, 'AU')).toEqual({ verdict: 'missed', say: 'No, the forecast did not come true: the forecast high was 20°C and the recorded high was 16°C, so the forecast was 4°C too high. We count it as right within 2°C for a temperature.' });
  expect(v('Forecast said high 17 and low 9 in Sydney on August 8, 2025')).toBe('came_true'); expect(v('Forecast: high of 17C, low 3C')).toBe('partly'); expect(v('It was forecast to be between 8 and 17°C')).toBe('came_true');
  expect(v("Yesterday's forecast called for 12 mm of rain in Lisbon: what did stations record?")).toBe('missed'); expect(v('forecast 0.02 inches of rain')).toBe('came_true'); expect(v('the forecast was dry, was it right?')).toBe('missed'); expect(v('Did the predicted rain arrive on 8 August 2025?')).toBe('came_true');
  expect(v('forecast had an 80% chance of rain')).toBe('came_true'); expect(v('forecast had a 50% chance of rain')).toBe('cannot_say'); expect(v('snow was forecast')).toBe('missed'); expect(v('forecast sunny', { ...S, wet: false, mm: 0 })).toBe('cannot_say');
  expect(v('forecast high 61F', S, 'US')).toBe('came_true'); expect(v('forecast high of 61 degrees', S, 'US')).toBe('came_true'); expect(v('forecast high of 20C, within 5 degrees')).toBe('came_true');
  expect(v('The forecast said no snow')).toBe('came_true'); expect(v('The forecast predicted 80% humidity')).toBeNull(); expect(v('snow was forecast', { ...S, wet: false, mm: 0.4 })).toBe('cannot_say');
  expect(v('What was the weather in Sydney on 2025-08-08?')).toBeNull(); expect(v('Did the forecast for Sydney on 2025-08-08 verify?')).toBeNull();
});
it('answers the plain question about a forecast first', () => {
  const a = { max: 11.1, min: -1, mm: 0, chance: null, sky: 'fog', wind: 16.2, gust: null };
  expect(plan('Will it rain in Madrid tomorrow?', a, 'ES')).toBe('It stays mostly dry: about 0 mm. '); expect(plan('Will it drop below 0°C?', a, 'ES')).toBe('Yes, it falls below 0°C: the low is -1°C. '); expect(plan('Will it get above 20 degrees and freeze?', a, 'ES')).toBe('No, it does not get above 20°C: the high is 11.1°C. Yes, it freezes: the low is -1°C. ');
  expect(plan('Will it get above 20°C?', { ...a, max: 20 }, 'ES')).toContain('No, it does not get above'); expect(plan('Will it reach 20°C?', { ...a, max: 20 }, 'ES')).toContain('Yes, it gets to 20°C'); expect(plan('Will winds stay below 20 km/h?', { ...a, wind: 20 }, 'ES')).toContain('just reaches');
  expect(plan('Can I fly a drone if winds must stay under 20 km/h?', a, 'ES')).toBe('The wind stays below 20 km/h: up to 16.2 km/h. '); expect(plan('Weather in Madrid over the next 24 hours', a, 'ES')).toBe('');
});

it('adds the minutes of outage of an Upptime record', async () => {
  const NOW = Date.parse('2026-12-30T18:00:00Z'), site = { name: 'Other', url: 'https://other.example', uptime: '99%', dailyMinutesDown: { '2025-03-01': 526, '2026-12-30': 60 } };
  const ask = (q: Record<string, string>, sites: unknown = [site], n = Math.random()) => upptime({ service: `acme/status${n}`, period: '', target: '', question: '', ...q }, new Map([[`upptime acme/status${n}`, Promise.resolve(sites)]]), NOW);
  expect(await ask({ period: '2025', target: '99.9' })).toMatchObject({ status: 'missed', compliant: false, uptime_pct: 99.8999 });
  expect(await ask({ period: 'calendar-year-lookback' })).toMatchObject({ status: 'measured_without_target', period: 'the last 365 days', uptime_pct: 99.989 });
  expect(await ask({ period: 'last hour' })).toMatchObject({ status: 'too_short' }); expect(await ask({ question: 'Did missing.example meet its SLA?' })).toMatchObject({ status: 'not_covered' });
  expect(await ask({}, [{ name: 'Other', url: 'https://other.example', uptime: '95%' }])).toBeNull(); expect(await upptime({ service: 'GitHub Actions', period: '', target: '', question: 'and/or anything' }, new Map(), NOW)).toBeNull();
});
