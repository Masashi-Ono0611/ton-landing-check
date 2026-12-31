import { clean, type Answer } from './errors.ts';
import { list } from './get.ts';
import { broken, FENCE, flat, input, places, quota, quoted, rows, str, type Ask } from './reader.ts';
import { cited, end, low, many, MODEL, now, quotedBody, subject } from './words.ts';

const day = (s: string) => { const m = /^\d{4}-\d{2}-\d{2}$/.exec(s), t = m ? Date.parse(`${s}T00:00:00Z`) : Number.NaN; return Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== s ? null : t; };
const MONTHS = ['en', 'de', 'fr', 'es', 'it', 'pt', 'nl'].map((l) => Array.from({ length: 12 }, (_, m) => new Intl.DateTimeFormat(l, { month: 'short', timeZone: 'UTC' }).format(Date.UTC(2026, m, 15)).replace(/\W+$/, '').slice(0, 3).toLowerCase()));
/** Words that tell what happened with a duty. The clause itself, a bare date and the request ("flag the ones already overdue") tell nothing. */
export function tells(text: string, clause: string, words: string): string | null {
  const said = cited(text, words);
  return !said || places(clause, said).length || !/\p{L}{3,}/u.test(said.replace(/\b(?:by|on|before|until|due)\b/gi, '')) || asks(text, said) ? null : said;
}
/** Do these words stand in a question or in the request, and not in a report? */
export function asks(text: string, words: string): boolean {
  const at = places(text, words)[0] ?? 0, start = Math.max(...['.', '!', '?', '\n'].map((c) => text.lastIndexOf(c, at - 1))) + 1, sentence = text.slice(start).split(/(?<=[.!?\n])/)[0].trim();
  return /\?$/.test(sentence) || /^\W*(?:please\s+)?(?:extract|flag|list|find|check|show|identify|tell|name|audit|review|determine|which|what|has|have|is|are|was|were|did|does|do)\b/i.test(sentence);
}
/** Do these words really give this date? The day, the month and the year must all be in them. */
export function gives(words: string, iso: string): boolean {
  if (day(iso) === null) return false;
  const plain = /\b\d{4}-\d{2}-\d{2}\b/.exec(words); if (plain) return plain[0] === iso;
  const [y, m, d] = iso.split('-').map(Number), nums = (words.match(/\d+/g) ?? []).map(Number), name = low(words).match(/\p{L}{3,}/gu)?.some((w) => MONTHS.some((l) => w.startsWith(l[m - 1]))) ?? false;
  if (!nums.includes(y) || !nums.includes(d)) return false;
  return name || (d === m ? nums.filter((n) => n === d).length > 1 : nums.includes(m));
}
/** Reads the duties out of a contract. A duty without a date is a finding too: the text does not show when it is late. */
export const obligations = (q: { contract: string }, ask: Ask, today = Date.now()): Promise<Answer> => quota(async () => {
  const text = input(q.contract, 'contract');
  const r = await ask(`You read the duties out of a contract. ${FENCE} Form: {"duties":[{"who":"","what":"","due_words":"","due_date":"","amount":"","condition":"","clause":"","done":"","done_words":""}],"as_of":"","as_of_words":""}.
One entry for each duty: deliverables, payments, service levels, notices, limits. At most 15, in the order of the text. "who": the party that owes it, as the text names it. "what": the duty in at most 20 words. "due_words": the deadline as it stands in the text, copied exactly, or "". "due_date": that deadline as YYYY-MM-DD only if the text gives a full calendar date, else "". "amount": copied exactly, or "". "condition": what must happen first, at most 15 words, or "". "clause": the sentence that creates the duty, copied exactly. "done": "yes" if the text reports that it was met, "no" if it reports that it was not met or was late, else "unknown". A passed date alone is "unknown". "done_words": the words that say so, copied exactly, or "". "as_of": the date from which the request looks at the contract, YYYY-MM-DD, or "". "as_of_words": the words that give it, copied exactly. "May" gives a right, not a duty.`, text, 'duties', 'strong');
  let dropped = broken(r.duties);
  const seen = cited(text, str(r.as_of_words)), date = (seen && gives(seen, str(r.as_of)) ? day(str(r.as_of)) : null) ?? today, all = rows(r.duties).flatMap((d) => {
    const clause = cited(text, str(d.clause)), what = clean(str(d.what), 200);
    if (!clause || !what) { dropped++; return []; }
    const words = cited(text, str(d.due_words)), due = words && gives(words, str(d.due_date)) ? day(str(d.due_date)) : null, amount = cited(text, str(d.amount)), proof = tells(text, clause, str(d.done_words)), done = proof && ['yes', 'no'].includes(str(d.done)) ? str(d.done) : 'unknown';
    const state = done === 'yes' ? 'met' : done === 'no' ? 'not_met' : due !== null && due + 86400000 <= date ? 'date_passed' : 'open';
    return [{ who: clean(str(d.who), 80) || 'not named', what, due: words, due_date: due === null ? null : str(d.due_date), amount, condition: clean(str(d.condition), 120) || null, clause: clean(clause, 300), state, proof: proof ? clean(proof, 160) : null }];
  });
  const base = { source: `${MODEL}; each duty must quote its clause, and code compares the dates`, as_of: now(), dropped };
  if (!all.length) return { ...base, status: dropped ? 'not_confirmed' : 'no_obligation_found', verdict: 'not_assessed', obligations: [], clauses: [], summary: 'No duty was found in the text.', answer: `${dropped ? 'Not clear: the model named duties, but their words do not stand in the text' : 'No duty was found in this text'}. Send the contract itself, word for word. A link or a name of a contract is not enough: we do not open files.` };
  const of = (s: string) => all.filter((d) => d.state === s), vague = all.filter((d) => !d.due && d.state === 'open');
  const verdict = of('not_met').length ? 'breach_stated' : of('date_passed').length ? 'date_passed_no_proof' : of('met').length === all.length ? 'met' : 'open';
  const say = (d: typeof all[number]) => `${d.who}: ${end(d.what)}${d.amount && !d.what.includes(d.amount) ? `, ${d.amount}` : ''}${d.due ? `, due ${clean(d.due, 80)}` : ', no deadline'}${d.condition && !(d.due && low(d.due).includes(low(end(d.condition)))) ? `, if ${end(d.condition).replace(/^if /i, '')}` : ''}${d.state === 'met' ? ` (met: ${quoted(d.proof!, 100)})` : d.state === 'not_met' ? ` (NOT MET: ${quoted(d.proof!, 100)})` : d.state === 'date_passed' ? ' (date passed, no word on whether it was done)' : ''}`;
  const head = { breach_stated: `Not all met: the text itself says that ${many(of('not_met').length, 'duty').replace('dutys', 'duties')} ${of('not_met').length === 1 ? 'was' : 'were'} missed`, date_passed_no_proof: `${of('date_passed').length} due date${of('date_passed').length === 1 ? ' has' : 's have'} passed, and the text does not say if the duty was done`, met: 'All duties are met, as far as the text says', open: 'The text does not say if the duties were met' }[verdict];
  const summary = `${all.length === 1 ? '1 duty' : `${all.length} duties`} found. ${head}.`;
  return { ...base, status: 'read', verdict, obligations: all.map(say), clauses: [...new Set(all.map((d) => d.clause))], details: all, summary, looked_at: new Date(date).toISOString().slice(0, 10),
    answer: `${summary} ${all.map((d, i) => `${i + 1}. ${say(d)}`).join('; ')}.${vague.length ? ` Take care: ${vague.length === 1 ? 'one duty has' : `${vague.length} duties have`} no deadline in this text, so it does not show when ${vague.length === 1 ? 'it is' : 'they are'} late.` : ''} Dates are compared with ${new Date(date).toISOString().slice(0, 10)}. This lists what the text says. It is not legal advice.` };
}, { verdict: null, obligations: null, clauses: null, summary: null });

const SECRET = /\b(?:passwords?|passcodes?|pin|cvv|otp|codes?|card (?:number|details)|(?:api|private|secret|recovery) keys?|seed|secrets?|credentials?|social security)\b/i;
const RISKY = /remote access|(?:disable|turn off|switch off).*(?:antivirus|firewall|security)/i, OWN = /^\W*(?:ask the customer to |tell the customer to |have the customer )?(?:reset|change|renew|replace)\b/i, ERROR = /\b(?:error|status|product|model|exit) codes?\b/gi;
/** A proposal that touches a secret passes only if the customer renews it on their own. */
const risky = (s: string) => RISKY.test(s) || (SECRET.test(s.replace(ERROR, '')) && (!OWN.test(s) || /\b(?:send|share|give|tell|e-?mail|chat|reply|forward|provide|report)\b/i.test(s.replace(/^\W*tell the customer to/i, ''))));
const AGENT = /agent|support|help ?desk|staff|representative|\brep\b|team|technician|operator|assistant|\bbot\b|status|resolution/i;
/** Do these words stand after a mark of the agent, such as "Agent:" or "Support (Ana):"? Then the customer did not say them. */
export function byAgent(text: string, words: string): boolean {
  const all = places(text, words); if (!all.length) return false;
  if ([...words.matchAll(/([\p{L}][\p{L} ]{1,24})(?:\s*\([^)\n]{1,40}\))?\s*:/gu)].some((m) => AGENT.test(m[1]))) return true;
  return all.every((at) => { const marks = [...text.slice(0, at + 1).matchAll(/(?:^|[\n.!?"'“)\]]|\s)\s*([\p{L}][\p{L} ]{1,24})(?:\s*\([^)\n]{1,40}\))?\s*:/gu)], who = marks.at(-1)?.[1] ?? ''; return AGENT.test(who); });
}
/** "Closed" is a word of the agent. "It works again" is a word of the customer. */
export const ticket = (q: { ticket: string }, ask: Ask): Promise<Answer> => quota(async () => {
  const text = input(q.ticket, 'ticket');
  const r = await ask(`You examine a support ticket. ${FENCE} Form: {"problems":[{"problem":"","words":"","fix":"","fix_words":"","agent_says_done":false,"customer_confirms":"","customer_words":""}],"steps":[{"step":"","words":""}],"policy":"","policy_words":"","mood":"","only_a_question":false}.
"problems": each separate thing that the customer wants, at most 5. "words": the words of the customer, copied exactly. "fix": what the agent did for it, at most 20 words, or "". "fix_words": copied exactly, or "". "agent_says_done": true if the agent or a status says that it is done or closed. "customer_confirms": "yes" if the customer says that it works or is settled, "no" if they say that it does not, else "silent". "customer_words": the words that show it, copied exactly, or "". "steps": what was done, in order, or, if nobody has answered yet, what an agent should do first, at most 6 short steps. "words": the words of the ticket that show this step, copied exactly, or "" for a step that is only a proposal. "policy": "followed", "broken" or "unknown", only if the text states the rule. "policy_words": the words that show it, copied exactly. "mood": the likely satisfaction at the end: satisfied, neutral or unhappy. "only_a_question": true if there is only the problem and no reply of an agent.`, text, 'problems', 'strong');
  let dropped = broken(r.problems);
  const all = rows(r.problems).flatMap((p) => {
    // The model can join two places of the ticket to one quote. Then the first part that really stands there counts.
    const words = cited(text, str(p.words)) ?? str(p.words).split(/\s*(?:\.{3}|…|[\n;|])\s*|(?<=[.!?])\s+|["“”]+/).filter((x) => x.trim().length > 7).map((x) => cited(text, x.trim())).find(Boolean) ?? null, problem = clean(str(p.problem), 160); if (!words || !problem) { dropped++; return []; }
    const said = byAgent(text, str(p.customer_words)) ? null : cited(text, str(p.customer_words)), fix = cited(text, str(p.fix_words)) ? clean(str(p.fix), 200) : '', yes = said && str(p.customer_confirms) === 'yes', no = said && str(p.customer_confirms) === 'no';
    return [{ problem, words, fix: fix || null, state: yes ? 'confirmed_by_customer' : no ? 'not_solved' : fix && p.agent_says_done === true ? 'closed_not_confirmed' : fix ? 'answered' : 'open', proof: said ? clean(said, 160) : null }];
  });
  const base = { source: `${MODEL}; each problem and each confirmation must quote the ticket`, as_of: now(), sources: ['the ticket itself'], dropped }, alone = r.only_a_question === true;
  // A step that was done needs words of the ticket. A proposal must never ask for a secret or for access.
  const steps = rows(r.steps).filter((s) => (alone ? !risky(str(s.step)) : cited(text, str(s.words)))).map((s) => clean(str(s.step), 160)).filter(Boolean).slice(0, 6);
  if (!all.length) return { ...base, status: 'no_ticket', resolved: null, resolution: null, steps: [], brief: 'No ticket was found in the request', answer: 'Not assessed: we found no problem of a customer in this text. A ticket number is not enough, because we cannot see your help desk. Send the conversation itself.' };
  const sure = all.filter((p) => p.state === 'confirmed_by_customer'), ok = sure.length === all.length, left = all.filter((p) => p.state !== 'confirmed_by_customer');
  const status = ok ? 'resolved' : alone ? 'not_answered_yet' : all.some((p) => p.state === 'not_solved' || p.state === 'open') ? (sure.length ? 'partly_resolved' : 'not_resolved') : 'closed_not_confirmed';
  const brief = { resolved: 'Resolved, and the customer confirms it', not_answered_yet: 'Not resolved: no agent has answered yet', partly_resolved: `Partly resolved: ${sure.length} of ${all.length} problems`, not_resolved: 'Not resolved', closed_not_confirmed: 'The agent gave a fix, but the customer did not confirm it' }[status];
  const rule = ['followed', 'broken'].includes(str(r.policy)) && cited(text, str(r.policy_words)) ? str(r.policy) : 'unknown', mood = ['satisfied', 'neutral', 'unhappy'].includes(str(r.mood)) ? str(r.mood) : null, fixes = all.flatMap((p) => (p.fix ? [end(p.fix)] : []));
  const names = { confirmed_by_customer: 'the customer confirms it', not_solved: 'the customer says it is not solved', closed_not_confirmed: 'called done, but the customer did not confirm it', answered: 'an answer, but no word that it helped', open: 'no answer to it' } as Record<string, string>;
  return { ...base, status, resolved: ok ? true : status === 'closed_not_confirmed' ? null : false, resolution: fixes.join('; ') || null, steps, brief, problems: all, policy: rule, satisfaction: alone ? null : mood,
    answer: `${brief}. ${all.map((p, i) => `${i + 1}. ${end(p.problem)}: ${names[p.state]}${p.proof ? ` (${quoted(p.proof, 100)})` : ''}${p.fix ? `. Done: ${end(p.fix)}` : ''}`).join('. ')}.${rule === 'unknown' ? ' The text does not show if the policy was followed.' : ` Policy: ${rule} (${quoted(str(r.policy_words), 120)}).`}${mood && !alone ? ` Likely satisfaction: ${mood}.` : ''}${steps.length ? ` ${alone ? 'Proposed next steps, from a language model and not from the maker' : 'What was done'}: ${steps.map(end).join('; ')}.` : ''}${left.length && !alone ? ` Before you close it, ask the customer about: ${list(left.map((p) => end(p.problem).toLowerCase()))}.` : ''}` };
}, { resolved: null, resolution: null, steps: null, brief: null });

/** Signs of fraud with a fixed weight each. The model finds them, code adds them up. */
const SIGNS: Record<string, [number, string]> = {
  changed_bank_details: [0.45, 'new or changed bank details'], secrecy: [0.3, 'a request to keep it secret or not to call'], urgency: [0.2, 'time pressure or a threat'], unusual_payment: [0.4, 'a risky way to pay or a request for card details'],
  asks_for_secret: [0.5, 'a request for a password, a code or a key'], false_sender: [0.4, 'the sender or the address does not fit the name'], too_good: [0.35, 'a sure profit, a prize, a job without an interview or a price far too good'], advance_fee: [0.4, 'pay first to get something later'], overpayment: [0.7, 'more money than the price, with a wish to get the difference back'],
  split_amounts: [0.35, 'many payments just under a limit'], strange_pattern: [0.3, 'place, time or amount does not fit the usual pattern'], new_account: [0.2, 'a new account, payee or domain'], contradiction: [0.3, 'facts that contradict each other'], known_report: [0.5, 'a report or a ruling that names it as fraud'],
};
export const fraud = (q: { subject: string }, ask: Ask): Promise<Answer> => quota(async () => {
  const text = input(q.subject, 'subject');
  const r = await ask(`You look for signs of fraud in a description, a message or a payment. ${FENCE} Form: {"subject":"","signals":[{"kind":"","words":"","why":""}],"against":[{"words":"","why":""}],"facts":true}.
"subject": the payment, person, message or offer that is judged, at most 12 words, not the question about it. "signals": the signs that the text itself shows, the strongest first. "kind": one of ${Object.keys(SIGNS).join(', ')}. "words": the words that show it, copied exactly. "why": at most 15 words. overpayment is for a buyer who pays or sends a cheque for more than the price and wants the difference back; a cheque itself is no unusual_payment. A payment in gift cards or a photo of their codes is unusual_payment. urgency is only for words that press for time or threaten, such as now, today or or else; a job without an interview is too_good. changed_bank_details is for a known payee with a new account or bank, new_account for a payee that nobody knew before. "against": facts of the text that speak for an honest case, at most 3: for example the person was called back at a known number. "facts": false if the text gives only a name, a number, an address or a link and nothing about what happened. A payment with its amount, payee or history has facts. Do not use what you remember about a person or a company. known_report: only if the text itself speaks of a report, a warning or a ruling. No sign is no proof of honesty.`, text, 'signals', 'strong');
  let dropped = broken(r.signals); const seen = new Set<string>();
  const signs = rows(r.signals).flatMap((s) => { const kind = str(s.kind), words = cited(text, str(s.words)); // A name alone is no report.
    if (!Object.hasOwn(SIGNS, kind) || !words || (kind === 'known_report' && (asks(text, words) || !/\b(?:frauds?|fraudulent|scam(?:s|mers?)?|warn(?:s|ed|ings?)?|report(?:s|ed)?|convict(?:ed|ions?)|ruling|court|fined|charged|black ?list(?:ed)?|sanction(?:s|ed)?|complaints?)\b/i.test(words)))) { dropped++; return []; } if (seen.has(kind)) return []; seen.add(kind); return [{ kind, words: clean(words, 160), why: clean(str(s.why), 120), weight: SIGNS[kind][0] }]; });
  const against = rows(r.against).flatMap((s) => { const words = cited(text, str(s.words)); return words ? [{ words: clean(words, 160), why: clean(str(s.why), 120) }] : []; }).slice(0, 3);
  // Each sign takes away a part of the doubt that is left, so many weak signs never make more than 1.
  const sum = 1 - signs.reduce((p, s) => p * (1 - s.weight), 1), score = Math.round(Math.max(0.05, sum * (against.length ? 0.8 : 1)) * 100) / 100, bare = r.facts === false && !signs.length && !against.length, name = clean(str(r.subject), 100) || quoted(text, 80);
  const verdict = bare || (!signs.length && dropped) ? 'unknown' : score >= 0.65 ? 'likely_fraud' : score >= 0.3 ? 'suspicious' : 'no_clear_sign';
  const head = { unknown: 'Cannot be judged', likely_fraud: 'Likely fraud', suspicious: 'Suspicious', no_clear_sign: 'No clear sign of fraud' }[verdict];
  const summary = verdict === 'unknown' ? 'There are not enough facts to judge this.' : `${head}: ${signs.length ? `${signs.length} sign${signs.length === 1 ? '' : 's'} in the text` : 'the text shows none of the usual signs'}.`;
  return { status: verdict === 'unknown' ? 'undetermined' : 'judged', subject: name, verdict, risk_score: verdict === 'unknown' ? null : score, signals: signs.map((s) => `${SIGNS[s.kind][1]}: ${quoted(s.words, 100)}`), details: signs, against, summary, dropped, source: `${MODEL}; each sign must quote the text, and code adds up fixed weights`, as_of: now(),
    answer: verdict === 'unknown' ? `Cannot be judged: ${name}. We got a name or a number, but no facts about what happened. That is not a sign of safety. Send the message or the facts of the payment: who asks, how, for how much, and what is new about it.`
      : `${head}, risk ${score} of 1. ${signs.length ? `Signs: ${signs.map((s, i) => `${i + 1}. ${SIGNS[s.kind][1]} (${quoted(s.words, 100)}, weight ${s.weight})`).join('; ')}.` : 'The text shows none of the usual signs. That is not a proof that it is honest.'}${against.length ? ` Speaks against fraud: ${against.map((a) => quoted(a.words, 80)).join('; ')}.` : ''}${signs.length ? ` What to do: do not pay and do not answer yet. Call the person at a number that you already had, not at one from the message.` : ''} The score is 1 minus the product of (1 - weight) of each sign${against.length && signs.length ? ', times 0.8 for what speaks against it' : ''}. We fixed the weights. It is not a measured probability.` };
}, { subject: null, verdict: null, risk_score: null, signals: null, summary: null });

/** "Did he use AI for this entire message: 'Meeting moved to Friday.'?" */
const shortQuote = (s: string) => /\b(?:message|text|sentence|reply|note|email|comment|post)\b[^"“'‘]{0,30}[:,]?\s*(?:"([^"]+)"|“([^”]+)”|(?<![\p{L}\p{N}])'((?:[^']|'(?=[\p{L}\p{N}]))+)'(?![\p{L}\p{N}]))/iu.exec(s)?.slice(1).find(Boolean) ?? null;
/** Nobody can prove from the text alone who wrote it. The score never goes to the ends of the scale. */
export const aitext = (q: { text: string }, ask: Ask): Promise<Answer> => quota(async () => {
  const whole = input(q.text, 'text'), text = quotedBody(whole) ?? shortQuote(whole) ?? subject(whole), count = text.split(/\s+/).length;
  const r = await ask(`You look for traces of an AI language model or of a human in the style of a text. ${FENCE} Form: {"cues":[{"side":"","cue":"","words":""}],"likelihood":0.5}.
"cues": at most 8. "side": "ai" or "human". "cue": the trace in at most 10 words. "words": the words that show it, copied exactly. Traces of AI: general praise without facts, lists of three, "not only ... but also", "in today's fast-paced world", "delve", "it is important to note", even sentence length, a summary at the end, no own detail. Traces of a human: a typing error, slang, own names, times and places, a joke, an odd thought, uneven sentences. "likelihood": from 0 (surely human) to 1 (surely AI). Correct and polite English alone is no trace: many people write in a second language.`, text, 'cues', 'strong');
  const cues = rows(r.cues).flatMap((c) => { const words = cited(text, str(c.words)), side = str(c.side); return words && ['ai', 'human'].includes(side) && str(c.cue) ? [{ side, cue: clean(str(c.cue), 80), words: clean(words, 120) }] : []; });
  const said = typeof r.likelihood === 'number' ? r.likelihood : Number.NaN, sentences = text.split(/(?<=[.!?])\s+/).map((s) => s.split(/\s+/).length), mean = sentences.reduce((a, b) => a + b, 0) / sentences.length, spread = sentences.length >= 4 ? Math.round(Math.sqrt(sentences.reduce((a, b) => a + (b - mean) ** 2, 0) / sentences.length) / mean * 100) / 100 : null;
  // Without a quoted trace the model only has a feeling. A short text shows too little.
  const cap = count < 40 ? 0.75 : 0.9, raw = said >= 0 && said <= 1 && cues.length ? said : 0.5, likelihood = Math.round(Math.min(cap, Math.max(1 - cap, raw)) * 100) / 100;
  const verdict = likelihood >= 0.65 ? 'likely_ai' : likelihood <= 0.35 ? 'likely_human' : 'uncertain', of = (s: string) => cues.filter((c) => c.side === s), say = (l: typeof cues) => l.map((c) => `${c.cue} (${quoted(c.words, 70)})`).join('; ');
  return { status: 'estimated', verdict, ai_likelihood: likelihood, cues: cues.map((c) => `${c.side}: ${c.cue} (${quoted(c.words, 70)})`), words: count, sentence_length_spread: spread, source: `${MODEL}; each cue must quote the text, and code counts the sentences`, as_of: now(),
    answer: `${{ likely_ai: 'Probably written by an AI', likely_human: 'Probably written by a human', uncertain: 'Cannot be told' }[verdict]}, estimate ${likelihood} (0 is human, 1 is AI).${of('ai').length ? ` Points to AI: ${say(of('ai'))}.` : ''}${of('human').length ? ` Points to a human: ${say(of('human'))}.` : ''}${spread === null ? '' : ` The length of the sentences varies by ${Math.round(spread * 100)}% of the mean${spread < 0.3 ? ', which is very even' : ''}.`}${count < 40 ? ` The text has only ${count} words, too few for a sure word.` : ''} This is an estimate from style and not a proof. Do not accuse a person on it.` };
}, { verdict: null, ai_likelihood: null, cues: null });

const word = /[\p{L}\p{N}]+(?:['’][\p{L}]+)*/gu, SPAN = 5;
type Token = { w: string; a: number; z: number };
const tokens = (s: string): Token[] => [...low(flat(s)).matchAll(word)].map((m) => ({ w: m[0], a: m.index, z: m.index + m[0].length }));
/** Runs of at least five equal words, found by code. */
export function shared(a: string, b: string): { text: string; words: number; start: number; end: number; in_quotes: boolean }[] {
  const x = tokens(a), y = tokens(b), marked = [...b.matchAll(/"[^"]*"|“[^”]*”|«[^»]*»|„[^“”]*[“”]/g)].map((m) => [m.index, m.index + m[0].length]), at = new Map<string, number[]>(), key = (t: Token[], i: number) => t.slice(i, i + SPAN).map((k) => k.w).join(' ');
  for (let i = 0; i + SPAN <= x.length; i++) at.set(key(x, i), [...at.get(key(x, i)) ?? [], i].slice(0, 20));
  const out: { text: string; words: number; start: number; end: number; in_quotes: boolean }[] = [];
  for (let j = 0; j + SPAN <= y.length;) {
    let best = 0;
    for (const i of at.get(key(y, j)) ?? []) { let n = SPAN; while (x[i + n] && y[j + n] && x[i + n].w === y[j + n].w) n++; best = Math.max(best, n); }
    if (!best) { j++; continue; }
    const start = y[j].a, stop = y[j + best - 1].z; out.push({ text: b.slice(start, stop), words: best, start, end: stop, in_quotes: marked.some(([a, z]) => a < start && stop <= z) }); j += best;
  }
  return out;
}
/** Phrases of letters and notices that belong to nobody. */
const STOCK = /\b(?:please (?:contact|do not hesitate|feel free|let us know|note that)|if you have any (?:questions|queries)|for more information|terms and conditions|all rights reserved|thank you for your|we look forward to|we apologi[sz]e for)\b/i;
/** Compares a text with its supposed source. Without a source, nobody can say "original": we have no copy of the web. */
export const overlap = (q: { text: string; source: string }, ask: Ask): Promise<Answer> => quota(async () => {
  const text = input(q.text, 'text'), given = q.source.trim();
  const r = await ask(`You compare a text with its possible source. ${FENCE} Form: {"source_first":"","source_last":"","text_first":"","text_last":"","paraphrases":[{"in_text":"","in_source":""}],"credit":"","famous":""}.
${given ? 'The material has two parts, SOURCE and TEXT.' : 'The material can hold two texts, an original and a later one, with a request around them.'} "source_first" and "source_last": the first and the last five words of the original, copied exactly, "" if there is only one text. "text_first" and "text_last": the same for the later text. "paraphrases": sentences of the later text that say the same as a sentence of the original in other words, both copied exactly, at most 6. "credit": the words with which the later text names its source, copied exactly, or "". "famous": only if there is one text: a well-known work that it copies word for word, title and author, or "".`, given ? `SOURCE:\n${input(given, 'source')}\n\nTEXT:\n${text}` : text, 'paraphrases', 'strong');
  const cut = (f: string, l: string) => { const a = places(text, f)[0], z = places(text, l).find((i) => a !== undefined && i + l.length > a); return a === undefined || z === undefined ? '' : text.slice(a, z + l.length); };
  const source = given || cut(str(r.source_first), str(r.source_last)), later = given ? text : cut(str(r.text_first), str(r.text_last)), base = { source: `Code finds equal runs of ${SPAN} or more words; ${MODEL} for sentences in other words`, as_of: now() };
  if (!source || !later || source === later && !given) {
    const famous = clean(str(r.famous), 120);
    return { ...base, status: 'no_source', verdict: famous ? 'possible_copy' : 'unknown', copied_share: null, passages: [], known_work: famous || null, answer: `${famous ? `Possibly copied: the model remembers this text from ${famous}. Look it up before you say so.` : 'Not known.'} There is only one text here, and we have no copy of the web or of paper databases. So we cannot say that it is original. Send the possible source too, and we show each equal passage.` };
  }
  const same = shared(source, later), total = tokens(later).length, open = same.filter((s) => !s.in_quotes), share = total ? Math.round(open.reduce((a, s) => a + s.words, 0) / total * 100) : 0;
  const para = rows(r.paraphrases).flatMap((p) => { const a = cited(later, str(p.in_text)), b = cited(source, str(p.in_source)); return a && b && !same.some((s) => s.text.includes(a)) && low(flat(a)) !== low(flat(b)) ? [{ in_text: clean(a, 240), in_source: clean(b, 240) }] : []; });
  // The model can miss a credit that stands plainly in the text: "Lena Morris describes ...", "according to Smith", "(Smith, 2020)", "[3]". Code looks outside the equal passages.
  const rest = same.reduce((t, x) => t.replace(x.text, ' '), later), byCode = /\b(?:according to|(?:written|said|words?|book|article|essay|study|paper|quoted|report) by|quoting|in the words of|credit(?:ed)? to|source:?)\s+(?!(?:The|This|That|These|Those|A|An|It|He|She|They|We|I|One|Some|Many|Most)\b)(?:[A-Z][\p{L}'.-]+\s+){0,2}[A-Z][\p{L}'-]+/u.exec(rest)?.[0] ?? /(?<![\p{L}])(?!(?:The|This|That|These|Those|A|An|It|He|She|They|We|I|One|Some|Many|Most|Nobody|Everyone|Who|What)\b)(?:[A-Z][\p{L}'.-]+\s+){0,2}[A-Z][\p{L}'-]+\s+(?:writes|wrote|describes?|described|says|said|notes?|noted|argues?|argued|states?|stated|observes?|observed|explains?|explained|reports?|reported|puts it|recalls?|recalled|remarks?|remarked|tells?|told)\b/u.exec(rest)?.[0] ?? /\((?:[A-Z][\p{L}'-]+(?: et al\.?| (?:and|&) [A-Z][\p{L}'-]+)?,?\s+)(?:19|20)\d\d[^)]{0,20}\)|\[\d{1,3}\]/u.exec(rest)?.[0] ?? null;
  const credit = cited(later, str(r.credit)) ?? byCode, verdict = share >= 20 ? 'copied' : open.length || para.length ? 'partly_copied' : 'no_overlap', told = credit || same.length > open.length;
  return { ...base, status: 'compared', verdict, copied_share: share, passages: same, paraphrases: para, credit: credit ? clean(credit, 160) : null,
    answer: `${credit && open.length ? `${verdict === 'copied' ? 'Copied' : 'Partly copied'} word for word without quotation marks, though the source is named` : { copied: 'Copied', partly_copied: open.length ? 'Partly copied' : 'Said in other words', no_overlap: 'No overlap found' }[verdict]}: ${share}% of the ${total} words stand in equal runs of ${SPAN} or more words outside quotation marks.${open.length ? ` Equal passages: ${open.slice(0, 5).map((s) => `${quoted(s.text, 140)} (${s.words} words)`).join('; ')}.` : ''}${para.length ? ` The same thought in other words: ${para.slice(0, 3).map((p) => `${quoted(p.in_text, 120)} from ${quoted(p.in_source, 120)}`).join('; ')}.` : ''}${same.length > open.length ? ` ${same.length - open.length} equal passage${same.length - open.length === 1 ? ' stands' : 's stand'} in quotation marks.` : ''}${credit ? ` The text names its source: ${quoted(credit, 100)}.${open.length ? ' The name alone is not enough for exact words: without quotation marks the reader takes them for the words of the writer. Put the equal passage in quotation marks, or say it in your own words.' : ''}` : verdict === 'no_overlap' ? '' : ' It does not name its source.'}${verdict !== 'no_overlap' && !told ? (open.length && open.every((s) => STOCK.test(s.text)) ? ' But this is a stock phrase that countless texts share, so it alone shows no plagiarism.' : ' Copied words without the name of the source are what a teacher or an editor calls plagiarism.') : ''} We compared these two texts only, not the web.` };
}, { verdict: null, copied_share: null, passages: null });
