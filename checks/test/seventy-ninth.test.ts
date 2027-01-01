import { expect, test } from 'vitest';
import { challengeOpen } from '../src/changes.ts';
import { besides } from '../src/index.ts';
import { parcel } from '../src/parcel.ts';

test('the town that is meant', () => { const a = besides("We planned a walking holiday in central Lisbon's neighbouring country, specifically Valencia, Spain, using a forecast high of 30°C for 22 June 2025. How accurate was that forecast?"); expect(a).toContain('Valencia, Spain'); expect(a).not.toContain('Lisbon'); expect(besides('How warm was it in Lisbon and in Valencia, Spain?')).toContain('Lisbon'); });
test('a photograph in a mirror', () => { expect(challengeOpen("A self-service equipment library requires liveness of at least 0.91 and facial similarity of at least 0.89. The borrower scored 0.95 and 0.93, but mandatory capture screening detected a photograph reflected in a mirror. Should automatic checkout proceed?")).toMatchObject({ verified: false }); });
test('a departure by road', () => { expect(String(parcel({ tracking_number: "An express postal item numbered EE123456785IT was accepted on 27 December 2026. On 30 December the airline cancelled its flight, and on 31 December the postal operator confirmed departure by road instead. Does the checksum pass, and what progress is established?", carrier: '' }).answer)).toContain('on the way again'); });
