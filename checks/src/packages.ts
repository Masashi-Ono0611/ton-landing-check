import { InputError, UpstreamError, clean, type Answer } from './errors.ts';
import { grabJson, list } from './get.ts';

/** our word → [name at OSV, name at deps.dev] */
const HOMES: Record<string, [string, string]> = { npm: ['npm', 'npm'], pypi: ['PyPI', 'pypi'], cargo: ['crates.io', 'cargo'], go: ['Go', 'go'], maven: ['Maven', 'maven'], nuget: ['NuGet', 'nuget'], gem: ['RubyGems', 'rubygems'], composer: ['Packagist', ''] };
const WORDS: [RegExp, string][] = [[/^(npm|npmjs|node|nodejs|node\.js|javascript|typescript)$/i, 'npm'], [/^(pypi|pip|python)$/i, 'pypi'], [/^(cargo|crates|crates\.io|crate|rust)$/i, 'cargo'], [/^(go|golang)$/i, 'go'], [/^(maven|java)$/i, 'maven'], [/^(nuget|\.net|dotnet)$/i, 'nuget'], [/^(gem|rubygems|ruby)$/i, 'gem'], [/^(composer|packagist|php)$/i, 'composer']];
const FILL = new Set('a an and any at audit check cve cves dependency does find for from has have in is it its known latest library module of on package please release review safe scan secure security test that the there this to using version vulnerabilities vulnerability vulnerable what with'.split(' '));
const VERSION = /^[v=]*(\d+(?:\.\d+)*(?:[-+.]?[0-9a-z][0-9a-z.+-]*)?)$/i;

const NAME = /^@?[a-z0-9_][\w.\-/:]*$/i;

/** "version 1.26.5 of urllib3" puts the number first. The readers below want the name first. */
const nameFirst = (s: string) => s.replace(/\b(?:version|release|v\.?)\s*(\d[\w.+-]*)\s+of\s+(?:the\s+)?((?:(?:npm|pypi|python|cargo|rust|ruby|go|maven|nuget|php|composer)\s+)?(?:package\s+|library\s+|crate\s+|gem\s+|module\s+)?)(@?[a-z0-9][\w@/.:-]*)/i, '$2$3 $1');

export type Target = { home: string | null; name: string; version: string | null };
const PLAIN = /(?<![\w@/.-])(@?[a-z][\w./-]*)\s+(?:version\s+|v)?(\d+\.\d+(?:\.\d[\w.+-]*)?)\s+(?:from|on|in)\s+(?:the\s+)?(npm|PyPI|crates\.io|NuGet|RubyGems)\b/i;
/** Reads "npm:lodash@4.17.20", "lodash 4.17.20 (npm)", "django==3.2" and a question about one package. */
export function target(text: string): Target | null {
  const t = nameFirst(clean(text, 400)).replace(/^["'`]+|["'`?.!]+$/g, '');
  if (/0x[0-9a-f]{40}\b/i.test(t) || /[{};]|=>|\)\s*[:{]/.test(t)) return null;
  if ((t.match(/\bpkg:/gi)?.length ?? 0) > 1) return null;
  const purl = /\bpkg:([a-z]+)\/([^@\s?]+)(?:@([^\s?#]+))?/i.exec(t);
  if (purl) { const home = WORDS.find(([r]) => r.test(purl[1]))?.[1]; try { const name = decodeURIComponent(purl[2]); return home && NAME.test(name) ? { home, name: home === 'maven' ? name.replace('/', ':') : name, version: purl[3] ? decodeURIComponent(purl[3]) : null } : null; } catch { return null; } }
  // "TypeScript 5.4.5 from npm": the name of a language can be the name of a package too.
  const plain = PLAIN.exec(t);
  if (plain && !/^(?:version|release|package|library|is|was|of)$/i.test(plain[1]!)) return { home: WORDS.find(([r]) => r.test(plain[3]!))![1], name: /^npm$/i.test(plain[3]!) ? plain[1]!.toLowerCase() : plain[1]!, version: plain[2]!.replace(/\.$/, '') };
  let home: string | null = null, version: string | null = null, spare: string | null = null;
  const names: string[] = [];
  // A range such as ~=3.2 is not one version.
  if (/[~<>^!]=?\s*\d/.test(t)) throw new InputError('This is a range of versions. Give the one version that is installed, for example django==3.2.1.');
  let before = '', bare = '';
  for (let w of t.replace(/[(),"'`]/g, ' ').replace(/==/g, '@').split(/\s+/).filter(Boolean)) {
    if (/^https?:\/\//i.test(w)) {
      const u = /^https?:\/\/(?:www\.)?(npmjs\.com\/package|pypi\.org\/project|crates\.io\/crates|pkg\.go\.dev|nuget\.org\/packages|rubygems\.org\/gems|packagist\.org\/packages)\/([^\s#?]+?)\/?$/i.exec(w.replace(/(packagist\.org\/packages\/[^/#]+\/[^/#]+)#/i, '$1/'));
      if (!u) return null;
      home = u[1].toLowerCase().startsWith('packagist') ? 'composer' : { n: u[1].toLowerCase().startsWith('npm') ? 'npm' : 'nuget', p: u[1].toLowerCase().startsWith('pypi') ? 'pypi' : 'go', c: 'cargo', r: 'gem' }[u[1][0].toLowerCase()]!;
      const parts = u[2].split('/');
      const cut = parts[0].startsWith('@') || home === 'composer' ? 2 : home === 'go' ? parts.length : 1;
      const tail = parts.slice(cut).filter((x) => !['v', 'versions'].includes(x)).join('/');
      const [name, pin] = parts.slice(0, cut).join('/').split(/(?<=.)@/);
      names.push(name);
      if (pin ?? tail) { version = VERSION.exec(pin ?? tail)?.[1] ?? null; if (!version) return null; }
      continue;
    }
    const prefix = /^([a-z.]+)[:/](?=[^/])(.+)$/i.exec(w);
    const known = prefix && WORDS.find(([r]) => r.test(prefix[1]))?.[1];
    // "composer/composer" and "php/x" are whole names of PHP packages.
    if (known && !((home || known === 'composer') && w[prefix![1].length] === '/') && !/^go(lang)?\.org/i.test(w)) { home = known; w = prefix![2]; }
    const only = WORDS.find(([r]) => r.test(w))?.[1];
    if (only && !(home && names.length === 0 && only === home && /^(typescript|node|javascript|rust|crate|pip|maven|ruby|php|composer)$/i.test(w))) {
      // "php on npm": the word after "on" is the registry, and the one before it is the name.
      if (home && only !== home && bare && /^(on|in|from|at)$/i.test(before)) { spare = bare; home = only; } else if (home && only !== home) spare = w; else if (!home) { home = only; bare = w; }
      before = w; continue;
    }
    const php = /^([a-z0-9_.-]+\/[a-z0-9_.-]+):(v?\d[\w.-]*)$/i.exec(w);
    if (php && VERSION.test(php[2])) { names.push(php[1]); version = VERSION.exec(php[2])![1]; continue; }
    const jar = /^([a-z][\w.-]*:[\w.-]+):(\d[\w.+-]*)$/i.exec(w);
    if (jar) { home ??= 'maven'; names.push(jar[1]); version = jar[2]; continue; }
    const cut = w.lastIndexOf('@');
    if (cut > 0) { version = VERSION.exec(w.slice(cut + 1))?.[1] ?? null; if (w.slice(cut + 1) && !version) return null; w = w.slice(0, cut); }
    else if (w === '@') continue;
    else if (w.startsWith('@') && VERSION.test(w.slice(1))) { version = VERSION.exec(w.slice(1))![1]; continue; }
    if (VERSION.test(w)) { version = VERSION.exec(w)![1]; continue; }
    if (FILL.has(w.toLowerCase())) { before = w; continue; }
    names.push(w);
  }
  // "safe to use in production": these are names of packages too, so they fall away only next to another name.
  if (names.length > 1) { const real = names.filter((w) => !/^(?:use|used|production|prod|should|still|currently|now|today|we|i|my|our|app|project)$/i.test(w)); if (real.length === 1) names.splice(0, names.length, real[0]!); }
  // "npm php": the second word is the name.
  if (!names.length && spare) names.push(spare);
  if (!home && /[a-z\d\]]\s*==\s*\d/i.test(t) && !names[0]?.includes('/')) home = 'pypi';
  if (names.length !== 1 || !NAME.test(names[0]) || names[0].split('/').includes('..')) return null;
  if (!home && /^[\w.-]+:[\w.-]+$/.test(names[0])) home = 'maven';
  if (!home && names[0].startsWith('@')) home = 'npm';
  if (!home && /^(github\.com|golang\.org|gopkg\.in|go\.)/.test(names[0])) home = 'go';
  return { home, name: names[0], version };
}

type Versions = { versions: { versionKey: { version: string }; publishedAt?: string; isDefault: boolean; isDeprecated?: boolean }[] };
type Vuln = { id: string; summary?: string; aliases?: string[]; withdrawn?: string; database_specific?: { severity?: string; cwe_ids?: string[] }; severity?: { type: string; score: string }[]; affected?: { package?: { name?: string; ecosystem?: string }; ranges?: { events?: { fixed?: string }[] }[] }[] };
const RANK = ['LOW', 'MODERATE', 'HIGH', 'CRITICAL'];

const nums = (v: string) => v.replace(/^v/, '').split(/[.+-]/).map((x) => (/^\d+$/.test(x) ? Number(x) : 0));
/** True if x is y or a later version. */
const later = (x: string, y: string) => { const p = nums(x), q = nums(y); for (let i = 0; i < Math.max(p.length, q.length); i++) if ((p[i] ?? 0) !== (q[i] ?? 0)) return (p[i] ?? 0) > (q[i] ?? 0); return true; };
/** The first version after this one that the record names as fixed. */
const fixOf = (v: Vuln, name: string, version: string, home: string): string | null => /-/.test(version) ? null : (v.affected ?? []).filter((a) => (a.package?.name ?? '').toLowerCase() === name.toLowerCase() && (a.package?.ecosystem ?? '').toLowerCase().startsWith(HOMES[home][0].toLowerCase())).flatMap((a) => (a.ranges ?? []).flatMap((r) => (r.events ?? []).flatMap((e) => (e.fixed && /^v?\d+(?:\.\d+)+$/.test(e.fixed) && !later(version, e.fixed) ? [e.fixed] : [])))).sort((a, b) => (a === b ? 0 : later(a, b) ? 1 : -1))[0] ?? null;
/** On Maven a name has two parts. People write the second alone, and for these it has one well-known owner. */
const JARS: Record<string, string> = { 'log4j-core': 'org.apache.logging.log4j', 'log4j-api': 'org.apache.logging.log4j', 'spring-core': 'org.springframework', 'spring-beans': 'org.springframework', 'spring-web': 'org.springframework', 'spring-webmvc': 'org.springframework', 'spring-boot': 'org.springframework.boot', 'jackson-databind': 'com.fasterxml.jackson.core', 'commons-text': 'org.apache.commons', 'commons-compress': 'org.apache.commons', 'commons-lang3': 'org.apache.commons', 'commons-collections': 'commons-collections', 'commons-collections4': 'org.apache.commons', 'commons-io': 'commons-io', 'commons-fileupload': 'commons-fileupload', 'struts2-core': 'org.apache.struts', guava: 'com.google.guava', gson: 'com.google.code.gson', snakeyaml: 'org.yaml', okhttp: 'com.squareup.okhttp3', 'netty-all': 'io.netty', 'netty-handler': 'io.netty', 'logback-classic': 'ch.qos.logback', 'logback-core': 'ch.qos.logback', fastjson: 'com.alibaba', h2: 'com.h2database', xstream: 'com.thoughtworks.xstream' };

/** One flaw often has a record in several databases. Records that share a name are one flaw. */
export function merge(all: Vuln[]) {
  const groups: { ids: Set<string>; grade: number; summary: string | null; bad: boolean }[] = [];
  for (const v of all.filter((x) => !x.withdrawn)) {
    const ids = new Set([v.id, ...(v.aliases ?? [])]);
    const mine = groups.filter((g) => [...ids].some((i) => g.ids.has(i)));
    const one = { ids, grade: RANK.indexOf(v.database_specific?.severity?.toUpperCase().replace('MEDIUM', 'MODERATE') ?? ''), summary: v.summary ? clean(v.summary, 140) : null, bad: v.id.startsWith('MAL-') || (v.database_specific?.cwe_ids ?? []).includes('CWE-506') }; // CWE-506: harmful code was put in
    for (const g of mine) { for (const i of g.ids) one.ids.add(i); one.grade = Math.max(one.grade, g.grade); one.summary ??= g.summary; one.bad ||= g.bad; groups.splice(groups.indexOf(g), 1); }
    groups.push(one);
  }
  return groups.map((g) => { const ids = [...g.ids]; return { id: ids.find((i) => i.startsWith('MAL-')) ?? ids.find((i) => i.startsWith('CVE-')) ?? ids.find((i) => i.startsWith('GHSA-')) ?? ids[0], severity: g.bad ? 'MALICIOUS' : RANK[g.grade] ?? null, summary: g.summary, rank: g.bad ? 9 : g.grade }; }).sort((a, b) => b.rank - a.rank || (a.id < b.id ? 1 : -1));
}

async function known(home: string, name: string, version: string): Promise<Vuln[]> {
  const all: Vuln[] = [];
  let page: string | undefined;
  for (let i = 0; i < 6; i++) {
    const r = await grabJson<{ vulns?: Vuln[]; next_page_token?: string }>('https://api.osv.dev/v1/query', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ package: { name, ecosystem: HOMES[home][0] }, version, ...(page ? { page_token: page } : {}) }) }, 20);
    // A good answer has "vulns", or nothing at all when it knows no flaw.
    if (!r || (r.vulns === undefined ? Object.keys(r).some((k) => k !== 'next_page_token') : !Array.isArray(r.vulns))) throw new UpstreamError('OSV: no usable answer');
    all.push(...(r.vulns ?? []));
    page = r.next_page_token;
    if (!page) return all;
  }
  throw new UpstreamError('OSV: the list did not end');
}
const released = async (home: string, name: string) => { const v = await grabJson<Versions>(`https://api.deps.dev/v3/systems/${HOMES[home][1]}/packages/${encodeURIComponent(name)}`); if (v && !Array.isArray(v.versions)) throw new UpstreamError('deps.dev: no list'); return v; };

/** PHP packages have a list of their own: deps.dev does not hold them. The newest version comes first. */
async function php(name: string): Promise<Versions | null> {
  const id = name.toLowerCase();
  if (!/^[a-z0-9_.-]+\/[a-z0-9_.-]+$/.test(id)) return null;
  const r = await grabJson<{ packages?: Record<string, { version: string; abandoned?: unknown }[]> }>(`https://repo.packagist.org/p2/${id}.json`);
  if (!r) return null;
  const all = r.packages?.[id];
  if (!Array.isArray(all) || all.some((x) => typeof x?.version !== 'string')) throw new UpstreamError('Packagist: no list');
  const best = all.find((x) => /^v?\d+(\.\d+)*$/.test(x.version)) ?? all[0];
  return { versions: all.map((x) => ({ versionKey: { version: x.version }, isDefault: x === best, isDeprecated: !!all[0].abandoned })) };
}

const ECO = String.raw`npm|npmjs|node(?:\.js)?|pypi|pip|python|cargo|crates(?:\.io)?|rust|rubygems|gems?|ruby|nuget|maven|packagist|composer|golang`, VER = String.raw`v?(\d+\.\d+(?:\.\d+)?(?:[-+.][\w.]+)?)`, PKG = String.raw`(@?[a-z0-9][\w.-]*(?:[/:][a-z][\w.-]*)?)`;
/** The package, its version and its registry inside a plain sentence: "Our register lists npm minimist 1.2.8", "requests 2.32.4 exists on PyPI". Null when the sentence names no such triple. */
export function spot(text: string): string | null {
  const t = nameFirst(clean(text, 600)), home = (w: string) => WORDS.find(([r]) => r.test(w.replace(/^gems$/i, 'gem')))?.[1];
  const a = new RegExp(String.raw`\b(${ECO})\b(?:\s+(?:package|module|library|crate|gem))?[\s:]+${PKG}(?:\s+(?:package|module|library))?\s*(?:@|==|\s+(?:(?:is|was)\s+)?(?:pinned|locked|fixed|held|set|kept)\s+(?:to|at|on)\s+(?:version\s+)?|\s+(?:(?:at|to|as|with|on)\s+)?(?:version|release|at|to)\s+|\s+)${VER}(?![\w.])`, 'i').exec(t);
  if (a && home(a[1]!)) return `${home(a[1]!)}:${a[2]}@${a[3]!.replace(/\.+$/, '')}`;
  const b = new RegExp(String.raw`(?<![\w@/.-])${PKG}\s*(?:@|==|\s+(?:at\s+|in\s+|to\s+|as\s+)?(?:version|release)\s+|\s+(?:(?:is|was)\s+)?(?:(?:pinned|locked|fixed|held|set|kept)\s+)?(?:at|to)\s+(?:version\s+)?|\s+)${VER}(?![\w.])[^.?!]{0,60}?(?:\b(?:on|from|in|at|of)\s+(?:the\s+)?|\()(${ECO})\b`, 'i').exec(t);
  if (b && home(b[3]!) && !/^(?:version|release|v|is|was|at|to|and|or|the|of|cve|it|this|that|them|moved|went|upgrad\w*|updat\w*|migrat\w*|bump\w*|downgrad\w*|fixed|pinned|locked|set|kept|held|back|up|down)$/i.test(b[1]!)) return `${home(b[3]!)}:${b[1]}@${b[2]!.replace(/\.+$/, '')}`;
  // "We audit a Python service. It pins jinja2 3.1.2": one registry and one package in the whole text.
  const homes = [...new Set([...t.matchAll(new RegExp(String.raw`\b(${ECO})\b`, 'gi'))].map((m) => home(m[1]!)).filter(Boolean))], pins = [...t.matchAll(new RegExp(String.raw`(?<![\w@/.-])${PKG}\s*(?:@|==|\s+(?:at\s+|in\s+)?(?:version|release)\s+|\s+)${VER}(?![\w.]*\w)`, 'gi'))].filter((m) => !/^(?:version|release|v|is|was|at|to|and|or|the|of|cve|from|before|after|than|python|node|npm|java|ruby|rust|go|about|score|only|with|in|on|by|for)$/i.test(m[1]!));
  // Names that everybody ties to one registry: "is lodash 4.17.20 vulnerable?", "log4j-core 2.16.0 on Java 8".
  const own = pins.map((m) => m[1]!.toLowerCase()).flatMap((n, i) => (Object.hasOwn(JARS, n) ? [`maven:${n}@${pins[i]![2]}`] : /^(?:lodash|express|react|axios|minimist|moment|webpack|jquery|next|vue|typescript|ws|node-fetch|jsonwebtoken|undici)$/.test(n) ? [`npm:${n}@${pins[i]![2]}`] : /^(?:django|flask|requests|numpy|pandas|jinja2|urllib3|pillow|pyyaml|fastapi|cryptography|tornado|aiohttp|werkzeug|sqlalchemy|scipy|tensorflow)$/.test(n) ? [`pypi:${n}@${pins[i]![2]}`] : [])); if (own.length === 1 && homes.length === 0 || own.length === 1 && pins.length === 1) return own[0]!.replace(/\.+$/, '');
  if (homes.length === 1 && pins.length === 1) return `${homes[0]}:${pins[0]![1]}@${pins[0]![2]!.replace(/\.+$/, '')}`;
  return null;
}

export async function packages(q: { target: string; question?: string }): Promise<Answer> {
  if (!clean(q.target)) throw new InputError('Give "target": a package and its version, for example npm lodash 4.17.20.');
  const base = { source: 'OSV.dev for the flaws, deps.dev (CC BY 4.0) for the released versions, Packagist for those of PHP packages', as_of: new Date().toISOString() };
  const none = { package: null as string | null, ecosystem: null as string | null, version: null as string | null, verdict: null, vulnerability_count: null, issues: [] as string[] };
  const sentence = `${q.target} ${q.question ?? ''}`, found0 = clean(q.target).split(/\s+/).length > 4 ? spot(q.target) : null, cve = /\bCVE-\d{4}-\d{4,7}\b/i.exec(sentence)?.[0].toUpperCase() ?? null;
  const t = PLAIN.test(clean(sentence, 400)) ? target(sentence) : found0 ? target(found0) : target(q.target) ?? (spot(sentence) ? target(spot(sentence)!) : null);
  if (!t) {
    const say = 'We review only a published package by name: npm, PyPI, crates.io, Go, Maven, NuGet, RubyGems or Packagist. We did not look at this code, contract or site, so we have no opinion on it. No finding here is not a pass.';
    return { ...base, status: 'not_covered', ...none, summary: say, answer: say };
  }
  if (t.home === 'maven' && Object.hasOwn(JARS, t.name)) t.name = `${JARS[t.name]}:${t.name}`;
  let home = t.home, found: Versions | null = null;
  // Only PHP packages have a plain "maker/name".
  const slash = /^[^@/]+\/[^/]+$/.test(t.name);
  const dotted = /^[^@/]*\.[^/]*\//.test(t.name); // a Go module starts with a site name
  const tried = home ? [home] : dotted ? (slash ? ['go', 'composer'] : ['go']) : slash ? ['composer'] : ['npm', 'pypi', 'cargo', 'gem'];
  if (t.version && (home === 'composer' || slash) && /^dev-|-dev$/i.test(t.version)) {
    const say = `"${t.version}" is a branch under development, not a released version. Its code changes, so a list of flaws by version says nothing about it.`;
    return { ...base, status: 'not_covered', ...none, package: t.name, version: t.version, summary: say, answer: say };
  }
  const seen = await Promise.all(tried.map(async (h) => ({ h, v: await (h === 'composer' ? php(t.name) : released(h, t.name)) })));
  const got = seen.filter((x) => x.v?.versions?.length);
  if (!got.length && seen.some((x) => x.h === 'composer' && x.v)) {
    const say = `"${t.name}" is on Packagist, but without any released version, so no list of flaws by version can be asked about it. That is no sign that it is safe.`;
    return { ...base, status: 'no_such_version', ...none, package: t.name, ecosystem: 'Packagist', version: t.version, summary: say, answer: say };
  }
  // The list writes the PyPI release 5.3 as 5.3.0. By the rules of PyPI (PEP 440) and RubyGems the two are the same version.
  const zeros = (x: string) => x.replace(/^v/, '').replace(/^(\d+(?:\.\d+)*?)(?:\.0)+$/, '$1');
  const has = (v: Versions, h = '') => v.versions.find((x) => x.versionKey.version.replace(/^v/, '') === t.version?.replace(/^v/, '')) ?? (/^(?:pypi|rubygems|gem)$/.test(h) && t.version ? v.versions.find((x) => zeros(x.versionKey.version) === zeros(t.version!)) : undefined);
  const with_ = t.version ? got.filter((x) => has(x.v!, x.h)) : got;
  let left = with_.length ? with_ : got;
  // What the flaw database says about a version that no registry lists. Null: it gave no answer, and that is not "nothing known".
  const asked = new Map<string, ReturnType<typeof merge> | null>(), removed = async (h: string) => { if (!asked.has(h)) asked.set(h, await known(h, h === 'composer' ? t.name.toLowerCase() : t.name, t.version!).then((v) => merge(v).filter((g) => g.rank === 9), (e) => { if (e instanceof UpstreamError) return null; throw e; })); return asked.get(h)!; };
  const unsure = () => ([...asked.values()].includes(null) ? ' The records of malware could not be read just now, so this can also be a harmful version that was taken away. Do not install it before you know.' : '');
  if (left.length > 1 && t.version && !with_.length) {
    // "event-stream 3.3.6": npm took the harmful version away, so no registry lists it. The one that reports malware is the one that is meant.
    const bad = await Promise.all(left.map(async (x) => !!(await removed(x.h))?.length));
    const hit = left.filter((_, i) => bad[i]); if (hit.length === 1) left = hit;
  }
  if (left.length > 1 && t.version && !with_.length) {
    const say = `"${t.name}" exists in ${list(left.map((x) => HOMES[x.h][0]))}, but none of them has a version ${t.version}. A database would show 0 flaws for it, and that 0 means nothing.${unsure()}`;
    return { ...base, status: 'no_such_version', ...none, package: t.name, version: t.version, summary: say, answer: say };
  }
  if (left.length > 1) {
    const say = `"${t.name}"${t.version ? ` ${t.version}` : ''} exists in ${list(left.map((x) => HOMES[x.h][0]))}. These are different packages. Name the registry, for example "${left[0].h} ${t.name}".`;
    return { ...base, status: 'several_packages', ...none, package: t.name, summary: say, answer: say };
  }
  if (!left.length) {
    const say = `No package "${t.name}" was found in ${list(tried.map((h) => HOMES[h][0]), 'or')}. A vulnerability database would show 0 flaws for this name, and that 0 means nothing. ${home ? '' : slash ? 'It can still be a repository on GitHub, which we did not look for.' : 'We did not look in Go, Maven, NuGet or Packagist, so name the registry if it is one of those.'} A name that exists nowhere can be an invented one: do not install it if it appears later.`.replace(/ {2,}/g, ' ');
    return { ...base, status: 'no_such_package', ...none, package: t.name, summary: say, answer: say };
  }
  home = left[0].h; found = left[0].v!;
  const newest = found.versions.find((x) => x.isDefault) ?? null;
  const pick = t.version ? has(found, home) : newest;
  const label = `${HOMES[home][0]} ${t.name}`;
  if (!pick && t.version) {
    // A harmful version is taken off the registry, so "it does not exist" would hide the one thing that matters.
    const gone = (await removed(home)) ?? [];
    const say = `${label} ${t.version} is reported as MALICIOUS: ${gone[0]?.id}${gone[0]?.summary ? ` (${gone[0].summary})` : ''}. It is not in the registry any more, so a copy can come only from a cache or a mirror. Do not install it. If a lock file names it, treat the machine that installed it, and its keys, as stolen.${newest ? ` The default version is now ${newest.versionKey.version}.` : ''}`;
    if (gone.length) return { ...base, status: 'malicious', ...none, package: t.name, ecosystem: HOMES[home][0], version: t.version, verdict: 'Insecure', vulnerability_count: gone.length, issues: gone.slice(0, 20).map((f) => f.id), summary: say, answer: say };
  }
  if (!pick) {
    const say = t.version ? `Not published: ${label} has no version ${t.version} in the list of versions of the registry, so no advisory search for it means anything. A database would show 0 flaws for it, and that 0 says nothing.${unsure()}${newest ? ` The default version is ${newest.versionKey.version}.` : ''}` : `${label} has no default version. Give the version that you use.`;
    return { ...base, status: 'no_such_version', ...none, package: t.name, ecosystem: HOMES[home][0], version: t.version, summary: say, answer: say };
  }
  const version = pick.versionKey.version;
  const raw = await known(home, home === 'composer' ? t.name.toLowerCase() : t.name, version), flaws = merge(raw);
  // "Does it include the fix for CVE-X?": the flaw is open in this version, or its record names the version that fixed it.
  let fix = '', cve_affects: boolean | null = null;
  if (cve) {
    if (raw.some((v) => !v.withdrawn && [v.id, ...(v.aliases ?? [])].includes(cve))) { cve_affects = true; const first = fixOf(raw.find((v) => !v.withdrawn && [v.id, ...(v.aliases ?? [])].includes(cve))!, t.name, version, home); fix = ` ${cve} is among the flaws that OSV lists for ${version}, so its fix is not in this version.${first ? ` The first later version with the fix, by its record: ${first}.` : ''}`; }
    else {
      const rec = await grabJson<{ aliases?: string[]; affected?: { package?: { name?: string; ecosystem?: string }; ranges?: { events?: { fixed?: string }[] }[] }[] }>(`https://api.osv.dev/v1/vulns/${cve}`, {}, 10).catch(() => null);
      const same = (n?: string) => (n ?? '').toLowerCase() === t.name.toLowerCase(), alias = rec && !rec.affected?.some((a) => same(a.package?.name)) ? rec.aliases?.find((x) => x.startsWith('GHSA-')) : null, full = alias ? await grabJson<typeof rec>(`https://api.osv.dev/v1/vulns/${alias}`, {}, 10).catch(() => null) : rec;
      const fixed = [...new Set((full?.affected ?? []).filter((a) => same(a.package?.name) && (a.package?.ecosystem ?? '').toLowerCase().startsWith(HOMES[home][0].toLowerCase())).flatMap((a) => (a.ranges ?? []).flatMap((r) => (r.events ?? []).flatMap((e) => (e.fixed ? [e.fixed] : [])))))];
      if (fixed.length) { cve_affects = false;
        fix = ` ${cve}: OSV does not list it for ${version}. Its record gives the fix in ${list(fixed)}, and ${version} is outside the affected range, ${fixed.some((f) => later(version, f)) ? 'so the fix is in this version' : 'but it is older than each fixed version: the flaw came in later, so this version is not affected and also holds no fix'}.`; }
      else fix = ` ${cve}: OSV does not list it for ${version}, but we found no record that ties it to ${t.name} with a fixed version, so we cannot confirm that the fix is in it.`;
    }
  }
  const worst = flaws[0]?.rank ?? -2;
  const count = (s: string) => flaws.filter((f) => f.severity === s).length;
  const parts = ['MALICIOUS', 'CRITICAL', 'HIGH', 'MODERATE', 'LOW'].filter(count).map((s) => `${count(s)} ${s.toLowerCase()}`);
  const open = flaws.filter((f) => !f.severity).length;
  if (open) parts.push(`${open} without a grade`);
  const free = t.version ? '' : ` You gave no version, so this is for the default one, ${version}. Your own copy can be different.`;
  const old = pick.isDeprecated ? ` The authors marked this ${home === 'composer' ? 'package as abandoned' : 'version as deprecated'}.` : '';
  const say = !flaws.length
    ? `OSV knows no flaw in ${label} ${version}, and the version is real. This means "nothing reported yet", not "secure": nobody checked the code for this answer.${old}${free}`
    : worst === 9 ? `${label} ${version} is reported as MALICIOUS (${flaws[0].id}). Do not install it. If you did, treat the machine and its keys as stolen.${free}`
      : `${label} ${version} has ${flaws.length} known flaw${flaws.length === 1 ? '' : 's'}: ${list(parts)}. ${flaws.length === 1 ? 'It' : open ? 'One of them' : 'The most serious'} is ${flaws[0].id}${flaws[0].summary ? ` (${flaws[0].summary})` : ''}.${newest && newest !== pick ? ` The default version is now ${newest.versionKey.version}.` : ''}${old}${free} If your program does not use the weak part, it may not be in danger; we cannot see that.`;
  // The fix of each flaw, and the version that holds all of them.
  const fixes = flaws.map((f) => ({ id: f.id, at: raw.flatMap((v) => (!v.withdrawn && [v.id, ...(v.aliases ?? [])].includes(f.id) ? [fixOf(v, t.name, version, home!)] : [])).find((x) => x) ?? null })), known_ = fixes.filter((f) => f.at), top = known_.map((f) => f.at!).sort((a, b) => (a === b ? 0 : later(a, b) ? -1 : 1))[0], range = /\b(\d+)\.(?:(\d+)\.)?x\b/i.exec(q.question ?? q.target), stay = range ? known_.filter((f) => { const p = f.at!.split('.'); return p[0] === range[1] && (range[2] === undefined || p[1] === range[2]); }) : [], move = range && flaws.length ? (stay.length === flaws.length ? `Yes, ${range[0]} is enough: each of the ${flaws.length} known flaws has a fix there, the highest in ${top}. ` : `No, ${range[0]} is not enough: ${flaws.length - stay.length} of the ${flaws.length} known flaws of ${version} ${flaws.length - stay.length === 1 ? 'has' : 'have'} no fix inside it${top && !stay.some((f) => f.at === top) ? ` (${known_.find((f) => f.at === top)!.id} is fixed in ${top})` : ''}. `) : /\bminimum version\b|\blowest version\b/i.test(q.question ?? q.target) && known_.length === flaws.length && top ? `Move to ${top} or later: that is the lowest version with all the fixes that OSV lists for ${version}. ` : '', repair = known_.length && worst !== 9 ? ` Fixed in, by OSV: ${known_.slice(0, 5).map((f) => `${f.id} in ${f.at}`).join(', ')}${known_.length > 5 ? `, and ${known_.length - 5} more` : ''}.${known_.length < flaws.length ? ` For the other ${flaws.length - known_.length} we found no later stable version with the fix in the record.` : known_.length > 1 ? ` The highest of them is ${top}; check that version too before you move.` : ''}` : '';
  const lead = t.version ? `${label} ${version} is published${pick.publishedAt ? ` (${pick.publishedAt.slice(0, 10)})` : ''}, by the list of versions of the registry.${fix} ` : fix ? `${fix.trim()} ` : '';
  return { ...base, status: !flaws.length ? 'no_known_flaw' : worst === 9 ? 'malicious' : 'known_flaws', version_published: true, ...(cve ? { cve, cve_affects_version: cve_affects } : {}), package: t.name, ecosystem: HOMES[home][0], version, verdict: !flaws.length ? null : worst >= 2 ? 'Insecure' : 'Needs changes', vulnerability_count: flaws.length, issues: flaws.slice(0, 20).map((f) => f.id), summary: say, ...(top ? { fixed_in: Object.fromEntries(known_.map((f) => [f.id, f.at])) } : {}), answer: `${move}${lead}${say}${repair}` };
}
