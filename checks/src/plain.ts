import { clean, type Answer } from './errors.ts';
import { FENCE, places, Silent, Spent, str, type Ask } from './reader.ts';
import { end, MODEL, now } from './words.ts';

/** What a request without a file can be about, for each service that normally needs a file or measured values. */
export const ABOUT: Record<string, string> = {
  '/speech': 'speech recognition, transcripts and captions. Words that were dictated and stand in the request are written down as a clean transcript, with punctuation and with numbers as figures',
  '/caption': 'captions and alt text for images. If the request describes the picture in words, write the caption or alt text from these words alone, and say that it rests on the description',
  '/embed': 'embeddings, vectors and distances between them',
  '/indicator': 'threat intelligence: indicators of compromise, how to extract and defang them, how to weigh and age them, and attack techniques. Write each address and link of an attacker defanged, like evil[.]com and hxxp://',
  '/bot': 'the signs of automated accounts. Weigh the signs that the request gives, such as the age, the pace, the hours, equal texts and followers, and say how sure this is; one sign alone proves nothing. Never judge a named account whose posts are not described',
  '/facility': 'data centres: power, PUE, cooling, the ASHRAE ranges, sensors and how a claim about them is verified',
  '/rate': 'the evaluation of the output of language models: metrics, rubrics, judges and their biases',
  '/vendor': 'the check of a vendor: registers, VAT numbers, bank details and invoice fraud',
  '/packages': 'the security of code, packages and setups. For a piece of code name the weakness first, then why it can be used, then the corrected line',
  '/media': 'the forensics of images, video and sound, and content credentials (C2PA). A single sign is a hint and never a proof: error level analysis is weak evidence, because saving again, sharp edges and mixed sources change it too; software named in the metadata shows that a program saved the file, not that the content was changed; sound that falls to digital silence between words points to a noise gate, an edit or synthetic speech',
  '/original': 'the check of texts and quotes for origin and changes',
  '/delivery': 'delivery times, transit days, cut-off hours, working days and how to check a promised window',
  '/fare': 'the rules of airline tickets and the rights of passengers',
  '/event': 'how the outcome of an event is settled, by which rule and source. Never predict, and never state the outcome of a real event: that is "needs_fact"',
  '/shipment': 'why shipments come late, and how such a risk is measured and lowered',
  '/liveness': 'the detection of a living face, attacks with photos, masks and injected video, and the measures APCER, BPCER, FAR and FRR',
  '/game': 'the rules, the scoring and the records of games. Never state the result of a real game: that is "needs_fact"',
  '/attribution': 'who wrote a text, quotes, plagiarism and the detection of machine-written text',
  '/vessel': 'ship positions, AIS messages, headings, courses, draughts and port calls',
  '/down': 'the monitoring of websites and servers: uptime, probes, alerts, false alarms, status codes, and what log lines or readings in the request show. When probes disagree, say first what the readings rule out, then the likeliest cause (the path, the DNS, a block or the probe itself in that one place), and then the check that settles it. Never state if a named service is up now: that is "needs_fact"',
  '/picture': 'how pictures are verified: reverse search, metadata, content credentials, shadows and signs of a generator. If the request describes a picture, weigh the described signs and say that nobody saw the picture',
  '/usage': 'the use of CPU, memory, disk and network by servers, containers and cloud resources',
};
/** The judgement of one case needs something that was observed about it. These words show that the request brings that. */
const CASE: Record<string, RegExp> = {
  '/bot': /\d|\b(?:posts?|posted|posting|tweets?|repl(?:y|ies)|follow\w*|created|age|old|new|identical|same|every|hours?|night|sleep|minutes?|seconds?|likes?|repeat\w*|template\w*|links?|commits?|spam\w*|profile|avatar)\b/i,
  '/picture': /\p{L}{3}/u, '/media': /\p{L}{3}/u, '/liveness': /\d|\p{L}{3}/u,
};
const ASKS = /\b(?:how|why|which|when|what (?:signs?|does|is (?:a|an|the (?:difference|best|usual))|are)|explain|difference|compare|best way|rule of thumb)\b|^\W*(?:can|could|do|does) (?:an? |the )?(?!you\b|we\b|i\b|my\b|our\b|this\b|that\b|these\b|his\b|her\b|their\b)[\w -]{3,50} (?:prove|detect|show|reveal|tell)\b/i;
/** Words with a capital that name no company: the start of a sentence, places of the law, classes and months. */
const PLAIN = /^(?:what|which|who|whom|when|where|why|how|is|are|am|was|were|do|does|did|can|could|should|would|will|must|may|might|if|the|an?|my|our|your|i|we|it|its|this|that|these|those|in|on|at|for|from|to|by|of|and|or|not|no|yes|under|after|before|with|without|explain|compare|define|describe|tell|please|give|list|name|say|find|check|calculate|assess|verify|suppose|assume|given|does|has|have|had|there|then|also|but|because|passenger|airlines?|flights?|tickets?|fares?|refund\w*|non-?refundable|delivery|shipping|transit|orders?|parcels?|packages?|carriers?|customers?|eu|eea|uk|us|usa|u\.s|dot|ec|ec261|eu261|iata|icao|montreal|convention|regulation|article|art|part|cfr|european|union|united|states|kingdom|canada|appr|basic|premium|economy|business|first|second|class|main|cabin|saver|standard|flex\w*|light|lite|classic|plus|full|discount|promo\w*|codeshare|pnr|etkt|eta|etd|sla|q|a|usd|eur|gbp|jpy|ok|monday|tuesday|wednesday|thursday|friday|saturday|sunday|january|february|march|april|june|july|august|september|october|november|december|christmas|new|year|day|eve|cut-?off|incoterms?|ddp|dap|fob|cif)$/i;
/** The question is about the rule of one named seller. A model remembers such rules wrongly, and fees change. */
export const named = (s: string) => [...s.matchAll(/(?<![\p{L}\p{N}.-])(\p{Lu}[\p{L}\p{N}'’&-]*)/gu)].some((m) => { const before = s.slice(0, m.index), next = /^[\s]+(\p{Lu}[\p{L}\p{N}'’&-]*)/u.exec(s.slice(m.index! + m[0].length))?.[1], first = /(?:^|[.!?:;"“(\n])\s*$/.test(before), place = /\b(?:from|to|in|via|between|and|at|new|san|los)\s+$/i.test(before); const word = m[1]!.replace(/['’]s$/, ''); return !PLAIN.test(word) && !place && (!first || !!next && !/^(?:EU|UK|US|USA)$/.test(next)); });
/** Asks how something works, or brings all that is needed in its own words. Nothing here says that a file was heard or seen. */
export async function plain(path: string, question: string, none: Answer, ask: Ask, needs?: () => Promise<Answer>): Promise<Answer> {
  if (question.trim().length < 12) return none;
  let r: Record<string, unknown>;
  try {
    r = await ask(`You help with ${ABOUT[path]}. ${FENCE} Form: {"parts":[""],"facts":[""],"kind":"","answer":""}.
No file and no link came with this request. "kind": "explain" if it asks how something works, which way is better or if a given snippet is right; "from_words" if the result can be made from the words or numbers of the request alone; "needs_fact" if it asks for a present or special fact about a named company, place, account, address, product, ship or event, and the request does not hold it; "needs_file" if somebody would have to hear, see or measure something that is not in the request. "answer": the direct answer in at most 90 words, first the result and then the reason, with the formula or the numbers if there are any; "" for "needs_file" and "needs_fact". Never say or suggest that you heard, saw or measured something. Never invent a value, a file name or a source. "facts": what the request itself observes about this case, each copied word for word; [] if it observes nothing. Never describe an account, a picture, a text or a machine beyond these facts. "parts": the two or three points that the answer rests on.`, question, 'parts', 'strong');
  } catch (e) { if (e instanceof Spent || e instanceof Silent) return none; throw e; }
  const kind = str(r.kind), answer = clean(str(r.answer), 900);
  if (kind === 'needs_fact' && needs) return needs();
  if (kind === 'explain' && ['/fare', '/delivery'].includes(path) && named(question)) return none;
  // It got no file, so a sentence about what it saw or heard is made up.
  if (/\bI (?:can |could )?(?:saw|see|hear|heard|listened|looked|viewed|watched)\b|\b(?:attached|provided|uploaded) (?:photo|image|picture|audio|recording|file)\b/i.test(answer)) return none;
  if (!answer || !['explain', 'from_words'].includes(kind)) return none;
  // "A local nurse. Assessment?" observes nothing, so every sign in the answer would be made up. A question how something works needs no case.
  if (Object.hasOwn(CASE, path) && (kind === 'from_words' || !ASKS.test(question) || /\b(?:this|that|the) (?:account|user|profile|person|picture|photo|image|video|face)\b/i.test(question)) && !(Array.isArray(r.facts) ? r.facts : []).map(str).some((f) => f.length > 3 && CASE[path]!.test(f) && places(question, f).length)) return none;
  return { ...none, status: kind === 'explain' ? 'explained' : 'from_your_words', source: `${MODEL}, from the words of the request and from general knowledge, without a page or a file`, as_of: now(), answer: `${end(answer)}. A language model wrote this from your words and from general knowledge; no file was read.` };
}
/** A question about vectors, and not a text that is to be turned into one. */
export const asksAboutVectors = (s: string) => /^\s*(?:what|how|which|does|is)\b[^"“]*\?\s*$/i.test(s) && /\b(?:text-embedding-|voyage-\d|voyage-(?:large|lite|code)|bge-|e5-|gte-|nomic-embed|embed-(?:english|multilingual)|titan embed|ada-002)/i.test(s) && !/\b(?:embeddings?|vectors?)\s+(?:vector\s+)?(?:of|for)\b/i.test(s) || !/^\s*(?:please\s+)?(?:can|could|would|will) you\b[^?]*\b(?:generate|create|make|give|return|produce|embed|encode|turn|convert)\b/i.test(s) && ( /(?:^|[.;:,)]\s+)(?:why|how|what|which|when|does|is|are|should|explain)\b[^"“]*\?\s*$/i.test(s) && !/\b(?:embed(?:ding)?s?(?: vectors?)? (?:of|for)|generate|produce|return|compute)\b[^?]*["“]/i.test(s) && (s.replace(/\b[\w.]*-?embed(?:ding)?-[\w.-]+/gi, ' ').match(/\b(?:embeddings?|vectors?|cosine|dot|dimensions?|normali[sz]\w*|retrieval|norm|l2)\b/gi)?.length ?? 0) >= 2 || /^\s*(?:why|how|when|which|does|do|is|are|can|should|explain|compare|describe|given|suppose|if)\b/i.test(s) && /embedding|vector|cosine|dimension|normali[sz]|token|euclid|distance|similarity|model/i.test(s) || /^\s*what\b/i.test(s) && !/\bembedding(?: vector)? (?:of|for)\b/i.test(s) && /embedding|vector|cosine|dimension/i.test(s));
/** The results that say no more than "we have nothing on this". Only then a request is read again for what its own words answer. */
const EMPTY: Record<string, RegExp> = {
  '/down': /^(?:not_known|not_checked)$/, '/indicator': /^not_checked$/, '/bot': /^(?:not_read|not_checked)$/, '/facility': /^(?:no_reading|not_checked)$/, '/rate': /^(?:no_output|no_task|not_checked)$/, '/vendor': /^not_checked$/,
  '/packages': /^(?:several_packages|no_such_package|not_covered|not_checked)$/, '/media': /^(?:no_media|not_checked)$/, '/original': /^not_checked$/, '/delivery': /^(?:not_known|not_checked|carrier_not_known)$/, '/fare': /^(?:not_known|not_checked)$/, '/event': /^(?:unresolved|not_checked)$/, '/liveness': /^(?:not_known|not_checked)$/, '/game': /^(?:not_known|not_found|no_game_then|not_checked)$/, '/attribution': /^(?:not_found|not_checked)$/, '/vessel': /^not_checked$/,
};
export const empty = (path: string, a: Answer) => Object.hasOwn(EMPTY, path) && EMPTY[path]!.test(String(a.status)) && (a.status !== 'unresolved' || /^Not settled: we hold no record/.test(String(a.answer))) && (a.status !== 'no_game_then' || /^The collection holds no/.test(String(a.answer))); // a price that is too near to call is a finding
/** Asks about the subject in general and names no case. */
export const general = (s: string) => /^\W*(?:what (?:is|are) the (?:\w+ ){0,3}(?:difference|reasons?|causes?|factors?|types?|steps?)|what does .{1,60} mean|how (?:is|are|do|does|can|should) (?:\w+ ){0,4}(?:calculated|measured|work|differ|detected|lowered|reduced|you)|why (?:is|are|do|does|can)|explain\b|define\b)/i.test(s) && !/\b(?:this|my|our|the following)\b/i.test(s) && !/\d|\p{Lu}{3}/u.test(s) && s.length < 300;
/** A list of indicators is asked for, and not the reputation of one. */
export const asksForList = (s: string) => /\b(?:extract|defang|refang|list (?:all|the|every))\b[\s\S]*\b(?:iocs?|indicators?|defang|observables?)\b|^\W*(?:please\s+)?defang\b/i.test(s) && !/\b(?:not|never|n't)\s+(?:extract|defang|refang|list)/i.test(s);
