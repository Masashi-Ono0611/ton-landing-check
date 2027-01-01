import { items, joined } from './pairs';

/* Three or more names in one question, or two with words of their own between them. Each is asked by itself, and all answers stand with their names. */
type Answer = Record<string, unknown>;
export type Each = { name: string; params: Record<string, string> };
const KIND = /\b(AAAA|CNAME|MX|NS|TXT|SOA|CAA|SRV|DS|A)\s+records?\b/;
export function several(path: string, s: string): Each[] | null {
  if (!s || s.length > 900) return null; const ok = (l: Each[], least: number) => (l.length >= least && l.length <= 6 ? l : null);
  if (path === '/dns') { const kind = KIND.exec(s)?.[1] ?? ''; return ok(items(s, /(?<![\w@.-])(?:[a-z0-9_](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,12}(?![\w-])/gi).filter((x) => !/^(?:e\.g|i\.e)/i.test(x.value)).map((x) => ({ name: x.value, params: { name: x.value, record_type: kind } })), 3); }
  if (path === '/supply') { const c = [...new Set((s.match(/\b(?:Ethereum|Base|Arbitrum|Optimism|Polygon|BNB|Avalanche|TON)\b/g) ?? []))]; if (c.length > 1) return null; return ok(items(s, /\b(?:USDC|USDT|DAI|WETH|WBTC|UNI|LINK|AAVE|USDe|PYUSD|stETH|wstETH)\b|\b0x[0-9a-fA-F]{40}\b/g).map((x) => ({ name: x.value, params: { token: x.value, chain: c[0] ?? '' } })), 2); }
  return null;
}
export function all(list: Each[], got: Answer[], path: string): Answer {
  // "stETH ... Lido's contract at 0xae7a...": two names of one contract are one question.
  if (path === '/supply' && got.length === 2 && list.some((x) => /^0x/i.test(x.name)) && list.some((x) => !/^0x/i.test(x.name)) && got.every((a) => list.some((x) => /^0x/i.test(x.name) && String(a.answer).toLowerCase().includes(x.name.toLowerCase())))) return got[0]!;
  const names = list.map((x) => x.name), n = got.map((a) => (path === '/supply' && typeof a.total_supply === 'number' ? a.total_supply : NaN)), show = (x: number) => x.toLocaleString('en-US', { maximumFractionDigits: 2 }), rows = names.map((name, i) => ({ name, n: n[i]! })).filter((x) => Number.isFinite(x.n)).sort((a, b) => b.n - a.n), have = path === '/dns' && got.every((a) => typeof a.has_record === 'boolean');
  const lead = rows.length > 1 ? `Largest first: ${rows.map((r) => `${r.name} ${show(r.n)}`).join(', ')}.${rows.length === 2 ? ` ${rows[0]!.name} is larger by ${show(rows[0]!.n - rows[1]!.n)} tokens.` : ''}${rows.length < names.length ? ` No figure for ${names.filter((x) => !rows.some((r) => r.name === x)).join(', ')}.` : ''} ` : have ? `With this record: ${names.filter((_, i) => got[i]!.has_record).join(', ') || 'none'}. Without it: ${names.filter((_, i) => !got[i]!.has_record).join(', ') || 'none'}. ` : '';
  if (names.length === 2) return joined([names[0]!, names[1]!], got[0]!, got[1]!, lead);
  return { status: 'several_answers', results: got.map((a, i) => ({ subject: names[i], ...a })), source: [...new Set(got.map((a) => a.source).filter(Boolean))].join('; '), as_of: got.map((a) => a.as_of).filter(Boolean).sort()[0] ?? new Date().toISOString(), answer: `${lead}${got.map((a, i) => `${names[i]}: ${a.answer}`).join(' ')}` };
}
/** "1,000 transactions of 21,000 gas each": the whole batch, in the coin and in dollars. */
export function batch(s: string, a: Answer): Answer {
  const m = /(?<![\d.,])(\d{1,3}(?:,\d{3})+|\d{1,7})\s+(?:\w+\s+){0,2}?(?:transactions?|transfers?|swaps?|calls?|mints?|payments?|txs?)\s+(?:of|with|at|using)\s+(\d{1,3}(?:,\d{3})+|\d{4,8})\s+gas\b/i.exec(s), n = m ? Number(m[1]!.replace(/,/g, '')) : 0, one = Number(a.transaction_cost_native), usd = a.transaction_cost_usd; if (!m || n < 2 || !(one > 0) || Number(a.gas_units) !== Number(m[2]!.replace(/,/g, ''))) return a;
  const cost = Number((one * n).toPrecision(8)), dollars = typeof usd === 'number' ? Number((usd * n).toPrecision(4)) : null, cap = /\b(?:under|below|less than|at most|within)\s+(?:\$\s?(\d[\d,]*(?:\.\d+)?)|(\d[\d,]*(?:\.\d+)?)\s*(?:US )?(?:dollars|USD)\b)/i.exec(s.slice(m.index + m[0].length)), top = cap ? Number((cap[1] ?? cap[2]!).replace(/,/g, '')) : null, coin = ({ polygon: 'POL', bsc: 'BNB', avalanche: 'AVAX' } as Record<string, string>)[String(a.chain)] ?? 'ETH';
  return { ...a, batch_count: n, batch_cost_native: cost, batch_cost_usd: dollars, answer: `${top !== null && dollars !== null ? (dollars < top ? `Yes, it is under $${top}. ` : `No, it is not under $${top}. `) : ''}${n.toLocaleString('en-US')} of them cost about ${cost} ${coin}${dollars === null ? '' : ` ($${dollars})`} at the price of now. ${a.answer}` };
}
/** "At least 20 USDC": more than that is no mismatch. */
export const atLeast = (s: string, amount: string): boolean => { const m = /\b(?:at least|no less than|not less than|minimum(?: of)?)\s+(\d[\d,]*(?:\.\d+)?)/i.exec(s); return !!m && Number(m[1]!.replace(/,/g, '')) === Number(amount.replace(/[^\d.]/g, '')); };
