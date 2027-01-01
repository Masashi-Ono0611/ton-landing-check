import { type Answer } from './errors.ts';
import { REPORTS } from './reports.ts';

const stamp = () => new Date().toISOString(), n0 = (x: number, d = 4) => Number(x.toFixed(d)).toLocaleString('en-US', { maximumFractionDigits: d });
type Spf = { include: string | null; sign: string; nets: string[]; all: string; first: boolean };
/** One SPF record of ip4 words, at most one include and an "all" at the end. Null for each other word, because we would have to read the DNS for it. */
function record(text: string): Spf | null {
  const words = text.trim().split(/\s+/).filter(Boolean), out: Spf = { include: null, sign: '+', nets: [], all: '', first: false };
  for (const [i, w] of words.entries()) {
    const inc = /^([+\-~?]?)include:([a-z0-9.-]+)$/i.exec(w), ip = /^\+?ip4:((?:\d{1,3}\.){3}\d{1,3})$/i.exec(w), all = /^([+\-~?]?)all$/i.exec(w);
    if (inc && !out.include) { out.include = inc[2]!.toLowerCase(); out.sign = inc[1] || '+'; out.first = i === 0; } else if (ip) out.nets.push(ip[1]!); else if (all && i === words.length - 1) out.all = all[1] || '+'; else return null;
  }
  return out.all ? out : null;
}
const RESULT: Record<string, string> = { '+': 'pass', '-': 'fail', '~': 'softfail', '?': 'neutral' };
/** "v=spf1 -include:example.net ~all", and the record behind the include: the sign before the include decides, and not the word "pass" inside it. */
export function spfPair(s: string): Answer | null {
  const texts = [...s.matchAll(/v=spf1\s+([^'"`‘’“”]+?)(?=['"`‘’“”])/gi)].map((m) => record(m[1]!)); if (texts.length !== 2 || texts.some((t) => !t)) return null;
  const outer = texts.find((t) => t!.include), inner = texts.find((t) => !t!.include); if (!outer || !inner || outer.nets.length) return null;
  // The second record must be that of the included domain, by the words before it.
  const spots = [...s.matchAll(/v=spf1/gi)].map((m) => m.index), lead = s.slice(Math.max(0, s.lastIndexOf('. ', spots[1]!), spots[0]! + 7), spots[1]!), doms = [...new Set((s.match(/\b(?:[a-z0-9-]+\.)+[a-z]{2,}\b/gi) ?? []).map((d) => d.toLowerCase()))];
  if (!texts[0]!.include || doms.some((d) => d !== outer.include) || !(/\binclu\w+/i.test(lead) || lead.toLowerCase().includes(outer.include!))) return null;
  const rest = s.replace(/v=spf1[^'"`‘’“”]*/gi, ' '), ips = [...new Set(rest.match(/(?<![\d.])(?:\d{1,3}\.){3}\d{1,3}(?![\d.]*\d)/g) ?? [])]; if (!ips.length || ips.length > 4 || /\/\d{1,2}\b|\bredirect\b|\bif\b[^.?!]*\b(?:changed?|were|removed?)\b/i.test(rest)) return null;
  const rows = ips.map((ip) => { const inside = inner.nets.includes(ip) ? '+' : inner.all, hit = inside === '+'; return { ip, inside: RESULT[inside]!, result: RESULT[hit ? outer.sign : outer.all]!, hit }; });
  return { status: 'calculated', spf_results: rows.map((r) => ({ ip: r.ip, result: r.result })), dns_lookup_mechanisms: 1, source: 'the rules of SPF (RFC 7208, sections 4.6.2 and 5.2), applied to the two records in the question', as_of: stamp(),
    answer: `${rows.map((r) => `${r.ip}: ${r.result}`).join('; ')}. ${rows.map((r) => `For ${r.ip} the included record gives ${r.inside}, so the include ${r.hit ? `matches, and the sign before it${outer.sign === '+' ? ' ("+", also when none is written)' : ` ("${outer.sign}")`} gives ${r.result}` : `does not match, and the check goes on to "${outer.all === '+' ? '' : outer.all}all", which gives ${r.result}`}.`).join(' ')} An include only asks if the other record gives "pass"; its own "fail" is not taken over. One mechanism counts toward the limit of 10 DNS lookups, the include: ip4 and all count as none. We used the two records of your question and did not read the DNS.` };
}
const PLACES: Record<string, number> = { DAI: 18, WETH: 18, USDC: 6, USDT: 6, PYUSD: 6, WBTC: 8, LINK: 18, UNI: 18 };
/** "12000000000000000000 base units of DAI": what that is in the unit that people write. Only for tokens of Ethereum whose places never change. */
export function baseUnits(s: string): Answer | null {
  const all = [...s.matchAll(/(?<![\d.,])(\d{4,30})\s+(?:base|raw|smallest|atomic|minor)\s+units?\b/gi)], coins = [...new Set(s.match(/\b(?:DAI|WETH|USDC|USDT|PYUSD|WBTC|LINK|UNI)\b/g) ?? [])]; if (all.length !== 1 || coins.length !== 1) return null;
  if (!/\bEthereum\b/i.test(s) || /\b(?:BNB|BSC|Binance|TON|Tron|Solana|Polygon|Arbitrum|Base(?! units?)|Optimism|Avalanche|bridged?|fake|unknown contract)\b/.test(s)) return null;
  const raw = BigInt(all[0]![1]!), d = PLACES[coins[0]!]!, one = 10n ** BigInt(d), part = (raw % one).toString().padStart(d, '0').replace(/0+$/, ''), amount = `${(raw / one).toLocaleString('en-US')}${part ? `.${part}` : ''}`, six = /\bsix\b|\b6\b/i.test(s) && d !== 6 ? ` With 6 places the same number would read as ${(raw / 1_000_000n).toLocaleString('en-US')}${raw % 1_000_000n ? `.${(raw % 1_000_000n).toString().padStart(6, '0').replace(/0+$/, '')}` : ''} ${coins[0]}, which is wrong by a factor of ${(10n ** BigInt(d - 6)).toLocaleString('en-US')}.` : '';
  return { status: 'from_your_facts', amount, token: coins[0]!, decimals: d, source: 'the facts in the question and the decimals of the token on Ethereum', as_of: stamp(), answer: `${amount} ${coins[0]}. ${coins[0]} has ${d} decimal places on Ethereum, so ${all[0]![1]} base units divided by 10^${d} are ${amount} ${coins[0]}.${six} Read the places from "decimals()" of each token contract, and do not use one number for all. We did not look at the transaction: that it succeeded, that the token is the real one and that the wallet is yours rests on your words. Send the hash, and we check it.` };
}
/** setApprovalForAll with "true": the whole collection, for one operator. */
export function operatorSet(s: string): Answer | null {
  if (!/\bsetApprovalForAll\b/.test(s) || !/\b(?:approved|approval)\b[^.?!]{0,25}\btrue\b/i.test(s) || /\bfalse\b|\brevok\w*|\b(?:reverted|failed)\b|0x[0-9a-f]{40}/i.test(s) || !/\bwhat\b[^?]*\b(?:chang\w*|mean|happen\w*|effect)\b[^?]*\?|\bchanged\?/i.test(s)) return null;
  // A second thing in the same transaction is not ours to deny.
  if (/\b(?:transfer\w*|sold|sent|moved|mint\w*|burn\w*|swap\w*|also|second|multicall|batch\w*)\b/i.test(s.replace(/\b(?:no|zero)\s+(?:\w+\s+){0,3}?(?:moved|transferred|transfers?|sent)\b/gi, ' ')) || /transferFrom\b/i.test(s)) return null;
  const gas = [...s.matchAll(/(\d{1,3}(?:,\d{3})+|\d{4,8})\s+(?:units of\s+)?gas\b/gi)], price = [...s.matchAll(/(\d+(?:\.\d+)?)\s*gwei\b/gi)], fee = gas.length === 1 && price.length === 1 && !/\b(?:limit|max(?:imum)?|units|priority|tip|base fee)\b/i.test(s) && /\b(?:used|consumed|burned|spent|cost)\b/i.test(s) ? Number(gas[0]![1]!.replace(/,/g, '')) * Number(price[0]![1]) / 1e9 : null;
  return { status: 'from_your_facts', approved: true, fee_eth: fee === null ? null : Number(fee.toFixed(9)), source: 'the facts in the question and the standard ERC-721', as_of: stamp(), answer: `One permission changed, and nothing else: the named operator may now move every token that your wallet holds in this one collection, the contract that wrote the event, also tokens that you get there later. Other collections are not touched. No token moved, and you still own all of them, but the operator can transfer them without asking again, until you call setApprovalForAll for it with false.${fee === null ? '' : ` The fee was ${gas[0]![1]} gas x ${price[0]![1]} gwei = ${Number(fee.toFixed(9))} ETH.`} If you do not know the operator, or no longer sell there, take the permission back. We did not read the transaction: this rests on your words.` };
}
/** "Which has the oldest measurement date?" over our own list of reports. */
export function oldest(s: string, now = Date.now()): Answer | null {
  if (!/\b(?:oldest|earliest|least recent|most (?:stale|outdated))\b/i.test(s) || !/\b(?:which|what)\b/i.test(s) || !/\b(?:reports?|attestations?|assets|collection|snapshots?)\b/i.test(s) || REPORTS.some((r) => new RegExp(`\\b${r.asset}\\b`).test(s))) return null;
  const m = /\b(\d{1,2})\s+(January|February|March|April|May|June|July|August|September|October|November|December)\s+(20\d\d)\b/i.exec(s), at = m ? Date.parse(`${m[1]} ${m[2]} ${m[3]} UTC`) : Math.floor(now / 864e5) * 864e5, rows = [...REPORTS].sort((a, b) => a.as_of.localeCompare(b.as_of)), first = rows.filter((r) => r.as_of === rows[0]!.as_of), days = Math.round((at - Date.parse(rows[0]!.as_of)) / 864e5); if (!(days >= 0)) return null;
  const next = rows[first.length];
  return { status: 'collection', backed: null, assets: first.map((r) => r.asset), reserves_as_of: rows[0]!.as_of, age_days: days, source: first.map((r) => r.url).join(' ; '), as_of: stamp(), answer: `${first.map((r) => r.asset).join(' and ')}: ${first.length > 1 ? 'both reports describe' : 'the report describes'} ${rows[0]!.as_of}, which ${days === 1 ? 'was 1 day' : `was ${days} days`} before ${new Date(at).toISOString().slice(0, 10)}. Of our ${REPORTS.length} signed reports these are the oldest.${next ? ` The other${rows.length - first.length > 1 ? `s (${rows.slice(first.length).map((r) => r.asset).join(', ')}) start at ${next.as_of}` : ` is from ${next.as_of}`}.` : ''} This is the newest report that we have read for each asset, and the issuer can have put out a newer one since. Reports: ${first.map((r) => r.url).join(' ; ')}` };
}
const CASH = String.raw`([$€£])\s?(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)`;
/** "Returns costing over $200 require a $20 fee": $200 is a limit and not a price. It goes out of the text, and the whole rule goes out when the item is not over it. */
export function tier(t: string): string {
  const lim = [...t.matchAll(new RegExp(String.raw`\b(?:returns?|items?|orders?|purchases?|products?|goods)\s+(?:costing|worth|priced(?: at)?|valued(?: at)?|of)?\s*(over|above|more than|exceeding|under|below|less than)\s+${CASH}`, 'gi'))]; if (lim.length !== 1) return t;
  const own = [...t.matchAll(new RegExp(String.raw`\b(?:my|our|I|we|the customer's|a customer's)\b[^.?!$€£]{0,60}${CASH}`, 'gi'))].filter((m) => !(m.index <= lim[0]!.index && m.index + m[0].length > lim[0]!.index)), num = (x: string) => Number(x.replace(/,/g, '')); if (own.length !== 1 || own[0]![1] !== lim[0]![2]) return t;
  const over = /^(?:over|above|more|exceed)/i.test(lim[0]![1]!), price = num(own[0]![2]!), edge = num(lim[0]![3]!), fits = over ? price > edge : price < edge, [all] = lim[0]!, at = lim[0]!.index;
  if (fits) return `${t.slice(0, at)}${all.split(/\s/)[0]}${t.slice(at + all.length)}`;
  const from = Math.max(t.lastIndexOf('. ', at), t.lastIndexOf('; ', at)) + 1, end = /[.;](?=\s|$)/.exec(t.slice(at)); return end ? `${t.slice(0, from)}${t.slice(at + end.index + 1)}` : t;
}
/** A limit in cubic metres is a limit of its own: a box can be short, light and still too big. */
export function volume(s: string, a: Answer): Answer {
  const m = [...s.matchAll(/(\d+(?:\.\d+)?)\s*(?:cm\s*)?(?:x|×|by)\s*(\d+(?:\.\d+)?)\s*(?:cm\s*)?(?:x|×|by)\s*(\d+(?:\.\d+)?)\s*(cm|centimet(?:er|re)s?)\b/gi)], lim = [...new Set([...a.answer.matchAll(/(\d+(?:\.\d+)?)\s+cubic met(?:er|re)s?/gi)].map((x) => Number(x[1])))]; if (m.length !== 1 || lim.length !== 1 || a.status !== 'served') return a;
  const cm = Number(m[0]![1]) * Number(m[0]![2]) * Number(m[0]![3]), v = cm / 1e6, line = `${m[0]![1]} x ${m[0]![2]} x ${m[0]![3]} cm = ${n0(cm)} cubic centimetres, or ${n0(v, 6)} cubic metres`;
  return v <= lim[0]! ? { ...a, volume_m3: Number(v.toFixed(6)), answer: `${a.answer} The volume: ${line}, inside the limit of ${lim[0]}.` } : { ...a, status: 'too_large', volume_m3: Number(v.toFixed(6)), answer: `No: the parcel is too big by its volume. ${line}, and the limit is ${lim[0]} cubic metres. The other limits: ${a.answer.replace(/^Yes, by the published rules\.\s*/, '').replace(/, inside the published size/, '')}` };
}
