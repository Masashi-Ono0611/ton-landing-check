/*
 * Sums that a question settles with its own figures, or with a figure that our finding holds.
 * Each function gives null when a word, a number or a second condition is not understood. Then the check answers as before.
 */
type Row = Record<string, unknown>;
const NUM = String.raw`\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?`, END = String.raw`(?![\d,.]*\d)`, now = () => new Date().toISOString();
/** A decimal text as a whole number of its smallest unit, so that no digit is lost. Null when it has more digits than the unit. */
const whole = (x: string, places: number): bigint | null => { const [a, b = ''] = x.replace(/,/g, '').split('.'); return b.length > places || !/^\d+$/.test(a!) ? null : BigInt(a! + b.padEnd(places, '0')); };
const text = (n: bigint, places: number) => `${n / 10n ** BigInt(places)}.${(n % 10n ** BigInt(places)).toString().padStart(places, '0')}`.replace(/\.?0+$/, '');
const COUNTED = /\b(?:two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|twenty|dozen|half|third|quarter|double|twice|both|second|another|several|each|every|per)\b/i;

const DENIED = /\b(?:den(?:y|ies|ied)|refus\w*|declin\w*|reject\w*|dropped|replaced|void\w*|withdr[ae]w\w*|instead|disput\w*)\b/i, BOUND = /\b(?:at most|at least|up to|as (?:much|many) as|(?:no|not) (?:more|less) than|(?:more|less) than|capp?(?:ed)?|maximum|minimum|about|around|roughly|approximately|almost|nearly|between)\b/i;

/** "A payment of 0.045 ETH to the contract, with 64,000 gas consumed at 25 gwei. How much ETH left my wallet altogether?" The value and the network fee. */
export function leftWallet(s: string): Row | null {
  if (/0x[0-9a-f]{40}/i.test(s) || !/\b(?:left|leave|debited from|out of|deducted from|cost|spend|spent|pa(?:y|id))\b[^.?!]*\b(?:wallet|account|altogether|in total|total|in all|overall|me)\b[^.?!]*\?|\btotal\b[^.?!]*\b(?:spent|cost|outflow|debit\w*|expenditure|paid)\b[^.?!]*\?/i.test(s)) return null;
  // What a limit allows, what came back, and a second network or fee make another sum.
  if (/\b(?:limit|max(?:imum)?|estimat\w*|blob|L1|L2|rollup|optimism|arbitrum|base|polygon|refund\w*|returned|came back|swap\w*|received|internal|failed|reverted|revert|unsuccessful\w*|pending|if|would|not|never|no|unless|except|includ\w*|inclusive|already|before|balance|priority|tip|base fee|USDC|USDT|DAI|WETH|dollars?|tokens?|approv\w*|withdr\w*|bridge\w*)\b|n['’]t\b|[$€£%]/i.test(s) || COUNTED.test(s)) return null;
  const sent = [...s.matchAll(new RegExp(String.raw`(?<![\d.,])(${NUM})${END}\s*(ETH|BNB|AVAX|POL)\b`, 'g'))], gas = [...s.matchAll(new RegExp(String.raw`(?<![\d.,])(${NUM})${END}\s*(?:units?\s+(?:of\s+)?)?gas\b|\bgas(?:\s+(?:used|consumed|consumption|usage))?\s+(?:was|is|of|were|:|=)\s*(${NUM})${END}(?!\s*(?:gwei|wei|ETH))`, 'gi'))], price = [...s.matchAll(new RegExp(String.raw`(?<![\d.,])(${NUM})${END}\s*gwei\b`, 'gi'))]; if (sent.length !== 1 || gas.length !== 1 || price.length !== 1) return null;
  // The money has to go out, and from the wallet of the asker. "Bob sent 1 ETH to my wallet" is no cost of mine, and with a sponsor the fee is not mine either.
  const said = s.split(/(?<=[.?!])\s+/).filter((x) => !/\?\s*$/.test(x) || /\d/.test(x)).join(' ');
  if (DENIED.test(s) || BOUND.test(s) || /\b(?:to|into|reached|credited)\s+(?:me|us|my|our|mine)\b|\b(?:sent|paid|gave|transferred|sends|pays)\s+(?:me|us)\b|\bfrom\s+(?!my\b|our\b)[\p{L}]|\b(?:sponsor\w*|relay\w*|paymaster|gasless|someone|somebody|friend|he|she|they|his|her|their|cancel\w*|paid by|sent by|arriv\w*|got|earn\w*|incoming|airdrop\w*)\b/iu.test(said) || /\p{L}['’]s\s+(?:\w+\s+)?(?:wallet|receipt|transaction|account|payment)\b/u.test(s)) return null;
  const payer = /([\p{L}'’]+)\s+(?:\w+ly\s+|just\s+)?(?:sent|sends?|paid|pays?|transferr?(?:ed|s)?|deposit(?:ed|s)?)\s+(?:exactly\s+)?$/iu.exec(s.slice(0, sent[0]!.index))?.[1]; if (payer && !/^(?:I|we|wallet|have|['’]ve|and|then)$/i.test(payer)) return null;
  const used = [sent[0]!, gas[0]!, price[0]!]; if (/\d/.test(used.reduce((t, m) => t.replace(m[0], ' '), s))) return null;
  // The amount has to be the payment itself, and not the fee: "a payment of 0.045 ETH", "sent 0.045 ETH", "0.045 ETH to the contract".
  const head = s.slice(0, sent[0]!.index).split(/[.?!;]\s/).at(-1)!, tail = s.slice(sent[0]!.index + sent[0]![0].length).split(/[.?!;](?:\s|$)/)[0]!; if (!/\b(?:payments?|value|transfer(?:red|s)?|sent|sends?|sending|paid|paying|deposit(?:ed)?|purchase|price|amount|worth)\s+(?:(?:of|for|was|is|exactly|worth|a|the|amount)\s+)*$/i.test(head) && !/^\s+(?:went|was sent|was paid|was transferred|moved)?\s*to\s+(?:the|a|an|my|its)\b/i.test(tail)) return null;
  if (/\b(?:fees?|gas|network|miners?|validators?)\b[^,]{0,20}$/i.test(head) || /^\s*(?:(?:in|as|for|of)\s+)?(?:(?:the|a|network|gas|transaction|total)\s+)*(?:fees?|gas)\b/i.test(tail) || /\b(?:total|altogether|in all|overall)\b[^,]{0,25}$/i.test(head) || /\b(?:in total|altogether|in all|all in)\b/i.test(tail.split(',')[0]!)) return null;
  const v = whole(sent[0]![1]!, 18), g = whole(gas[0]![1] ?? gas[0]![2]!, 0), p = whole(price[0]![1]!, 9); if (v === null || g === null || p === null || g < 21_000n || p <= 0n) return null;
  const coin = sent[0]![2]!, fee = g * p * 1n, all = v + fee, f = text(fee, 18), t = text(all, 18), a = text(v, 18), n = (x: bigint) => x.toLocaleString('en-US');
  return { status: 'from_your_facts', verified: null, tx_hash: null, value_eth: Number(a), fee_eth: Number(f), total_eth: Number(t), source: 'the figures in the question', as_of: now(), answer: `${t} ${coin} left the wallet altogether: ${a} ${coin} for the payment and ${f} ${coin} for the network. The fee is ${n(g)} gas x ${text(p, 9)} gwei = ${f} ${coin}, and ${a} + ${f} = ${t}. Your figures show no other transfer: if the contract sent something back or moved something more, only the chain shows it. This rests on your figures. Send the transaction hash, and we read the payment and the fee ourselves.` };
}

/** "Needs 36,000 gas. How many registrations could 0.01 ETH cover?" The finding holds the price of that block in wei. Only whole ones count. */
export function wholeTimes(s: string, a: Row): { text: string; more: Row } | null {
  const ask = /\bhow many\s+((?:(?!gas\b|gwei\b|blocks?\b|ETH\b|POL\b|BNB\b|AVAX\b|days?\b|hours?\b|minutes?\b|dollars?\b|times\b|units?\b)[a-z-]+\s+){0,3}?[a-z-]+s|times)\b(?=\s+(?:could|can|would|will|does|do|might|is|are|in|for|with|at|of|fit))/i.exec(s), say = String(a.answer ?? ''), cost = new RegExp(String.raw`(${NUM}) gas cost (\d+(?:\.\d+)?) (ETH|POL|BNB|AVAX)\b`).exec(say), wei = /\bgwei \((\d+) wei\)/.exec(say)?.[1]; if (!ask || !cost || !wei || /\b(?:gas|gwei|blocks?|ETH|units?|wei)$/i.test(ask[1]!)) return null;
  // The gas has to be that of one, and the money has to be there as a whole.
  if (/\b(?:in total|altogether|combined|batch\w*|bundled?|together|remain\w*|left over|already|reserve|keep|after|tip|tips|dollars?|USD|half|twice|double|two|three|both|second|another|first|then|plus|except|unless)\b|[$€£%]|\bgas\s+for\s+(?:all|the)\b/i.test(s.replace(/\b(?:no|without(?: any)?|excluding|exclude|ignor\w+)\s+(?:the\s+)?(?:priority\s+)?(?:tips?|fees?)\b/gi, ' ')) || /\bpriority\b(?![^.?!]*\b(?:exclud\w*|ignor\w*|zero)\b)(?<!\b(?:no|without|excluding|ignoring|exclude|ignore)(?: the| any)? priority)/i.test(s)) return null;
  const have = [...s.matchAll(new RegExp(String.raw`(?<![\d.,])(${NUM})${END}\s*${cost[3]}\b`, 'g'))], gas = [...s.matchAll(new RegExp(String.raw`(?<![\d.,])(${NUM})${END}\s*(?:units?\s+(?:of\s+)?)?gas\b`, 'gi'))]; if (have.length !== 1 || gas.length !== 1 || gas[0]![1]!.replace(/,/g, '') !== cost[1]!.replace(/,/g, '') || /\bgwei\b/i.test(s)) return null;
  // "10 registrations use 500,000 gas" is the gas of ten. So no other number may stand there, and the gas and the money have no "per day".
  const other = [have[0]![0], gas[0]![0]].reduce((t, x) => t.replace(x, ' '), s).replace(/\bblocks?\s+(?:number\s+|no\.?\s*)?#?\d[\d,]*/gi, ' '); if (/\d/.test(other) || /\b(?:four|five|six|seven|eight|nine|ten|eleven|twelve|dozen|twenty|thirty|forty|fifty|hundred|thousand|pair|group|set|not|never|different|another|other|larger|smaller|instead|(?:per|a|each|every)\s+(?:day|hour|week|month|year|block)|daily|hourly|weekly|monthly)\b|n['’]t\b/i.test(other) || DENIED.test(s) || BOUND.test(s.replace(/\bat most\b(?=[^.?!]*\?)/i, ' '))) return null;
  // The gas has to be tied to one action: "needs 36,000 gas to register", "36,000 gas each". "All registrations used 36,000 gas" is not.
  if (/\b(?:all|these|those|our|the)\s+(?:\w+\s+)?[a-z]+s\s+(?:use[ds]?|took|take|need(?:ed)?|consumed?|cost)\s*$/i.test(s.slice(0, gas[0]!.index))) return null;
  const money = whole(have[0]![1]!, 18), one = whole(cost[1]!, 0)! * BigInt(wei); if (money === null || !(one > 0n)) return null;
  const n = money / one, rest = money - n * one, coin = cost[3]!, noun = /^times$/i.test(ask[1]!) ? 'times' : ask[1]!.toLowerCase().replace(/^(?:such|of these|whole|complete|full)\s+/, ''), many = n.toLocaleString('en-US'), name = n === 1n ? noun.replace(/s$/, '') : noun, exact = (Number(money) / Number(one)).toFixed(2), sum = (x: bigint) => text(x, 18);
  return { text: `${many} whole ${name}: ${sum(money)} ${coin} / ${sum(one)} ${coin} each = ${rest ? `${exact}, rounded down` : `exactly ${many}`}. ${n ? `${many} ${n === 1n ? 'costs' : 'cost'} ${sum(n * one)} ${coin}${rest ? `, and ${sum(rest)} ${coin} stay, too little for one more` : ', and nothing is left over'}. ` : 'The money does not pay for a single one. '}This counts only the base fee and no priority fee.`, more: { affordable_count: Number(n), within_budget: n > 0n, left_native: sum(rest) } };
}

/** "Quoted $95 for a callout and $48 for a lock, plus $11.44 tax. My card shows a completed debit of $164.44 and a completed credit of $6." */
export function cardNet(s: string): Row | null {
  if (!/\?/.test(s) || !/\b(?:due|owe[ds]?|owing|correction|refund\w*|overpaid|overpayment|overcharg\w*|outstanding|balance|back|settled|remain\w*|still)\b[^?]*\?/i.test(s) || /0x[0-9a-f]{40}/i.test(s)) return null;
  const told = s.split(/(?<=[.?!])\s+(?=\p{Lu})/u), C = String.raw`([$€£])\s?(${NUM})${END}`, all = [...s.matchAll(new RegExp(C, 'g'))]; if (all.length < 3 || new Set(all.map((m) => m[1])).size !== 1) return null;
  if (/%|\bper ?cent\b|\b(?:pending|authori[sz]\w*|holds?|held|temporary|provisional|deposit\w*|voucher\w*|coupon\w*|discount\w*|store credit|credit note|includ\w*|inclusive|total\w*|subtotal|less|minus|reduc\w*|waiv\w*|cancel\w*|disput\w*|declin\w*|failed|revers\w*|promis\w*|request\w*|expect\w*|estimat\w*|budget\w*|approximately|about|if|unless|except|not|never|no|without|later|previous\w*|last|another|other|different|someone|friend|partner|insur\w*|same|duplicate\w*|twice|exchange rate|cash|cheque|check|instal?lments?|tips?|hours?|days?|nights?)\b|n['’]t\b/i.test(s.replace(/\?[^?]*$/, '?')) || COUNTED.test(s)) return null;
  const DONE = String.raw`(?:completed|settled|posted|cleared|captured|finali[sz]ed)`, out = new RegExp(String.raw`\b${DONE}\s+(?:card\s+)?(?:debits?|charges?|payments?|purchases?|transactions?)\s+(?:of|for)\s+${C}`, 'gi'), back = new RegExp(String.raw`\b${DONE}\s+(?:card\s+)?(?:credits?|refunds?)\s+(?:of|for)\s+${C}`, 'gi');
  if (DENIED.test(s) || BOUND.test(s) || /\b(?:billed|quoted|charged|invoiced)\s+(?!me\b|us\b|for\b|an?\b|the\b|[$€£])|\b(?:neighbou?r|colleague|wife|husband|brother|sister|tenant|his|her|their)\b/i.test(s)) return null;
  let paid = 0n, got = 0n, bill: bigint[] = [], seen = 0; const cents = (x: string) => whole(x, 2), debits: bigint[] = [], credits: bigint[] = [];
  for (const p of told) {
    const here = [...p.matchAll(new RegExp(C, 'g'))];
    // "I chose standard" can change the bill, so each sentence that tells something has to hold a sum.
    if (!here.length) { if (/\?\s*$/.test(p)) continue; return null; } const o = [...p.matchAll(out)], b = [...p.matchAll(back)];
    if (o.length || b.length) {
      // Every sum of this sentence has to be a completed movement on the card, and the card has to be the one of the asker.
      if (o.length + b.length !== here.length || !/\b(?:my|our)\b[^.?!]{0,40}\b(?:card|bank|account|statement)\b|\bI (?:can )?see\b/i.test(p)) return null;
      // Nothing may stand beside the movements: "a credit of $20 from an unrelated shop" has nothing to do with this bill.
      if (!/^(?:my|our|the|bank|credit|debit|card|account|statement|shows?|showed|lists?|has|records?|a|an|one|and|plus|also|then|now|i|can|see|both|\s|[.,;])*$/i.test([...o, ...b].reduce((t, m) => t.replace(m[0], ' '), p))) return null;
      for (const m of o) { const x = cents(m[2]!); if (x === null) return null; debits.push(x); paid += x; } for (const m of b) { const x = cents(m[2]!); if (x === null) return null; credits.push(x); got += x; } seen += here.length;
    } else {
      if (bill.length || /\?\s*$/.test(p) || !/\b(?:quote[sd]?|bill(?:ed|s)?|invoiced?|charg(?:ed|es)|cost|agreed|price[sd]?)\b/i.test(p) || /\b(?:refund\w*|credit\w*|paid|debit\w*|received|returned)\b/i.test(p)) return null;
      // Sums are added only when they are parts of one bill, and not choices, a range or a cut.
      if (/\b(?:or|either|alternative\w*|options?|versus|vs|rebate\w*|allowance|off|bonus|gift|promo\w*|rewards?|cash ?back|loyalty|sav(?:e[sd]?|ings?)|deal|revised|corrected|updated|original\w*|first|then|now|instead|usual\w*|normal\w*|was|were|free|deduct\w*|subtract\w*|monthly|weekly|yearly|annual\w*|(?:a|per)\s+(?:month|week|year))\b|[-−–]\s?[$€£]|\bto\s+[$€£]/i.test(p)) return null;
      bill = here.map((m) => cents(m[2]!) ?? -1n); if (bill.some((x) => x < 0n)) return null; seen += here.length;
    }
  }
  if (!bill.length || !debits.length || !credits.length || seen !== all.length || /\d/.test(s.replace(new RegExp(C, 'g'), ' '))) return null;
  const sign = all[0]![1]!, m = (x: bigint) => `${sign}${(Number(x) / 100).toLocaleString('en-US', { minimumFractionDigits: 2 })}`, sum = (l: bigint[]) => l.reduce((x, y) => x + y, 0n), list = (l: bigint[]) => (l.length > 1 ? `${l.map(m).join(' + ')} = ${m(sum(l))}` : m(sum(l))), due = sum(bill), net = paid - got, gap = net - due; if (net < 0n) return null;
  return { status: 'from_your_facts', verified: null, amount_due: Number(due) / 100, amount_paid: Number(net) / 100, difference: Number(gap) / 100, source: 'the figures in the question', as_of: now(), answer: `${gap > 0n ? `${m(gap)} is still due back to you: that much was paid too much.` : gap < 0n ? `The net payment is ${m(-gap)} below the bill. That is still open, unless the money that came back was an agreed cut of the bill, for example for returned goods.` : 'No correction is due: the bill and the net payment are equal.'} The bill is ${list(bill)}. The card paid ${list(debits)} and got back ${list(credits)}, so the net payment is ${m(net)}. ${m(net)} ${gap < 0n ? 'is less than' : gap ? '-' : 'equals'} ${m(due)}${gap > 0n ? ` = ${m(gap)}` : ''}. This rests on the figures in your question: we did not see the records of the seller or of the bank.` };
}

/** "How many satoshis was that bonus worth?" The finding gives the income of the named hash rate in BTC. */
export function inSatoshis(s: string, a: Row): { text: string; more: Row } | null {
  const day = a.your_income_btc_per_day, rate = /^([\d.,]+ [TPE]H\/s) earns about /.exec(String(a.answer ?? ''))?.[1]; if (typeof day !== 'number' || !(day > 0) || !rate || !/\b(?:satoshis?|sats?)\b/i.test(s) || /%|\bper ?cent\b|\b(?:hours?|hourly|week\w*|month\w*|year\w*|net|profit|electricity|fortnight\w*|minutes?|lost|not|never|share|portion|fraction|split|times|plus|minus|half|third|quarter|twice|double|each|machines|miners|rigs)\b|(?<!\b(?:one|a|1) )\bdays\b/i.test(s)) return null;
  const sats = Number((day * 1e8).toPrecision(7)), show = sats.toLocaleString('en-US', { maximumFractionDigits: 2 });
  return { text: `${show} satoshis per day is the expected gross income of ${rate}, before power and pool fees.`, more: { your_income_sats_per_day: Number(sats.toFixed(2)) } };
}

/** The same letters in another case: then the value belongs to that text, and the case is the whole difference. Null when none fits. */
export function otherCase(t: string, same: (x: string) => boolean): { text: string; how: string } | null {
  const low = t.toLowerCase(), up = t.toUpperCase(), all: [string, string][] = [[low, 'in small letters'], [up, 'in capital letters'], [low.replace(/^\p{L}/u, (c) => c.toUpperCase()), 'with only the first letter as a capital'], [low.replace(/(?<![\p{L}\p{N}'’])\p{L}/gu, (c) => c.toUpperCase()), 'with a capital at the start of each word']];
  const hit = all.find(([x]) => x !== t && same(x)); return hit ? { text: hit[0], how: hit[1] } : null;
}
