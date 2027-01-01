import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { amount, carrier, delivery, fare, returns, weight } from '../src/policies.ts';
const C = JSON.parse(readFileSync(new URL('../yaml/cities.json', import.meta.url), 'utf8')), now = Date.UTC(2026, 11, 30);

describe('/fare', () => {
  it('takes the longest name of a fare and gives its page', () => {
    expect(fare({ fare: 'Delta Main Classic, refundable?' }, now)).toMatchObject({ status: 'found', fare: 'Delta Air Lines Main Classic', refundable: false, sources: [expect.stringContaining('delta.com'), expect.any(String)] });
    expect(fare({ fare: 'JetBlue Main Base' }, now)).toMatchObject({ refundable: false, change_fee: 150 }); expect(fare({ fare: 'JetBlue Main' }, now)).toMatchObject({ change_fee: 0 });
  });
  it('gives no fee for a fare or an airline that we did not read', () => {
    expect(fare({ fare: 'Southwest' }, now)).toMatchObject({ status: 'several_fares', refundable: null }); expect(fare({ fare: 'fare basis QLX7NR' }, now)).toMatchObject({ status: 'not_known', change_fee: null });
    const r = fare({ fare: 'Ryanair Regular' }, now); expect(r).toMatchObject({ status: 'page_not_read', change_fee: null }); expect(r.answer).not.toContain('By law');
    expect(amount('EUR 75 per person')).toBe(75); expect(amount('Fee plus fare difference')).toBeNull();
  });
});
describe('/returns', () => {
  it('takes the window of the goods, and not the one for members', () => {
    expect(returns({ retailer: 'Best Buy, a TV bought 40 days ago' }, now)).toMatchObject({ return_window_days: 15, returnable: null, status: 'holiday_rule_decides' }); expect(returns({ retailer: 'LEGO set bought 1001 days ago' }, now)).toMatchObject({ returnable: false }); expect(returns({ retailer: 'Apple Gift Cards bought 2 days ago' }, now)).toMatchObject({ status: 'maybe_excluded', returnable: null }); expect(returns({ retailer: 'Costco TV, 80 days ago' }, now)).toMatchObject({ return_window_days: 90, returnable: true });
    expect(returns({ retailer: 'Can I return an Apple Watch to Target after 20 days?' }, now)).toMatchObject({ retailer: 'Target (US)', return_window_days: 14, returnable: null }); expect(returns({ retailer: 'IKEA UK' }, now)).toMatchObject({ retailer: 'IKEA (GB)' });
  });
  it('gives no number for a shop that we did not read', () => expect(returns({ retailer: 'Amazon' }, now)).toMatchObject({ verified: false, return_window_days: null }));
});
describe('/carrier and /delivery', () => {
  it('sends mail for the forces and embassies to USPS', () => { const at = (c: string, area: string) => carrier({ carrier: c, area }).serviceable; expect(at('FedEx Ground', 'US military APO/FPO address')).toBe(false); expect(at('FedEx Ground Economy', 'APO AE 09398')).not.toBe(false); expect(at('UPS', 'PO Box 12, Austin, Texas')).toBe(false); expect(at('UPS', 'PO boxes in Texas')).toBe(false); expect(at('UPS', 'apo ae 09012')).toBe(false); expect(carrier({ carrier: 'UPS', area: 'APO AE 09012, 100 kg' }).answer).not.toContain('Send it with USPS'); expect(at('UPS', 'Texas')).toBe(true); expect(carrier({ carrier: 'Evri', area: 'Isle of Wight, United Kingdom' }).answer).toContain('£2.99'); expect(at('UPS', 'DPO AE 09870')).toBe(false); expect(at('USPS', 'APO AE 09398')).toBe(true); expect(at('any', 'APO AE 09398')).toBe(true); expect(at('any', 'APO AE 09398, 1000 kg')).toBe(false); expect(at('ImaginaryShip', 'APO AE')).toBeNull(); });
  it('does not say no for a border when only the pages about parcels at home were read', () => {
    const at = (c: string, area: string) => carrier({ carrier: c, area }); expect(at('UPS', 'Paris, France')).toMatchObject({ status: 'page_not_read', serviceable: null }); expect(at('PostNL', 'Germany')).toMatchObject({ serviceable: null });
    expect(at('UPS', 'Hawaii').services).not.toContain('UPS 3 Day Select'); expect(at('UPS', 'Texas').services).toContain('UPS 3 Day Select');
    expect(delivery({ carrier: 'UPS 3 Day Select', route: 'Texas to Hawaii' }).transit_days_min).toBeNull(); expect(delivery({ carrier: 'UPS 3 Day Select', route: '10001 to 96815' }).transit_days_min).toBeNull(); expect(delivery({ carrier: 'UPS Next Day Air Saver', route: 'California' }).transit_days_min).toBeNull(); expect(at('Royal Mail 1st Class', 'United Kingdom, 500 kg').serviceable).toBe(false); /* its page gives 20 kg */
    expect(delivery({ carrier: 'Royal Mail Tracked 48', route: 'SW1A 1AA to M1 1AE' })).toMatchObject({ transit_days_min: 2, transit_days_max: 3 });
  });
  it('checks the country, the weight and the goods', () => {
    const at = (c: string, a: string) => carrier({ carrier: c, area: a }, C, now); expect(at('USPS', 'Anchorage, AK 99501')).toMatchObject({ serviceable: true }); expect(at('Evri', 'Paris, France')).toMatchObject({ serviceable: false });
    expect(at('Canada Post', 'M5V 3L9, 35 kg')).toMatchObject({ serviceable: false }); expect(at('USPS', 'lithium battery to Denver, Colorado')).toMatchObject({ serviceable: null }); expect(at('FedEx', '90210')).toMatchObject({ status: 'page_not_read', serviceable: null });
    expect(weight('a 10 lb box')).toBeCloseTo(4.536, 3); expect(at('USPS Ground Advantage 70.05 lb', '10001')).toMatchObject({ serviceable: false }); expect(at('AcmeXYZ', '10001')).toMatchObject({ status: 'carrier_not_known', serviceable: null }); expect(at('USPS Priority Mail', 'France to United States')).toMatchObject({ serviceable: false }); expect(at('any carrier', '10001')).toMatchObject({ serviceable: true });
  });
  it('gives the published days, and never the slot of one order', () => {
    const at = (c: string, r: string) => delivery({ carrier: c, route: r }, C, now); expect(at('USPS Priority Mail', 'New York to Los Angeles')).toMatchObject({ transit_days_min: 2, transit_days_max: 3, is_estimate: true });
    expect(at('USPS Priority Mail', '10001 to Unknownville')).toMatchObject({ status: 'place_not_found', transit_days_max: null }); expect(at('Japan Post EMS', 'Tokyo to New York')).toMatchObject({ transit_days_max: 4 }); expect(at('FedEx Ground', 'Dallas to Miami')).toMatchObject({ transit_days_min: 1, transit_days_max: 5 }); expect(at('any', 'delivery window for order #48213')).toMatchObject({ status: 'private_order', transit_days_max: null });
  });
});

it('reads the days from the name of a service whose pages we could not read', () => {
  expect(delivery({ carrier: 'FedEx 3 Day Freight', route: 'Miami, FL -> Boston, MA' })).toMatchObject({ status: 'by_name', transit_days_max: 3 }); expect(delivery({ carrier: 'FedEx 2Day', route: 'Miami, FL -> Boston, MA' })).toMatchObject({ status: 'published', transit_days_max: 2 });
  expect(delivery({ carrier: 'FedEx', route: 'Miami, FL -> Boston, MA' }).status).toBe('page_not_read');
});
it('knows the rules of two railways, and brings no law for flights', () => {
  const s = fare({ fare: 'Smart EX, can I change the train after a delay?' }, now); expect(s).toMatchObject({ status: 'found', change_allowed: true, change_fee: 0 }); expect(s.answer).not.toContain('By law'); expect(s.answer).toContain('page of the railway');
  expect(fare({ fare: 'Deutsche Bahn Super Sparpreis' }, now)).toMatchObject({ fare: 'Deutsche Bahn Super Sparpreis', refundable: false, change_allowed: false }); expect(fare({ fare: 'DB Sparpreis' }, now)).toMatchObject({ fare: 'Deutsche Bahn Sparpreis', change_fee: 10 });
  expect(fare({ fare: 'Deutsche Bahn Super Saver Fare' }, now)).toMatchObject({ fare: 'Deutsche Bahn Super Sparpreis' }); expect(fare({ fare: 'Alaska Airlines' }, now)).toMatchObject({ status: 'several_fares' });
});
it('keeps two sellers and two names apart', () => {
  const a = fare({ fare: 'Compare JetBlue Main and Deutsche Bahn Sparpreis' }, now); expect(a.status).toBe('several_fares'); expect(a.answer).toContain("JetBlue Main: "); expect(a.answer).toContain("Deutsche Bahn Sparpreis: "); expect(a.answer).not.toContain('sells 5'); const b = fare({ fare: 'Condor Zero and airBaltic FLEX' }, now); expect(b.rules).toHaveLength(2); expect(b.answer).not.toContain('Condor Economy Flex'); expect(fare({ fare: 'SmartEX and Deutsche Bahn Sparpreis' }, now).answer).not.toContain('Name the fare');
  expect(fare({ fare: 'Compare Deutsche Bahn Super Sparpreis and Sparpreis' }, now)).toMatchObject({ status: 'several_fares' }); expect(fare({ fare: 'Delta Main Classic' }, now)).toMatchObject({ status: 'found' }); expect(fare({ fare: 'Compare Main on JetBlue with Basic on Southwest' }, now).answer).toMatch(/JetBlue Main: .*Southwest Airlines Basic: /);
});

it('counts with the holiday rule when the day of the purchase is inside it', () => {
  const t = Date.parse('2026-12-31T10:00:00Z'), a = returns({ retailer: 'Best Buy. How long do I have to return a laptop that I bought on 20 December 2026?' }, t);
  expect(a).toMatchObject({ status: 'inside_window', returnable: true, last_day: '2027-01-15' }); expect(a.answer).toMatch(/^You can return it until 2027-01-15/);
  // The normal window can be the longer one, and a purchase before the holidays keeps the normal rule.
  expect(returns({ retailer: 'GameStop game bought on 20 November 2026' }, t)).toMatchObject({ last_day: '2027-01-09' });
  expect(returns({ retailer: 'Marks & Spencer coat bought on 30 December 2026, can I return it?' }, t)).toMatchObject({ last_day: '2027-01-27' });
  expect(returns({ retailer: 'Dell.com laptop bought on 20 December 2026, delivered on 30 December 2026' }, t)).toMatchObject({ last_day: '2027-01-29' });
  expect(returns({ retailer: 'Marks & Spencer sale coat bought on 10 November 2026' }, t).last_day).toBeUndefined();
  expect(returns({ retailer: 'Best Buy laptop bought on 1 October 2026' }, t).last_day).toBeUndefined();
  expect(returns({ retailer: 'Best Buy laptop bought on 20 December 2026' }, Date.parse('2027-01-20T00:00:00Z'))).toMatchObject({ returnable: false, status: 'outside_window' });
});
