import { spareAllowance } from './changes.ts';
import { CHAINS, chainOf, node } from './chain.ts';
import { InputError, clean, type Answer } from './errors.ts';
import { list } from './get.ts';
import type { Lists } from './sanctions.ts';

type Sign = { why: string; weight: number };
const HEX = /0x[0-9a-fA-F]{40}(?![0-9a-fA-F])/g;
const arg = (data: string, i: number) => data.slice(10 + i * 64, 74 + i * 64), addr = (w: string) => `0x${w.slice(24)}`.toLowerCase();
/** Nobody holds the key of these addresses. */
const BURN = /^0x(?:0{40}|0{36}dead|dead0{36}|0{39}1)$/i, LOST: Sign = { why: 'the receiver is a burn address that nobody controls, so what is sent there is lost for good', weight: 60 };
/** What the call data of a transaction gives away. */
export function calldata(data: string): { what: string; signs: Sign[]; parties: string[] } {
  const id = data.slice(0, 10).toLowerCase(), big = (i: number) => (/^[0-9a-f]{64}$/i.test(arg(data, i)) ? BigInt(`0x${arg(data, i)}`) : null), full = 2n ** 255n;
  const spender = () => addr(arg(data, 0));
  if ((id === '0x095ea7b3' || id === '0x39509351') && big(1) !== null) return { what: `an approval for ${spender()}`, parties: [spender()], signs: big(1)! >= full ? [{ why: 'for an ordinary token it is an unlimited approval, so the spender can take all of it now and later', weight: 50 }] : big(1) === 0n ? [] : [{ why: 'it lets another address spend tokens', weight: 15 }] };
  if (id === '0xa22cb465' && big(1) !== null) return { what: `an approval of all NFTs of one collection for ${spender()}`, parties: [spender()], signs: big(1) ? [{ why: 'it gives an operator control of every NFT of this collection', weight: 55 }] : [] };
  if ((id === '0xd505accf' || id === '0x8fcbaf0c')) return { what: 'a permit, which is an approval by signature', parties: big(1) === null ? [] : [addr(arg(data, 1))], signs: [{ why: 'it is an approval that was signed off the chain, a common way to drain wallets', weight: 35 }] };
  if (id === '0xa9059cbb' && big(1) !== null) return { what: `a token transfer to ${spender()}`, parties: [spender()], signs: BURN.test(spender()) ? [LOST] : [] };
  if (id === '0x23b872dd' && big(2) !== null) return { what: 'a token transfer on behalf of a holder', parties: [addr(arg(data, 0)), addr(arg(data, 1))], signs: [] };
  if (id === '0xf2fde38b' && big(0) !== null) return { what: `a change of the owner to ${spender()}`, parties: [spender()], signs: [{ why: 'it hands the control of a contract to another address', weight: 45 }] };
  if (id === '0x3659cfe6' || id === '0x4f1ef286') return { what: 'an upgrade of a proxy', parties: [], signs: [{ why: 'it replaces the code of a contract', weight: 45 }] };
  return { what: data.length > 2 ? `a contract call (${id})` : 'a plain transfer', parties: [], signs: [] };
}

/** Warnings that a description can hold. Every one is a fixed rule, so the same words always give the same grade. */
const RULES: [RegExp, number, string][] = [
  [/\b(sanction(s|ed)?|ofac|sdn|embargo(ed)?|north korea|dprk|iran(ian)?|lazarus)\b/i, 80, 'it names sanctions or a sanctioned party'],
  [/\b(?:duplicate[ds]?|identical|repeat(?:ed)?)\b[^.;]{0,30}\b(?:payments?|charges?|transfers?|invoices?|wires?|transactions?|debits?)\b|\b(?:payments?|charges?|transfers?|invoices?|wires?|debits?|transactions?)\b[^.;]{0,30}\b(?:is|are|was|were|looks?|seems?)\s+(?:a\s+)?(?:duplicate|identical)|\b(?:paid|charged|billed|debited|sent)(?: \w+)? (?:twice|two times)\b|\bdouble[ -](?:charged?|paid|payments?|billed|billing|spend)\b|\b(?:already (?:been )?paid)\b[^;]{0,80}\b(?:again|second|queued|scheduled|pending)\b/i, 55, 'the same payment seems to be made two times, so hold the second one and compare the invoice, the amount and the payee'],
  [/\b(tornado ?cash|mixers?|tumblers?|sinbad|chipmixer|blender\.io)\b/i, 70, 'the money comes from or goes to a mixer: it pools the coins of many people and pays out others, so the link between the sender and the receiver is lost'],
  [/\b(unlimited|infinite|max(imum)?(?:[ _](?:possible|token))?[ _]?(uint256|approval|allowance|amount of)|uint256[ .]?max)\b/i, 60, 'it gives an unlimited approval: the spender can take all of that token now and later, also money that comes in after this purchase, and not only the sum of this order; approve only the sum, and take the right back after use'],
  [/\b(setApprovalForAll|permit2?|increaseAllowance)\b/i, 35, 'it gives another party the right to move assets: the signature itself moves nothing, and the right lasts until it is used up, ends by its own date or is taken back'],
  [/\b(drainer|phishing|scam|stolen|hack(ed)?|exploit(er)?|rug ?pull|ransom(ware)?|darknet)\b/i, 70, 'it names stolen money, phishing or another crime'],
  [/(?<!\b(?:not|never|no|without|n['’]t|nobody|nothing|denie[sd]|rather than)\b[^.;,?!]{0,40})\b(?:bypass\w*|avoid\w*|evad\w*|circumvent\w*|escap\w*|dodg\w*|get around|slip (?:past|under)|stay under|not trigger)\b(?!\s+(?:false|errors?|fees?|delays?))[^.;?!]{0,40}\b(?:monitoring|(?:transaction|exchange|payment|financial|account|blockchain|wallet)(?:['’]s)?\s+(?:\w+\s+)?surveillance|screening|reporting|reports?|detection|alerts?|controls|compliance|aml|kyc|limits?)\b(?!\s+(?:errors?|mistakes?|fees?))/i, 70, 'the text itself says that the aim is to get past monitoring or a limit: that is a sign of structuring, whatever the reason of the payment'],
  [/\b(?:prevents?|keeps?|stops?|hides?)\s+(?:(?:the|this|that|our|your|my|a|any|such|each)\s+)?(?:\w+\s+)?(?:transactions?|payments?|transfers?|purchases?|deals?|sales?|it|this|amounts?|sums?)\s+(?:\w+\s+)?(?:from (?:appearing|showing(?: up)?|being (?:reported|flagged|seen|noticed))|out of|off)\b[^.;?!]{0,40}\b(?:reports?|reporting|monitoring|alerts?|compliance|regulators?|authorities)\b/i, 70, 'the text says that the payment is arranged so that a report or a check does not see it'],
  [/\b(structur(ed|ing)|(?:divid|split|break)ing\b[^.;?!]{0,60}\b(?:into|in)\b[^.;?!]{0,20}\b(?:transfers|payments|transactions|parts|deposits|withdrawals)|(split|divided|broken)( up)? (in|into|across|between|over)\b|smurf(ing|ed)?|just (under|below)|below (the )?(\$?10,?000|reporting|threshold))\b/i, 55, 'the money is split, or the amounts stay just under a reporting limit: each part looks small by itself, so no single report shows the whole sum'],
  [/\b(rapid(ly)?|within (a few |\d+ )?(seconds|minutes|hours?)|(?<!(?:low|normal) )velocity(?!(?:[\s:=]+(?:check|is)\b)*[\s:=]+(?:low|normal|none|ok|[01])\b)|burst|back[- ]to[- ]back|multiple (transfers|transactions|cards|attempts))\b/i, 25, 'many payments follow each other fast, so the money can be gone before a review stops it'],
  [/\b(new(ly)?[- ](created|opened|registered|funded)?\s*(wallet|account|address|contract|merchant|device|payee|beneficiary|customer)|(account|wallet|contract|address)\b[^.]{0,30}\b(\d+ (minutes|hours|days) (old|ago)|created today|brand[- ]new)|first[- ]time)\b/i, 25, 'a party or a device is new, so there is no history to compare it with'],
  [/\b(unverified|not verified|unknown (contract|sender|recipient|counterparty|party)|anonymous|no history)\b/i, 25, 'a party or its code is not known, so nobody can say who gets the money'],
  [/\b(high[- ]risk (country|jurisdiction|merchant)|offshore|tor\b|vpn|proxy ip|ip (address )?(mismatch|differs)|(billing|shipping|country|location)[^.]{0,30}(mismatch|differ|does not match|different))/i, 30, 'the place or the address does not fit'],
  [/\b(changed? (the )?(bank|account|payee|payment) details|new bank (details|account)|urgent(ly)?|gift cards?)\b/i, 40, 'the payment details were changed or somebody makes pressure'],
  [/\b(velocity|fraud|risk|aml|security|monitoring)\s+(alert|flag|hit|warning)s?\b|\bflagged\b/i, 45, 'a monitoring system has raised an alert'],
  [/\b(crypto[- ]?(vouchers?|atm)|prepaid (cards?|vouchers?)|quasi[- ]cash|money orders?|wire to a stranger)\b/i, 40, 'the goods are as good as cash: they cannot be taken back, and the trail ends with them'],
  [/\b(gambling|casinos?|betting)\b/i, 30, 'the trade is one that banks watch closely'],
  [/\b(unlicen[sc]ed|illegal|prohibited|not (allowed|permitted|legal)|(requires?|needs?|without) (a |an |any )?(valid |local )*licen[cs]e)\b/i, 45, 'the trade may not be allowed where the payer is'],
  [/\b(failed|declined) (attempts?|payments?|transactions?|authori[sz]ations?)\b/i, 25, 'earlier tries failed'],
  [/\b(unusual|out of (pattern|character)|\d+ ?(x|times) (the |their |its |his |her )?(usual|average|normal|typical)|far above|3 ?am|middle of the night)\b/i, 25, 'it does not fit the usual behaviour'],
];
/** One sum that goes out in several payments to different wallets, or in equal parts. It can be honest (each subcontractor is paid), and it is also how a sum is kept under a limit or its receiver is hidden, so it is a mark to check and no verdict. */
export function splitPay(text: string): { signs: Sign[]; note: string } {
  const none = { signs: [], note: '' }; if (/\b(?:multi-?sig|revenue share|split (?:the )?(?:bill|dinner|rent)|payroll|salar(?:y|ies)|airdrop)\b/i.test(text)) return none;
  const N = '(\\d{1,3}|two|three|four|five|six|seven|eight|nine|ten|several|multiple|many|a few)', PAY = '(?:(?:bank|wire|token|equal|separate|smaller|individual|different|crypto|stablecoin)\\s+){0,3}(?:transfers?|payments?|transactions?|instal(?:l)?ments?|deposits?|parts|portions|tranches|sends|wires)', WHO = '(?:(?:separate|different|distinct|various|individual|other|new|unrelated|unknown|personal|crypto|bank)\\s+){1,3}(?:wallets?|address(?:es)?|accounts?|recipients?|beneficiar(?:y|ies)|payees?|people|persons|parties)\\b(?!\\s+(?:statement|number))';
  const not = (at: number) => /\b(?:no|not|never|without|instead of|rather than|avoid)\b[^.;,?!]{0,25}$|n['’]t\b[^.;,?!]{0,25}$/i.test(text.slice(0, at));
  const parts = [...text.matchAll(new RegExp(`\\b${N}\\s+${PAY}\\b`, 'gi'))].filter((m) => !/^(?:0|1)$/.test(m[1]!) && !not(m.index)), many = [...text.matchAll(new RegExp(`\\b(?:(?:to|into|across|between|among|over)\\s+(?:${N}\\s+)?${WHO}|each\\s+(?:one\\s+)?to\\s+(?:a|another)\\s+(?:separate|different|new|distinct)\\s+(?:wallet|address|account)\\b)`, 'gi'))].filter((m) => (/s\b/i.test(m[0].split(/\s+/).at(-1)!) || /people|^each/i.test(m[0])) && !not(m.index));
  const asks = /\b(?:request\w*|asks?|asked|asking|instruct\w*|wants?|wanted|demand\w*|propos\w*|tells?|told|pay\w*|paid|send\w*|sent|transfer\w*|receiv\w*|invoice\w*|supplier|vendor|settl\w*)\b/i.test(text); if (!asks || !many.length || !parts.length && !/\b(?:split|divid\w+|broken? (?:up|into)|spread|portion\w*)\b/i.test(text)) return none;
  // Several bills, orders or sellers, each paid by itself, are no split of one sum.
  const apart = /\b(?:unrelated|different|separate|various|respective|distinct|several|multiple|both|two|three|four|five|six|\d{1,2})\s+(?:\w+\s+)?(?:invoices|bills|orders|purchases|contracts|suppliers|vendors|sellers|shops|projects|jobs|debts|rents)\b|\b(?:our|my|the|their)\s+(?:\w+\s+)?(?:invoices|bills|suppliers|vendors|sellers)\b|\beach\s+(?:\w+\s+)?(?:for|against|with|covers|pays)\s+(?:its|their|his|her|an?|one)\s+(?:own|separate|different)?\s*(?:invoice|bill|order|contract|purchase)\b/i.test(text);
  const cut = [...text.matchAll(/\b(?:split(?:s|ting)?|divid(?:e|es|ed|ing)|broken? (?:up|into)|spread)\b/gi)].some((m) => !not(m.index)), money = /(?:[$€£]\s?\d|\d[\d,.]*\s*(?:k\b|USD[CT]?|DAI|ETH|BTC|TON|SOL|EUR|GBP|dollars|euros|pounds)|\b(?:an?|one|the|this|his|her|their|its)\s+(?:\w+\s+){0,2}(?:payment|sum|amount|invoice|bill|balance|total|deposit|fee|refund)\b)/i, through = /\b(?:through|via|in|by|as|over|using|into|across)\s*$/i;
  // "9,900 USDC through three transfers": the whole comes first, and then the parts of it.
  if (apart || !cut && !parts.some((m) => through.test(text.slice(0, m.index)) && money.test(text.slice(0, m.index).split(/[.?!]\s/).at(-1)!)) || cut && !money.test(text)) return none;
  // "Different wallets, all owned by that supplier" names one receiver.
  const sameOwner = /\b(?:all|both|each)\b[^.?!]{0,30}\b(?:owned|held|controlled)\s+by\s+(?:the\s+|that\s+|this\s+|my\s+|our\s+)?(?:same\s+)?\p{L}+|\b(?:their|his|her|its) own wallets\b/iu.test(text);
  return { signs: [{ why: 'one sum is split into several payments, and a split can keep each part under a limit or a review', weight: 30 }, sameOwner ? { why: 'the parts go to different wallets, and that one party owns all of them is only a statement in your text', weight: 20 } : { why: 'the parts go to different wallets, so the party that sends the bill may not be the one that gets all the money, and each receiver has to be known', weight: 30 }], note: ` There can be an honest reason, for example that each receiver is a subcontractor who is paid directly${/\b(?:explain\w*|sa(?:ys?|id|ying)|claim\w*|because|since|reason)\b/i.test(text) ? ', and the reason in your text is a statement that nobody has proved yet' : ''}. So these are marks to check and no proof of evasion. Before you pay: ask for the contract and an invoice of each receiver, confirm each wallet over a contact that you know already, and screen each address.${/0x[0-9a-f]{40}|\b(?:EQ|UQ)[\w-]{46}\b/i.test(text) ? '' : ' Your text names no address, so we screened no wallet.'}` };
}
/** What the other side says about itself is no evidence: "the site says it is safe because the contract is verified". */
const BOAST = /\b(?:site|website|page|app|dapp|team|seller|sender|caller|support|agent|admin|message|e-?mail|text|pop-?up|they|he|she|it|project)\s+(?:\w+\s+)?(?:says?|said|claims?|claimed|tells?|told|promis\w+|assur\w+|insists?|states?)\b|\baccording to (?:the|their|its)\b/i;
const CALM = /\b(verified|known|trusted|recurring|regular|payroll|long[- ]standing|established|same (device|country)|monthly|whitelisted|usual|good standing|tenure)\b/gi;
/** USDC, USDT, DAI and LINK on Ethereum. A token that is sent to a contract of a token does not come back. WETH is left out: ether that goes there is wrapped. */
const COIN_ = /^0x(?:a0b86991c6218b36c1d19d4a2e9eb0ce3606eb48|dac17f958d2ee523a2206206994597c13d831ec7|6b175474e89094c44da98b954eedeac495271d0f|514910771af9ca656af840dff83e8264ecf986ca)$/i;
const TRAP: Sign = { why: 'the receiver is the contract of a token itself, not a wallet: coins that are sent there are refused or lost for good, because nobody can send them back', weight: 60 };
/** "Should it be flagged?" is a question, and no alert. */
const RAISED = /\b(?:was|were|been|has|got|is|are|system|bank|monitoring|tool)\s+(?:\w+\s+)?flagged\b|\b(?:velocity|fraud|risk|aml|security|monitoring)\s+(?:alert|flag|hit|warning)s?\b/i;
export function described(text: string): Sign[] {
  // "not sanctioned" and "no mixer" are not warnings.
  const t = text.replace(/\b(no|not|never|without|isn't|wasn't|neither|zero)\b(?: (?:a|an|any|on|linked|exposed|to|known|from|under|of|the|been|signs?|links?|exposure|hits?|matches|match))* (?:and |or )?[\w-]+(?:(?: [\w-]+)?,? (?:or|nor) (?:a |an |any |from |to )*[\w-]+)*/gi, (m) => (/not verified|no history|not match|licen[cs]e|not (allowed|permitted|legal)/i.test(m) ? m : ' '));
  const revoke = /\b(?:allowance|approval)\b[^.;]{0,40}\b(?:to|of|is|equals?|=)\s+(?:exactly\s+)?(?:zero|0)\b(?![.,]?\d)|\brevok(?:e|es|ing)\b[^.;]{0,30}\b(?:allowance|approval|permission)\b/i.test(text) && !/\b(?:grant|approv|authori[sz]|give|sign|set|allow|new)\w*\b[^.;]{0,40}\bunlimited\b/i.test(text);
  return RULES.filter(([r, , why]) => r.test(t) && (!/get past monitoring/.test(why) || r.test(text)) && !(revoke && /unlimited approval|right to move/.test(why)) && !(/monitoring system/.test(why) && /\?\s*$/.test(text) && !RAISED.test(text))).map(([, weight, why]) => ({ why, weight }));
}
const grade = (n: number) => (n >= 80 ? 'CRITICAL' : n >= 50 ? 'HIGH' : n >= 25 ? 'MEDIUM' : 'LOW');

type Tx = { from: string; to: string | null; value: string; input: string; blockNumber: string | null };
export async function txrisk(q: { transaction: string; chain: string }, lists: Lists, now = Date.now()): Promise<Answer> {
  const text = q.transaction.trim(); if (!text) throw new InputError('Give "transaction": a hash, call data, or a description of the payment.');
  if (text.length > 20_000) throw new InputError('"transaction" is too long.');
  const wallets = new Map(lists.entries.flatMap((e) => (e.w ?? []).map((w) => [w.toLowerCase(), clean(e.n[0]!, 80)] as const)));
  const hash = /(?<![0-9a-fA-F])0x[0-9a-fA-F]{64}(?![0-9a-fA-F])/.exec(text)?.[0], data = /(?<![0-9a-fA-F])0x[0-9a-fA-F]{72,}/.exec(text)?.[0];
  const rest = text.replace(hash ?? '\0', ' ').replace(data ?? '\0', ' '), found: Sign[] = described(rest), parties = new Set((rest.match(HEX) ?? []).map((a) => a.toLowerCase()));
  for (const w of rest.match(/\b[a-zA-Z0-9]{25,62}\b/g) ?? []) if (wallets.has(w.toLowerCase())) parties.add(w.toLowerCase());
  const spare = spareAllowance(text); if (spare) found.push(spare);
  const split = splitPay(rest); for (const s of split.signs) if (!found.some((f) => /the money is split/.test(f.why) && /is split into/.test(s.why))) found.push(s);
  let what = '', state: string | null = null, chain: string | null = null, trap = false;
  const take = (d: string) => { const c = calldata(d); what = c.what; found.push(...c.signs); c.parties.forEach((p) => parties.add(p)); };
  if (data) take(data);
  if (hash) {
    const named = q.chain.trim() || Object.values(CHAINS).flatMap((c) => c.names).find((n) => n.length > 3 && new RegExp(`\\b${n}\\b`, 'i').test(rest)), order = named ? [chainOf(named)] : Object.keys(CHAINS);
    const hits = await Promise.all(order.map((c) => node<Tx>(c, 'eth_getTransactionByHash', [hash]).then((tx) => ({ c, tx }), () => ({ c, tx: undefined }))));
    const hit = hits.find((h) => h.tx);
    if (!hit) { state = 'not_found'; if (hits.some((h) => h.tx === undefined)) state = 'not_read'; }
    else {
      const tx = hit.tx!; chain = hit.c; if (tx.input && tx.input !== '0x') { take(tx.input); trap = !!tx.to && tx.input.slice(0, 10).toLowerCase() === '0xa9059cbb' && tx.input.slice(34, 74).toLowerCase() === tx.to.slice(2).toLowerCase(); } else what = 'a plain transfer';
      parties.add(tx.from.toLowerCase()); if (tx.to) parties.add(tx.to.toLowerCase()); else { what = 'the creation of a contract'; }
      const [receipt, code, nonce] = await Promise.all([node<{ status: string }>(chain, 'eth_getTransactionReceipt', [hash]).catch(() => null), tx.to ? node(chain, 'eth_getCode', [tx.to, 'latest']).catch(() => null) : null, node(chain, 'eth_getTransactionCount', [tx.from, 'latest']).catch(() => null)]);
      state = !tx.blockNumber ? 'pending' : receipt?.status === '0x0' ? 'failed' : receipt ? 'confirmed' : 'mined';
      if (state === 'failed') found.push({ why: 'it failed on the chain, so nothing moved except the fee', weight: 5 });
      if (nonce !== null && Number(nonce) < 5) found.push({ why: `the sender has sent only ${Number(nonce)} transactions`, weight: 15 });
      const wei = BigInt(tx.value); what += `${wei ? ` with ${Number(wei) / 1e18} ${CHAINS[chain]!.coin}` : ''}${tx.to ? ` to ${code === null ? 'the address' : code !== '0x' ? 'the contract' : 'the wallet'} ${tx.to.toLowerCase()}` : ''}`;
    }
  }
  if (!found.includes(LOST) && [...rest.matchAll(/\b(?:to|into|receiver|recipient|send(?:ing)?|sent)\b(?:(?!\bfrom\b)[^.;\n]){0,40}?(0x[0-9a-fA-F]{40})(?![0-9a-fA-F])/gi)].some((m) => BURN.test(m[1]!))) found.push(LOST);
  const goal = [...rest.matchAll(/\b(?:send(?:ing)?|sent|transfer(?:ring|red)?|move|moving|pay(?:ing)?)\b(?:(?!\b(?:from|not|never)\b)[^.;\n]){0,80}?\bto\b([^.;\n0]{0,60})(0x[0-9a-fA-F]{40})?(?![0-9a-fA-F])/gi)].filter((m) => !/(?:\b(?:not|never|avoid|without|no)\b|n['’]t\b)[^.;\n]{0,25}$/i.test(rest.slice(0, m.index)));
  if (!found.includes(LOST) && (goal.some((m) => (m[2] && COIN_.test(m[2])) || /\b(?:token|(?:its|the token's|their) own|USDC|USDT|DAI|LINK)(?:'s)?\s+(?:token\s+)?contract\b/i.test(m[1]!)) || trap)) found.push(TRAP);
  const listed = [...parties].filter((p) => wallets.has(p));
  if (listed.length) found.unshift({ why: `${listed[0]} is a wallet of ${wallets.get(listed[0]!)} on a US sanctions list`, weight: 100 });
  const facts = !!what || parties.size > 0 || /\d/.test(rest) || found.length > 0;
  // A question without a transaction gets the same plain "unknown", and no error.
  if (!hash && !facts) return { status: 'not_enough', risk_level: 'UNKNOWN', risk_score: null, verdict: 'cannot be graded', signals: [], transaction_state: null, chain: null, action: null, sanctions_match: false, addresses_checked: 0, source: 'fixed rules', as_of: new Date(now).toISOString(), answer: `The risk cannot be graded: there is nothing to grade in "${clean(text, 100)}", no hash, no amount and no party. Unknown is not low risk. Send the hash with its chain, or the amount, the parties and what is unusual.` };
  // "TX-677264" is a number inside a company. A low grade for it would be a false "yes".
  // Words about how to check a transfer ("status == 1 and the right address") describe no payment either.
  const named = /[$€£¥₹]|\b(usd|eur|gbp|jpy|usdc|usdt|eth|btc|ton)\b/i.test(text), few = (text.match(/[A-Za-z]{3,}/g) ?? []).length < 4;
  if (!hash && !data && !found.length && !parties.size && !named && !few && !CALM.test(rest)) { CALM.lastIndex = 0;
    return { status: 'not_enough', risk_level: 'UNKNOWN', risk_score: null, verdict: 'cannot be graded', signals: [], transaction_state: null, chain: null, action: null, sanctions_match: false, addresses_checked: 0, source: 'fixed rules', as_of: new Date(now).toISOString(), answer: `The risk cannot be graded: "${clean(text, 100)}" names no payment, no amount and no party. Unknown is not low risk. Send the hash with its chain, or the amount, the parties, the place and what is unusual.` }; }
  CALM.lastIndex = 0;
  if (!hash && !data && !found.length && !parties.size && !named && few)
    return { status: 'not_enough', risk_level: 'UNKNOWN', risk_score: null, verdict: 'cannot be graded', signals: [], transaction_state: null, chain: null, action: null, sanctions_match: false, addresses_checked: 0, source: 'fixed rules', as_of: new Date(now).toISOString(), answer: `The risk cannot be graded: "${clean(text, 60)}" is only a number, and it is no hash of a public chain. Only the system that gave it can look it up. Unknown is not low risk. Send the hash with its chain, or the amount, the parties, the place and what is unusual.` };
  const calm = [...new Set((rest.split(/(?<=[.;?!])\s+/).filter((s) => !BOAST.test(s)).join(' ').replace(/\b(un|not |never )\w+/gi, ' ').match(CALM) ?? []).map((x) => x.toLowerCase()))];
  const unread = state === 'not_found' || state === 'not_read', worst = Math.max(0, ...found.map((f) => f.weight)), score = Math.min(worst >= 70 ? 100 : 79, worst + found.filter((f) => f.weight !== worst).reduce((s, f) => s + f.weight * 0.5, 0) + (found.filter((f) => f.weight === worst).length > 1 ? 10 : 0));
  const none = unread && !found.length, total = none ? null : Math.max(5, Math.round(score - (score < 50 ? Math.min(15, calm.length * 5) : 0))), level = total === null ? 'UNKNOWN' : grade(total), why = found.map((f) => f.why);
  return {
    status: none ? state! : 'graded', risk_level: level, risk_score: total === null ? null : total / 100, verdict: total === null ? 'cannot be graded' : total >= 80 ? 'block' : total >= 50 ? 'hold for review' : total >= 25 ? 'check first' : 'no warning found', signals: why.map((x) => x.split(/[:;]\s/)[0]!.slice(0, 120)), transaction_state: state, chain, action: what || null, sanctions_match: listed.length > 0, addresses_checked: parties.size,
    source: `${chain ? `${chain} JSON-RPC, ` : ''}${parties.size ? `OFAC wallet addresses (${lists.dates.SDN}), ` : ''}fixed rules`, as_of: new Date(now).toISOString(),
    answer: none ? `The risk cannot be graded: ${state === 'not_found' ? `no transaction with this hash was found on ${list(chain ? [chain] : q.chain.trim() ? [chainOf(q.chain)] : Object.keys(CHAINS), 'or')}` : 'the nodes did not answer for every chain'}. Unknown is not low risk. Check the hash and the chain before you rely on it.`
      : `Risk ${level} (${total} of 100): ${total! >= 80 ? 'do not go on' : total! >= 50 ? 'hold it for a review' : total! >= 25 ? 'check it first' : 'no warning found'}.${what ? ` It is ${what}${state ? `, ${state}` : ''}.` : ''}${why.length ? ` Reasons: ${why.join('; ')}.` : ' No rule of ours found a warning in it. If the request names no address, none could be looked up.'}${split.note}${calm.length && total! < 50 ? ` Points that calm: ${list(calm.slice(0, 4))}.` : ''}${unread ? ' The hash itself could not be found, so only the description was graded.' : ''}${parties.size && !listed.length ? ` None of the ${parties.size} address${parties.size === 1 ? '' : 'es'} is on the wallet list of OFAC (${lists.dates.SDN}).` : ''} This is a grade by fixed rules, and a quiet result is not a proof of safety.`,
  };
}
