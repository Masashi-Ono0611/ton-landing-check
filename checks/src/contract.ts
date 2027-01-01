import { guardedCall } from './guarded.ts';
import { CHAINS, addressIn, chainOf, node } from './chain.ts';
import { InputError, clean, type Answer } from './errors.ts';
import { grabJson, list } from './get.ts';

type Level = 'high' | 'medium' | 'low';
export type Finding = { name: string; swc: string | null; level: Level; where: string; why: string; fix: string };
const RANK: Record<Level, number> = { high: 3, medium: 2, low: 1 };

/** Comments and texts are blanked, so that a rule sees only code. */
const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'/g, (m) => m.replace(/[^\n]/g, ' '));
type Fn = { name: string; head: string; body: string };
function functions(code: string): Fn[] {
  const out: Fn[] = [];
  for (const m of code.matchAll(/\b(function\s+([A-Za-z_$][\w$]*)|constructor|fallback|receive|function(?=\s*\())\s*(\([^)]*\)[^{};]*)\{/g)) {
    let i = m.index! + m[0].length, deep = 1; const from = i;
    while (i < code.length && deep) { if (code[i] === '{') deep++; else if (code[i] === '}') deep--; i++; }
    out.push({ name: m[2] ?? (m[1]!.startsWith('function') ? 'fallback' : m[1]!), head: m[3]!, body: code.slice(from, i - 1) });
  }
  return out;
}
const SEND = /\.call\s*(?:\{[^}]*value[^}]*\}|\.value\s*\([^)]*\))\s*(?:\.gas\([^)]*\)\s*)?\(/;
const GUARD = /\b(only[A-Z]\w*|onlyowner|auth|authorized|requiresAuth|initializer|reinitializer|restricted)\b/;
const CHECK = /(require|if|assert)\s*\([^;]*\b(msg\.sender|_msgSender\(\))|_check(Owner|Role)|\b_only\w+\(/;
/** Fixed rules on the text of Solidity code. They find known patterns, not every fault. */
export function read(source: string): Finding[] {
  const code = strip(source), out: Finding[] = [], add = (name: string, swc: string | null, level: Level, where: string, why: string, fix: string) => { if (!out.some((f) => f.name === name && f.where === where)) out.push({ name, swc, level, where, why, fix }); };
  const old = /pragma\s+solidity\s*[\^>=~\s]*0\.([0-7])\./.test(code);
  const maps = [...code.matchAll(/\bmapping\s*\([^;]*?\)\s*(?:public|private|internal)?\s*([A-Za-z_]\w*)\s*[;=]/g)].map((m) => m[1]!);
  const structs = [...code.matchAll(/\bstruct\s+([A-Za-z_]\w*)/g)].map((m) => m[1]!), all = functions(code);
  // One line without a function around it is read as the body of one.
  if (!all.length && !/\b(contract|library|interface)\s+\w/.test(code)) all.push({ name: '', head: 'view', body: code });
  for (const f of all) {
    const at = f.name ? `${f.name}()` : 'the snippet', open = /\b(public|external)\b/.test(f.head) || !/\b(private|internal)\b/.test(f.head), guarded = GUARD.test(f.head) || CHECK.test(f.body), special = /^(constructor)$/.test(f.name);
    const call = SEND.exec(f.body);
    if (call && !/nonReentrant|noReentran|\block\b/i.test(f.head)) {
      const rest = f.body.slice(call.index + call[0].length), before = f.body.slice(0, call.index);
      const names = maps.filter((n) => new RegExp(`\\b${n}\\s*\\[`).test(before)), later = rest.match(/;\s*[\s\S]*?\b([A-Za-z_]\w*)\s*(?:\[[^\]]*\]\s*)+(?:-=|\+=|=(?!=))/);
      if (later || names.some((n) => new RegExp(`delete\\s+${n}\\s*\\[`).test(rest))) add('Reentrancy', 'SWC-107', 'high', at, 'it sends coins before it writes the new balance, so the receiver can call it again and be paid more than once', 'write the new balance before the call, and add a nonReentrant guard');
    }
    if (/tx\.origin\s*[!=]=|[!=]=\s*tx\.origin|\[\s*tx\.origin\s*\]/.test(f.body + f.head) && !/tx\.origin\s*==\s*msg\.sender|msg\.sender\s*==\s*tx\.origin/.test(f.body)) add('Authorization through tx.origin', 'SWC-115', 'high', at, 'a hostile contract that the owner calls can act as the owner', 'compare msg.sender instead');
    if (/\bdelegatecall\s*[({]/.test(f.body) && open && !guarded && /\baddress\b/.test(f.head)) add('Delegatecall to an address from the caller', 'SWC-112', 'high', at, 'foreign code runs with the storage and the coins of this contract', 'allow only fixed, trusted addresses');
    if (/\b(selfdestruct|suicide)\s*\(/.test(f.body) && open && !guarded && !special) add('Unprotected selfdestruct', 'SWC-106', 'high', at, 'anybody can delete the contract and take its coins', 'remove it, or let only the owner call it');
    if (open && !special && !guarded && !/\b(view|pure|constant)\b/.test(f.head) && !(/^init/i.test(f.name) && /initiali[sz]ed/i.test(f.body)) && /^(mint|setOwner|transferOwnership|changeOwner|setAdmin|withdrawAll|emergencyWithdraw|upgradeTo|upgradeToAndCall|pause|unpause|setImplementation|initialize|init|sweep|rescue\w*|setPrice|setFee\w*)$/i.test(f.name) && !(/^(mint|emergencyWithdraw)$/i.test(f.name) && /\b(msg\.value|balances?\w*\s*\[\s*msg\.sender|transferFrom|userInfo)/.test(f.body)) && f.body.trim()) add('Missing access control', 'SWC-105', 'high', at, 'anybody can call this privileged function', 'add an owner or role check');
    if (/(?:^|[;{}]\s*)[\w.\[\]()]+\.(?:send\s*\(|call\s*[({.])/.test(`;${f.body}`) ) add('Unchecked result of a call', 'SWC-104', 'medium', at, 'the call can fail while the function goes on as if it had worked', 'check the returned bool, or use a library that does');
    if (/(keccak256|sha3|uint(?:256)?\s*\()[^;]*\b(block\.(timestamp|number|difficulty|prevrandao|coinbase)|blockhash|now)\b[^;]*/.test(f.body) && /%|random|winner|lottery/i.test(f.body + f.name)) add('Weak randomness', 'SWC-120', 'high', at, 'block values are known to the block producer and to other contracts in the same block', 'use a verifiable random function or commit and reveal');
    if (/\becrecover\s*\(/.test(f.body) && !/address\s*\(\s*0\s*\)/.test(f.body)) add('ecrecover without a zero check', 'SWC-122', 'medium', at, 'a broken signature gives the zero address and can pass', 'refuse the zero address, or use the ECDSA library of OpenZeppelin');
    if (/\becrecover\s*\(|\.recover\s*\(/.test(f.body) && !/nonce|used|deadline|digest|claimed|executed/i.test(f.body + f.head)) add('Signature can be used again', 'SWC-121', 'high', at, 'no nonce is checked, so the same signature works many times', 'sign a nonce, the chain id and the contract address, and mark each as used');
    if (/\b\w*reserve\w*(?:\s*\*\s*\w+)?\s*\/\s*\w*reserve/i.test(f.body)) add('Price from the spot state of one pool', null, 'high', at, 'the quotient of two reserves moves with every trade, and a flash loan can move it within one transaction; whole numbers also cut off the fraction', 'use an average over time or an oracle, and scale before the division');
    if (/pragma\s+solidity\s*[\^>=~\s]*0\.[0-4]\./.test(code) && structs.some((s) => new RegExp(`(?:^|[;{}])\\s*${s}\\s+(?:storage\\s+)?\\w+\\s*;`).test(f.body))) add('Uninitialized storage pointer', 'SWC-109', 'high', at, 'a struct without a place points to the first slots of the contract, so writing to it changes other variables, such as the owner', 'mark it memory, or point it to a real entry; compilers from 0.5 refuse it');
    // Whole numbers drop the rest of a division, so a product after it carries the error on. A constant alone, as in x / 1e18 * 2, loses the same way.
    const early = /(?<![\w.)\]])\(?\s*[\w.]+(?:\[[^\]]*\])*\s*\/\s*([\w.]+)(?:\[[^\]]*\])*\s*\)?\s*\*\s*[\w(]/.exec(f.body);
    if (early && !/mulDiv|\bwad|\bray/i.test(early[0])) add('Division before multiplication', null, 'medium', at, 'Solidity divides whole numbers and cuts off the rest, so the result of the division can become 0 and the product is too small or zero' + (/total|supply|staked|shares|sum|count|length/i.test(early[1]!) ? `; it also fails when ${early[1]} is 0` : ''), 'multiply first and divide last, or use mulDiv' + (/total|supply|staked|shares|sum|count|length/i.test(early[1]!) ? `, and handle ${early[1]} == 0` : ''));
    const free = /\bunchecked\s*\{([^}]*)\}/.exec(f.body);
    if (free && /[\w\])]\s*(?:[-+*]=?\s*[A-Za-z_]|-=?\s*\d)/.test(free[1]!) && !/\b(require|assert|if)\s*\([^;{]*[<>]/.test(f.body)) add('Unchecked arithmetic', 'SWC-101', 'medium', at, 'inside "unchecked" a result below zero or above the maximum wraps around without an error, and nothing here checks the inputs', 'remove unchecked, or check the operands first');
    if (/\bgetReserves\s*\(|\bslot0\s*\(/.test(f.body) && /price|value|collateral|borrow|quote/i.test(f.body + f.name)) add('Price from the spot state of one pool', null, 'high', at, 'a flash loan can move this price within one transaction', 'use an average over time or an oracle');
    if (/\bfor\s*\([^)]*\.length/.test(f.body) && /\b_?(?:pay|payout|payOut|payUser|sendEther|sendETH|sendValue|refund)\s*\(\s*\w+\s*\[\s*\w+\s*\]|\.(transfer|safeTransfer|safeTransferFrom|transferFrom|safeTransferETH|send|call)\b/.test(f.body)) add('Payments in a loop', 'SWC-113', 'medium', at, 'one receiver that refuses, or a long list, blocks everybody', 'let each receiver withdraw');
  }
  if (old && /(\+=|-=|\*=|[\w\])]\s*[+*-]\s*[\w(])/.test(code) && !/SafeMath/.test(code)) add('Integer overflow', 'SWC-101', 'high', 'the arithmetic of the contract', 'compilers before 0.8 do not check for overflow, and SafeMath is not used', 'compile with 0.8 or later, or use SafeMath');
  if (/pragma\s+solidity\s*(\^|>=)/.test(code)) add('Floating pragma', 'SWC-103', 'low', 'the pragma line', 'the contract can be compiled with an untested version', 'pin one compiler version');
  return out.sort((a, b) => RANK[b.level] - RANK[a.level]);
}

/** Faults that a question tells in words, without code. */
const TOLD: [RegExp, Omit<Finding, 'where'>][] = [
  [/re-?entran|(external )?call\w*[^.]{0,60}before[^.]{0,40}(updat|writ|chang|reduc|decreas|zero)\w*/i, { name: 'Reentrancy', swc: 'SWC-107', level: 'high', why: 'the receiver can call the function again before the balance is written', fix: 'write the balance first, then call, and add a nonReentrant guard' }],
  [/tx\.origin/i, { name: 'Authorization through tx.origin', swc: 'SWC-115', level: 'high', why: 'a hostile contract that the owner calls can act as the owner', fix: 'compare msg.sender instead' }],
  [/delegatecall/i, { name: 'Delegatecall to foreign code', swc: 'SWC-112', level: 'high', why: 'foreign code runs with the storage and the coins of this contract', fix: 'allow only fixed, trusted addresses' }],
  [/self-?destruct/i, { name: 'Unprotected selfdestruct', swc: 'SWC-106', level: 'high', why: 'whoever may call it can delete the contract and take its coins', fix: 'remove it, or let only the owner call it' }],
  [/\b(over|under)flow/i, { name: 'Integer overflow', swc: 'SWC-101', level: 'high', why: 'compilers before 0.8 let a number wrap around', fix: 'compile with 0.8 or later, or use SafeMath' }],
  [/(no|without|missing|lacks?|unprotected)[^.]{0,30}(access control|onlyowner|modifier|permission|authori[sz]ation)|anyone can (call|mint|withdraw|upgrade)/i, { name: 'Missing access control', swc: 'SWC-105', level: 'high', why: 'anybody can call a privileged function', fix: 'add an owner or role check' }],
  [/(random|lottery|winner)[^.]{0,80}(block|timestamp|blockhash|prevrandao)|(block|timestamp|blockhash|prevrandao)[^.]{0,80}(random|lottery|winner)/i, { name: 'Weak randomness', swc: 'SWC-120', level: 'high', why: 'the block producer and other contracts know these values', fix: 'use a verifiable random function' }],
  [/signature[^.]{0,60}(replay|reus|again|no nonce|without a nonce)|replay attack/i, { name: 'Signature can be used again', swc: 'SWC-121', level: 'high', why: 'no nonce marks a signature as used', fix: 'sign a nonce, the chain id and the contract address' }],
  [/(spot|pool|reserve)[^.]{0,40}(price|oracle)|flash ?loan/i, { name: 'Price from the spot state of one pool', swc: null, level: 'high', why: 'a flash loan can move this price within one transaction', fix: 'use an average over time or an independent oracle' }],
  [/(unchecked|ignor\w+)[^.]{0,30}(return|call|send)/i, { name: 'Unchecked result of a call', swc: 'SWC-104', level: 'medium', why: 'the call can fail while the function goes on', fix: 'check the returned value' }],
];

type Abi = { type: string; name?: string; stateMutability?: string }[];
type Sourcify = { match?: string | null; abi?: Abi | null; compilation?: { name?: string; compilerVersion?: string } | null; sources?: Record<string, { content?: string }> | null };
const POWER = /^(mint\w*|pause|blacklist\w*|addBlackList|freeze\w*|wipe\w*|destroyBlackFunds|setFee\w*|setTax\w*|setParams|upgradeTo\w*|setImplementation|rescue\w*|sweep\w*|setMaxTx\w*|enableTrading|setMinter|configureMinter)$/i;
const IMPL = '0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc', BEACON = '0xa3f0ad74e5423aebfd80d3ef4346578335a9a72aeaee59ff6cb3582b35133d50', OLD_IMPL = '0x7050c9e0f4ca769c69bd3a8ef740bc37934f8e2c036e5a723fd8ee048ed3f8c3';
const files = (s: Sourcify | null) => Object.entries(s?.sources ?? {}).filter(([p]) => !/openzeppelin|node_modules|solmate|solady|^@/i.test(p)).map(([, v]) => v.content ?? '').join('\n').slice(0, 600_000);

/** "Can the owner freeze my coins?" We see only names of functions, so the answer says that. */
export const freeze = (asked: string, powers: string[] | null): string => {
  if (!powers || !/\b(?:can|could|may|able|possible|power)\b[^?]*\b(?:freeze|block|blacklist|seize|lock)\b/i.test(asked)) return '';
  const all = powers.filter((p) => /pause|freeze(?:Trading|All|Transfers|Token)/i.test(p)), one = powers.filter((p) => /black|freeze|wipe/i.test(p) && !all.includes(p));
  return one.length ? `By the names of its functions, yes: ${list(one)} can stop single addresses. We read the names and did not run them. ` : all.length ? `It has ${list(all)}, which often stops transfers for everybody, but we did not check what it stops here. We saw no function with a usual name for freezing one address. ` : 'We found no function with a usual name for freezing in its source, but a function can have another name. ';
};
export async function contract(q: { contract: string; chain: string; question?: string }, now = Date.now()): Promise<Answer> {
  const as_of = new Date(now).toISOString(), say = (f: Finding) => `${f.name}${f.swc ? ` (${f.swc})` : ''} in ${f.where}, ${f.level}: ${f.why}. Fix: ${f.fix}.`;
  if (q.contract.length > 30_000) throw new InputError('"contract" is too long. Send at most 30,000 characters.');
  const from = /0x[0-9a-fA-F]{40}(?![0-9a-fA-F])/.exec(q.contract.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, ' '))?.[0] ?? null;
  const text = q.contract.trim(), code = /\b(contract|library|function|modifier|constructor)\b[^;{]*\{/.test(text) || /\becrecover\s*\([^)]*,[^)]*\)/.test(text) || /^\s*(?:u?int\d*|address|bool|bytes\d*|mapping|require|unchecked|assembly|for)\b[^\n]*[;{}]/m.test(text);
  if (!text) throw new InputError('Give "contract": an address (0x and 40 hex characters) or Solidity code.');
  if (code || !from) {
    const all = code ? read(text) : TOLD.filter(([w]) => w.test(text.replace(/\b(no|not|never|without|protected (against|from)|prevents?|avoids?|safe (against|from)|guards? against)\s+(vulnerable to |any |a |an )?(re-?entrancy|(integer )?(over|under)flows?|replay( attacks?)?|flash ?loans?|self-?destruct|delegatecall|tx\.origin)/gi, ' '))).map(([, f]) => ({ ...f, where: 'the described code' }));
    if (!code && !all.length) return { status: 'nothing_to_read', address: null, chain: null, verdict: 'cannot be judged', risk_level: null, findings: [], finding_count: 0, source_published: null, upgradeable: null, owner: null, source: null, as_of, answer: `This contract cannot be judged yet: ${/0x[0-9a-fA-F]+/.test(text) ? 'the address is not complete (0x and 40 hex characters are needed)' : /[\w/]+\.sol\b/.test(text) ? `"${clean(text, 80)}" names a place in a source file, but not the file itself` : 'there is no address and no Solidity code'}, and the description names no fault that we know. Send the full address and the chain, or the code. No finding here does not mean that it is safe.` };
    const said = code && !all.some((f) => f.level !== 'low') ? guardedCall(text) : '', worst = all[0]?.level ?? null, real = all.filter((f) => f.level !== 'low');
    return { status: 'code_read', address: null, chain: null, verdict: worst === 'high' ? 'vulnerable' : worst === 'medium' ? 'needs changes' : said ? 'no serious problem found' : 'no known pattern found', risk_level: worst === 'high' ? 'HIGH' : worst === 'medium' ? 'MEDIUM' : 'LOW', findings: all, finding_count: all.length, source_published: true, upgradeable: null, owner: null, source: `fixed rules on the ${code ? 'code' : 'description'} that you sent`, as_of,
      answer: `${said ? `${said} ` : ''}${real.length ? `${real.length} problem${real.length === 1 ? '' : 's'}${all.length > real.length ? ' and a small note' : ''}. ${all.map(say).join(' ')}` : `None of our fixed rules found a serious problem.${all.length ? ` ${all.map(say).join(' ')}` : ''}`} ${code ? 'These rules find known patterns in the text.' : 'We did not see the code, only its description.'} They do not follow the business logic, so this is not a full audit.` };
  }
  const address = from.toLowerCase(), chain = chainOf(q.chain), id = CHAINS[chain]!.id;
  const slot = (s: string) => node(chain, 'eth_getStorageAt', [address, s, 'latest']).then(addressIn, () => undefined), src = (a: string) => grabJson<Sourcify>(`https://sourcify.dev/server/v2/contract/${id}/${a}?fields=abi,compilation,sources`, {}, 10, 2).catch(() => undefined);
  const byte = await node(chain, 'eth_getCode', [address, 'latest']) ?? '0x', base = { address, chain, as_of };
  if (byte === '0x' || /^0xef0100/i.test(byte)) return { ...base, status: 'no_contract', verdict: 'not a contract', risk_level: null, findings: [], finding_count: 0, source_published: false, upgradeable: null, owner: null, source: `${chain} JSON-RPC`, answer: `There is no contract at ${address} on ${chain}${byte === '0x' ? '' : ' (it is a wallet that borrows code by EIP-7702)'}, so there is nothing to audit. ${/^0x0{40}$/.test(address) ? 'This is the zero address: coins that go there are lost.' : 'It is an ordinary wallet or unused address on this chain. The contract can be on another chain: check which one is meant before you send anything.'}` };
  const [impl, beacon, old, ownerRaw, own] = await Promise.all([slot(IMPL), slot(BEACON), slot(OLD_IMPL), node(chain, 'eth_call', [{ to: address, data: '0x8da5cb5b' }, 'latest']).catch(() => null), src(address)]);
  const mini = /^0x363d3d373d3d3d363d73([0-9a-f]{40})5af4/i.exec(byte)?.[1], behind = impl ?? old ?? (mini ? `0x${mini}` : null) ?? (beacon ? await node(chain, 'eth_call', [{ to: beacon, data: '0x5c60da1b' }, 'latest']).then(addressIn, () => null) : null), unread = [impl, beacon, old].includes(undefined), owner = addressIn(ownerRaw);
  const [inner, ownerCode] = await Promise.all([behind ? src(behind) : null, owner ? node(chain, 'eth_getCode', [owner, 'latest']).catch(() => null) : null]);
  const main = behind ? inner : beacon ? undefined : own, published_code = files(main ?? null), found = published_code ? read(published_code) : [], upgradeable = impl || old || beacon ? true : unread ? null : false, published = main === undefined ? null : !!main;
  const powers = [...new Set((main?.abi ?? []).filter((a) => a.type === 'function' && !['view', 'pure'].includes(a.stateMutability ?? '') && POWER.test(a.name ?? '')).map((a) => clean(a.name!, 40)))].slice(0, 8);
  const person = owner && (ownerCode === '0x' || /^0xef0100/i.test(ownerCode ?? ''));
  const high = found.filter((f) => f.level === 'high' && f.swc !== 'SWC-101').length;
  const level = published === null ? 'UNKNOWN' : published === false ? 'HIGH' : upgradeable || (person && powers.length) || high ? 'MEDIUM' : unread ? 'UNKNOWN' : 'LOW';
  const notes = [published === false ? 'its source code is not published on Sourcify, so nobody can read there what it does' : published === null ? 'the source could not be read at the moment' : `its source is published${main?.compilation?.compilerVersion ? ` (compiler ${clean(main.compilation.compilerVersion.split('+')[0]!, 20)})` : ''}`,
    upgradeable ? `it is a proxy${behind ? ` to ${behind}` : ''}: an administrator can replace all of its code` : mini ? `it is a fixed copy of ${behind}` : unread ? 'we could not read whether it is a proxy, so its code may be replaceable' : 'we found no standard proxy slot, so the code looks fixed',
    owner ? `owner() is ${owner}, ${person ? 'a single wallet with one key' : ownerCode ? 'a contract, such as a multisig or a timelock' : 'of an unknown kind'}` : 'it has no owner() that we can read, but it can have other roles',
    ...(powers.length ? [`the published functions include ${list(powers)}`] : [])];
  return {
    ...base, status: 'contract_read', name: main?.compilation?.name ? clean(main.compilation.name, 60) : null, verdict: published === null ? 'cannot be judged: the source could not be read' : published === false ? 'cannot be judged: no public source' : high ? 'review these patterns' : found.length ? 'only weak patterns found' : 'no known pattern found', risk_level: level, findings: found.slice(0, 12), finding_count: found.length, source_published: published, upgradeable, implementation: behind, owner, owner_is_single_key: owner ? !!person : null, privileged_functions: powers,
    source: `${chain} JSON-RPC and Sourcify`,
    answer: `${freeze(q.question ?? q.contract, published ? powers : null)}${main?.compilation?.name ? `${clean(main.compilation.name, 60)} at ` : ''}${address} on ${chain}: trust risk ${level}. ${notes.map((n) => (n.startsWith('owner()') ? `Its ${n}` : n[0]!.toUpperCase() + n.slice(1))).join('. ')}.${published_code ? found.length ? ` Our fixed rules marked ${found.length} place${found.length === 1 ? '' : 's'} to review: ${found.slice(0, 4).map((f) => `${f.name}${f.swc ? ` (${f.swc})` : ''} in ${f.where}`).join('; ')}. A mark is a pattern in the text and can be harmless in its context.` : ' Our fixed rules found no known bad pattern in the source.' : ''} Published source is not the same as safe source, and this is not a full audit.`,
  };
}
