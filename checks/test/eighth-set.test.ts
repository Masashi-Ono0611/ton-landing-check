import { expect, it } from 'vitest';
import { after } from '../src/asks.ts';
import { scope } from '../src/compare.ts';
import { toUs } from '../src/words.ts';
import { inUtc } from '../src/lock.ts';
import { allowedIn } from '../src/ports.ts';
import { firmIn } from '../src/registry.ts';

/** Faults that the eighth set of new questions showed. */
it('reads the time of a country with one zone', () => {
  expect(inUtc('Held until 18:10 Nepal time on 1 January 2027, and the fare until 17:40 local time.')).toContain('18:10 Kathmandu time');
  expect(inUtc('Held until 18:10 Nepal time on 1 January 2027, and the fare until 17:40 local time.')).toContain('17:40 Kathmandu time');
  expect(inUtc('Held until 12:00 New Zealand Standard Time.')).not.toContain('Auckland');
  expect(inUtc('Held until 18:10 Martian time.')).toBe('Held until 18:10 Martian time.');
});
it('reads a policy that approves two services on their ports', () => {
  const p = allowedIn('The host is approved for HTTPS on TCP 443 and metrics collection on TCP 9090. It reads 443/tcp open https, 9090/tcp open prometheus, 3000/tcp open grafana. Which service falls outside the approved configuration?')!;
  expect(p.fits({ port: 9090, proto: 'tcp' } as never)).toBe(true); expect(p.fits({ port: 3000, proto: 'tcp' } as never)).toBe(false);
  expect(allowedIn('Not approved for SMB on TCP 445. Which port is outside the rules?')).toBeNull();
});
it('finds one company with its legal form', () => {
  expect(firmIn('A Belgian vendor application lists Etablissementen Franz Colruyt NV and VAT number BE0403170701.')).toBe('Etablissementen Franz Colruyt NV');
  expect(firmIn('Is it Alpha Tools GmbH or Beta Tools GmbH?')).toBeNull(); expect(firmIn('Is BE0403170701 valid?')).toBeNull();
});
it('says what the notes of a parcel and the limit of a permit show', () => {
  const a = { status: 'x', source: 's', as_of: '2027-01-01T00:00:00Z', answer: 'The number is well formed.' };
  expect(after('/parcel', 'The scans show acceptance on 21 December and damage reported on 29 December. What shipment status is supported?', a).answer).toMatch(/^By your notes the parcel has a problem on its way: "damage reported" on 29 December/);
  expect(after('/parcel', 'The scans show no damage reported. What shipment status is supported?', a).answer).toBe(a.answer);
  for (const t of ['The carrier ruled out damage. The parcel is in transit. What is its status?', 'I ask if it was lost. It is in transit. What is its status?', 'It was marked as lost on 3 December and delivered on 5 December. What is its status?']) expect(after('/parcel', t, a).answer).not.toContain('a problem on its way');
  expect(after('/tx-risk', 'An ERC-20 permit gives unlimited access. The signature can be submitted for another thirty days. Is it safe?', a).answer).toContain('not the life of the allowance');
});
it('tells that shared words do not show the order of steps', () => {
  expect(scope('Add salt before stirring', 'Stirring before adding salt')).toContain('does not see the order');
  expect(scope('All first-class passengers receive meals.', 'Some first-class passengers receive meals.')).not.toContain('order of steps');
  expect(scope('All applicants must register first.', 'Every applicant must register first.')).toBe('');
});
it('knows a question to us from a part of the work', () => {
  expect(toUs('Can this packing plan be accepted? Brief: divide 257 brochures among 12 volunteers.')).toBe(true);
  expect(toUs('List the inspection results and determine whether the shipment can be accepted.')).toBe(false);
  expect(toUs('Is the supplier approved? Answer this question and provide the supplier name.')).toBe(false);
});
