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
