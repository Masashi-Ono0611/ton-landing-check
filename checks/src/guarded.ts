/*
 * What one short function of Solidity does, in words: who can call it, which values it takes, and what it writes.
 * Only plain statements are read. One statement that is not understood gives null, because a half-read function would be described wrongly.
 */
const ID = '[A-Za-z_]\\w*';
type Bound = { low: bigint | null; high: bigint | null; not: string[] };

export function guardedCall(text: string): string | null {
  const code = text.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, ' '), all = [...code.matchAll(/\bfunction\s+([A-Za-z_]\w*)\s*\(([^)]*)\)([^{};]*)\{([^{}]*)\}/g)]; if (all.length !== 1 || (code.match(/\bfunction\s+[A-Za-z_]\w*\s*\(|\bfunction\s*\(|\b(?:receive|fallback)\s*\(\s*\)/g) ?? []).length !== 1 || /\b(?:modifier|constructor|assembly|unchecked|delegatecall|selfdestruct)\b/.test(code)) return null;
  const [whole, name, params, head, body] = all[0]! as unknown as [string, string, string, string, string], rest = code.replace(whole, ' ');
  if (!/^\s*(?:external|public)\s*$/.test(head)) return null;
  const args = new Map<string, string>(); for (const p of params.split(',').map((x) => x.trim()).filter(Boolean)) { const m = new RegExp(`^(u?int\\d*|address|bool|string|bytes\\d*)(?:\\s+(?:calldata|memory))?\\s+(${ID})$`).exec(p); if (!m) return null; args.set(m[2]!, m[1]!); }
  const state = new Map([...rest.matchAll(new RegExp(`\\b(mapping\\s*\\([^)]*\\)|u?int\\d*|address|bool|string|bytes\\d*)\\s+(?:public\\s+|private\\s+|internal\\s+)?(${ID})\\s*(?:=[^;]*)?;`, 'g'))].map((m) => [m[2]!, m[1]!] as const));
  let who: string | null = null; const bounds = new Map<string, Bound>(), other: string[] = [], writes: { to: string; op: string; what: string }[] = [], of = (n: string) => { const b = bounds.get(n) ?? { low: null, high: null, not: [] }; bounds.set(n, b); return b; };
  for (const line of body.split(';').map((x) => x.replace(/\s+/g, ' ').trim()).filter(Boolean)) {
    const need = /^require\s*\((.*?)(?:,\s*(?:"[^"]*"|'[^']*'))?\)$/.exec(line);
    if (need) {
      if (/\|\||\?/.test(need[1]!)) return null;
      for (const c of need[1]!.split('&&').map((x) => x.trim())) {
        const me = new RegExp(`^(?:msg\\.sender == (${ID})|(${ID}) == msg\\.sender)$`).exec(c); if (me) { const n = (me[1] ?? me[2])!; if (who || state.get(n) !== 'address' || args.has(n)) return null; who = n; continue; }
        const full = new RegExp(`^bytes\\((${ID})\\)\\.length (?:> 0|!= 0|>= 1)$`).exec(c); if (full && args.get(full[1]!) === 'string') { of(full[1]!).not.push('empty'); continue; }
        const zero = new RegExp(`^(${ID}) != address\\(0\\)$`).exec(c); if (zero && args.get(zero[1]!) === 'address') { of(zero[1]!).not.push('zero'); continue; }
        const num = new RegExp(`^(${ID}) (<=|>=|<|>|!=) (\\d[\\d_]*)$`).exec(c); if (num && /^uint/.test(args.get(num[1]!) ?? '')) { const b = of(num[1]!), v = BigInt(num[3]!.replace(/_/g, '')); if (num[2] === '!=') { if (v !== 0n) return null; b.low = b.low === null || b.low < 1n ? 1n : b.low; } else if (num[2]![0] === '<') { const h = num[2] === '<' ? v - 1n : v; b.high = b.high === null || h < b.high ? h : b.high; } else { const l = num[2] === '>' ? v + 1n : v; b.low = b.low === null || l > b.low ? l : b.low; } continue; }
        if (!/^[\w.[\]!<>=() +\-*]+$/.test(c) || /\bmsg\.sender\b|\bmsg\.value\b/.test(c)) return null; other.push(c);
      }
      continue;
    }
    if (/^emit [A-Za-z_]\w*\([^;]*\)$/.test(line)) continue;
    const set = new RegExp(`^(${ID}(?:\\[[\\w.]+\\])*) (=|\\+=|-=) ([\\w.]+)$`).exec(line); if (!set || !state.has(set[1]!.split('[')[0]!) || !/^(?:true|false|\d[\d_]*|[A-Za-z_]\w*|block\.timestamp|msg\.sender)$/.test(set[3]!)) return null;
    writes.push({ to: set[1]!, op: set[2]!, what: set[3]! });
  }
  if (!writes.length) return null;
  const out = [who ? `Only the address that is stored in ${who} can call ${name} with success; a call from any other address reverts.` : `Anyone can call ${name}: it does not look at the caller.`];
  for (const [n, b] of bounds) {
    if (b.low !== null && b.high !== null && b.low > b.high) return null;
    if (b.not.includes('empty')) out.push(`${n} cannot be empty: it needs at least one byte. A text of blanks alone is not refused.`); else if (b.not.includes('zero')) out.push(`${n} cannot be the zero address.`);
    else out.push(b.high !== null ? `${n} can be a whole number from ${b.low ?? 0n} to ${b.high}, both included; anything else reverts.` : b.low === 1n ? `${n} cannot be 0: it must be a whole number of 1 or more.` : `${n} must be a whole number of ${b.low} or more.`);
  }
  for (const n of args.keys()) if (/^(?:uint|string)/.test(args.get(n)!) && !bounds.has(n) && writes.some((w) => w.what === n) && !writes.some((w) => w.what === n && w.op !== '=') && !other.some((c) => new RegExp(`\\b${n}\\b`).test(c))) out.push(`${n} has no limit here: ${args.get(n) === 'string' ? 'an empty text is accepted too' : '0 and every other whole number of its type are accepted'}.`);
  if (other.length) out.push(`It also needs: ${other.join(' and ')}.`);
  for (const w of writes) {
    const base = w.to.split('[')[0]!, seen = other.some((c) => new RegExp(`\\b${base}\\b`).test(c));
    if (w.op === '+=') out.push(`A call that succeeds adds ${w.what} to ${w.to}.`); else if (w.op === '-=') out.push(`A call that succeeds takes ${w.what} off ${w.to}. With Solidity 0.8 or later it reverts if ${w.what} is larger than ${w.to}.`);
    else if (/^(?:true|false)$/.test(w.what)) out.push(`A call that succeeds sets ${w.to} to ${w.what}.${seen ? '' : ` It does not look at the old value, so it can be called again.`} ${name} itself has no way to set it back to ${w.what === 'true' ? 'false' : 'true'}.`);
    else out.push(`A call that succeeds replaces ${w.to} with ${w.what}.`);
  }
  return `${out.join(' ')} This is what the piece of code says. It does not show who controls ${who ? 'that address' : 'the contract'}, or what other parts of the contract do.`;
}
