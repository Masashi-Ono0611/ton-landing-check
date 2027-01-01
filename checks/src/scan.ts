import { InputError, UpstreamError, clean, type Answer } from './errors.ts';
import { grab, grabJson, list } from './get.ts';
import { target } from './health.ts';
import { ip, num } from './ip.ts';
import { cached, type Open } from './price.ts';

/** Names that fake pages copy most, with the real domains. */
export const BRANDS: Record<string, string[]> = Object.fromEntries('paypal paypal.com paypal.me paypalobjects.com|apple apple.com|icloud icloud.com|microsoft microsoft.com microsoftonline.com|office365 office.com|outlook outlook.com|google google.com|gmail gmail.com|amazon amazon.com amazon.co.uk amazon.de amazon.co.jp amazon.fr amazon.in amazon.ca amazonaws.com|netflix netflix.com|facebook facebook.com|instagram instagram.com|whatsapp whatsapp.com|telegram telegram.org telegram.me|binance binance.com binance.us|coinbase coinbase.com|metamask metamask.io metamask.com|ledger ledger.com|trezor trezor.io|opensea opensea.io|uniswap uniswap.org|kraken kraken.com|chase chase.com|wellsfargo wellsfargo.com|bankofamerica bankofamerica.com|dhl dhl.com dhl.de|fedex fedex.com|usps usps.com|steamcommunity steamcommunity.com|dropbox dropbox.com|docusign docusign.com docusign.net|linkedin linkedin.com'.split('|').map((l) => { const [k, ...v] = l.split(' '); return [k!, v]; }));
const PROGRAM = /\.(exe|msi|scr|bat|cmd|ps1|vbs|jar|apk|dmg|pkg|iso|hta|lnk)$/i;
const SHORT = new Set('bit.ly tinyurl.com t.co goo.gl is.gd ow.ly buff.ly rebrand.ly cutt.ly rb.gy shorturl.at'.split(' '));
export const within = (h: string, d: string) => h === d || h.endsWith(`.${d}`);
/** One letter that is written as a digit, or one step away, still reads as the brand. */
const undress = (s: string) => s.replace(/0/g, 'o').replace(/[1!|]/g, 'l').replace(/3/g, 'e').replace(/5/g, 's').replace(/vv/g, 'w').replace(/rn/g, 'm');
/** What the address alone shows. Each sign has a weight. */
export function signs(u: URL): { why: string; weight: number }[] {
  const out: { why: string; weight: number }[] = [], h = u.hostname, add = (weight: number, why: string) => out.push({ why, weight });
  if (num(h.replace(/^\[|\]$/g, ''))) add(35, 'it uses a bare IP address in place of a name');
  if (h.includes('xn--')) add(25, 'its name has letters from other alphabets, which can look like common ones');
  for (const [b, real] of Object.entries(BRANDS)) {
    if (real.some((d) => within(h, d))) continue;
    const pieces = h.split(/[.-]/), odd = pieces.find((p) => p !== b && [undress(p), undress(p).replace(/l/g, 'i')].some((x) => x === b || x === b.replace(/l/g, 'i')));
    if (odd) { add(60, `"${clean(odd, 30)}" is written to look like ${b}`); break; }
    if (pieces.includes(b)) { add(40, `it uses the name ${b}, but it is not under ${real[0]}`); break; }
  }
  if (PROGRAM.test(u.pathname)) add(25, 'its path ends like the file of a program');
  if (u.protocol === 'http:') add(10, 'it is not encrypted (http)');
  if (h.split('.').length > 5) add(15, 'its name has many parts, which hides the real owner at the end');
  if (/(login|signin|verify|secure|account|update|wallet|confirm|unlock|suspend)/i.test(h) ) add(15, 'its name has a word such as "login" or "verify"');
  if (SHORT.has(h)) add(10, 'it is a short link, so the real address is hidden');
  return out;
}
/** The result of the brand check in words, also when it found nothing. */
export const brandOf = (h: string) => { const own = Object.entries(BRANDS).find(([, real]) => real.some((d) => within(h, d))); return own ? `this is a real domain of ${own[0]}, so the address imitates nobody` : `the address does not imitate one of the ${Object.keys(BRANDS).length} much copied brands on our list`; };
type Dns = { Status: number; Answer?: { type: number; data: string }[] };
const ask = (server: string, name: string) => grabJson<Dns>(`https://${server}/dns-query?name=${encodeURIComponent(name)}&type=A`, { headers: { accept: 'application/dns-json' } }, 6, 2);

/** The domain and each parent of it with at least two parts. */
/** Under these names anybody can open a page, so the age of the name says nothing about the page. */
const HOSTS = /(^|\.)(github\.io|gitlab\.io|pages\.dev|workers\.dev|vercel\.app|netlify\.app|web\.app|firebaseapp\.com|herokuapp\.com|blogspot\.com|weebly\.com|wixsite\.com|glitch\.me|r2\.dev|amazonaws\.com|azurewebsites\.net|ngrok-free\.app|onrender\.com|webflow\.io|myshopify\.com)$/;
/** The part of a name that somebody registered: amazon.co.uk, not co.uk. */
export const registered = (h: string) => h.split('.').slice(/\.(co|com|net|org|gov|ac|edu|or|ne|go|gob|gov)\.[a-z]{2}$/.test(h) ? -3 : -2).join('.');
const family = (h: string) => { const p = h.split('.'); return p.slice(0, -1).map((_, i) => p.slice(i).join('.')); };

export async function scan(q: { url: string }, open: Open = new Map(), now = Date.now()): Promise<Answer> {
  const text = clean(q.url, 2100).replace(/^hxxp/i, 'http').replace(/\[\.\]|\(\.\)/g, '.').replace(/^["'<]+|["'>,]+$/g, '');
  if (!text) throw new InputError('Give "url": the address to scan.');
  let u: URL; try { u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`); } catch { throw new InputError('"url" is not a web address.'); }
  if (!/^https?:$/.test(u.protocol)) throw new InputError('Only http and https addresses can be scanned.');
  u.hostname = u.hostname.replace(/\.$/, '');
  const h = u.hostname, found = signs(u); if (u.username) found.push({ why: 'it has a name before an "@", which hides the real host', weight: 40 });
  const bare = h.replace(/^\[|\]$/g, ''), isIp = !!num(bare), known = isIp ? await ip({ ip: bare }, open, now) : null;
  if (known?.status === 'not_public') found.push({ why: 'it points into a private network, not to a public site', weight: 30 });
  const [safe, open_, poland, age] = await Promise.all([
    isIp ? null : ask('security.cloudflare-dns.com', h).catch(() => undefined),
    isIp ? null : ask('cloudflare-dns.com', h).catch(() => undefined),
    isIp ? null : cached(open, 'cert.pl', 3600, async () => { const r = await grab('https://hole.cert.pl/domains/v2/domains.txt', {}, 12, 1); const t = `\n${await r?.text()}\n`; if (t.length < 10_000) throw new UpstreamError('an empty list'); return t; }).then((t) => family(h).find((d) => t.includes(`\n${d}\n`)) ?? null, () => undefined),
    isIp || HOSTS.test(h) ? null : cached(open, `rdap ${registered(h)}`, 86_400, () => grabJson<{ events?: { eventAction: string; eventDate: string }[] }>(`https://rdap.org/domain/${registered(h)}`, {}, 6, 1)).then((r) => Date.parse(r?.events?.find((e) => e.eventAction === 'registration')?.eventDate ?? ''), () => NaN),
  ]);
  const zero = !!safe?.Answer?.length && safe.Answer.filter((a) => a.type === 1).every((a) => a.data === '0.0.0.0') && safe.Answer.some((a) => a.type === 1);
  const blocked = zero && [0, 3].includes(open_?.Status ?? -1) && !(open_?.Answer ?? []).some((a) => a.data === '0.0.0.0'), gone = open_?.Status === 3;
  const days = Number.isFinite(age) && age ? Math.floor((now - age) / 86_400_000) : null;
  if (days !== null && days < 45) found.push({ why: `its domain is only ${days} days old`, weight: 30 });
  // The last address counts, not only the first one.
  let final: string | null = null, seen = 0, lost = false;
  if (!blocked && !poland && !gone && !isIp) try {
    let at = target(u.href);
    for (seen = 0; seen < 5; seen++) {
      const res = await fetch(at.href, { redirect: 'manual', signal: AbortSignal.timeout(7000), headers: { 'user-agent': 'false-green/0.1 (link check)' } }); await res.body?.cancel();
      const next = res.status >= 300 && res.status < 400 ? res.headers.get('location') : null;
      if (!next) { final = at.hostname; if (res.status === 526) found.push({ why: 'its TLS certificate is not valid', weight: 25 }); break; }
      at = target(new URL(next, at).href);
    }
    lost = !final;
    if (final && at.href !== u.href) { const more = signs(at).filter((s) => s.weight >= 25 && !found.some((x) => x.why === s.why)); found.push(...more.map((s) => ({ ...s, why: `it leads to ${clean(final!, 60)}: ${s.why}` }))); }
  } catch { lost = true; }
  const lists = [blocked && 'the malware and phishing filter of Cloudflare (1.1.1.2)', poland && 'the warning list of CERT Polska', ...(known && !['anonymous', 'reported before'].includes(known.verdict as string) ? (known.listed_on as string[]) : [])].filter(Boolean) as string[];
  const read = [safe !== undefined && safe !== null, poland !== undefined && !isIp].filter(Boolean).length;
  if (!isIp && !read) throw new UpstreamError('no threat list could be read');
  const sum = Math.min(90, found.reduce((s, x) => s + x.weight, 0)), score = lists.length ? 98 : sum;
  const verdict = lists.length ? 'malicious' : sum >= 45 ? 'suspicious' : 'no threat found';
  const why = found.map((s) => s.why), half = zero && !blocked && open_ === undefined, lookups = [safe !== undefined && safe !== null && !half && 'the malware and phishing filter of Cloudflare (1.1.1.2)', poland !== undefined && !isIp && 'the warning list of CERT Polska', isIp && known && clean(String(known.source), 200)].filter(Boolean) as string[], unread = isIp ? [] : [(!(safe !== undefined && safe !== null) || half) && 'the filter of Cloudflare', poland === undefined && 'the list of CERT Polska'].filter(Boolean) as string[], which = `${lookups.length ? ` We read ${list(lookups)}${isIp ? '' : `: ${lookups.length > 1 ? 'both' : 'it'} answered, without a listing`}.` : ''}${unread.length ? ` We could not read ${list(unread)}, so that is not a "no" from there.` : ''}`;
  return {
    status: gone && !lists.length ? 'domain_not_found' : 'scanned', url: `${u.origin}${clean(u.pathname, 100)}`, host: h, verdict, safe: lists.length ? false : verdict === 'suspicious' ? false : true, risk_score: score, listed_on: lists, signs: why, domain_age_days: days, final_host: final, redirects: final ? seen : null,
    source: isIp ? `${known!.source}, and the address itself` : `${[safe && 'Cloudflare security DNS', poland !== undefined && 'CERT Polska', days !== null && 'RDAP'].filter(Boolean).join(', ')}, and the address itself`, as_of: new Date(now).toISOString(),
    answer: `${lists.length ? `Unsafe: ${h} is on ${list(lists)}. Do not open it.` : verdict === 'suspicious' ? `Suspicious: ${h} is on no threat list that we read, but the address itself is a warning. Do not enter a password there.` : `No threat found: ${h} is on no threat list that we read.`}${lists.length ? '' : which} Risk ${score} of 100.${why.length ? ` Signs: ${list(why)}.` : ''}${gone ? ' The domain does not exist at the moment, so nothing can be opened there now.' : ''}${days !== null && days >= 45 ? ` The domain is ${days >= 730 ? `${Math.floor(days / 365)} years` : `${days} days`} old (registered ${new Date(age!).toISOString().slice(0, 10)}).` : days === null && !isIp && !gone ? HOSTS.test(h) ? ' We did not use the age of the domain: anybody can open a page under this shared name.' : ' We could not get the date when the domain was registered, so its age is unknown and not part of this result.' : ''}${final && final.replace(/^www\./, '') !== h.replace(/^www\./, '') ? ` It leads to ${clean(final, 60)}.` : final && !lost && !gone ? ' The link does not lead to another site.' : ''}${lost ? ' The page did not answer, or it leads on and on, so we did not see where it ends.' : ''}${lists.length || found.some((x) => /written to look like|uses the name/.test(x.why)) ? '' : ` Brand check: ${brandOf(h)}. We compared the address only, and not the look of the page.`}${lists.length ? '' : ' A new fake page is on no list in its first hours, so this is not a guarantee.'}`,
  };
}
