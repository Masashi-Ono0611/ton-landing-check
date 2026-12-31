import { InputError, clean, type Answer } from './errors.ts';
import { list, until } from './get.ts';
import { target } from './health.ts';
import { address, inside, num } from './ip.ts';

type Risk = 'high' | 'medium' | 'low';
/** What usually listens on a port, and what it means when the whole internet can reach it. */
const KNOWN: Record<number, [string, Risk, string]> = {
  20: ['FTP data', 'medium', 'files and passwords go without encryption'], 21: ['FTP', 'medium', 'files and passwords go without encryption'],
  22: ['SSH', 'medium', 'a login that is tried by robots all day; allow keys only and limit the addresses'], 23: ['Telnet', 'high', 'the login and all that follows go in clear text, and bots such as Mirai look for it'],
  25: ['SMTP', 'low', 'normal for a mail server; it must not relay for strangers'], 53: ['DNS', 'low', 'normal for a name server; it must not answer recursive questions from everyone'],
  69: ['TFTP', 'high', 'it has no login, so anyone can ask for the files that it offers'], 80: ['HTTP', 'low', 'normal for a web site; it should send visitors to HTTPS'], 110: ['POP3', 'medium', 'passwords can go without encryption'],
  111: ['rpcbind', 'high', 'it shows internal services'], 135: ['Windows RPC', 'high', 'it belongs inside a network'], 137: ['NetBIOS', 'high', 'it belongs inside a network'], 139: ['NetBIOS', 'high', 'it belongs inside a network'],
  123: ['NTP', 'low', 'normal for a time server over UDP; it must not answer status questions from everyone, which old versions did (CVE-2013-5211)'],
  143: ['IMAP', 'medium', 'passwords can go without encryption'], 161: ['SNMP', 'high', 'old versions use a shared word in place of a password'], 389: ['LDAP', 'high', 'it can show the accounts'],
  443: ['HTTPS', 'low', 'normal for a web site'], 445: ['SMB', 'high', 'file sharing of Windows; WannaCry and NotPetya spread through it (EternalBlue, CVE-2017-0144)'], 465: ['SMTPS', 'low', 'normal for a mail server'], 512: ['rexec', 'high', 'it trusts the caller'], 513: ['rlogin', 'high', 'it trusts the caller'], 514: ['rsh or syslog', 'high', 'it trusts the caller'],
  587: ['mail submission', 'low', 'normal for a mail server'], 636: ['LDAPS', 'medium', 'it can show the accounts'], 853: ['DNS over TLS', 'low', 'normal for a name server'], 873: ['rsync', 'high', 'it often has no login'], 993: ['IMAPS', 'low', 'normal for a mail server'], 995: ['POP3S', 'low', 'normal for a mail server'],
  1433: ['Microsoft SQL Server', 'high', 'a database must not face the internet'], 1521: ['Oracle database', 'high', 'a database must not face the internet'], 2049: ['NFS', 'high', 'file sharing for a trusted network'], 2375: ['Docker API without TLS', 'high', 'anyone who reaches it can start containers, and with a normal (rootful) daemon become root on the machine'], 2376: ['Docker API', 'high', 'it controls the machine'], 2379: ['etcd', 'high', 'it holds the secrets of a cluster'],
  3000: ['a web application', 'medium', 'often a tool or a test server'], 3306: ['MySQL', 'high', 'a database must not face the internet'], 3389: ['Windows Remote Desktop, RDP', 'high', 'guessed passwords and holes such as BlueKeep (CVE-2019-0708) let ransomware in here'], 5432: ['PostgreSQL', 'high', 'a database must not face the internet'], 5601: ['Kibana', 'high', 'it shows the logs'], 5672: ['RabbitMQ', 'high', 'a message queue belongs inside'], 5900: ['VNC', 'high', 'a remote screen, often with a weak password'], 5985: ['WinRM', 'high', 'remote control of Windows'], 5986: ['WinRM over TLS', 'high', 'remote control of Windows'],
  6379: ['Redis', 'high', 'without a password or access rules a stranger can read and change the data'], 6443: ['Kubernetes API', 'high', 'it controls the cluster'], 8000: ['HTTP, second port', 'medium', 'often a tool or a test server'], 8080: ['HTTP, second port', 'medium', 'often a proxy, a tool or a test server'], 8443: ['HTTPS, second port', 'medium', 'often an administration page'], 8888: ['HTTP, second port', 'medium', 'often a notebook or a tool'],
  9000: ['a web application', 'medium', 'often an administration tool'], 9042: ['Cassandra', 'high', 'a database must not face the internet'], 9090: ['Prometheus or a console', 'medium', 'it shows how the system works'], 9200: ['Elasticsearch', 'high', 'old versions have no login'], 9300: ['Elasticsearch, inside traffic', 'high', 'it belongs inside a network'], 10250: ['kubelet', 'high', 'it can run commands in a cluster'], 11211: ['memcached', 'high', 'it has no login by default, and over UDP it was used for very large DDoS attacks'], 27017: ['MongoDB', 'high', 'a database must not face the internet'],
};
/** What to do about it, the most urgent first. */
const FIX: [number[], string][] = [
  [[2375, 2376], 'close the Docker API to the network now, and use the local socket or client certificates'], [[6379, 11211], 'bind Redis and memcached to the inside address, and turn on a password'], [[23], 'turn Telnet off and use SSH'],
  [[135, 137, 139, 445], 'block the Windows file sharing ports at the border'], [[3389, 5900, 5985, 5986], 'put remote control behind a VPN with a second factor'], [[1433, 1521, 3306, 5432, 9042, 9200, 9300, 27017], 'let only the application servers reach the database'],
  [[2379, 6443, 10250], 'let only the parts of the cluster and the administrators reach its control ports'], [[161, 389, 111, 2049, 873, 69, 512, 513, 514, 5601, 5672], 'keep the services for the inside behind the firewall'], [[22], 'allow only keys for SSH, from known addresses'], [[21, 20, 110, 143], 'use the versions with TLS for files and mail'],
];
/** Names that Nmap prints, in words that a person knows. */
const ALIAS = new Map(Object.entries({ 'ms-wbt-server': 'ms-wbt-server, Windows Remote Desktop, RDP', 'microsoft-ds': 'microsoft-ds, SMB', 'netbios-ssn': 'netbios-ssn, SMB over NetBIOS', msrpc: 'msrpc, Windows RPC' }));
/** A named service on an odd port counts as that service. "http" says too little, so there the number decides. */
const HOMES = new Map(Object.entries({ ssh: 22, openssh: 22, ftp: 21, telnet: 23, smtp: 25, domain: 53, dns: 53, pop3: 110, imap: 143, snmp: 161, ldap: 389, smb: 445, 'microsoft-ds': 445, 'netbios-ssn': 139, msrpc: 135, mysql: 3306, postgresql: 5432, postgres: 5432, mongodb: 27017, mongod: 27017, redis: 6379, memcached: 11211, memcache: 11211, elasticsearch: 9200, docker: 2375, rdp: 3389, 'ms-wbt-server': 3389, vnc: 5900, etcd: 2379, rsync: 873, nfs: 2049, tftp: 69 }));
const homeOf = (port: number, told: string) => HOMES.get(told.trim().toLowerCase().split(/[\s,]/)[0]!) ?? port;
/** The allowed ports that the scan does not show as open. */
const idle = (allowed: string[], open: { port: number }[]): string => { const shut = allowed.flatMap((x) => x.match(/^\d+/) ?? []).filter((x) => !open.some((p) => String(p.port) === x)); return shut.length ? ` Allowed, but not in your list of open ports: ${shut.join(', ')}.` : ' All allowed ports are open.'; };
export type Port = { port: number; proto: 'tcp' | 'udp'; state: 'open' | 'closed' | 'filtered' | 'open|filtered' | 'no_connection'; service: string; banner: string | null; risk: Risk | null; why: string | null };
const STATE = '(open\\|filtered|open|closed|filtered|listening|listen|exposed|exposing|exposes|reachable)';
const stateOf = (s: string): Port['state'] => (/^closed/i.test(s) ? 'closed' : /^open\|filtered/i.test(s) ? 'open|filtered' : /filtered/i.test(s) ? 'filtered' : 'open');
// Port 514 is two things: rsh over TCP, and the log service over UDP.
const SYSLOG: [string, Risk, string] = ['syslog', 'medium', 'log lines come in without a login and without encryption, so limit who can send'];
// NTP runs over UDP only, so TCP 123 is not known by its number.
const kOf = (port: number, proto: string, told: string) => { const home = homeOf(port, told), udp = /udp/i.test(proto); return home === 514 && udp ? SYSLOG : home === 123 && !udp ? undefined : KNOWN[home]; };
const row = (port: number, proto: string, state: Port['state'], told = '', banner = ''): Port => { const k = kOf(port, proto, told); return { port, proto: /udp/i.test(proto) ? 'udp' : 'tcp', state, service: ALIAS.get(told.toLowerCase()) || clean(told, 40) || k?.[0] || 'not known by its number', banner: clean(banner.split(/\.\s+(?=[A-Z])/)[0]!, 100).replace(/[\s.,;]+$/, '') || null, risk: state === 'open' ? k?.[1] ?? 'medium' : null, why: state === 'open' ? k?.[2] ?? 'the number does not say what listens here, so find out' : null }; };

/** The ports and states that stand in a pasted scan or in a sentence. */
export function readScan(text: string): Port[] {
  const out = new Map<string, Port>(), add = (p: Port) => { if (p.port > 0 && p.port < 65_536 && !out.has(`${p.port}/${p.proto}`)) out.set(`${p.port}/${p.proto}`, p); };
  const rows = [...text.matchAll(new RegExp(`(?<![\\d.])(\\d{1,5})\\s*/\\s*(tcp|udp)\\s+${STATE}\\b[ \\t]*([^\\n]*?)(?=[,;]?\\s*\\b\\d{1,5}\\s*/\\s*(?:tcp|udp)\\b|\\n|$)`, 'gi'))];
  for (const m of rows) {
    const [, name = '', more = ''] = /^([a-z][\w?/.-]*)?\s*(.*)$/i.exec(m[4]!.trim()) ?? [];
    // In a sentence the next words are no version of the program: "3306/tcp open mysql and", "443/tcp open https on our web server".
    const prep = /^(?:to|from|by)$/i.test(name); add(row(+m[1]!, m[2]!, stateOf(m[3]!), /^(?:and|or|on|in|at|but|with|to|from|for|is|are|was|were|by|which|that)$/i.test(name) ? '' : name, prep || /^(?:and|or|on|in|at|but|with|while|for|to|is|are|was|were|from|which|that)\b/i.test(more) ? '' : more.replace(/[,;]?\s+\b(?:and|but|on (?:our|my|the|a|this))\b.*$/i, '')));
  }
  // "tcp|22|open", also when the lines ran together.
  for (const m of text.matchAll(/(?<![\w])(tcp|udp)\s*[|,;\t]\s*(\d{1,5})\s*[|,;\t]\s*(open|closed|filtered)\b(?:[ \t]*[|,;\t][ \t]*(?!(?:tcp|udp)\b)([\w.-]{2,30}))?/gi)) { rows.push(m); add(row(+m[2]!, m[1]!, stateOf(m[3]!), m[4] ?? '')); }
  if (rows.length) return [...out.values()].sort((a, b) => a.port - b.port);
  // "Ports 22, 80 and 3389 are open", "open ports: 22 (OpenSSH 7.4), 443". A state counts for the numbers of its own part of the sentence.
  if (!/\b(?:ports?|scans?|nmap|tcp|udp)\b/i.test(text)) return [];
  for (const part of text.split(/[\n;]|\.(?=\s|$)|,?\s+(?:but|while|whereas)\s+/)) {
    const said = new RegExp(`\\b(not\\s+)?${STATE}\\b`, 'i').exec(part); if (!said || (/\?|^\s*(?:which|what|is|are|does|do|can)\b/i.test(part) && !/\b(?:shows?|showing|exposing|exposes|exposed|has|with|having|reports?|found|lists?)\b/i.test(part)) ) continue;
    // "TCP 443 HTTPS open, TCP 22 filtered and UDP 161 open|filtered": an entry with its own state and protocol keeps them. A number without a state takes that of the next entry, or that of the part.
    const state = said[1] ? 'closed' as const : stateOf(said[2]!), flat = part.replace(/\d+\.\d+\.\d+\.\d+(?:\/\d+)?/g, ' '), got: { i: number; port: number; proto: string; name: string; note: string; own: Port['state'] | null }[] = [];
    for (const m of flat.matchAll(/(?<![\w./:-])(?:(tcp|udp)\s+(?:ports?\s+)?)?(\d{1,5})(?:\s*\/\s*(tcp|udp))?(?![\d.]*\.\d|\s*(?:ports?|hosts?|ms|seconds?|days?|%|percent)\b|[\w-])(?:\s*\(([^)]*)\))?/gi)) {
      const own = new RegExp(`^((?:\\s+(?!(?:is|are|was|were|not|and|or|to|be|for|on|in|as|the|a|but|with|which|that|ports?)\\b)[a-z][\\w-]*){0,2}?)\\s+(?:(?:is|are|was|were)\\s+)?(not\\s+)?${STATE}\\b`, 'i').exec(flat.slice(m.index + m[0].length)), before = [...flat.slice(0, m.index).matchAll(/\b(tcp|udp)\b/gi)].pop()?.[1], one = /^[a-z][\w-]*$/i.test(m[4] ?? '');
      got.push({ i: m.index, port: +m[2]!, proto: m[1] ?? m[3] ?? before ?? 'tcp', name: one ? m[4]! : own?.[1]?.trim() ?? '', note: one ? '' : m[4] ?? '', own: own ? (own[2] ? 'closed' : stateOf(own[3]!)) : null });
    }
    for (const g of got) add(row(g.port, g.proto, g.own ?? got.find((x) => x.i > g.i && x.own)?.own ?? state, g.name, g.note));
  }
  return [...out.values()].sort((a, b) => a.port - b.port);
}

/** The ports that a policy in the text allows. Null: no policy stands there. */
export function allowedIn(text: string): { list: string[]; fits(p: Port): boolean; rest: string; wide: string[] } | null {
  const m = /(?<!\b(?:not|never|don't|doesn't|no)\s+)\b(?:allow(?:s|ed|ing)?|permit(?:s|ted|ting)?)\b(?:\s+(?:only|ports?|inbound|open|are|is|just))*\s*:?\s*((?:(?:(?:tcp|udp)\s+)?(?:ports?\s+)?\d{1,5}(?:\s*\/\s*(?:tcp|udp))?(?:\s*\([^)]*\))?(?:\s+for\s+(?:[a-z-]+\s?){1,4}?)?(?:\s+from\s+(?:the\s+|our\s+)?[a-z][\w-]*(?:\s+(?!and\b)[a-z][\w-]*){0,3})?\s*(?:,\s*(?:and\s+)?|and\s+|&\s*)?)+)/i.exec(text) ?? /\bonly\s+(?:ports?\s+)?((?:\d{1,5}(?:\s*(?:,|and|&)\s*)*)+)\s*(?:is|are|may be|should be|must be)?\s*(?:allowed|permitted|open)/i.exec(text) ?? /\b(?:policy|rule)\b(?:\s+(?:is|says))?\s*:?\s*only\s+(?:ports?\s+)?((?:\d{1,5}(?:\s*\/\s*(?:tcp|udp))?(?:\s*(?:,|and\b|&)\s*)*)+)(?=[.;,]|\s|$)/i.exec(text);
  if (!m) return null;
  const all = [...m[1]!.replace(/\([^)]*\)/g, ' ').replace(/\bfrom\s+(?:the\s+|our\s+)?(?:(?!and\b)[a-z][\w-]*\s*)+/gi, ' ').matchAll(/(?:\b(tcp|udp)\s+(?:ports?\s+)?)?(\d{1,5})(?:\s*\/\s*(tcp|udp))?/gi)].map((x) => ({ port: +x[2]!, proto: (x[1] ?? x[3])?.toLowerCase() ?? null }));
  const rest = `${text.slice(0, m.index)} ${text.slice(m.index + m[0].length)}`;
  // "22 from the admin network only", and the scan says "22 open to the internet": the port is allowed, but not for everybody.
  const only = [...m[1]!.matchAll(/(?:\b(tcp|udp)\s+(?:ports?\s+)?)?(\d{1,5})(?:\s*\/\s*(tcp|udp))?\s+from\s+((?:the\s+|our\s+)?(?:(?!and\b)[a-z][\w-]*\s*)+)/gi)].map((x) => ({ port: +x[2]!, proto: (x[1] ?? x[3])?.toLowerCase() ?? null, who: x[4]!.trim().replace(/\s+only$/i, '') })).filter((x) => !/\b(?:internet|anywhere|everywhere|world|any)\b/i.test(x.who));
  const wide = only.filter((x) => new RegExp(`(?<!\\d)${x.port}(?!\\d)(?:\\s*/\\s*(?:tcp|udp))?[^.,;\\d]{0,40}\\b(?:internet|anywhere|everyone|everybody|the world|public(?:ly)?|any (?:source|address|host|ip)|all (?:sources|addresses|hosts|ips)|0\\.0\\.0\\.0)`, 'i').test(rest.replace(/\b(?:not|never)\b[^.;,]*|\bonly from\b[^.;,]*/gi, ' ')));
  return { list: [...new Set(all.map((x) => `${x.port}${x.proto ? `/${x.proto}` : ''}${only.some((o) => o.port === x.port && o.proto === x.proto) ? ` (from ${only.find((o) => o.port === x.port && o.proto === x.proto)!.who})` : ''}`))], fits: (p) => !wide.some((x) => x.port === p.port && (!x.proto || x.proto === p.proto)) && all.some((x) => x.port === p.port && (!x.proto || x.proto === p.proto)), rest, wide: wide.map((x) => `${x.port} is allowed only from ${x.who}, and the text says that it is open to everybody`) };
}
/** Cloudflare lists these addresses as its own edge. It answers there on the web ports for all of its customers. */
export const EDGE = ['173.245.48.0/20', '103.21.244.0/22', '103.22.200.0/22', '103.31.4.0/22', '141.101.64.0/18', '108.162.192.0/18', '190.93.240.0/20', '188.114.96.0/20', '197.234.240.0/22', '198.41.128.0/17', '162.158.0.0/15', '104.16.0.0/13', '104.24.0.0/14', '172.64.0.0/13', '131.0.72.0/22'], WEB = [80, 443, 8080, 8443];
export type Dial = (host: string, port: number) => Promise<{ greeting: string } | null>;
const live: Dial = async (host, port) => {
  const name = 'cloudflare:sockets', m = (await import(/* @vite-ignore */ name)) as { connect(a: object, o: object): { opened: Promise<unknown>; readable: ReadableStream<Uint8Array>; close(): Promise<void> } };
  const s = m.connect({ hostname: host, port }, { secureTransport: 'off', allowHalfOpen: false });
  try {
    await until(Date.now() + 5000, host, s.opened);
    // Some services say their name first. We send nothing.
    const first = [21, 22, 25, 110, 143, 587].includes(port) ? await until(Date.now() + 2000, host, s.readable.getReader().read()).catch(() => null) : null;
    return { greeting: first?.value ? clean(new TextDecoder().decode(first.value.slice(0, 200)).split('\n')[0]!, 100) : '' };
  } catch { return null; } finally { s.close().catch(() => {}); }
};
/** The people of Nmap allow everybody to scan this one machine. */
const FREE = /^scanme\.nmap\.org$/i, USUAL = [80, 443], MOST = 3;

function hostIn(text: string): string | null {
  const v4 = /(?<![\d.])\d{1,3}(?:\.\d{1,3}){3}(?![\d.])/.exec(text)?.[0];
  if (v4) { const a = address(v4); if (a.special) throw new InputError(`${a.plain} is not a public address (${a.special}), so nobody can check it from outside. Paste the output of your own scan.`); return a.plain; }
  const name = /(?<![\w@.-])(?:https?:\/\/)?((?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24})(?![\w-])/i.exec(text)?.[1];
  return name ? target(name).hostname : null;
}

/** A question about ports as such, with no host and no scan. */
const GENERAL: [RegExp, string][] = [
  [/\bfiltered\b[^.]*\bclosed\b|\bclosed\b[^.]*\bfiltered\b|\bopen\|filtered\b/i, 'A closed port answers: the machine is there and says with a reset (RST) that nothing listens on this port. A filtered port does not answer, or a device on the way refuses, because a firewall drops the packet; so the scanner cannot tell if something listens behind it. "Open" means that a service accepts the connection. "open|filtered" comes with UDP: no answer can mean both. So filtered is not the same as safe: the service can still run and be open to other addresses. Closed is not a danger by itself, but it shows that the machine is reachable.'],
  [/\b(?:which|what) ports?\b[^?]*\b(?:should|must|may|can|safe|never|expose\w*|open)\b|\bbest practices?\b/i, 'A public web server needs 443 (HTTPS) open, and 80 (HTTP) only to send visitors to HTTPS. Never open to the whole internet: databases and caches (3306 MySQL, 5432 PostgreSQL, 1433 SQL Server, 27017 MongoDB, 6379 Redis, 9200 Elasticsearch, 11211 memcached), the Docker API (2375), the Kubernetes API and kubelet without rules (6443, 10250), file shares (445, 139, 2049) and remote screens (3389, 5900), and old services without encryption (21 FTP, 23 Telnet). SSH (22) only from known addresses or through a VPN, with keys and no passwords. Start from "all closed", open only what is needed, and scan again from outside after each change.'],
  [/\bwhy\b|\bhow (?:do|can|should|would)\b|\bexplain\b/i, 'An open port is a door to a program: whoever reaches it can talk to that program, find its version, try passwords and use its flaws. Robots scan the whole internet all day, so a new open port is found within hours. To lower the risk: list what listens (ss -tlnp), stop what is not needed, bind inner services to the local or private address, let the firewall refuse all but the needed ports, limit the addresses for administration, use encryption and strong logins, keep the programs up to date, and scan from outside after each change.'],
];
export async function ports(q: { question: string }, dial: Dial = live): Promise<Answer> {
  const text = q.question.slice(0, 12_000); if (!text.trim()) throw new InputError('Give the output of a port scan, or a public host and up to three ports.');
  // The ports of the policy are not a part of the scan.
  const as_of = new Date().toISOString(), rule = allowedIn(text), found = readScan(rule?.rest ?? text);
  const say = (p: Port) => `${p.port}/${p.proto} (${p.service}${p.banner ? `, "${p.banner}"` : ''})`, by = (r: Risk, all: Port[]) => all.filter((p) => p.risk === r);
  const verdict = (all: Port[]) => { const o = all.filter((p) => p.state === 'open'); return !o.length ? 'nothing_open' : by('high', o).length ? 'high_risk' : by('medium', o).length ? 'review' : 'expected'; };
  const judged = (all: Port[]) => (['high', 'medium', 'low'] as const).flatMap((r) => { const x = by(r, all); return x.length ? [`${r[0]!.toUpperCase()}${r.slice(1)} risk: ${x.map((p) => `${say(p)}: ${p.why}`).join('; ')}.`] : []; }).join(' ');
  // "In this scan" without a scan: there is nothing to count, and the internet cannot tell it.
  if (!found.length && /\b(?:this|the|that|following|attached|above|below) (?:\w+ ){0,2}(?:scan|output|report)\b/i.test(text) && /[\w-]+\.(?:internal|local|test|invalid|example)\b/i.test(text)) return { status: 'no_scan', open_ports: null, risk: 'unknown', source: 'your text', as_of, answer: 'The number and the names of the open ports cannot be given: the question speaks of a scan, but holds no line of it, and the host has a name that does not exist on the internet, so nobody outside can scan it. Put the lines of the scan into the question, for example "22/tcp open ssh", and we count and judge them.' };
  if (found.length) {
    const open = found.filter((p) => p.state === 'open'), shut = found.filter((p) => p.state !== 'open'), over = rule ? open.filter((p) => !rule.fits(p)) : [], unsure = shut.filter((p) => /filtered/.test(p.state)), v = rule ? (over.length ? 'not_compliant' : unsure.some((p) => !rule.fits(p)) ? 'not_proven' : 'compliant') : verdict(found), high = by('high', open), count = (['tcp', 'udp'] as const).flatMap((k) => { const c = open.filter((p) => p.proto === k).length; return c ? [`${c} ${k.toUpperCase()}`] : []; });
    const order = [2375, 2376, 6379, 445, 3389, 23, 27017, 9200, 11211], worst = [...high].sort((a, b) => ((order.indexOf(a.port) + 1) || 99) - ((order.indexOf(b.port) + 1) || 99))[0];
    const todo = open.length ? FIX.filter(([l]) => open.some((p) => l.includes(homeOf(p.port, p.service)))).slice(0, 5).map(([, t]) => t) : [], risk = !open.length ? 'none' : high.length ? 'high' : by('medium', open).length ? 'medium' : 'low', names = list(open.map(say)), called = (p: Port) => (kOf(p.port, p.proto, p.service)?.[0] ?? p.service).replace(/, .*/, '');
    // Whole sentences, as an analyst would write them, and the result first.
    const most = worst ?? by('medium', open)[0], ask = !rule && !!most && open.length > 1 && /\b(?:biggest|greatest|highest|worst|main|most (?:serious|dangerous|critical|urgent))\b[^.?]{0,30}\b(?:risk|danger|exposure|threat|problem|concern|port)/i.test(text);
    const head = !open.length ? `The scan that you sent reports no open port.${rule ? ' That fits the policy.' : ''}`
      : rule ? (over.length ? `Not compliant: ${list(over.map(say))} ${over.length > 1 ? 'are' : 'is'} open, but the policy allows only ports ${list(rule.list)}.${rule.wide.length ? ` ${rule.wide.join('. ')}.` : ''}${/\bclosed\b|\bnot open\b|\bmissing\b/i.test(q.question) ? idle(rule.list.map(String), open) : ''}${open.length > over.length ? ` Open and allowed: ${list(open.filter((p) => rule.fits(p)).map(say))}.` : ''}`
        // A filtered port gave no clear answer. That is no proof of a closed port, and no proof of an open one.
        : v === 'not_proven' ? `Not proven: the open port${open.length > 1 ? 's' : ''} that the scan confirms, ${list(open.map(say))}, ${open.length > 1 ? 'are' : 'is'} on the list that the policy allows (${list(rule.list)}), so the scan shows no breach. But it does not show that the rest is closed: ${list(unsure.map((p) => `${p.port}/${p.proto} is ${p.state}`))}, which is neither proof of a closed port nor of an open one.`
        : `Compliant: the open ports ${list(open.map((p) => String(p.port)))} are all on the list that the policy allows (${list(rule.list)}), and the scan reports no other open port.${/\bclosed\b|\bnot open\b|\bmissing\b/i.test(q.question) ? idle(rule.list.map(String), open) : ''}`)
        : ask ? `The biggest risk is ${called(most!)} on port ${most!.port}: ${most!.why}. The host exposes ${open.length} open ports, ${names}, a ${risk}-risk exposure.`
        : `The host exposes ${open.length} open port${open.length > 1 ? 's' : ''} (${list(count)}), ${names}, and this is a ${risk}-risk exposure${worst ? `, above all because of ${called(worst)} on port ${worst.port}` : ''}.`;
    // "Compliant?" gets that answer. Only a question about the risk or the repair gets the rest.
    const brief = !!rule && !over.length && !/\b(?:risk\w*|danger\w*|remed\w*|fix\w*|recommend\w*|harden\w*|priorit\w*|secure|security|explain|assess\w*)\b/i.test(text);
    const sentence = (p: Port) => `${called(p)} on port ${p.port}${p.banner ? ` (${p.banner})` : ''} is a ${p.risk} risk: ${p.why}.`;
    const fine = by('low', open), body = [...high, ...by('medium', open)].filter((p) => !(ask && p === most)).sort((x, y) => (x === worst ? -1 : y === worst ? 1 : 0)).map(sentence).join(' ') + (fine.length ? `${high.length + by('medium', open).length ? ' ' : ''}${list(fine.map((p) => `${called(p)} on port ${p.port}`))} ${fine.length > 1 ? 'are' : 'is'} normal for a public server${fine.some((p) => homeOf(p.port, p.service) === 80) ? ', and HTTP should send visitors to HTTPS' : ''}.` : '');
    return { status: v, host: null, checked_live: false, compliant: rule ? (over.length ? false : v === 'not_proven' ? null : true) : null, open_ports: open.map((p) => p.port), ports: found, source: 'the scan that you sent', as_of,
      risk_level: risk, summary: head, limits: 'A reading of the scan that you sent. We did not connect to the host.', answer: `${head} ${brief && high.length ? `Still, ${list(high.map((p) => `${called(p)} on port ${p.port}`))} ${high.length > 1 ? 'are' : 'is'} a high risk that the policy itself allows.` : body}${shut.length > unsure.length ? ` Reported as not open: ${list(shut.filter((p) => !unsure.includes(p)).map((p) => `${p.port}/${p.proto} (${p.service}, ${p.state})`))}.` : ''}${unsure.length ? ` No clear answer: ${list(unsure.map((p) => `${p.port}/${p.proto} (${p.service}, ${p.state})`))}${v === 'not_proven' ? '. Test these again from another place, or read the firewall rules and the list of listening services on the machine, before anyone certifies them as closed' : '; a filter on the way hides whether something listens there'}.` : ''}${todo.length && !brief ? ` Remediation: ${todo.join('; ')}.` : ''}` };
  }
  const host = hostIn(text), told = host ? null : GENERAL.find(([r]) => r.test(text))?.[1] ?? ((m) => m && !/\d+\/(?:tcp|udp)|\bopen\s+\w+\s*$/i.test(text) && KNOWN[Number(m[1])] ? `Port ${m[1]} is the usual port of ${KNOWN[Number(m[1])]![0]}. ${KNOWN[Number(m[1])]![1] === 'low' ? 'It can be open to the internet when you offer that service' : KNOWN[Number(m[1])]![1] === 'medium' ? 'Open it to the internet only when you must' : 'No, do not open it to the internet'}: ${KNOWN[Number(m[1])]![2]}. A number proves nothing: any program can listen on any port.` : undefined)((text.match(/\bports?\s+\d{1,5}\b/gi) ?? []).length === 1 ? /\bport\s+(\d{1,5})\b/i.exec(text) : null); if (told) return { status: 'explained', open_ports: [], risk_level: null, source: 'general rules of network security', as_of: new Date().toISOString(), answer: `${told} No host was scanned for this answer.` }; if (!host) throw new InputError('No port and no public host was found. Paste the output of a scan, for example "22/tcp open ssh", or name a public host.');
  const asked = [...new Set([...text.replaceAll(host, ' ').matchAll(/\bports?\s*:?\s*((?:\d{1,5}(?:\s*(?:,|and|or|&|\/tcp)\s*)*)+)/gi)].flatMap((m) => (m[1]!.match(/\d+/g) ?? []).map(Number)))].filter((n) => n > 0 && n < 65_536);
  if (asked.length > MOST) throw new InputError(`We connect to at most ${MOST} ports of a host, because more is a scan, and a scan needs the permission of the owner. Run Nmap on your own host and paste the output.`);
  const at = num(host);
  if (at && EDGE.some((c) => inside(at, c))) { const w = asked.length ? asked : USUAL, yes = w.filter((p) => WEB.includes(p)), no = w.filter((p) => !WEB.includes(p)), all = [...yes.map((p) => row(p, 'tcp', 'open')), ...no.map((p) => row(p, 'tcp', 'no_connection'))]; return { status: yes.length ? verdict(all) : 'not_checked', host, checked_live: false, open_ports: yes, ports: all, source: 'the published address list of Cloudflare, https://www.cloudflare.com/ips/', as_of, limits: 'From the published list of addresses, not from a connection of our own. The own ports of the server behind the edge are not visible here.', answer: `${yes.length ? `Yes: ${list(yes.map((p) => `port ${p} (${KNOWN[p]![0]})`))} is reachable from the internet at ${host}. ` : ''}${no.length ? `Not checked: ${list(no.map((p) => `port ${p}`))}, because we cannot connect to the edge of Cloudflare from inside its own network. ` : ''}The address belongs to the edge of Cloudflare (by its published address list), which accepts web traffic on ports 80 and 443 for all of its customers.${yes.length && !no.length ? ' That is expected for a web edge and a low risk; plain HTTP should send visitors to HTTPS.' : ''}` }; }
  const want = asked.length ? asked : FREE.test(host) ? [21, 22, 25, 53, 80, 443, 3389, 8080] : USUAL;
  const got = await Promise.all(want.map(async (p) => { const d = p === 25 ? null : await dial(host, p); return row(p, 'tcp', d ? 'open' : 'no_connection', '', d?.greeting); }));
  const open = got.filter((p) => p.state === 'open'), none = got.filter((p) => p.state !== 'open');
  return { status: open.length ? verdict(got) : 'no_connection', host, checked_live: true, open_ports: open.map((p) => p.port), ports: got, source: 'a TCP connection from the network of Cloudflare', as_of,
    answer: `${host}: ${open.length ? `${list(open.map(say))} accepted a connection just now. ${judged(open)}` : 'no port that we tried accepted a connection.'}${none.length ? ` No connection: ${list(none.map((p) => `${p.port} (${p.service})`))}. That can be a closed port, a firewall, or a block of our network${none.some((p) => p.port === 25) ? '; port 25 is always closed for us' : ''}.` : ''} ${asked.length ? 'We tried only the ports that you named.' : FREE.test(host) ? 'The owner allows scans of this machine, so we tried eight common ports.' : 'We tried only the two web ports, because a scan needs the permission of the owner. Other ports can be open. For all ports, run Nmap on your own host and paste the output.'}` };
}
