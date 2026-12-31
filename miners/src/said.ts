import { createHash } from 'node:crypto';
import { getAddress, isAddress } from 'viem';

/*
 * What a question settles by itself, and what stands in front of a finding. All of it is arithmetic on the words of the asker
 * and on fields that the finding has already. A question that is not fully understood gets no such line.
 */
type Row = Record<string, unknown>;
const NUM = String.raw`(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)`, SIZE: Record<string, number> = { thousand: 1e3, k: 1e3, million: 1e6, m: 1e6, billion: 1e9, bn: 1e9, trillion: 1e12, t: 1e12 };
const val = (n: string, size?: string) => Number(n.replace(/,/g, '')) * (size ? SIZE[size.toLowerCase()] ?? 1 : 1), now = () => new Date().toISOString();

/** The one limit in a question, with the unit that must stand after it (or none). Null when there is no limit or more than one. */
export function limitIn(s: string, unit: string): { n: number; word: string; text: string } | null {
  const m = [...s.matchAll(new RegExp(String.raw`\b(more than|over|above|at least|less than|under|below|no more than|at most)\s+(\$)?\s?${NUM}(?![\d,.]*\d)\s*(thousand|million|billion|trillion|k|m|bn|t)?\b\s*(${unit})?`, 'gi'))];
  if (m.length !== 1) return null; const x = m[0]!, after = s.slice(x.index + x[0].length);
  // "over 100?" has no unit: then nothing but the end of the sentence may follow.
  if (!x[5] && !/^\s*(?:$|[?.!,;)]|(?:right |just )?(?:now|today)\b|at (?:block|the)\b|in block\b)/i.test(after)) return null;
  if (/^\s*(?:%|per ?cent)/i.test(after) && !/%/.test(unit)) return null;
  const n = val(x[3]!, x[4]); return Number.isFinite(n) ? { n, word: x[1]!.toLowerCase(), text: `${x[2] ?? ''}${x[3]}${x[4] ? ` ${x[4]}` : ''}` } : null;
}
export const holds = (v: number, l: { n: number; word: string }) => (/^(?:more|over|above)/.test(l.word) ? v > l.n : l.word === 'at least' ? v >= l.n : /^(?:no more|at most)/.test(l.word) ? v <= l.n : v < l.n);
const verdict = (v: number, l: { n: number; word: string; text: string }, unit: string) => `${holds(v, l) ? 'Yes' : 'No'}, it is ${holds(v, l) ? '' : 'not '}${l.word} ${l.text}${unit}`;

/** An answer that needs no look-up, or the plain reason why there can be none. */
export function first(path: string, s: string): Row | null {
  if (!s || s.length > 500) return null;
  if (path === '/gas' && /\bwill\b[^.?!]*\bgas\b|\bgas\b[^.?!]*\b(?:will|forecast|predict\w*)\b/i.test(s) && /\b(?:tomorrow|next (?:week|month|year|\p{L}+day)|in \d+ (?:hours?|days?|weeks?)|on (?:mon|tues|wednes|thurs|fri|satur|sun)day|20\d\d)\b/iu.test(s)) return { status: 'cannot_know', checked: false, as_of: now(), source: 'none', answer: 'Nobody can know that now: the base fee of each block follows from how full the block before it was, so it is known only some seconds ahead. Any figure for a later day would be a guess, and we give none. Ask for the price now, or for the base fee of a past block to see the usual range.' };
  if (path === '/hashprice') return assumed(s);
  if (path === '/signed') return sums(s);
  return null;
}
/** "Assume BTC is 90,000 dollars and difficulty is 100 trillion. Counting only the subsidy, what does 1 PH/s earn per day?" */
export function assumed(s: string): Row | null {
  const p = [...s.matchAll(new RegExp(String.raw`\b(?:BTC|bitcoin)\b(?:\s+(?:price|is|at|costs?|were|was|stands?|trades?|of|=|:))*\s+\$?\s?${NUM}\s*(k)?(?:\s*(?:dollars|USD))?`, 'gi'))], d = [...s.matchAll(new RegExp(String.raw`\bdifficulty\b(?:\s+(?:is|at|of|were|was|stands?|=|:))*\s+${NUM}\s*(trillion|T)\b`, 'gi'))], r = [...s.matchAll(new RegExp(String.raw`${NUM}\s*([PTE])H(?:\/s|ps)?\b`, 'gi'))];
  if (p.length !== 1 || d.length !== 1 || r.length !== 1 || /\b(?:electric\w*|power|kWh|profit|cost(?!s?\s)|pool fee|watts?|J\/TH)\b/i.test(s) || /\bfees?\b/i.test(s) && !/\b(?:no|without|ignor\w*|exclud\w*|not counting|zero)\s+(?:the\s+)?(?:transaction\s+)?fees?\b/i.test(s)) return null;
  const sub = [...s.matchAll(/\b(\d+(?:\.\d+)?)\s*BTC\b(?:\s+(?:block\s+)?(?:subsidy|reward))/gi), ...s.matchAll(/\b(?:subsidy|reward)\s+(?:is|of|at|=|:)?\s*(\d+(?:\.\d+)?)\s*BTC\b/gi)]; if (sub.length > 1 || !sub.length && /\d\s*BTC\b/i.test(s) || /\b(?:weeks?|weekly|months?|monthly|years?|yearly|hours?|hourly|annual\w*)\b/i.test(s)) return null; const reward = sub[0] ? Number(sub[0][1]) : 3.125, price = val(p[0]![1]!, p[0]![2]), diff = val(d[0]![1]!) * 1e12, rate = val(r[0]![1]!) * ({ T: 1e12, P: 1e15, E: 1e18 } as Record<string, number>)[r[0]![2]!.toUpperCase()]!;
  if (!(price > 100) || !(diff > 0) || !(rate > 0) || !(reward > 0) || reward > 50) return null; const btc = (rate * 86_400 / (diff * 2 ** 32)) * reward, usd = btc * price, rest = s.replace(p[0]![0], ' ').replace(d[0]![0], ' '), l = limitIn(rest, String.raw`(?:US\s+)?(?:dollars|USD)`);
  return { status: 'from_your_figures', network: 'bitcoin', income_usd_per_day: Number(usd.toFixed(4)), income_btc_per_day: Number(btc.toPrecision(8)), btc_usd: price, difficulty: diff, block_subsidy_btc: reward, meets_limit: l ? holds(usd, l) : null, source: 'the figures in the question', as_of: now(), answer: `${l ? `${verdict(usd, l, l.text.startsWith('$') ? '' : ' dollars')}: ` : ''}$${usd.toFixed(2)} a day${l ? '.' : ` for ${r[0]![0]}.`} That is ${btc.toPrecision(5)} BTC for ${r[0]![0]}, by your figures: difficulty ${d[0]![1]}T, a subsidy of ${reward} BTC a block and $${price.toLocaleString('en-US')} per BTC. The sum is hashrate x 86,400 seconds / (difficulty x 2^32) x subsidy x price. It counts no transaction fees, no pool fee and no electricity, and it is not the income at the real difficulty and price of now: ask without the assumptions for that.` };
}
/** "Is <64 hex> the SHA-256 of "hello world", and is <32 hex> its MD5?" Each value is worked out from the text. */
export function sums(s: string): Row | null {
  const v = [...s.matchAll(/(?<![0-9a-z])(?:0x)?([0-9a-f]{128}|[0-9a-f]{96}|[0-9a-f]{64}|[0-9a-f]{40}|[0-9a-f]{32})(?![0-9a-z])/gi)].map((m) => m[1]!.toLowerCase()), q = [...s.matchAll(/["“”]([^"“”]{1,300})["“”]/g)].map((m) => m[1]!);
  if (new Set(v).size < 2 || v.length > 5 || q.length !== 1 || !/\b(?:SHA-?\d*|MD5|hash\w*|checksums?|digest)\b/i.test(s) || /\b(?:with|plus|followed by|ending in)\s+(?:a|an|one|the)?\s*(?:trailing\s+|final\s+)?(?:newline|line ?break|space)\b/i.test(s)) return null;
  const ALG: Record<number, [string, string]> = { 32: ['md5', 'MD5'], 40: ['sha1', 'SHA-1'], 64: ['sha256', 'SHA-256'], 96: ['sha384', 'SHA-384'], 128: ['sha512', 'SHA-512'] }, one = v.map((x) => { const [alg, name] = ALG[x.length]!, real = createHash(alg).update(q[0]!, 'utf8').digest('hex'); return { name, given: x, real, ok: real === x }; }), ok = one.every((x) => x.ok), none = one.every((x) => !x.ok);
  return { status: ok ? 'unchanged' : 'altered', authentic: ok, genuine: ok, checks: one.map((x) => ({ kind: x.name, matches: x.ok, computed: x.real })), source: 'computed from the text in the question', as_of: now(), answer: `${ok ? `Yes, ${one.length === 2 ? 'both match' : `all ${one.length} match`}` : none ? 'No, none of them matches' : 'Not all of them match'}: ${one.map((x) => (x.ok ? `the ${x.name} value is right` : `the ${x.name} value is wrong, the right one is ${x.real}`)).join('; ')}. We took the ${Buffer.byteLength(q[0]!, 'utf8')} bytes between the quotation marks, with no line break at the end. A checksum shows that a text is the same, and not who wrote it. MD5 and SHA-1 are no protection against somebody who wants to cheat.` };
}
/** What is wrong with the value, when the check could not start. */
export function helped(path: string, s: string): string | null {
  const hex = /\b0x([0-9a-z]+)\b/i.exec(s);
  if ((path === '/tx' || path === '/verify') && hex && hex[1]!.length !== 64 && !/0x[0-9a-f]{64}/i.test(s) && hex[1]!.length !== 40) return `${hex[0].length > 24 ? `${hex[0].slice(0, 20)}...` : hex[0]} is no full transaction hash: it has ${hex[1]!.length} characters after 0x, and a hash has 64. So we cannot say if the payment went through. Copy the whole hash from the wallet or the explorer; a list often shows only its start and its end.`;
  if (path === '/supply') { const t = /\b(?:[Hh]ow many|[Ss]upply of|[Nn]umber of)\s+(?:the\s+)?\$?([A-Z][A-Z0-9]{1,9})\b/.exec(s)?.[1]; if (t && !/0x[0-9a-f]{40}/i.test(s)) return `"${t}" is only a symbol, and many different tokens can carry the same one, so we do not pick one. Send the contract address of the token and its chain, and we read the total supply there. You find the address on the page of the project itself.`; }
  if (path === '/at-block' || path === '/gas') { const m = /\b(\d{1,2})(?:st|nd|rd|th)?\s+(January|February|March|April|May|June|July|August|September|October|November|December),?\s+(\d{4})\b/i.exec(s); if (m) { const k = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'].indexOf(m[2]!.toLowerCase()), last = new Date(Date.UTC(+m[3]!, k + 1, 0)).getUTCDate(); if (+m[1]! > last) return `There is no ${m[1]} ${m[2]} ${m[3]}: that month has ${last} days. Ask again with the right day.`; } }
  return null;
}
/** The yes or the no for a limit or a part of the question that the finding holds already. */
export function verdictOn(path: string, s: string, a: Row): Row | null {
  const say = String(a.answer ?? ''); if (!say || s.length > 400) return null; const put = (t: string, more: Row = {}): Row => ({ ...a, ...more, answer: `${t} ${say}` }), told = /^(?:Yes|No|It is (?:above|below|exactly))\b/.test(say);
  if (['/balance', '/at-block', '/tx', '/verify'].includes(path)) {
    // Capitals in an address are its checksum. A wrong one points to a typing error, and then "0 ETH" says nothing about the wallet that was meant.
    const bad = [...new Set(s.match(/\b0x[0-9a-fA-F]{40}\b/g) ?? [])].filter((x) => /[a-f]/.test(x) && /[A-F]/.test(x) && !isAddress(x)); if (bad.length === 1) return put(`Careful, the address looks mistyped: the capital letters in ${bad[0]} are a checksum, and it does not fit. The figure below is for exactly these characters (written the right way, ${getAddress(bad[0]!.toLowerCase())}), and perhaps not for the wallet that you mean. Copy the address again.`, { address_checksum_ok: false });
  }
  if (path === '/tx' && a.status === 'landed' && typeof a.fee_native === 'string') { s = s.replace(/\s*(?:of|for)?\s*\b0x[0-9a-f]{64}\b/gi, ''); const m = /\bfee\b[^.?!]{0,20}?(?=\b(?:more than|over|above|at least|less than|under|below)\b)/i.exec(s), l = m ? limitIn(s.slice(m.index), 'ETH|POL|BNB|AVAX|TON') : null, w = /\b(?:did|has|was|is)\b[^?]*\b(?:succeed\w*|successful|confirmed|go through|gone through|land|landed)\b/i.test(s) && !/\bfail\w*\b/i.test(s); if (l && !told) return put(`${w ? 'Yes, it went through. ' : ''}${holds(Number(a.fee_native), l) ? 'Yes' : 'No'}, the fee was ${holds(Number(a.fee_native), l) ? '' : 'not '}${l.word} ${l.text}: ${a.fee_native}.`, { fee_meets_limit: holds(Number(a.fee_native), l) }); }
  if (path === '/authentic' && /\b(?:vehicle number|VIN)\b/i.test(say) && /\b(?:accident|crash|stolen|theft|damage\w*|recall\w*|odometer|mileage|written off|salvage|history|owner)\b/i.test(s)) return put('We cannot tell if this car was in an accident, stolen or recalled: a vehicle number does not hold that. In the USA, ask NMVTIS for the title history, NICB VINCheck for theft and nhtsa.gov/recalls for recalls. What the number does tell:', { history_checked: false });
  if (told) return null;
  if (path === '/validator' && a.active === false && /\b(?:active|validating|running)\b/i.test(s)) return put('No, it is not active any more.');
  if (path === '/dns') { const who = /\b(?:run|hosted|operated|managed|served|handled|provided)\s+by\s+(Cloudflare|AWS|Amazon|Route ?53|Google|Azure|Microsoft|GoDaddy|Akamai)\b|\b(?:use|uses|using|on)\s+(Cloudflare|Route ?53|Google|Azure|GoDaddy|Akamai)\b(?:['’]s)?(?:\s+(?:DNS|name ?servers?))?/i.exec(s), ns = (Array.isArray(a.records) ? a.records as Row[] : []).filter((r) => r.type === 'NS').map((r) => String(r.value).toLowerCase()); if (who && ns.length) { const n = (who[1] ?? who[2])!, re = /cloudflare/i.test(n) ? /\.cloudflare\.com\.?$/ : /aws|amazon|route/i.test(n) ? /\.awsdns-/ : /google/i.test(n) ? /\.(?:googledomains|google)\.com\.?$/ : /azure|microsoft/i.test(n) ? /\.azure-dns\./ : /godaddy/i.test(n) ? /\.domaincontrol\.com\.?$/ : /\.akam\.net\.?$|\.akamai/, hit = ns.some((x) => re.test(x)); return put(`${hit ? 'Yes' : 'No'}, by its name servers its DNS is ${hit ? '' : 'not '}run by ${n}: ${ns.slice(0, 6).map((x) => x.replace(/\.$/, '')).join(', ')}.`, { dns_run_by_named: hit }); } }
  if (path === '/verify' && a.status === 'mismatch' && Array.isArray(a.mismatches) && a.mismatches.length === 1 && /\bhow much\b|\bdiffer\w*\b/i.test(s)) { const m = /^amount is (\d+(?:\.\d+)?), not (\d+(?:\.\d+)?)$/.exec(String(a.mismatches[0])); if (m) { const d = Number(m[2]) - Number(m[1]), n = Math.abs(d).toFixed(Math.max((m[1]!.split('.')[1] ?? '').length, (m[2]!.split('.')[1] ?? '').length)); return put(`No, it sent ${m[1]} and not ${m[2]}: that is ${n} ${d > 0 ? 'less' : 'more'}.`, { amount_difference: -Number(d > 0 ? n : -n) }); } }
  if (path === '/route') { const at = /\b(?:price\s+)?(?:impact|slippage)\b/i.exec(s), l = at ? limitIn(s.slice(at.index), '%|per ?cent') : null, v = /Price impact: (\d+(?:\.\d+)?)%/.exec(say); if (l && v) return put(`${holds(Number(v[1]), l) ? 'Yes' : 'No'}, the price impact is ${holds(Number(v[1]), l) ? '' : 'not '}${l.word} ${l.text}%: it is ${v[1]}%.`, { impact_meets_limit: holds(Number(v[1]), l) }); }
  const v = path === '/balance' || path === '/at-block' ? a.balance : path === '/gas' ? a.base_fee_gwei ?? a.gas_price_gwei : null, sym = typeof a.token_symbol === 'string' ? a.token_symbol : '';
  if (typeof v === 'number' && (path === '/gas' || /^[A-Za-z0-9.]{2,12}$/.test(sym))) { const l = limitIn(s, path === '/gas' ? 'gwei' : sym.replace(/\./g, '\\.')); if (l && !/\$/.test(l.text) && !/\b(?:dollars|USD|worth|transactions?|nonce)\b/i.test(s)) return put(`${verdict(v, l, ` ${path === '/gas' ? 'gwei' : sym}`)}.`, { meets_limit: holds(v, l) }); }
  return null;
}
