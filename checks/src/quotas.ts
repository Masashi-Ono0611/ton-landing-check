import { clean, type Answer } from './errors.ts';
import { list } from './get.ts';

/*
 * "490 tracked contracts out of 500, 84 million records out of 100 million and 135 subscriptions out of 150: which one first?"
 * Every pair of a use and its limit, calculated by code. It answers only if it has read every number of the question.
 */
const NUM = String.raw`(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)`, SCALE = String.raw`(?:\s*(thousand|million|billion))?`;
const UNIT = /^(?:[KMGTP]i?B|[KMGT]?bps|[kMGT]bit\/s|ms|vCPUs?|cores?|GHz|TB|kW|MW|W|IOPS|RPS|QPS|%)$/;
const times = (n: string, s?: string) => Number(n.replace(/,/g, '')) * ({ thousand: 1e3, million: 1e6, billion: 1e9 }[(s ?? '').toLowerCase()] ?? 1);
const FILLER = /\b(?:our|the|a|an|its|their|of|at|to|up|about|around|roughly|and|but|while|with|only|now|currently|peak(?:s|ed|ing)?|maximum|max|highest|recorded|reach(?:es|ed|ing)?|hit|hits|used?|uses|using|averaged?|was|were|is|are|stood|stands|runs?|ran|measured|usage|permitted|allowed|allowance|limit|ceiling|cap|quota|we|have|had|has|it|that|which|against)\b/gi;
const label = (s: string) => clean(s.replace(FILLER, ' ').replace(/[^\p{L}\p{N}\s/-]/gu, ' ').replace(/\s+/g, ' ').trim(), 60);

export function quotas(text: string): Answer | null {
  const s = clean(text, 1200);
  if (!/\b(?:first|rank|tightest|closest|nearest|prioriti[sz]e|most urgent|which)\b/i.test(s) || /\b(?:per cent|percent|cost|price|budget|grow\w*|forecast|project(?:ed|ion)|will reach|how long|runs? out)\b|[$€£%]/i.test(s)) return null;
  // "10 remaining out of 100" is the other side of the share.
  if (/\b(?:remain\w*|left|free|available|unused|spare|headroom|idle|empty)\b/i.test(s.split(/(?<=[.?!])\s+/).filter((x) => !/\?\s*$/.test(x) || /\d/.test(x)).join(' ').replace(/,?\s*\b(?:and )?how much\b[^.?!]*\?/gi, ' '))) return null;
  const pair = new RegExp(String.raw`(?<![\d.,-])${NUM}${SCALE}((?:\s+(?!(?:but|and|while|with|whereas|or|plus)\b)[\p{L}][\p{L}\p{N}/-]*){0,7}?)\s+(?:out of|of|against|from)\s+(?:a |an |the |our |its )?(?:(?:ceiling|limit|cap|quota|maximum|allowance|total|hard limit)(?: of)?\s+)?${NUM}${SCALE}((?:\s+(?!(?:and|but|while|with|whereas|or|plus)\b)[\p{L}][\p{L}\p{N}/-]*){0,3})`, 'giu');
  let rest = s, from = 0; const rows: { name: string; used: number; limit: number; unit: string }[] = [];
  for (const m of s.matchAll(pair)) {
    const before = s.slice(from, m.index), clause = before.split(/[,.;:?!]|\b(?:and|while|whereas|with|plus)\b/i).at(-1) ?? '', mid = m[3]!.trim().split(/\s+/).filter(Boolean), after = m[6]!.trim().split(/\s+/).filter(Boolean);
    const u1 = mid[0] && UNIT.test(mid[0]) ? mid.shift()! : '', u2 = after[0] && UNIT.test(after[0]) ? after.shift()! : '';
    // GB against TB needs a conversion, and a limit without the unit of the use is not sure.
    if ((u1 && u2 && u1 !== u2) || (!u1 && u2)) return null;
    // "averaged 15 concurrent queries but peaked at 96 of 100": the mean names the thing, and only the peak counts.
    const mean = new RegExp(String.raw`\b(?:averag\w+|mean of)\s+${NUM}((?:\s+[\p{L}-]+){1,4}?)\s+but\b`, 'iu').exec(clause);
    const name = label(mid.join(' ')) || (mean ? label(mean[2]!) : '') || label(clause) || label(after.join(' ')); if (!name || /\d/.test(name)) return null;
    const used = times(m[1]!, m[2]), limit = times(m[4]!, m[5]); if (!(limit > 0) || used > limit * 2) return null;
    // "14 of 20 million": the scale of the limit alone is not clear for the use.
    if (!m[2] && m[5]) return null;
    rows.push({ name, used, limit, unit: u1 || u2 }); rest = rest.replace(m[0], ' '); if (mean) rest = rest.replace(mean[0], ' '); from = m.index + m[0].length;
  }
  if (rows.length < 2 || rows.length > 8 || /\d/.test(rest) || new Set(rows.map((r) => r.name.toLowerCase())).size !== rows.length) return null;
  if (/\b(?:one|two|three|four|five|six|seven|eight|nine|ten|dozen|hundred|half|double|twice)\b/i.test(rest)) return null;
  const big = (n: number) => (n >= 1e9 && n % 1e7 === 0 ? `${n / 1e9} billion` : n >= 1e6 && n % 1e4 === 0 ? `${n / 1e6} million` : n.toLocaleString('en-US', { maximumFractionDigits: 6 })), say = (n: number, u: string) => `${big(n)}${u ? ` ${u}` : ''}`, share = (r: { used: number; limit: number }) => Number(((r.used / r.limit) * 100).toFixed(6)), pct = (r: { used: number; limit: number }) => `${Number(share(r).toFixed(2))}%`;
  const order = [...rows].sort((a, b) => share(b) - share(a)), top = order.filter((r) => share(r) === share(order[0]!)), place = (r: (typeof rows)[number]) => 1 + order.filter((x) => share(x) > share(r)).length, over = order.filter((r) => share(r) > 100);
  const ties = [...new Set(order.map(share))].map((v) => order.filter((r) => share(r) === v)).filter((l) => l.length > 1);
  return { status: 'ranked', tightest: top.map((r) => r.name), resources: order.map((r) => ({ rank: place(r), name: r.name, used: r.used, limit: r.limit, unit: r.unit || null, used_pct: Number(share(r).toFixed(2)), left: Number((r.limit - r.used).toFixed(6)) })), source: 'arithmetic on the numbers in the question', as_of: new Date().toISOString(),
    answer: `First: ${list(top.map((r) => r.name))}, ${top.length > 1 ? 'equally ' : ''}at ${pct(top[0]!)} of the limit. In order: ${order.map((r) => `${place(r)}. ${r.name}: ${say(r.used, r.unit)} of ${say(r.limit, r.unit)} = ${pct(r)}, ${r.used > r.limit ? `${say(Number((r.used - r.limit).toFixed(6)), r.unit)} over the limit` : `${say(Number((r.limit - r.used).toFixed(6)), r.unit)} left`}`).join('; ')}.${ties.map((l) => ` ${list(l.map((r) => r.name))} have the same share (${pct(l[0]!)}).`).join('')}${ties.length ? ' Between equal shares, take the one that stops the service when it is full.' : ''}${over.length ? '' : ' None is over its limit.'} A share says how near the limit is and not how fast it comes nearer: look at the growth and at how long a higher limit takes to get. A peak comes from samples, so a shorter peak between two samples can be higher.` };
}
