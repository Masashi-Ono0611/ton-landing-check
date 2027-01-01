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
type Offers = { stores: string[]; /** Files whose name ends like a program. */ packs: string[]; likely: string[]; archives: string[]; books: string[]; /** The page holds an address of this kind outside a plain link. */ unsure?: boolean };
const PROGRAM = /\.(?:exe|msi|dmg|pkg|apk|appimage|deb|rpm)$/;
/** "User manual", "Installation guide", "Handbook". An "Annual report", a "Gift guide" and "Manual therapy" are none. */
const BOOK = /\b(?:manuals|handbooks?|instruction (?:book|sheet)s?|operating instructions)\b|\bmanual\b(?=\s*(?:\||$|pdf\b|for\b|v?\d|[(,.:]|en\b))|\b(?:user|users|user['’]s|owner['’]?s?|install(?:ation)?|set ?up|reference|quick ?start|getting started|product|admin(?:istrator)?|developer|operator|service|maintenance|help)\s+guides?\b/i;
const STORE = /^https?:\/\/(?:(?:apps|itunes)\.apple\.com\/(?:[\w-]+\/)?app\/|play\.google\.com\/store\/apps\/(?:details|dev)|apps\.microsoft\.com\/(?:store\/)?(?:detail|apps|p)\/|chromewebstore\.google\.com\/detail\/|addons\.mozilla\.org\/(?:[\w-]+\/)?(?:firefox|android|thunderbird)\/addon\/|(?:www\.)?snapcraft\.io\/(?!(?:about|docs|store|blog)\b)[\w-]+|flathub\.org\/(?:[\w-]+\/)?apps\/|f-droid\.org\/(?:[\w-]+\/)?packages\/)/i;
/** "Does it offer applications or manuals?": what the links of the page lead to, by their addresses. We follow none, so a program is called likely unless its name ends like one. */
export function offered(o: Offers, question: string, said = false): string {
  const app = /\b(?:executables?|applications?|apps?|programs?|software|installers?|downloads?|binar(?:y|ies)|install\w*)\b/i.test(question), book = /\b(?:manuals?|handbooks?|guides?|documentation|instructions? (?:manual|book|pdf)|pdfs?)\b/i.test(question), few = (l: string[], n: number) => l.length > n ? `${l.slice(0, n).join(', ')} and ${l.length - n} more` : list(l), out: string[] = [];
  if (app && !(said && !o.packs.length && !o.stores.length && !o.likely.length && !o.archives.length && /\binstall\w*\b|\bapps?\b|\bapplications?\b/i.test(question))) {
    const have = [o.packs.length ? `${o.packs.length} link${o.packs.length === 1 ? '' : 's'} to a program file (${few(o.packs, 3)})` : '', o.stores.length ? `links to the app store${o.stores.length === 1 ? '' : 's'} ${few(o.stores, 4)}` : ''].filter(Boolean);
    if (have.length) out.push(`Yes, it offers applications: ${have.join(', and ')}.`);
    const one = o.likely.length === 1; if (o.likely.length) out.push(`${have.length ? 'Also, ' : ''}${o.likely.length} link${one ? '' : 's'} to a download server name${one ? 's' : ''} a system such as Windows or macOS, so ${one ? 'it likely leads to an installer' : 'they likely lead to installers'} (${few(o.likely, 3)}).`);
    if (o.archives.length) out.push(`${o.archives.length} link${o.archives.length === 1 ? ' leads' : 's lead'} to an archive (${few(o.archives, 3)}): we did not look inside, so we do not say if it holds a program.`);
    if (have.length || o.likely.length) out.push('We followed none of these links and downloaded nothing, and an offer of a program is no sign of malware by itself.');
    else if (!o.archives.length) out.push(o.unsure ? 'No plain link to a program was found, but the page holds an address of a program, an app store or a download server in its code, so a button can lead to one.' : 'We found no link to a program file or to an app store in the page as it was sent; a script can still add one.');
  }
  if (book) out.push(o.books.length ? `By their names, these links lead to a manual or a guide: ${few(o.books, 3)}. We did not open them.` : 'We found no link that is named as a manual or a guide in the page as it was sent.');
  return out.length ? ` ${out.join(' ')}` : '';
}
/** Takes out each block from its opening to its closing mark, in one pass. A lazy expression reads a page without closing marks again and again. */
export function without(html: string, opens: string[], close: (open: string) => string): string {
  const low = html.toLowerCase(), next = opens.map((o) => low.indexOf(o)), ends = new Map<string, number>(); let out = '', at = 0;
  for (;;) {
    let k = -1; for (let i = 0; i < opens.length; i++) { while (next[i]! >= 0 && next[i]! < at) next[i] = low.indexOf(opens[i]!, at); if (next[i]! >= 0 && (k < 0 || next[i]! < next[k]!)) k = i; }
    if (k < 0) return out + html.slice(at);
    const from = next[k]!, c = close(opens[k]!); let end = ends.get(c) ?? -2; if (end !== -1 && end < from) { end = low.indexOf(c, from); ends.set(c, end); }
    // A mark that never closes is left as it stands, and so is "<scripted>".
    if (end < 0 || /[a-z0-9-]/.test(low[from + opens[k]!.length] ?? '') && opens[k] !== '<!--') { out += html.slice(at, from + 1); at = from + 1; continue; }
    out += `${html.slice(at, from)} `; at = end + c.length;
  }
}
/** What the page asks from its visitor. Nothing of the page is run. */
export function asks(html: string, url: URL, file: string | null = null, type = 'text/html'): { trap: string[]; seen: string[]; quiet: { secrets: boolean; shell: boolean; apps: boolean }; offers: Offers } {
  const trap: string[] = [], seen: string[] = [], h = url.hostname, shown = without(html, ['<!--'], () => '-->'), form = without(shown, ['<script', '<style', '<template', '<noscript'], (o) => `</${o.slice(1)}>`), title = clean(/<title[^<>]*>([^<]{0,300})/i.exec(shown)?.[1] ?? '', 200);
  const words = without(shown, ['<script', '<style'], (o) => `</${o.slice(1)}>`).replace(/<[^<>]+>/g, ' ').replace(/\s+/g, ' '), pass = /<input\b[^<>]*type\s*=\s*["']?password/i.test(form);
  if (file && RUN.test(file) || /x-msdownload|x-msdos|android\.package|x-ms-installer|x-apple-diskimage/.test(type)) trap.push(`it hands out a program${file ? ` (${clean(file, 60)})` : ''} in place of a page`);
  // Forms and files are named also when they are harmless: "no form" is a finding only if we looked.
  const forms = (form.match(/<form\b/gi) ?? []).length, prog = [...form.matchAll(/<a\b[^<>]{0,1500}?\bhref\s*=\s*["']?([^"'\s>]+)/gi)].map((m) => m[1]!.split(/[?#]/)[0]!).find((x) => RUN.test(x) && !/\.js$/i.test(x));
  if (pass) {
    seen.push('a password field');
    const away = [...form.matchAll(/<form\b[^<>]*\baction\s*=\s*["']?(https?:\/\/[^"'\s>]+)/gi)].flatMap((m) => { try { return [new URL(m[1]!).hostname]; } catch { return []; } }).filter((x) => registered(x) !== registered(h));
    if (away.length) seen.push(`a form that sends its data to ${clean(away[0]!, 60)}`); else if (forms) seen.push(`a form that sends its data to ${clean(h, 60)} itself${/<form\b[^<>]*\baction\s*=\s*["']?http:\/\//i.test(form) ? ', without encryption (http)' : url.protocol === 'https:' ? ', encrypted (https)' : ''}`);
    if (url.protocol === 'http:') trap.push('it asks for a password without encryption (http)');
    // A login page that carries the name of a brand belongs under the name of that brand.
    const lead = title.toLowerCase(), brand = Object.entries(BRANDS).find(([b, real]) => b.length > 3 && new RegExp(`(?:^|[^a-z0-9])${b}(?:$|[^a-z0-9])`).test(lead) && !real.some((d) => within(h, d)) && !h.includes(b));
    if (brand && /\b(?:log ?in|sign ?in|verify|account|password|secure)\b/i.test(`${title} ${words.slice(0, 4000)}`) && !/\b(?:with|via|using|for|to)\s+$/i.test(lead.slice(0, lead.indexOf(brand[0])))) trap.push(`it shows a login page with the name ${brand[0]}, but ${h} does not belong to ${brand[0]} (${brand[1][0]})`);
  }
  else if (forms) seen.push(`${forms} form${forms > 1 ? 's' : ''} without a password field`);
  if (prog) seen.push(`a link to a program file (${clean(prog.split('/').pop()!, 60)})`);
  // "curl … | sh" runs what another server sends at that moment. Honest projects do it too, so it is named and is no trap by itself.
  const line = plainText(form.replace(/<[^<>]+>/g, '')), run = /(?:\b(?:curl|wget)\b[^\n|]{0,300}\|\s*(?:sudo\s+)?(?:ba|z)?sh\b|\b(?:ba|z)?sh\s+-c\s+["']?\$\((?:curl|wget)\b[^\n)]{0,300}\)|\b(?:irm|iwr|Invoke-RestMethod|Invoke-WebRequest)\b[^\n|]{0,300}\|\s*(?:iex|Invoke-Expression)\b)/i.exec(line)?.[0];
  if (run) { const from = /https?:\/\/[^\s"'|)]+/i.exec(run)?.[0]; let host = ''; try { host = from ? new URL(from).hostname : ''; } catch { /* no address in it */ } seen.push(`a command for the terminal that downloads a script${host ? ` from ${clean(host, 60)}` : ''} and runs it at once (${clean(run, 160)})`); }
  const field = /<(?:textarea|input\b(?![^>]*type\s*=\s*["']?(?:hidden|submit|button|checkbox|radio|search)))/i.test(form);
  if (field && /\b(?:enter|type|paste|import|input|provide|confirm)\b[^.]{0,60}\b(?:seed phrase|recovery phrase|secret (?:recovery )?phrase|mnemonic|private key)\b/i.test(words) && !/\bnever\b[^.]{0,80}\b(?:seed|recovery|secret) phrase/i.test(words)) trap.push('it asks for the secret words or the private key of a wallet, which no honest site needs');
  if (/\b(?:win(?:dows)?(?: key)?\s*\+\s*r|run dialog|open (?:powershell|terminal|command prompt))\b/i.test(words) && /\b(?:ctrl|cmd|⌘)\s*\+\s*v\b|\bpaste\b/i.test(words) && /clipboard|execCommand\(['"]copy/i.test(shown) && /\b(?:captcha|not a robot|human|verif)/i.test(words)) trap.push('it tells the visitor to paste a hidden command into the system, a trick called ClickFix');
  // What the page does not ask for is said only when it does not even hold the words.
  // A banner for an app, a link to a store or a program file is what asks a visitor to install something.
  const apps = !prog && !/apple-itunes-app|google-play-app|\b(?:apps|itunes)\.apple\.com|play\.google\.com\/store|apps\.microsoft\.com|microsoft\.com\/store|chromewebstore\.google\.com|chrome\.google\.com\/webstore|itms-services:|f-droid\.org|\b(?:appgallery\.huawei|galaxystore\.samsung|apps\.samsung|amazon)\.com\/(?:\S*\/)?(?:app|apps|detail|gp\/mas)\b|addons\.mozilla\.org|microsoftedge\.microsoft\.com\/addons|snapcraft\.io|flathub\.org|testflight|intent:\/\/|market:\/\/|rel\s*=\s*["']?manifest|\bapp store\b|\bgoogle play\b|\.(?:apk|dmg|msi|exe|pkg)\b/i.test(shown) && !/\binstall\b|\bdownload (?:the|our|this) (?:\w+ )?(?:app|software|program|extension)\b|\bget the app\b/i.test(words);
  // What the page offers to take away: a program, the page of an app in a store, a package, a handbook. Only links are counted, and none is followed.
  const links = [...form.matchAll(/<a\s([^<>]*)>/gi)].flatMap((m) => { const to = /(?:^|\s)href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/i.exec(m[1]!), href = (to?.[1] ?? to?.[2] ?? to?.[3] ?? '').trim(), rest = form.slice(m.index + m[0].length, m.index + m[0].length + 600), end = rest.search(/<\/a\b/i); if (!href) return []; try { return [{ to: new URL(plainText(href), url), says: clean(plainText((end < 0 ? rest : rest.slice(0, end)).replace(/<[^<>]*>?/g, ' ')), 60) }]; } catch { return []; } }).filter((l) => /^https?:$/.test(l.to.protocol)), name = (l: (typeof links)[number]) => clean(`${l.to.hostname}${l.to.pathname}`, 80), uniq = (l: string[]) => [...new Set(l)];
  const path = (l: (typeof links)[number]) => l.to.pathname.toLowerCase(), tell = (l: (typeof links)[number]) => `${l.says} | ${l.to.pathname.split('/').pop()!.replace(/\.[a-z0-9]{2,8}$/i, '').replace(/[-_+.]|%20/g, ' ')}`;
  const stores = uniq(links.filter((l) => STORE.test(l.to.href)).map((l) => l.to.hostname.replace(/^www\./, ''))), sure = links.filter((l) => PROGRAM.test(path(l)) && !/\/(?:cgi(?:-bin)?|scripts|isapi)\//.test(path(l))), zips = links.filter((l) => /\.(?:zip|7z|rar|tar|tgz|tar\.(?:gz|xz|bz2)|gz|iso)$/.test(path(l)));
  // A link without a file name on a server for downloads that names a system: likely a program, and no more than that.
  const maybe = links.filter((l) => !/\.[a-z0-9]{2,8}$/.test(path(l)) && /^(?:downloads?|dl)\./i.test(l.to.hostname) && /\b(?:windows|win(?:32|64)?|mac(?:os)?|linux|android|installer|setup)\b/i.test(`${l.says} ${path(l).replace(/[-_/]/g, ' ')}`));
  const packs = uniq(sure.map(name)), likely = uniq(maybe.map(name)), archives = uniq(zips.map(name)), books = uniq(links.filter((l) => BOOK.test(tell(l))).map(name));
  const quiet = { apps, secrets: !/\b(?:seed|recovery|secret|mnemonic|private|passphrase)\b[^.]{0,20}\b(?:phrase|words?|key)s?\b|\bmnemonic\b|\bpassphrase\b|\bwallets?\b|\b(?:12|24|twelve|twenty-four)[\s-]words?\b/i.test(words), shell: !run && !/\bInvoke-|\b(?:curl|wget|sudo|npm|npx|pnpm|yarn|pip3?|brew|apt(?:-get)?|dnf|yum|pacman|snap|flatpak|choco|winget|docker|git clone|powershell|iex|irm|chmod|cargo|terminal|command (?:line|prompt))\b/i.test(line) };
  return { trap, seen, quiet, offers: { stores, packs, likely, archives, books, unsure: !stores.length && !packs.length && !likely.length && /(?:play\.google|apps\.apple|itunes\.apple|apps\.microsoft)\.com|\.(?:exe|msi|dmg|pkg|apk|appimage|deb|rpm)\b|\b(?:downloads?|dl)\.[a-z0-9-]+\.[a-z]{2,}/i.test(shown) } };
}

export async function landing(q: { url: string; question?: string }, open: Open = new Map(), now = Date.now()): Promise<Answer> {
  const raw = clean(q.url, 4000).replace(/\bhxxp/gi, 'http').replace(/\[\.\]|\(\.\)/g, '.'), link = /https?:\/\/[^\s"'<>]+/i.exec(raw)?.[0] ?? /(?<![\w@.-])(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}(?:\/[^\s"'<>]*)?/i.exec(raw)?.[0] ?? raw;
  if (!link) throw new InputError('Give "url": the link to open.');
  const url = link.replace(/[),.;:!?\]]+$/, ''), first = await scan({ url }, open, now), lists = first.listed_on as string[], signs = first.signs as string[], bad = lists.length > 0, gone = first.status === 'domain_not_found';
  let page: Page | null = null, why = '';
  // A page on a list is not opened.
  if (!bad && !gone) try { page = await follow(target(url)); } catch (e) { why = e instanceof InputError ? 'its address is not a public one' : /steps/.test(String(e)) ? 'it leads on and on' : 'it did not answer'; }
  const got = page ? asks(page.html, page.url, page.file, page.type) : { trap: [], seen: [], quiet: { secrets: false, shell: false, apps: false }, offers: { stores: [], packs: [], likely: [], archives: [], books: [] } }, odd = first.verdict === 'suspicious', shown = !!page && page.status < 400, end = page?.url.hostname ?? null;
  const flags = [...lists.map((l) => `on ${l}`), ...(odd ? ['the address looks wrong'] : []), ...(got.trap.length ? ['the page itself is a trap'] : [])], away = end && registered(end) !== registered(String(first.host));
  // A page without encryption is no place for a secret, however clean it is.
  const open_ = !!page && page.url.protocol === 'http:' && (/\b(?:pass ?words?|cards?|pin|log ?in|sign ?in|pay|credentials?|personal (?:data|details|information)|seed phrase|private key)\b/i.test(q.question ?? '') || got.seen.some((s) => /password/.test(s))); if (open_) flags.push('the page is not encrypted (http)');
  const verdict = bad ? 'Malicious' : open_ && !got.trap.length && !odd ? 'Not encrypted' : got.trap.length || odd ? 'Suspicious' : shown ? 'Safe' : 'Unknown';
  // The link is judged where it ends: http that the server sends on to https is encrypted for the visitor.
  const final = page ? `${page.url.origin}${clean(page.url.pathname, 120)}` : null, lifted = !!page && page.hops.length > 0 && page.url.protocol === 'https:' && /^http:/i.test(String(first.url)), told = lifted ? signs.filter((s) => !/not encrypted/.test(s)) : signs;
  const offer = shown && !got.trap.length ? offered(got.offers, (q.question ?? '').replace(/https?:\/\/\S+/g, ' '), got.quiet.apps) : '';
  const saw = page ? (shown ? `We opened the page${page.hops.length ? `, after ${page.hops.length} step${page.hops.length > 1 ? 's' : ''}, and it ends at ${final}${away ? ', under another name than the link' : ''}` : `, which is its own final address (${final})`}, and ran nothing of it${got.seen.some((s) => s.startsWith('a password')) ? ', so we did not try to log in' : ''}. ${got.trap.length ? `It is a warning in itself: ${list(got.trap)}.` : got.seen.length ? `It has ${list(got.seen)}, and nothing on it copies a known brand.${got.seen.some((s) => s.startsWith('a password')) ? ((got.quiet.secrets || got.quiet.shell) && /\b(?:secrets?|seed|recovery|commands?|execut\w*|terminal|install\w*|unusual)\b/i.test(q.question ?? '') ? ` Next to the password${got.quiet.secrets ? ', we saw no words that ask for the secret phrase or key of a wallet' : ''}${got.quiet.shell ? `${got.quiet.secrets ? ' and' : ', we saw'} no command for a terminal` : ''}.` : '') : ` It has no field for a password${/\b(?:commands?|execut\w*|terminal|credentials?|confidential|secrets?|seed|recovery)\b/i.test(q.question ?? '') ? `${got.quiet.shell ? ', we saw no command for a terminal in it' : got.seen.some((s) => s.startsWith('a command')) ? '' : ', a word of it can belong to a command for a terminal, but we found no whole command'}${got.quiet.secrets ? ', and we saw no words that ask for the secret phrase or key of a wallet' : ''}` : ''}.`}${got.quiet.apps && /\binstall\w*\b|\bapps?\b|\bapplications?\b/i.test(q.question ?? '') ? ' We saw no request to install an app: no link to an app store that we know, no banner for an app and no program file.' : ''}${got.seen.some((s) => s.startsWith('a command')) ? ` Whoever runs that command gives the script the rights of their account${got.seen.some((s) => /\bsudo\b/.test(s)) ? ', and with "sudo" the rights over the whole computer' : ''}, so read the script first, and take the command only from this address. We did not read the script.` : ''}` : 'As it was sent, before any script runs, it has no form, asks for no password, no secret words and no command, and has no direct link to a program file.'}${!/Yes, it offers|likely leads?/.test(offer) && !got.seen.some((x) => /program|download/i.test(x)) && /\/(?:downloads?|install(?:er)?|get)\b/i.test(page.url.pathname) ? ' Its address says that it is a page for downloads, so a button can still lead to the program, by a further page or by a script. We did not follow the buttons.' : ''}${lifted ? ` The link starts without encryption (http), but the server sends it on to https, so the page at the end is encrypted.` : ''}` : `The page answered with code ${page.status}${page.status === 401 || page.status === 403 ? ' (access refused)' : ''}, so we could not read it. A page that we could not read is not shown to be safe: what it holds for a visitor who gets in is not known.`) : bad ? 'We did not open the page.' : gone ? 'The domain does not exist now, so nothing can be opened there.' : `We could not read the page: ${why}.`;
  const lead = verdict === 'Malicious' ? `Malicious: ${first.host} is on ${list(lists)}. Do not open it` : verdict === 'Suspicious' ? `Suspicious: do not enter anything at ${clean(end ?? String(first.host), 80)}` : verdict === 'Not encrypted' ? `No, do not type a password, a card number or other secrets at ${first.host}: the page comes over http, without encryption, so others on the way can read what you type` : verdict === 'Safe' ? `Safe, as far as our checks go: ${first.host} is on no threat list that we read` : `Unknown: ${first.host} is on no threat list that we read, but that is not enough to call it safe`;
  return { status: 'checked', url: first.url, verdict, safe: verdict === 'Safe' ? true : verdict === 'Unknown' ? null : false, detections: flags.length, flagged_by: flags, final_url: final, steps: page ? page.hops.length : null, page_status: page?.status ?? null, asks_for: got.seen, traps: got.trap, address_signs: told, domain_age_days: first.domain_age_days,
    source: `the page itself; ${first.source}`, as_of: new Date(now).toISOString(), summary: `${lead}. ${flags.length} of our checks raised a flag.`,
    answer: `${lead}. ${flags.length} detection${flags.length === 1 ? '' : 's'}${flags.length ? ` (${list(flags)})` : ''}.${offer} ${saw}${told.length ? ` The address: ${list(told)}.` : ''}${first.domain_age_days === null ? '' : ` The domain is ${Number(first.domain_age_days) >= 730 ? `${Math.floor(Number(first.domain_age_days) / 365)} years` : `${first.domain_age_days} days`} old.`}${bad || !shown ? '' : ' A page can show us something else than it shows you, and a new trap is on no list in its first hours.'}` };
}
