import { describe, expect, it } from 'vitest';
import { judge } from '../src/claims.ts';
import { titled } from '../src/index.ts';
import { daysLate } from '../src/many.ts';
import { allowedIn } from '../src/ports.ts';
import { session } from '../src/stock.ts';
import { fareTerms } from '../src/terms.ts';
import { compared } from '../src/twins.ts';
import { quotedBody } from '../src/words.ts';

describe('faults of the fourth set of unseen questions', () => {
  const cruise = (who: string, rule: string) => `I paid USD 450 for a cruise. ${who} because of fog. The fare terms say, 'Passenger cancellations incur a USD 90 penalty. ${rule}' How much should be returned?`;
  it('gives all money back when the operator cancels and the terms say so', () => {
    const a = fareTerms(cruise('The operator cancelled the sailing', 'Operator cancellations qualify for a full refund without deductions.')); expect(a).toMatchObject({ amount_back: 450 }); expect(a!.answer).toContain('$90.00 is for a passenger');
    expect(fareTerms(cruise('I cancelled the sailing', 'Operator cancellations qualify for a full refund without deductions.'))?.amount_back).not.toBe(450);
    expect(fareTerms(cruise('The operator cancelled the sailing', 'Operator cancellations do not qualify for a full refund.'))?.amount_back).not.toBe(450);
    for (const q of ['I paid $200 per passenger for three passengers. Operator cancellations qualify for a full refund. The operator cancelled. How much do I get back?', 'I paid $500. Operator cancellations qualify for a full refund only if made at least 48 hours before departure. The operator cancelled 12 hours before departure.', 'I paid $400 plus a $30 booking fee. Operator cancellations qualify for a full refund including booking fees. The operator cancelled. How much do I receive?', 'I paid a $200 deposit. The operator cancelled. Operator cancellations qualify for a full refund of the fare. How much is the full fare?', 'I paid $500. The operator cancelled because of bad weather. Operator cancellations caused by mechanical failure qualify for a full refund. How much do I get back?', "Operator cancellations don't qualify for a full refund. The operator cancelled. I paid $500. How much do I get back?", 'Ferry line cancellations qualify for a full refund. I paid $300. How much would I get back if the ferry line cancelled?'])
      expect(fareTerms(q)?.rules?.toString() ?? '').not.toMatch(/Operator cancellations/);
  });
  it('counts the days of delay from the event of the rule', () => {
    const q = (act: string, rule = 'within eight calendar days after installation') => `How many days late was the inspection? 'The inspector must examine the machinery ${rule}.' Installation occurred on 19 December 2026 and inspection on ${act}.`;
    expect(daysLate(q('29 December 2026'))).toMatch(/^2 days late\. The last day was 27 December 2026/);
    expect(daysLate(q('27 December 2026'))).toMatch(/^Not late: it was on the last day/); expect(daysLate(q('25 December 2026'))).toMatch(/^Not late: 2 days before/);
    expect(daysLate(q('29 December 2026', 'within eight business days after installation'))).toBeNull(); expect(daysLate(q('29 December 2026', 'within eight days after delivery'))).toBeNull();
    expect(daysLate(q('27 December 2026', 'within eight calendar days after installation, inclusive'))).toBeNull(); expect(daysLate('Inspection is required within eight days after installation. Installation was on 19 December 2026. Today is 29 December 2026 and inspection is still pending. How many days overdue is it?')).toBeNull();
    expect(daysLate('Payment is due within five days after delivery. Delivery was on 10 December 2026. Payment was attempted unsuccessfully on 14 December 2026. How many days late was payment?')).toBeNull();
    expect(daysLate('Inspection is required within eight calendar days after installation. Installation was on 19 December 2026. A reminder was sent on 29 December 2026. How many days late was inspection?')).toBeNull();
  });
  it('asks if the mark was reached, not if the forecast was close', () => {
    const s = { max: 18, min: 7, mm: 0, estimate: false, wet: false, snow: false, storm: false, fog: false };
    expect(judge('We packed for a predicted high of 19°C. Did the thermometer actually reach that mark?', s, 'NL')).toMatchObject({ verdict: 'missed' }); expect(judge('We packed for a predicted high of 18°C. Did it reach that mark?', s, 'NL')).toMatchObject({ verdict: 'came_true' });
    expect(judge('The forecast high was 19°C. Did it reach 25°C?', { ...s, max: 20 }, 'NL')?.say).not.toMatch(/^Yes, it reached/);
    expect(judge('The forecast high was 19°C. Was the forecast right?', s, 'NL')).toMatchObject({ verdict: 'came_true' });
  });
  it('finds the source by the label that the request names', () => {
    const a = compared("A magazine wants to reproduce this seed packet instruction as a quotation. Packet: 'Sow seeds outdoors only after the last frost.' Magazine: 'Sow seeds directly outdoors before the last frost.' What differs?");
    expect(a).toMatchObject({ verdict: 'altered', original_text: 'Sow seeds outdoors only after the last frost.' });
    expect(compared("Compare. North: 'Sow seeds outdoors only after the last frost.' South: 'Sow seeds directly outdoors before the last frost.'")).toBeNull();
    expect(compared('Original: ‘The workers’ wages will rise by 5%.’ Copy: ‘The workers’ wages will rise by 10%.’')).toBeNull();
  });
  it('takes the text in single curly quotation marks', () => { expect(quotedBody('Which phrases recur in this summary? ‘The tenant’s notice must be written and sent early.’ Count them.')).toBe('The tenant’s notice must be written and sent early.'); });
  it('reads a policy without the word port', () => { const p = allowedIn('It should provide NTP over UDP 123 exclusively. The report has 37/tcp open.'); expect(p?.list).toEqual(['123/udp']); expect(allowedIn('Do not expose TCP 22 only. Both SSH and HTTPS are required.')).toBeNull(); });
  it('names the day of the session and the holiday after it', () => { expect(session(Date.parse('2027-01-01T01:00:00Z')).words).toBe('the regular session of 2026-12-31 in New York is over, and the next day is a holiday without trading'); });
  it('puts the name of a work before a general word', () => {
    expect(titled('For a worksheet, locate a sentence naming the composer of The Four Seasons violin concertos.', ['composer'])).toEqual(['Four Seasons', 'composer']);
    expect(titled('What did the composer write in the year of the fire?', ['composer'])).toEqual(['composer']);
  });
});
