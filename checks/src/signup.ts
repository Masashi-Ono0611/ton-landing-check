import { InputError, clean, type Answer } from './errors.ts';
import { list } from './get.ts';
import { ip as reputation, num } from './ip.ts';
import { host, look, parent, type Look } from './mail.ts';

/*
 * The risk that somebody who signs up or logs in is a fraud. It is a guess about a person, so each point has a visible reason,
 * the weights are fixed, and what could be looked up (the address, the mail domain) is looked up and not guessed.
 */
type Sign = { sign: string; words: string; weight: number; checked: boolean };
const MANY = '(?:[2-9]|\\d{2,}|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|(?:thir|four|fif|six|seven|eigh|nine)teen|twenty|many|several|multiple|dozens? of|hundreds of|thousands of)';
/** Each rule: what it means, how much it adds, and the words for it. */
const RULES: [string, number, RegExp][] = [
  ['an automated browser', 0.55, /\bheadless(?:[ -]?(?:chrome|browser|firefox))?(?: (?:fingerprint|browser|ua|user[ -]agent))?\b|\b(?:puppeteer|playwright|selenium|phantomjs|webdriver|automation framework|bot[- ]like|scripted (?:input|form|behaviou?r))\b|\b(?:automated|automation|robotic) (?:web )?(?:browser|script|tool|client)s?\b|\bbrowser automation\b/i],
  ['a throwaway mail address', 0.4, /\b(?:disposable|temporary|throwaway|burner|temp)[ -](?:e-?mail|mail|inbox|domain|address)(?: (?:domain|address|provider))?\b/i],
  ['a hidden origin', 0.25, /\b(?:vpn|proxy|proxies|tor(?: exit)?(?: node)?|anonymi[sz](?:er|ing)|residential proxy)\b/i],
  ['an address in a data center', 0.25, /\b(?:data ?cent(?:er|re)|hosting provider|cloud (?:ip|host|provider)|vps)\b/i],
  ['many accounts or attempts from one source', 0.45, new RegExp([
    // "six accounts from one device", "5 sign-ups in 10 minutes"; "one in London" is no source
    `\\b${MANY} (?:other |new )?(?:accounts?|sign-?ups?|registrations?|profiles|log-?ins?|cards?|attempts?)\\b[^.;\\n]{0,40}\\b(?:(?:same|this|one|single) (?:\\w+[ -]){0,2}(?:ip|address|device|phone|browser|fingerprint|machine|computer|person|user|source|network|household|card|e-?mail|number|location)|per (?:ip|device|minute|hour|day)|in (?:the )?(?:last |past )?(?:\\d+ )?(?:minutes?|hours?|min|h)|within)\\b`,
    // "the same payment card was linked to eight existing accounts"
    `\\b(?:same|this|that|one|single) (?:\\w+[ -]){0,2}(?:ip|address|device|phone|number|browser|fingerprint|card|account|e-?mail)\\b[^.;\\n]{0,20}\\b(?:linked|tied|attached|connected|assigned|registered|associated) (?:to|with|on)\\s+(?:\\w+ )?${MANY} (?:\\w+ ){0,2}(?:accounts?|sign-?ups?|registrations?|profiles|users|customers)\\b`,
    // "the same device submitted applications under eleven different names"
    // "the same postal address appears on twelve previously suspended accounts"
    `\\b(?:same|this|that|one) (?:\\w+[ -]){0,2}(?:address|phone|number|card|document|device|ip)\\b(?![^.;\\n]{0,14}\\b(?:not|never|no longer)\\b)[^.;\\n]{0,12}\\b(?:appears?|appeared|shows? up|is listed|was listed|is found|was found)\\s+(?:on|in|with|under|for)\\s+${MANY}\\s+(?:\\w+\\s+){0,3}(?:accounts?|sign-?ups?|registrations?|profiles)\\b`,
    // "the same device submitted eight different email addresses in five minutes"
    `\\b(?:same|this|that|one|single) (?:\\w+[ -])?(?:ip|address|device|phone|browser|machine|computer|network)\\b[^.;\\n]{0,20}\\b(?:submitted|sent|entered|used|tried|supplied)\\s+${MANY}\\s+(?:different\\s+|distinct\\s+|separate\\s+)?(?:e-?mail address(?:es)?|mailboxes|phone numbers|names|cards)\\b`,
    // "the same identity document was submitted for four other accounts"
    `\\b(?:same|this|that|one) (?:\\w+[ -]){0,2}(?:document|passport|licen[cs]e|id|selfie|photo)\\b[^.;\\n]{0,30}\\b(?:for|with|on|by|across|to|in)\\s+(?:\\w+ )?${MANY} (?:other |different )?(?:accounts?|sign-?ups?|registrations?|profiles|users)\\b`,
    // "submitted four different payment cards within two minutes"
    `\\b(?:submitted|tried|used|entered|tested|attempted)\\s+(?:with\\s+)?${MANY}\\s+(?:different\\s+|distinct\\s+|separate\\s+)?(?:payment|credit|debit|bank)\\s+cards?\\b[^.;\\n]{0,15}\\b(?:within|in)\\s+(?:\\w+\\s+)?(?:seconds?|minutes?|an hour|one hour)\\b`,
    // "redeemed the same voucher across twelve accounts"
    `\\b(?:redeem\\w*|us(?:e|ed|ing)|appl(?:y|ied|ying)|claim\\w*)\\b[^.;\\n]{0,40}\\b(?:vouchers?|coupons?|promo(?:tion(?:al)?)?(?: codes?)?|discount codes?|trial|offer)\\b[^.;\\n]{0,20}\\b(?:across|on|with|for|from|in)\\s+${MANY}\\s+(?:\\w+ ){0,2}accounts?\\b`,
    `\\b(?:same|this|that|one|single) (?:\\w+[ -])?(?:ip|address|device|phone|browser|fingerprint|machine|computer|person|network|card)\\b[^.;\\n]{0,20}\\b(?:submitted|sent|filed|made|created|opened)\\s+(?:\\w+ )?(?:accounts?|sign-?ups?|registrations?|profiles|applications?)\\s+(?:under|with|in|using)\\s+${MANY} (?:other |new |different )?(?:names|identities|people|persons|e-?mails?|addresses)\\b`,
    // "the same device created 14 accounts in five minutes"
    `\\b(?:same|this|that|one|single) (?:\\w+[ -])?(?:ip|address|device|phone|browser|fingerprint|machine|computer|person|network|card)\\b[^.;\\n]{0,20}\\b(?:created|opened|made|registered|started|submitted|sent|filed|completed|set up|used (?:for|by|in|on))\\s+(?:\\w+ )?${MANY} (?:other |new |different )?(?:accounts?|sign-?ups?|registrations?|profiles|users)\\b`,
    // "the 25th signup from that IP"
    '\\b(?:[3-9]|[1-9]\\d+)(?:st|nd|rd|th) (?:new )?(?:accounts?|sign-?ups?|registrations?|log-?ins?|attempts?|cards?)\\b[^.;\\n]{0,30}\\b(?:from|on|with|by) (?:the same|this|that|one) (?:\\w+ )?(?:ip|address|device|phone|browser|card)\\b',
    `\\b(?:(?:used|registered|claimed) (?:by|for|on|with)|shared (?:with|by)|match(?:es|ing)?|linked to|seen (?:on|in|with))\\s+(?:\\w+ )?${MANY} (?:other )?(?:accounts?|sign-?ups?|registrations?|profiles|users|devices)\\b`,
    '\\bvelocity (?:alert|spike|anomal\\w+)\\b',
    `\\b(?:device|fingerprint|ip)\\b[^.;\\n]{0,30}\\b(?:shared|seen|used|linked)\\b[^.;\\n]{0,25}\\b${MANY}(?![\\w.])`,
  ].join('|'), 'i')],
  ['a stolen or reused identity', 0.6, /\b(?:(?:synthetic|frankenstein) identit(?:y|ies)|(?:deceased|dead) (?:person|people|individual|holder|man|woman|child)|(?:fabricated|fictitious|made-?up|invented|fake) (?:name|person|address|identity|persona)|(?:breached?|leaked|stolen)[- ](?:data|database|records?|details|list)|data breach|account takeover|stolen (?:card|identity|credentials)|credential stuffing|leaked (?:password|credentials)|identity (?:mismatch|does not match)|fake (?:id|document|identity)|blacklisted|previously banned(?!\s+(?:accounts|users|profiles))|known fraud(?:ster)?)\b/i],
  ['trial of card numbers', 0.6, /\b(?:incrementing|sequential|consecutive|enumerat(?:ed|ing)|generated) (?:card|bin|pan)s?\b(?: numbers?)?|\b(?:card testing|carding|bin attack|card enumeration)\b|\b(?:rapid|repeated|(?:[2-9]|\d{2,3}) (?:rapid|failed|quick))\b[^.;\n]{0,20}\b(?:checkout|payment|card)\b[^.;\n]{0,15}\b(?:retries|attempts|tries|declines)\b/i],
  ['value that cannot be called back', 0.25, /\b(?:gift ?cards?|prepaid (?:\w+ )?(?:card|bin)s?|anonymous (?:\w+ )?(?:card|bin|wallet)s?|privacy coins?|crypto(?:currency)? (?:mixer|tumbler))\b/i],
  ['places that do not fit together', 0.35, /\b(?:impossible travel|geo(?:location)?[ -]?mismatch|(?:country|location|time ?zone|billing|shipping|language|locale|address)\b[^.;\n]{0,30}\b(?:mismatch(?:es)?|does(?: not|n't) match|differs?(?: from)?|inconsistent))\b|\bmismatch(?:es)? (?:between|of|in)\b[^.;\n]{0,40}\b(?:country|location|geolocation|time ?zone|language|address)\b|\b(?:third|different|another|other) country\b/i],
  ['a changed or spoofed device', 0.4, /\b(?:spoofed|emulator|rooted|jailbroken|tampered|anti-?detect(?: browser)?|canvas (?:noise|blocked)|virtual machine|cloned device)\b/i],
  ['speed that no person has', 0.35, /\b(?:form|fields?|sign-?up|registration|checkout|session)\b[^.;\n]{0,40}\b(?:in|within|under|completed in|took)\s+(?:only |just )?(?:0?\.\d+|[0-4](?:\.\d+)?)\s*(?:s|sec|seconds?)\b|\b(?:password|details|fields|form|data)\b(?:(?!\b(?:not|never|without)\b)[^.;\n]){0,12}\b(?:pasted|auto-?filled by a script)\b|\bno (?:mouse|cursor) (?:movements?|events?|activity)\b/i],
  ['the check of the phone or the mail failed again and again', 0.4, /\b(?:[3-9]|[1-9]\d+|three|four|five|six|seven|eight|nine|ten|eleven|twelve|several|many|repeated|multiple) (?:failed|unsuccessful|rejected|wrong) (?:verification attempts?|(?:phone|sms|text|e-?mail|number|mobile)(?: number| message)? (?:verifications?|codes?|confirmations?|checks?|OTPs?)|verification codes?|OTPs?)\b|\b(?:phone|sms|e-?mail|OTP)(?: number)? (?:verification|code|check|confirmation)? ?failed (?:[3-9]|[1-9]\d+|three|four|five|six|seven|eight|nine|ten|several|many) times\b/i],
  ['a number that anybody can rent', 0.25, /\b(?:voip|virtual) (?:phone|number)(?: number)?\b/i],
  ['money that was claimed back before', 0.45, /(?<!\b(?:no|without|zero|0|never had|free of|none of)\s(?:\w+\s){0,3})\b(?:charge-?backs?|payment disputes?|disputed payments?)\b(?![^.;\n]{0,20}\b(?:none|zero|0|never|cleared|won)\b)/i],
  // "Submitted six different billing names within three minutes", "changed the phone number five times within ten minutes"
  ['personal data that changed again and again in minutes', 0.3, new RegExp(`(?<!\\b(?:never|not|no one|nobody)\\s+)\\b(?:submitted|entered|tried|used|gave|supplied|provided)\\s+(?:[3-9]|\\d{2,}|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\\s+(?:different|distinct|separate)\\s+(?:\\w+\\s+){0,2}(?:names|surnames|addresses|(?:tele)?phone numbers|birth ?dates|dates of birth)\\b[^.;\\n]{0,15}\\b(?:within|in)\\s+(?:\\w+\\s+){0,2}(?:seconds?|minutes?|an hour|one hour)\\b|\\bchanged\\s+(?:the|their|his|her|its)\\s+(?:\\w+\\s+){0,3}(?:name|address|phone number|number|birth ?date)\\s+(?:[3-9]|\\d{2,}|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\\s+times\\s+(?:within|in)\\s+(?:\\w+\\s+){0,2}(?:seconds?|minutes?|an hour|one hour)\\b`, 'i')],
  // "The same device attempted to register under nine different postal codes in five minutes"
  ['one device with many identities in minutes', 0.45, /(?<!\b(?:no|never|not)\s+(?:a\s+)?)\b(?:same|one|single)\s+(?:device|browser|phone|ip(?: address)?)\s+(?!(?:never|did not|has not)\b)(?:\w+\s+){0,2}?(?:register\w*|sign\w*\s+up|submit\w*|create\w*)\s+(?:under|with|using|from)?\s*(?:[4-9]|\d{2,}|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty)\s+(?:different\s+|distinct\s+|separate\s+)?(?:postal codes|postcodes|zip codes|names|surnames|addresses|phone numbers|birth ?dates)\b[^.;\n]{0,15}\b(?:within|in)\s+(?:\w+\s+){0,2}(?:seconds?|minutes?|an hour|one hour)\b/i],
  // "Six different payment attempts using stolen cards confirmed by our processor"
  ['payments with stolen cards', 0.6, /(?<!\b(?:no|not|never|without|zero|ruled out|excluded|denied|cleared of)\s+(?:\w+\s+){0,3})\b(?:attempts?|payments?|purchases?|orders?|transactions?)\s+(?:\w+\s+)?(?:using|with|from|on)\s+(?:\w+\s+)?stolen\s+(?:\w+\s+)?cards?\b/i],
  // "Six different payment card numbers associated with the same device during signup"
  ['many cards on one device', 0.45, /(?<!\b(?:no|not|never)\s+(?:\w+\s+){0,2})\b(?:[4-9]|\d{2,}|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty)\s+(?:different|distinct|separate)\s+(?:payment\s+|credit\s+|bank\s+|debit\s+)?cards?(?:\s+numbers)?\s+(?:(?!never\b|not\b|no\b)\w+\s+){0,3}(?:associated|linked|tied|connected|registered|stored|saved)\s+(?:with|to|from|on|by)\s+(?:the\s+same|one|a single)\s+(?:device|phone|browser|ip(?: address)?)\b/i],
  // "Requested twelve replacement verification codes within four minutes"
  ['many codes asked for in minutes', 0.35, /(?<!\b(?:never|not)\s+)\b(?:requested|asked for|triggered|ordered)\s+(?:[5-9]|\d{2,}|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty)\s+(?:\w+\s+){0,2}(?:codes|passcodes|OTPs|verification (?:messages|mails|emails|texts))\b[^.;\n]{0,15}\b(?:within|in)\s+(?:\w+\s+){0,2}(?:seconds?|minutes?|an hour|one hour)\b/i],
  // "The same delivery address was associated with six confirmed fraudulent orders"
  ['a link to confirmed fraud', 0.5, new RegExp(`\\b(?:same|this|that)\\s+(?:\\w+\\s+){0,2}(?:address|phone|number|card|device|ip|account)\\s+(?:(?:was|is|were|has been|had been|also|already|previously|directly)\\s+){0,3}(?:associated|linked|tied|connected)\\s+(?:with|to)\\s+(?:\\w+\\s+)?${MANY}\\s+(?:previously\\s+)?(?:confirmed|proven|known)\\s+(?:fraudulent|fraud)\\s+(?:orders?|purchases?|payments?|transactions?|accounts?|cases?)\\b`, 'i')],
  ['failed proofs', 0.35, /(?<!\b(?:no|zero|0|without|any|never)\s)\b(?:unsuccessful|failed)\s+(?:attempts?|tries)\s+(?:to|at)\s+(?:verify|confirm|validate|verifying|confirming|validating)\s+(?:\w+\s+){0,4}(?:cards?|phone|numbers?|e-?mail|address|identity|accounts?|codes?|documents?|passport)\b|\b(?:failed|fails?|declined|rejected)\b(?!\s+to\s+(?:send|deliver|arrive|load))[^.;\n]{0,25}\b(?:kyc|captchas?|verifications?|(?:sms|phone|text|otp) (?:challenges?|codes?|checks?|attempts?)|3-?d ?s(?:ecure)?|cvv|avs|otp|payments?|cards?)\b|\b(?:kyc|captcha|verification|cvv|avs|otp)\b[^.;\n]{0,15}\b(?:failed|fails?|mismatch)\b/i],
  ['a very new account', 0.15, /\b(?:e-?mail|mailbox|domain)(?: address| account)?\b[^.;\n]{0,15}\b(?:made|created|registered|set up)\b[^.;\n]{0,12}\b(?:today|yesterday|this (?:morning|week)|(?:minutes?|hours?) ago)\b|\b(?:account (?:age|created)|created|opened|registered)\b[^.;\n]{0,20}\b(?:today|minutes? ago|hours? ago|[0-6] days?(?: ago| old)?|<\s*1 day)\b|\bnewly (?:minted|created|registered|opened|made)\b[^.;\n]{0,20}\b(?:accounts?|profiles?|e-?mails?|phones?|numbers?|domains?|address(?:es)?|wallets?|cards?|users?)\b|\bbrand[- ]new account\b/i],
  ['a large first order or withdrawal', 0.25, /\bfirst (?:order|purchase|transaction|payment|withdrawal|deposit)\b[^.;\n]{0,40}[$€£]\s?(?:[1-9]\d{3,}|\d{1,3}(?:,\d{3})+)|\b(?:immediate|instant) (?:withdrawal|cash-?out)\b/i],
];
const CALM: [string, RegExp][] = [
  ['the identity was verified', /\b(?:kyc|id(?:entity)?|passport|document)\b[^.;\n]{0,20}\b(?:passed|verified|approved|complete[d]?)\b|\bverified (?:id|identity|phone|customer)\b/i],
  ['the mail or the phone was confirmed', /\b(?:e-?mail|phone|sms)(?: address| number)? (?:verification|check|confirmation)\b[^.;,\n]{0,12}\b(?:passed|complete[d]?|done|succeeded|ok)\b|\b(?:e-?mail|phone)(?: address| number)? (?:was |is )?(?:verified|confirmed)\b|\b(?:verified|confirmed|validated) (?:the |their |his |her |that |this )?(?:e-?mail|phone)(?: address| number)?\b|\b(?:completed|passed) (?:the |their )?(?:e-?mail|phone|sms) (?:verification|check|confirmation)\b/i],
  ['only one sign-up from the device', /\b(?:one|1|single|first) (?:registration|sign-?up|account)s? (?:from|on|with) (?:this|the|that) (?:device|address|ip)\b/i],
  ['a long history without trouble', /\b(?:[2-9]|\d\d)[ -]years?(?:[ -]old)?\b[^.;\n]{0,30}\b(?:account|customer|history|member)\b|\b(?:account|customer|member)\b[^.;\n]{0,25}\b(?:for |since |age:? ?)?(?:[2-9]|\d\d) years\b|\bno (?:prior |previous |past )?(?:chargebacks?|disputes?|fraud)\b/i],
  ['a known device and place', /\b(?:known|usual|recogni[sz]ed|familiar|same) (?:device|location|browser|ip)(?: (?:as|like) (?:before|always|usual))\b|\b(?:known|usual|recogni[sz]ed|familiar) (?:device|location|browser|ip)\b/i],
  ['a second proof at log-in', /\b(?:mfa|2fa|passkey|two-factor)\b[^.;\n]{0,15}\b(?:passed|enabled|used|ok|on|completed)\b/i],
];
/** "no VPN", "VPN: false", "not a headless browser" are the opposite of a sign. */
const denied = (text: string, at: number, end: number) => /(?:\b(?:no|not|without|never|isn't|is not|non|neither|nor|zero|0)\b(?: \w+){0,3}[ -]*|\b(?:clean|absent)\s+)$/i.test(text.slice(Math.max(0, at - 32), at).replace(/^.*[.;,\n]/s, '')) || /^["']?\s*(?:detected|used|flag|check)?\s*["']?\s*[:=]\s*["']?(?:no|none|false|0|negative|absent)\b|^\s+(?:not detected|undetected|is not|was not)\b/i.test(text.slice(end, end + 28));
export function signs(text: string, rules: [string, number, RegExp][] = RULES): Sign[] {
  const all = rules.flatMap(([sign, weight, re]) => {
    for (const m of text.matchAll(new RegExp(re.source, 'gi'))) { const end = m.index + m[0].length; if (!denied(text, m.index, end) && !/^\s+(?:protection|prevention|insurance|training|policy)\b/i.test(text.slice(end))) { const span = /^many accounts/.test(sign) ? /^[^.?!;]{0,30}?\b(?:with)?in\s+(?:under\s+|about\s+)?(?:[\w-]+\s+){1,2}(?:seconds?|minutes?|hours?|days?)\b/i.exec(text.slice(end))?.[0] ?? '' : ''; return [{ sign, words: clean(m[0] + span, 110), weight, checked: false, at: m.index, end }]; } }
    return [];
  });
  // The same words count once, for the heavier sign.
  return all.filter((a) => !all.some((b) => b.weight > a.weight && b.at < a.end && a.at < b.end)).map(({ at: _, end: __, ...x }) => x);
}
/** "chargeback ratio hits 1.4% (> 0.9% threshold)". The limit in the text decides, and without one a share of 1% or more is high. */
export function disputes(text: string): Sign | null {
  const t = text.replace(/`/g, '').replace(/(?<![\d.])\.(?=\d+\s?%)/g, '0.'), re = /\b(?:chargebacks?|disputes?|fraud(?:-to-sales)?)\b[^.;\n%]{0,40}\b(?:ratio|rate|share|level)\b(?:[^.;\n%]|\.(?=\d)){0,40}?(?<![\d.])(\d+(?:\.\d+)?|\.\d+)\s?%(?:\s+to\s+(\d+(?:\.\d+)?|\.\d+)\s?%)?/gi;
  const m = [...t.matchAll(re)].find((x) => !/\b(?:threshold|limit|maximum|cap|allowed|never|not|no|below|under|less than|target|goal)\b/i.test(x[0]) && !/\b(?:no|never|without|not)\s+(?:\w+\s+){0,2}$/i.test(t.slice(0, x.index))); if (!m) return null;
  const rest = t.slice(m.index + m[0].length).split(/[.;](?!\d)/)[0]!, rate = Number(m[2] ?? m[1]);
  const said = /^[^%]{0,80}?(\d+(?:\.\d+)?)\s?%[^\n]{0,60}\b(?:threshold|limit|maximum|cap|allowed)\b/i.exec(rest)?.[1] ?? /^[^%]{0,60}?\b(?:threshold|limit|maximum|cap)\b[^%]{0,30}?(\d+(?:\.\d+)?)\s?%/i.exec(rest)?.[1] ?? [...t.slice(0, m.index).matchAll(/\b(chargebacks?|disputes?|fraud)\b[^%]{0,30}\b(?:threshold|limit|maximum|cap)\b[^%]{0,20}?(\d+(?:\.\d+)?)\s?%/gi)].filter((x) => /fraud/i.test(x[1]!) === !/chargeback|dispute/i.test(m[0])).at(-1)?.[2], limit = said === undefined ? null : Number(said);
  if (limit !== null ? rate <= limit : rate < 1) return null;
  const months = /\b(?:two|three|four|five|six|[2-9]) (?:consecutive|straight|successive) months\b|\bfor (?:two|three|four|five|six|[2-9]) months\b/i.exec(rest.replace(/\b(?:after|zero|no|without|before|previously)\b[\s\S]*$/i, ''))?.[0];
  return { sign: /chargeback|dispute/i.test(m[0]) ? 'a high share of chargebacks' : 'a high share of fraud', words: `${rate}%${limit ? `, which is ${Math.round(rate / limit * 100) / 100} times the limit of ${limit}% that you name` : limit === 0 ? ', over the limit of 0% that you name' : ''}${months ? `, ${months.replace(/^for /i, 'over ')}` : ''}`, weight: months ? 0.65 : 0.55, checked: false };
}
const grade = (n: number) => (n >= 0.8 ? 'critical' as const : n >= 0.55 ? 'high' as const : n >= 0.25 ? 'medium' as const : 'low' as const);
type Reputation = (q: { ip: string }) => Promise<Answer>;
export async function signup(q: { subject: string }, throwaway: (domain: string) => Promise<boolean>, rep: Reputation = reputation, ask: Look = look): Promise<Answer> {
  // "Is mailinator.com a throwaway mail service?" asks for that sign, and does not report it: only the list can answer.
  const given = clean(q.subject, 4000), asks = /^\s*(?:is|are|does)\s+(?:the\s+)?(?:domain\s+)?((?:[a-z0-9-]+\.)+[a-z]{2,})\s+[^.?]{0,40}\b(?:disposable|temporary|throwaway|burner|temp)\b[^.?]*\?\s*$/i.exec(given), text = asks ? `mail domain ${asks[1]}` : given.replace(/\b(?:e-?mail\s+)?address(?:es)?\s+(?:ending|ends|that ends?)\s+(?:in|with)\s+@?((?:[a-z0-9-]+\.)+[a-z]{2,})/gi, 'mail domain $1').replace(/\baddress(?:es)?\s+(?:at|on|under|from)\s+@?(?!www\.)((?:[a-z0-9-]+\.)+[a-z]{2,})\b(?![/:])/gi, 'mail domain $1').replace(/\b(?:an?|the)\s+(?!www\.)((?:[a-z0-9-]+\.)+[a-z]{2,})\s+(?:e-?mail\s+)?(?:address|account|mailbox|inbox)\b/gi, 'mail domain $1'), as_of = new Date().toISOString(); if (!text) throw new InputError('Give "subject": what is known about the account: the address, the mail, the device and what it did.');
  const owed = disputes(text); let found = [...signs(text), ...(owed ? [owed] : [])]; const facts: string[] = [], open: string[] = [], calm = CALM.filter(([, re]) => { const m = re.exec(text); return m && !denied(text, m.index, m.index + m[0].length); }).map(([w]) => w);
  const ips = [...new Set((text.match(/(?<![\d.])\d{1,3}(?:\.\d{1,3}){3}(?!\d|\.\d)|(?<![\w:])(?=[0-9a-f:]*::|(?:[0-9a-f]{1,4}:){7})[0-9a-f:]{3,39}(?![\w:])/gi) ?? []).filter((x) => num(x)))].slice(0, 2);
  // "mail a@b.com" and "mail domain b.com"
  const mails = [...new Set([...[...text.matchAll(/[\w.+%-]+@((?:[a-z0-9-]+\.)+[a-z]{2,})|\b(?:(?:e-?)?mail(?:box)?|inbox)(?: address| account)?(?: domain| provider)?[\s:=("']{1,3}(?:is |of |from |at |on |under |with |hosted (?:at |on |by )|ending (?:in |with ))?(?![\w.+%-]+@)((?:[a-z0-9-]+\.)+[a-z]{2,})\b/gi)].map((m) => (m[1] ?? m[2])!.toLowerCase()), ...[...text.matchAll(/\b(?:e-?mail )?(?:addresses|mails|inboxes)\s+(?:at|from|on|under|with)\s+((?:(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\s*,\s*|\s+and\s+|\s*,\s+and\s+)?)+)/gi)].flatMap((m) => m[1]!.toLowerCase().match(/(?:[a-z0-9-]+\.)+[a-z]{2,}/g) ?? [])])].slice(0, 3);
  const masked = /\b\d{1,3}\.\d{1,3}\.(?:\d{1,3}|x+|\*+)\.(?:x+|\*+)/i.exec(text)?.[0];
  await Promise.all([
    ...ips.map(async (x) => {
      const r = await rep({ ip: x }).catch(() => null); if (!r) { open.push(`the lists for ${x} could not be read`); return; }
      if (r.status === 'not_public') { open.push(`${x} is not a public address, so no list can say anything about it`); return; }
      const w = { malicious: 0.6, suspicious: 0.4, anonymous: 0.35, 'reported before': 0.15 }[String(r.verdict)] ?? 0;
      if (w) found.push({ sign: r.tor_exit ? 'an exit of the Tor network' : 'an address on public blocklists', words: `${x} is on ${list(r.listed_on as string[])}`, weight: w, checked: true }); else facts.push(`${x} is on none of ${r.lists_read} blocklists${r.operator ? `, operator ${r.operator}` : ''}`);
    }),
    ...mails.map(async (d) => {
      const name = host(d) || d, bad = await throwaway(name).then((b) => b || throwaway(parent(name))).catch(() => null);
      if (bad) { found.push({ sign: 'a throwaway mail address', words: `${name} is on the public list of disposable domains`, weight: 0.45, checked: true }); return; }
      const got = await ask(name, 'MX').catch(() => null), mx = got && [0, 3].includes(got.status) ? got : null; // any other status is a failure of the resolver
      if (mx && (mx.status === 3 || mx.count === 0 || mx.plain.every((x) => /^0 \.$/.test(x)))) found.push({ sign: 'a mail domain without a mail server', words: name, weight: 0.45, checked: true });
      else if (bad === false || mx) {
        // The name itself can speak of throwaway mail. That is a hint for a reader and no finding, so it adds no weight.
        const hint = bad === false ? /(?:10|ten)min\w*mail|temp(?:orary)?[-.]?(?:e?mail|inbox)|(?:e?mail|inbox)[-.]?temp|(?:throw-?away|disposable|burner|trash|fake|guerrilla)[-.]?(?:e?mail|inbox)/i.exec(name.replace(/\.[a-z]+$/i, ''))?.[0] : undefined;
        facts.push(`mail domain, looked up: ${name}${bad === false ? ' is not on the public list of disposable domains that we read' : ''}${bad === false && mx ? ', and it' : ''}${mx ? ' has a mail server' : ''}${bad === false ? `. That is not proof of a normal mailbox${hint ? `: its name holds "${hint}", which sounds like a throwaway service, but we could not confirm that, so it adds nothing to the score` : ''}` : ''}. We have no reputation score for the domain`);
      }
      if (bad === null) open.push('the list of disposable domains could not be read'); if (!mx) open.push(`the mail server of ${name} could not be looked up`);
    }),
  ]);
  // One thing counts once: the looked up fact stays and the claim about it goes. A Tor exit is also the hidden origin.
  found = found.filter((f) => f.checked || !found.some((o) => o.checked && (o.sign === f.sign || (f.sign === 'a hidden origin' && /Tor/.test(o.sign))))).sort((a, b) => b.weight - a.weight);
  if (masked) open.push(`${masked} is not a complete address, so we could not look it up`);
  // What was not given could not be looked up, and a reader must not take that for a clean result.
  const absent = [!mails.length && 'no mail address or domain that we could read, so the list of throwaway domains was not asked', !ips.length && !masked && 'no IP address, so no blocklist was asked'].filter(Boolean) as string[];
  const base = { subject: clean(text, 300), as_of, source: 'Fixed rules on the given facts; blocklists for addresses, the CC0 list of disposable mail domains and DNS, read now' };
  if (!found.length && !facts.length && !calm.length) return { ...base, status: 'not_enough', risk_level: 'unknown', risk_score: null, signals: [], summary: 'The risk cannot be graded: no fact about the account was given.', answer: `The risk cannot be graded: we found no fact about an address, a mail, a device or a behavior in the text.${open.length ? ` ${open.map((o) => o[0]!.toUpperCase() + o.slice(1)).join('. ')}.` : ''} Unknown is not low risk. Give the IP address, the mail address or its domain, the device and what the account did.` };
  const raw = 1 - found.reduce((n, f) => n * (1 - f.weight), 1), score = Math.round(Math.max(0.03, raw - calm.length * 0.1) * 100) / 100, level = grade(score);
  const advice = owed && found[0] === owed ? 'Sort the disputes by their reason code, refund or answer the open ones, and ask your payment provider which monitoring program applies and from which month' : { low: 'Let it through and keep watching', medium: 'Ask for one more proof, such as a code to a phone', high: 'Hold it and ask for a proof of identity before anything of value moves', critical: 'Stop it and let a person look at it' }[level];
  const summary = `Fraud risk ${level}, ${score} of 1${found.length ? `, from ${found.length} sign${found.length === 1 ? '' : 's'}: ${list(found.slice(0, 4).map((f) => f.sign))}` : ', no sign of fraud in the facts'}.`;
  return { ...base, status: 'graded', risk_level: level, risk_score: score, signals: found.map((f) => `${f.sign} (+${f.weight}, ${f.checked ? 'looked up' : 'as you say'}): ${f.words}`), good_signs: calm, not_checked: open, recommendation: advice, summary,
    answer: `${summary} ${found.map((f) => `${f.sign[0]!.toUpperCase()}${f.sign.slice(1)}: "${f.words}" (${f.checked ? 'we looked it up' : 'from your text'}, weight ${f.weight})`).join('. ')}${found.length ? '. ' : ''}${facts.length ? `${facts.map((f) => f[0]!.toUpperCase() + f.slice(1)).join('. ')}. ` : ''}${calm.length ? `In its favor: ${list(calm)}${calm.some((c) => c === 'the mail or the phone was confirmed') && found.some((f) => f.sign === 'a throwaway mail address') && /\be-?mail(?: address)? (?:was |is )?(?:verified|confirmed|validated)\b|\b(?:verified|confirmed|validated) (?:the |their |his |her |that |this )?e-?mail\b/i.test(text) ? ' (that shows only that the person could open this mailbox once, and a throwaway address can be opened by anyone)' : ''}. ` : ''}${open.length ? `Not checked: ${list(open)}. ` : ''}${absent.length ? `The text gives ${list(absent)}. ` : ''}Next step: ${advice}. Each sign takes its weight from the doubt that is left, so two signs of 0.4 give 0.64. It is an estimate and no proof, and nobody should lose an account through it alone.` };
}
