import { UpstreamError, clean, type Answer } from './errors.ts';
import { address, inside, num } from './ip.ts';
import { EDGE } from './ports.ts';

/*
 * Where an IP address is, from the free DB-IP tables (CC BY 4.0). scripts/geo.ts cuts them into files of 4,000 ranges, so one
 * answer reads four small files of our own and asks nobody else about the address.
 */
type Index = { month: string; c4: string[]; c6: string[]; a4: string[]; a6: string[] };
export type File = (name: string) => Promise<string>;
const value = (s: string) => { let n = 0n; for (const c of s) n = n * 36n + BigInt(parseInt(c, 36)); return n; };
/** The last start that is not above the address. */
function at<T>(all: T[], start: (x: T) => bigint, n: bigint): number { let a = 0, b = all.length; while (a < b) { const m = (a + b) >> 1; if (start(all[m]!) <= n) a = m + 1; else b = m; } return a - 1; }
/** The cells of the range that holds the address. */
export async function row(file: File, kind: string, starts: string[], n: bigint): Promise<string[] | null> {
  const i = at(starts, value, n); if (i < 0) return null;
  const text = await file(`${kind}-${i}.txt`), cut = text.indexOf('\n\n'); if (cut < 0) throw new UpstreamError('a damaged table of addresses');
  const rows = text.slice(cut + 2).split('\n'), k = at(rows, (r) => value(r.slice(0, r.indexOf(' '))), n); if (k < 0) return null;
  return text.slice(0, cut).split('\n')[Number(rows[k]!.split(' ')[1])]!.split('\t');
}
/** The root servers of the domain name system: letter, address and who runs it, from root-servers.org. Each address answers from many places. */
const ROOTS = 'A 198.41.0.4 Verisign|B 170.247.170.2 USC-ISI|C 192.33.4.12 Cogent|D 199.7.91.13 the University of Maryland|E 192.203.230.10 NASA|F 192.5.5.241 Internet Systems Consortium|G 192.112.36.4 the US Department of Defense|H 198.97.190.53 the US Army|I 192.36.148.17 Netnod|J 192.58.128.30 Verisign|K 193.0.14.129 RIPE NCC|L 199.7.83.42 ICANN|M 202.12.27.33 the WIDE Project'.split('|').map((x) => { const [a, ip, ...who] = x.split(' '); return [ip!, `${a}-root, a root server of the domain name system run by ${who.join(' ')}`] as const; });
/** One address of these services answers from many cities at once. */
const EVERYWHERE = new Map(([['8.8.8.8', 'Google Public DNS'], ['8.8.4.4', 'Google Public DNS'], ['1.1.1.1', 'the public DNS of Cloudflare'], ['1.0.0.1', 'the public DNS of Cloudflare'], ['9.9.9.9', 'the public DNS of Quad9'], ['208.67.222.222', 'the public DNS of OpenDNS'], ['208.67.220.220', 'the public DNS of OpenDNS'], ['2001:4860:4860::8888', 'Google Public DNS'], ['2606:4700:4700::1111', 'the public DNS of Cloudflare'], ['2606:4700:4700::1001', 'the public DNS of Cloudflare'], ['2001:4860:4860::8844', 'Google Public DNS'], ['2620:fe::fe', 'the public DNS of Quad9'], ...ROOTS] as const).map(([ip, name]) => [num(ip)!.n, name] as const));
let names: Intl.DisplayNames | null = null;

export async function geo(q: { ip: string }, file: File, now = Date.now()): Promise<Answer> {
  const { at: a, plain, special } = address(q.ip), as_of = new Date(now).toISOString(), empty = { country: null, country_code: null, region: null, city: null, latitude: null, longitude: null, isp: null, asn: null };
  if (special) return { ip: plain, status: 'not_public', ...empty, source: 'the IANA registry of special addresses', as_of, answer: `${plain} has no place on a map: it is ${special}.` };
  const index = JSON.parse(await file('index.json')) as Index, v = a.bits === 32 ? 4 : 6;
  const [place, net] = await Promise.all([row(file, `c${v}`, index[`c${v}`], a.n), row(file, `a${v}`, index[`a${v}`], a.n)]);
  const source = `IP Geolocation by DB-IP (https://db-ip.com), CC BY 4.0, tables of ${index.month}`, isp = clean(net?.[1] ?? '', 80) || null, asn = Number(net?.[0]) || null, by = isp ? ` The network is ${asn ? `AS${asn}, ` : ''}${isp.replace(/\.$/, '')}.` : '';
  const [cc = '', region = '', city = '', lat = '', lon = ''] = place ?? [];
  if (!/^[A-Z]{2}$/.test(cc) || cc === 'ZZ') return { ip: plain, status: 'unknown', ...empty, isp, asn, source, as_of, answer: `No place is known for ${plain}. The tables hold no country for this range, which is normal for an address that nobody uses in public.${by}` };
  names ??= new Intl.DisplayNames(['en'], { type: 'region' });
  const country = names.of(cc) ?? cc, some = EVERYWHERE.get(a.n) ?? (EDGE.some((c) => inside(a, c)) ? 'on the edge network of Cloudflare' : asn === 54113 ? 'on the delivery network of Fastly' : null), spot = [city, region === city ? '' : region, country].filter(Boolean).join(', ');
  return { ip: plain, status: 'located', country, country_code: cc, region: region || null, city: city || null, latitude: lat ? Number(lat) : null, longitude: lon ? Number(lon) : null, isp, asn, anycast_service: some, source, as_of,
    answer: `${plain} is located in ${spot}${lat ? `, near latitude ${Number(lat)}, longitude ${Number(lon)}` : ''}.${by}${some ? ` It is ${some}, which answers from many cities at once under this one address, so this is only the place that the table gives for its range, and not that of the server that you reach.` : ' The country is usually right. The city is an estimate for the whole range and can be wrong by many kilometres, more so for a phone, a VPN or a cloud server. It is never the address of a person, and it does not prove where the server of a game, a call or a website stands.'}` };
}
