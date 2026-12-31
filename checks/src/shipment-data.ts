/** Published shares of late arrivals. Every figure was read on its page on 2026-12-30. Where no figure was found, the text says that the start is ours. */
export type Mode = 'ocean' | 'parcel' | 'air' | 'road' | 'rail' | 'local' | 'unknown';
export type Base = { late: number; what: string; say: string; url: string | null; advice: string; measured: boolean };
export const MODES: [Mode, RegExp][] = [
  ['ocean', /\b(?:containers?|[A-Z]{3}[UJZ]\d{7}|reefers?|overseas|short[ -]sea|ferr(?:y|ies)|ro-?ro|bulk (?:carrier|grain|vessel)|ocean|sea ?freight|vessels?|(?:by|the|a|this|cargo|container|feeder) ship|sail(?:s|ed|ing)?|FCL|LCL|TEUs?|port of|bill of lading|maersk|MSC|CMA CGM|hapag|cosco|evergreen|ONE line|wan hai|ZIM|HMM|yang ming)\b/i],
  ['air', /\b(?:air ?(?:freight|cargo|waybill)|AWB|by air|flights?|flown)\b/i],
  ['rail', /\b(?:rail|train|intermodal)\b/i],
  ['parcel', /\b(?:parcels?|packages?|UPS|FedEx|USPS|DHL|postal|courier|mail(?:er|ed)?|1Z[0-9A-Z]{16})\b/i],
  ['road', /\b(?:trucks?|trucking|LTL|FTL|truckload|lorry|lorries|road|drayage|hauler)\b/i],
];
const SEA = 'https://www.sea-intelligence.com/press-room/432-global-schedule-reliability-improves-marginally-in-nov-2026', PEAK = 'https://www.freightwaves.com/?p=569371', FLY = 'https://airportpace.com/reports/october-2026-flights/';
const OCEAN = 'Take a buffer of about a week at the port of arrival, and ask the line for the newest arrival time.', PARCEL = 'The tracking page of the carrier has the real position.', OWN = 'Ask the carrier for its own on-time share on this lane.';
export const BASE: Record<Mode, Base> = {
  ocean: { late: 0.52, what: 'container ships', say: 'in November 2026, 48.2% of container ships came on time in the count of Sea-Intelligence, so about 52% were late, by 5.86 days on average.', url: SEA, advice: OCEAN, measured: true },
  parcel: { late: 0.05, what: 'US parcels in December', say: 'in December 2025, 94.1% (USPS) to 97.2% (UPS) of US parcels came on time in the count of ShipMatrix, so about 5% were late.', url: PEAK, advice: PARCEL, measured: true },
  air: { late: 0.2, what: 'US flights', say: 'in October 2026, 80% of US passenger flights landed on time. We found no public figure for air cargo, so this stands in for it.', url: FLY, advice: OWN, measured: true },
  road: { late: 0.15, what: 'trucks', say: 'we found no public on-time figure for trucks, so the start of 15% is our own assumption.', url: null, advice: OWN, measured: false },
  rail: { late: 0.25, what: 'rail freight', say: 'we found no public on-time figure for rail freight, so the start of 25% is our own assumption.', url: null, advice: OWN, measured: false },
  local: { late: 0.1, what: 'a short local delivery', say: 'we found no public on-time figure for local deliveries, so the start of 10% is our own assumption.', url: null, advice: 'Call the shop to hear if it is ready.', measured: false },
  unknown: { late: 0.2, what: 'a shipment of unknown transport', say: 'your text does not say how the goods travel, so the start of 20% is our own assumption.', url: null, advice: 'Say if it goes by ship, air, truck or parcel service, and the number becomes much better: container ships are late about ten times as often as parcels.', measured: false },
};
/** The share of one carrier, when the same page gives it. */
export const CARRIERS: { mode: Mode; re: RegExp; name: string; ok: number }[] = [
  { mode: 'ocean', re: /\bmaersk\b/i, name: 'Maersk', ok: 61.0 }, { mode: 'ocean', re: /\bhapag/i, name: 'Hapag-Lloyd', ok: 54.9 }, { mode: 'ocean', re: /\bMSC\b/, name: 'MSC', ok: 51.9 }, { mode: 'ocean', re: /\bCMA[ -]?CGM\b/i, name: 'CMA CGM', ok: 51.2 }, { mode: 'ocean', re: /\bwan hai\b/i, name: 'Wan Hai', ok: 23.8 },
  { mode: 'parcel', re: /\bUPS\b|\b1Z[0-9A-Z]{16}\b/i, name: 'UPS', ok: 97.2 }, { mode: 'parcel', re: /\bfedex\b/i, name: 'FedEx Express', ok: 95.3 }, { mode: 'parcel', re: /\bUSPS\b/i, name: 'USPS', ok: 94.1 },
];
export const HOLIDAYS: { name: string; from: string; to: string; step: number; why: string; lands?: string[]; modes?: Mode[]; url?: string }[] = [
  { name: 'New Year holidays', from: '2026-12-28', to: '2027-01-04', step: 0.2, why: 'many offices, warehouses and customs brokers are closed or work short hours' },
  { name: 'rush before Lunar New Year', from: '2027-01-08', to: '2027-02-04', step: 0.4, why: 'China closes from 5 to 13 February 2027, and many factories stop earlier', lands: ['CN', 'HK'], url: 'https://www.news.cn/politics/20261105/f90cd6ad4df94ab4833b141e52ccfc13/c.html' },
  { name: 'Lunar New Year', from: '2027-02-05', to: '2027-02-28', step: 0.8, why: 'China closes from 5 to 13 February 2027, and factories need time to restart', lands: ['CN', 'HK'], url: 'https://www.news.cn/politics/20261105/f90cd6ad4df94ab4833b141e52ccfc13/c.html' },
];
/** Ferries and short sea lanes: no port change and few calls, so the figure of the big container lines does not fit. */
export const SHORT_SEA: Base = { late: 0.2, what: 'ferries and short sea ships', say: 'we found no public on-time figure for ferries and short sea ships, so the start of 20% is our own assumption: they run often, on fixed times, with no change of ship.', url: null, advice: 'Ask the ferry line for the next sailing.', measured: false };
/** What usually makes this kind of transport late. */
export const CAUSES: Record<Mode, string[]> = {
  ocean: ['queues at the port', 'a missed change of ship', 'customs holds', 'bad weather at sea'], parcel: ['a missed sort or scan', 'bad weather at a hub', 'a wrong address'], air: ['too little cargo space', 'missed connections', 'customs papers'],
  road: ['traffic and road works', 'waiting time at the dock', 'bad weather'], rail: ['track works', 'waiting time at the terminal', 'lack of trucks for the last part'], local: ['the shop has it out of stock', 'an order or a prescription needs a check', 'no driver is free'], unknown: ['the carrier and the lane', 'customs, if it crosses a border', 'the weather'],
};
/** What the kind of goods adds. */
export const GOODS: [RegExp, string][] = [
  [/\bfurniture|\bsofas?\b|\bwood(?:en)?\b/i, 'furniture is bulky, often shares a container with other loads, and its wood packaging must meet the ISPM 15 rule at customs'],
  [/\b(?:reefers?|perishables?|fresh|frozen|chilled|fruit|seafood|flowers|cold chain)\b/i, 'cooled goods need a plug at each port and often a health check, and a short delay can spoil them'],
  [/\b(?:vaccines?|pharma\w*|medicines?|insulin)\b/i, 'medicines need a steady temperature and import papers'],
  [/\b(?:lithium|batter(?:y|ies)|hazmat|dangerous goods|chemicals?)\b/i, 'dangerous goods need extra papers, and a carrier can refuse or delay them'],
  [/\b(?:oversized?|heavy lift|machinery|project cargo|turbines?)\b/i, 'large machines need special lifts and permits'],
];
