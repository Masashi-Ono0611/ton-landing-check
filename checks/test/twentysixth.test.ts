import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { appliance } from '../src/briefs.ts';
import { plan } from '../src/claims.ts';
import { carrier } from '../src/policies.ts';
import { certRule, mailParts } from '../src/rules.ts';

const C = JSON.parse(readFileSync(new URL('../yaml/cities.json', import.meta.url), 'utf8')), now = Date.UTC(2027, 0, 1);
describe('the rule of the asker comes first', () => {
  it('for a certificate', () => {
    const a = { status: 'valid', certificate_valid: true, days_remaining: 86, issuer: "Let's Encrypt, YE2", answer: 'x' };
    expect(certRule("At least 45 days left and an issuer that is not Let's Encrypt?", a)).toMatchObject({ rule_passed: false }); expect(certRule('Does it have at least 45 days left?', a)).toMatchObject({ rule_passed: true }); expect(certRule('Does it have at least 90 days left?', a).answer).toMatch(/^It does not pass your rule: 86 days/); expect(certRule('Is it valid?', a).answer).toBe('x');
  });
  it('for a mail domain', () => {
    const a = { status: 'protected', lookup_ok: true, dmarc_policy: 'quarantine', spf_record: 'v=spf1 ~all', receives_mail: true, answer: 'x' };
    expect(mailParts('Is DMARC at reject, does SPF exist and does it have MX records?', a).answer).toBe('In short: DMARC is not at reject but at quarantine; SPF exists; it has a mail server (MX). x'); expect(mailParts('Can it be spoofed?', a).answer).toBe('x');
  });
  it('for a whole day', () => {
    const d = { max: 16, min: 7, mm: 0.4, chance: null, sky: null, wind: 10, gust: null };
    expect(plan('We need at least 8 degrees Celsius all day and less than 2 mm of rain.', d, 'PT')).toMatch(/^No, it does not stay at 8°C or more: the low is 7°C\. The rain stays under 2 mm/); expect(plan('Will it be at least 8 degrees tomorrow?', d, 'PT')).toMatch(/^Yes, it gets to 8°C/);
  });
  it('for a parcel over the limit of Royal Mail', () => {
    const heavy = carrier({ carrier: 'Royal Mail', area: 'London to Leeds', question: 'A 32 kg box of 100 x 60 x 50 cm' }, C, now); expect(heavy).toMatchObject({ status: 'not_served', max_weight_kg: 20 }); expect(heavy.answer).not.toMatch(/freight/); expect(carrier({ carrier: 'Royal Mail', area: 'London to Leeds', question: 'A 15 kg box of 50 x 40 x 40 cm' }, C, now)).toMatchObject({ status: 'served' });
  });
  it('for a machine that runs all year', () => { expect(appliance('Our server draws 450 W all year at 0.28 euros per kWh. What does it cost per month and per year?')).toMatchObject({ price: 1103.76, price_per_month: 91.98 }); expect(appliance('A fridge of 90 W runs all year at 0.30 euros per kWh. Cost?')).toMatchObject({ price: 236.52 }); });
});
