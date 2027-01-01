import { InputError, clean, type Answer } from './errors.ts';
import { list } from './get.ts';
import { target } from './health.ts';
import type { Open } from './price.ts';
import { BRANDS, registered, scan, within } from './scan.ts';

/*
 * A link can be on no list and still open a trap. So this check opens the page where the link ends, runs nothing of it, and reads what it asks for:
 * a password that goes to another site, the login page of a brand under a foreign name, the secret words of a wallet, a command to paste, a program to run.
 */
const MAX = 400_000;
type Page = { hops: string[]; url: URL; status: number; type: string; html: string; file: string | null };

/** Follows the link one step at a time. Each step must be a public web address. */
async function follow(start: URL): Promise<Page> {
  const hops: string[] = []; let at = start; const signal = AbortSignal.timeout(12_000);
  for (;;) {
    const res = await fetch(at.href, { redirect: 'manual', signal, headers: { accept: 'text/html,*/*;q=0.5', 'user-agent': 'false-green/0.1 (link check)' } });
    const type = (res.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase(), file = /filename\*?=(?:UTF-8'')?"?([^";]+)/i.exec(res.headers.get('content-disposition') ?? '')?.[1] ?? null, text = /html|^$/.test(type);
    let html = '', next = res.status >= 300 && res.status < 400 ? res.headers.get('location') : null;
    if (next || !text) await res.body?.cancel();
    else { const reader = res.body?.getReader(), dec = new TextDecoder(); while (reader) { const { done, value } = await reader.read(); if (done) break; html += dec.decode(value, { stream: true }); if (html.length > MAX) { await reader.cancel(); break; } } }
    // A page can send the visitor on without a redirect of the server.
    next ??= /<meta[^>]{0,200}http-equiv\s*=\s*["']?refresh[^>]{0,200}url\s*=\s*['"]?([^"'>\s]+)/i.exec(html)?.[1]?.replace(/&amp;/g, '&') ?? null;
    const to = next ? new URL(next, at) : null; if (to && to.href === at.href && res.status >= 300 && res.status < 400) throw new Error('more than 6 steps'); if (!to || to.href === at.href) return { hops, url: at, status: res.status, type, html, file };
    if (hops.length >= 6) throw new Error('more than 6 steps');
    hops.push(at.hostname); at = target(to.href);
  }
}

const plainText = (t: string) => t.replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const RUN = /\.(?:exe|msi|scr|bat|cmd|ps1|vbs|jar|apk|dmg|pkg|iso|hta|lnk|js)$/i;
/** What the page asks from its visitor. Nothing of the page is run. */
export function asks(html: string, url: URL, file: string | null = null, type = 'text/html'): { trap: string[]; seen: string[]; quiet: { secrets: boolean; shell: boolean; apps: boolean } } {
  const trap: string[] = [], seen: string[] = [], h = url.hostname, shown = html.replace(/<!--[\s\S]*?-->/g, ' '), form = shown.replace(/<(script|style|template|noscript)\b[\s\S]*?<\/\1>/gi, ' '), title = clean(/<title[^>]*>([^<]{0,300})/i.exec(shown)?.[1] ?? '', 200);
  const words = shown.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' '), pass = /<input\b[^>]*type\s*=\s*["']?password/i.test(form);
  if (file && RUN.test(file) || /x-msdownload|x-msdos|android\.package|x-ms-installer|x-apple-diskimage/.test(type)) trap.push(`it hands out a program${file ? ` (${clean(file, 60)})` : ''} in place of a page`);
  // Forms and files are named also when they are harmless: "no form" is a finding only if we looked.
  const forms = (form.match(/<form\b/gi) ?? []).length, prog = [...form.matchAll(/<a\b[^>]*\bhref\s*=\s*["']?([^"'\s>]+)/gi)].map((m) => m[1]!.split(/[?#]/)[0]!).find((x) => RUN.test(x) && !/\.js$/i.test(x));
  if (pass) {
    seen.push('a password field');
    const away = [...form.matchAll(/<form\b[^>]*\baction\s*=\s*["']?(https?:\/\/[^"'\s>]+)/gi)].flatMap((m) => { try { return [new URL(m[1]!).hostname]; } catch { return []; } }).filter((x) => registered(x) !== registered(h));
    if (away.length) seen.push(`a form that sends its data to ${clean(away[0]!, 60)}`); else if (forms) seen.push(`a form that sends its data to ${clean(h, 60)} itself${/<form\b[^>]*\baction\s*=\s*["']?http:\/\//i.test(form) ? ', without encryption (http)' : url.protocol === 'https:' ? ', encrypted (https)' : ''}`);
    if (url.protocol === 'http:') trap.push('it asks for a password without encryption (http)');
    // A login page that carries the name of a brand belongs under the name of that brand.
    const lead = title.toLowerCase(), brand = Object.entries(BRANDS).find(([b, real]) => b.length > 3 && new RegExp(`(?:^|[^a-z0-9])${b}(?:$|[^a-z0-9])`).test(lead) && !real.some((d) => within(h, d)) && !h.includes(b));
    if (brand && /\b(?:log ?in|sign ?in|verify|account|password|secure)\b/i.test(`${title} ${words.slice(0, 4000)}`) && !/\b(?:with|via|using|for|to)\s+$/i.test(lead.slice(0, lead.indexOf(brand[0])))) trap.push(`it shows a login page with the name ${brand[0]}, but ${h} does not belong to ${brand[0]} (${brand[1][0]})`);
  }
  else if (forms) seen.push(`${forms} form${forms > 1 ? 's' : ''} without a password field`);
  if (prog) seen.push(`a link to a program file (${clean(prog.split('/').pop()!, 60)})`);
  // "curl … | sh" runs what another server sends at that moment. Honest projects do it too, so it is named and is no trap by itself.
  const line = plainText(shown.replace(/<(script|style|template|noscript)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, '')), run = /(?:\b(?:curl|wget)\b[^\n|]{0,300}\|\s*(?:sudo\s+)?(?:ba|z)?sh\b|\b(?:ba|z)?sh\s+-c\s+["']?\$\((?:curl|wget)\b[^\n)]{0,300}\)|\b(?:irm|iwr|Invoke-RestMethod|Invoke-WebRequest)\b[^\n|]{0,300}\|\s*(?:iex|Invoke-Expression)\b)/i.exec(line)?.[0];
  if (run) { const from = /https?:\/\/[^\s"'|)]+/i.exec(run)?.[0]; let host = ''; try { host = from ? new URL(from).hostname : ''; } catch { /* no address in it */ } seen.push(`a command for the terminal that downloads a script${host ? ` from ${clean(host, 60)}` : ''} and runs it at once (${clean(run, 160)})`); }
  const field = /<(?:textarea|input\b(?![^>]*type\s*=\s*["']?(?:hidden|submit|button|checkbox|radio|search)))/i.test(form);
  if (field && /\b(?:enter|type|paste|import|input|provide|confirm)\b[^.]{0,60}\b(?:seed phrase|recovery phrase|secret (?:recovery )?phrase|mnemonic|private key)\b/i.test(words) && !/\bnever\b[^.]{0,80}\b(?:seed|recovery|secret) phrase/i.test(words)) trap.push('it asks for the secret words or the private key of a wallet, which no honest site needs');
  if (/\b(?:win(?:dows)?(?: key)?\s*\+\s*r|run dialog|open (?:powershell|terminal|command prompt))\b/i.test(words) && /\b(?:ctrl|cmd|⌘)\s*\+\s*v\b|\bpaste\b/i.test(words) && /clipboard|execCommand\(['"]copy/i.test(shown) && /\b(?:captcha|not a robot|human|verif)/i.test(words)) trap.push('it tells the visitor to paste a hidden command into the system, a trick called ClickFix');
  // What the page does not ask for is said only when it does not even hold the words.
  // A banner for an app, a link to a store or a program file is what asks a visitor to install something.
  const apps = !prog && !/apple-itunes-app|google-play-app|\b(?:apps|itunes)\.apple\.com|play\.google\.com\/store|apps\.microsoft\.com|microsoft\.com\/store|chromewebstore\.google\.com|chrome\.google\.com\/webstore|itms-services:|f-droid\.org|\b(?:appgallery\.huawei|galaxystore\.samsung|apps\.samsung|amazon)\.com\/(?:\S*\/)?(?:app|apps|detail|gp\/mas)\b|addons\.mozilla\.org|microsoftedge\.microsoft\.com\/addons|snapcraft\.io|flathub\.org|testflight|intent:\/\/|market:\/\/|rel\s*=\s*["']?manifest|\bapp store\b|\bgoogle play\b|\.(?:apk|dmg|msi|exe|pkg)\b/i.test(shown) && !/\binstall\b|\bdownload (?:the|our|this) (?:\w+ )?(?:app|software|program|extension)\b|\bget the app\b/i.test(words);
  const quiet = { apps, secrets: !/\b(?:seed|recovery|secret|mnemonic|private|passphrase)\b[^.]{0,20}\b(?:phrase|words?|key)s?\b|\bmnemonic\b|\bpassphrase\b|\bwallets?\b|\b(?:12|24|twelve|twenty-four)[\s-]words?\b/i.test(words), shell: !run && !/\bInvoke-|\b(?:curl|wget|sudo|npm|npx|pnpm|yarn|pip3?|brew|apt(?:-get)?|dnf|yum|pacman|snap|flatpak|choco|winget|docker|git clone|powershell|iex|irm|chmod|cargo|terminal|command (?:line|prompt))\b/i.test(line) };
  return { trap, seen, quiet };
}

export async function landing(q: { url: string; question?: string }, open: Open = new Map(), now = Date.now()): Promise<Answer> {
  const raw = clean(q.url, 4000).replace(/\bhxxp/gi, 'http').replace(/\[\.\]|\(\.\)/g, '.'), link = /https?:\/\/[^\s"'<>]+/i.exec(raw)?.[0] ?? /(?<![\w@.-])(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}(?:\/[^\s"'<>]*)?/i.exec(raw)?.[0] ?? raw;
  if (!link) throw new InputError('Give "url": the link to open.');
  const url = link.replace(/[),.;:!?\]]+$/, ''), first = await scan({ url }, open, now), lists = first.listed_on as string[], signs = first.signs as string[], bad = lists.length > 0, gone = first.status === 'domain_not_found';
  let page: Page | null = null, why = '';
  // A page on a list is not opened.
  if (!bad && !gone) try { page = await follow(target(url)); } catch (e) { why = e instanceof InputError ? 'its address is not a public one' : /steps/.test(String(e)) ? 'it leads on and on' : 'it did not answer'; }
  const got = page ? asks(page.html, page.url, page.file, page.type) : { trap: [], seen: [], quiet: { secrets: false, shell: false, apps: false } }, odd = first.verdict === 'suspicious', shown = !!page && page.status < 400, end = page?.url.hostname ?? null;
  const flags = [...lists.map((l) => `on ${l}`), ...(odd ? ['the address looks wrong'] : []), ...(got.trap.length ? ['the page itself is a trap'] : [])], away = end && registered(end) !== registered(String(first.host));
  // A page without encryption is no place for a secret, however clean it is.
  const open_ = !!page && page.url.protocol === 'http:' && (/\b(?:pass ?words?|cards?|pin|log ?in|sign ?in|pay|credentials?|personal (?:data|details|information)|seed phrase|private key)\b/i.test(q.question ?? '') || got.seen.some((s) => /password/.test(s))); if (open_) flags.push('the page is not encrypted (http)');
  const verdict = bad ? 'Malicious' : open_ && !got.trap.length && !odd ? 'Not encrypted' : got.trap.length || odd ? 'Suspicious' : shown ? 'Safe' : 'Unknown';
  // The link is judged where it ends: http that the server sends on to https is encrypted for the visitor.
  const final = page ? `${page.url.origin}${clean(page.url.pathname, 120)}` : null, lifted = !!page && page.hops.length > 0 && page.url.protocol === 'https:' && /^http:/i.test(String(first.url)), told = lifted ? signs.filter((s) => !/not encrypted/.test(s)) : signs;
  const saw = page ? (shown ? `We opened the page${page.hops.length ? `, after ${page.hops.length} step${page.hops.length > 1 ? 's' : ''}, and it ends at ${final}${away ? ', under another name than the link' : ''}` : `, which is its own final address (${final})`}, and ran nothing of it${got.seen.some((s) => s.startsWith('a password')) ? ', so we did not try to log in' : ''}. ${got.trap.length ? `It is a warning in itself: ${list(got.trap)}.` : got.seen.length ? `It has ${list(got.seen)}, and nothing on it copies a known brand.${got.seen.some((s) => s.startsWith('a password')) ? ((got.quiet.secrets || got.quiet.shell) && /\b(?:secrets?|seed|recovery|commands?|execut\w*|terminal|install\w*|unusual)\b/i.test(q.question ?? '') ? ` Next to the password${got.quiet.secrets ? ', we saw no words that ask for the secret phrase or key of a wallet' : ''}${got.quiet.shell ? `${got.quiet.secrets ? ' and' : ', we saw'} no command for a terminal` : ''}.` : '') : ` It has no field for a password${/\b(?:commands?|execut\w*|terminal|credentials?|confidential|secrets?|seed|recovery)\b/i.test(q.question ?? '') ? `${got.quiet.shell ? ', we saw no command for a terminal in it' : got.seen.some((s) => s.startsWith('a command')) ? '' : ', a word of it can belong to a command for a terminal, but we found no whole command'}${got.quiet.secrets ? ', and we saw no words that ask for the secret phrase or key of a wallet' : ''}` : ''}.`}${got.quiet.apps && /\binstall\w*\b|\bapps?\b|\bapplications?\b/i.test(q.question ?? '') ? ' We saw no request to install an app: no link to an app store that we know, no banner for an app and no program file.' : ''}${got.seen.some((s) => s.startsWith('a command')) ? ` Whoever runs that command gives the script the rights of their account${got.seen.some((s) => /\bsudo\b/.test(s)) ? ', and with "sudo" the rights over the whole computer' : ''}, so read the script first, and take the command only from this address. We did not read the script.` : ''}` : 'As it was sent, before any script runs, it has no form, asks for no password, no secret words and no command, and has no direct link to a program file.'}${!got.seen.some((x) => /program|download/i.test(x)) && /\/(?:downloads?|install(?:er)?|get)\b/i.test(page.url.pathname) ? ' Its address says that it is a page for downloads, so a button can still lead to the program, by a further page or by a script. We did not follow the buttons.' : ''}${lifted ? ` The link starts without encryption (http), but the server sends it on to https, so the page at the end is encrypted.` : ''}` : `The page answered with code ${page.status}${page.status === 401 || page.status === 403 ? ' (access refused)' : ''}, so we could not read it. A page that we could not read is not shown to be safe: what it holds for a visitor who gets in is not known.`) : bad ? 'We did not open the page.' : gone ? 'The domain does not exist now, so nothing can be opened there.' : `We could not read the page: ${why}.`;
  const lead = verdict === 'Malicious' ? `Malicious: ${first.host} is on ${list(lists)}. Do not open it` : verdict === 'Suspicious' ? `Suspicious: do not enter anything at ${clean(end ?? String(first.host), 80)}` : verdict === 'Not encrypted' ? `No, do not type a password, a card number or other secrets at ${first.host}: the page comes over http, without encryption, so others on the way can read what you type` : verdict === 'Safe' ? `Safe, as far as our checks go: ${first.host} is on no threat list that we read` : `Unknown: ${first.host} is on no threat list that we read, but that is not enough to call it safe`;
  return { status: 'checked', url: first.url, verdict, safe: verdict === 'Safe' ? true : verdict === 'Unknown' ? null : false, detections: flags.length, flagged_by: flags, final_url: final, steps: page ? page.hops.length : null, page_status: page?.status ?? null, asks_for: got.seen, traps: got.trap, address_signs: told, domain_age_days: first.domain_age_days,
    source: `the page itself; ${first.source}`, as_of: new Date(now).toISOString(), summary: `${lead}. ${flags.length} of our checks raised a flag.`,
    answer: `${lead}. ${flags.length} detection${flags.length === 1 ? '' : 's'}${flags.length ? ` (${list(flags)})` : ''}. ${saw}${told.length ? ` The address: ${list(told)}.` : ''}${first.domain_age_days === null ? '' : ` The domain is ${Number(first.domain_age_days) >= 730 ? `${Math.floor(Number(first.domain_age_days) / 365)} years` : `${first.domain_age_days} days`} old.`}${bad || !shown ? '' : ' A page can show us something else than it shows you, and a new trap is on no list in its first hours.'}` };
}
