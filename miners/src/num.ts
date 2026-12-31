/** Integer amount to an exact decimal string. */
export function units(raw: bigint, decimals: number): string {
  const neg = raw < 0n;
  const s = (neg ? -raw : raw).toString().padStart(decimals + 1, '0');
  const cut = s.length - decimals;
  const frac = s.slice(cut).replace(/0+$/, '');
  return `${neg ? '-' : ''}${s.slice(0, cut)}${frac ? `.${frac}` : ''}`;
}

/** A contract can return any text as its name. Keep one short label of it, so that it cannot pass as part of an answer. */
export const plainLabel = (t: string) => t.replace(/[^\p{L}\p{N}\p{P}\p{S} ]/gu, ' ').trim().split(/https?:|[.!?:;"]\s/)[0].slice(0, 40).trim();

const COUNT = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'fifteen', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const WORTH = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 15, 20, 30, 40, 50, 60, 70, 80, 90], ZEROS: Record<string, number> = { hundred: 1e2, thousand: 1e3, million: 1e6, billion: 1e9 };
/** "One hundred", "2.5 million", "two and a half thousand" and "half a million" as digits. Anything longer in words stays as it is. */
export const digitsOf = (s: string): string => s
  .replace(/\bhalf an? (hundred|thousand|million|billion)\b/gi, (_, z: string) => String(ZEROS[z.toLowerCase()]! / 2))
  .replace(new RegExp(`(?<![\\w.,-]|\\b(?:hundred|thousand|million|billion)\\s(?:and\\s)?)(?:(\\d+(?:\\.\\d+)?)|(an?|${COUNT.join('|')}))(\\s+and\\s+a\\s+half)?\\s+(hundred|thousand|million|billion)\\b(?!\\s+(?:and\\s+)?(?:${COUNT.join('|')}|hundred|thousand|million|\\d))`, 'gi'), (_, d: string | undefined, w: string | undefined, half: string | undefined, z: string) => String(Math.round(((d ? Number(d) : /^an?$/i.test(w!) ? 1 : WORTH[COUNT.indexOf(w!.toLowerCase())]!) + (half ? 0.5 : 0)) * ZEROS[z.toLowerCase()]! * 100) / 100));
