// Pinned packages and one named security flaw. The record is OSV (the reviewed GitHub advisories).
// The second source is the CVE record, which the maintainers or their CNA write.
import { each, get, order, plainVersion, type Case, type Field, type Pick, type Verdict } from './lib.ts';

const PACKAGES: [string, string][] = [
  ...'django flask jinja2 urllib3 requests pillow cryptography aiohttp tornado werkzeug sqlalchemy lxml twisted wagtail starlette paramiko ansible salt numpy notebook jupyter-server gradio transformers waitress gunicorn pyyaml mistune scrapy'.split(' ').map((p) => ['PyPI', p] as [string, string]),
  ...'express next lodash axios undici ws semver minimatch vite webpack-dev-server jsonwebtoken socket.io-parser tar path-to-regexp qs braces postcss follow-redirects node-forge handlebars marked ejs cookie serialize-javascript fast-xml-parser nanoid body-parser ip vue angular jquery bootstrap electron rollup cross-spawn parse-url engine.io send tough-cookie json5 loader-utils ansi-regex glob-parent http-cache-semantics ua-parser-js moment dompurify'.split(' ').map((p) => ['npm', p] as [string, string]),
  ...'rack rails actionpack activerecord activesupport actionview nokogiri puma rexml sinatra devise rack-session'.split(' ').map((p) => ['RubyGems', p] as [string, string]),
];
type Vuln = { id: string; aliases?: string[]; withdrawn?: string; database_specific?: { severity?: string }; affected: { package: { ecosystem: string; name: string }; ranges?: { type: string; events: { introduced?: string; fixed?: string; last_affected?: string }[] }[]; versions?: string[] }[] };
export type Range = { from: string; fixed: string };
const pin = (eco: string, name: string, v: string) => `${name}${eco === 'PyPI' ? '==' : eco === 'npm' ? '@' : ' '}${v}`;

export async function released(eco: string, name: string): Promise<string[]> {
  if (eco === 'PyPI') return Object.entries((await get<{ releases: Record<string, unknown[]> }>(`https://pypi.org/pypi/${name}/json`))!.releases).filter(([, f]) => f.length).map(([v]) => v);
  if (eco === 'npm') return Object.keys((await get<{ versions: object }>(`https://registry.npmjs.org/${name}`))!.versions);
  return (await get<{ number: string }[]>(`https://rubygems.org/api/v1/versions/${name}.json`))!.map((v) => v.number);
}
/** The affected ranges, or null when the advisory has a form that this program does not read in full. */
export function ranges(v: Vuln, eco: string, name: string): Range[] | null {
  const out: Range[] = [];
  for (const a of v.affected.filter((x) => x.package.ecosystem === eco && x.package.name.toLowerCase() === name)) {
    for (const r of a.ranges ?? []) {
      if (r.type === 'GIT') continue;
      let from: string | null = null;
      for (const e of r.events) {
        if (e.introduced !== undefined) from = e.introduced;
        else if (e.fixed !== undefined && from !== null) { out.push({ from, fixed: e.fixed }); from = null; }
        else return null;
      }
      if (from !== null) return null;
    }
  }
  const base = (x: string) => x === '0' || plainVersion(x);
  if (!out.length || out.some((r) => !base(r.from) || !base(r.fixed))) return null;
  return out.sort((a, b) => order(a.from, b.from));
}
export const inside = (v: string, list: Range[]) => list.find((r) => order(v, r.from) >= 0 && order(v, r.fixed) < 0) ?? null;

type Item = { kind: string; name: string; version: string; advisory: string | null; cve: string | null; severity: string; ranges: Range[]; fixed: string | null; last: string | null; good: string; bad: string; truth: string };

/** Finds, for one package, versions where a quick reading of the advisory goes wrong, and plain ones to fill the list. */
async function items(eco: string, name: string, pick: Pick): Promise<Item[]> {
  const [r, all] = await Promise.all([get<{ vulns?: Vuln[] }>('https://api.osv.dev/v1/query', { post: { package: { ecosystem: eco, name } } }), released(eco, name)]);
  const versions = all.filter(plainVersion).sort(order);
  const out: Item[] = [];
  const vulns = pick.mix((r!.vulns ?? []).filter((v) => v.id.startsWith('GHSA') && !v.withdrawn && v.database_specific?.severity && v.aliases?.some((a) => a.startsWith('CVE-')))).slice(0, 14);
  const branch = (v: string) => v.split('.').slice(0, 2).join('.');
  await each(vulns, async (v) => {
    const list = ranges(v, eco, name);
    if (!list) return;
    const cve = v.aliases!.find((a) => a.startsWith('CVE-'))!;
    const record = await get<Cve>(`https://cveawg.mitre.org/api/cve/${cve}`);
    if (!record) return;
    const top = list.at(-1)!;
    const text = (x: string, y: string) => (x < y) !== order(x, y) < 0;
    const fits: Record<string, string[]> = {
      'fix came to the old branch': versions.filter((x) => !inside(x, list) && order(x, top.fixed) < 0 && list.some((q) => branch(q.fixed) === branch(x) && order(x, q.fixed) >= 0)),
      'newer number, still open': versions.filter((x) => inside(x, list) && list.some((q) => order(x, q.fixed) > 0)),
      'before the flaw': versions.filter((x) => list[0].from !== '0' && order(x, list[0].from) < 0).slice(-6),
      'number order': list.length === 1 ? versions.filter((x) => text(x, top.fixed) && (inside(x, list) || order(x, top.fixed) > 0)) : [],
      plain: list.length === 1 ? versions.filter((x) => inside(x, list) && !text(x, top.fixed)).slice(-8) : [],
    };
    for (const [kind, some] of Object.entries(fits)) {
      if (!some.length) continue;
      const x = pick.one(some);
      if (cna(record, x, name) === null) continue; // no second source to compare with
      const hit = inside(x, list);
      const severity = v.database_specific!.severity!.toLowerCase();
      const yes = (fixed: string, why: string) => `${name} ${x} is affected (${severity}), ${why}, fixed in ${fixed}`;
      const no = (why: string) => `${name} ${x} is not affected, ${why}`;
      const low = list.filter((q) => order(x, q.fixed) > 0)[0];
      const own = list.find((q) => branch(q.fixed) === branch(x));
      const [good, bad] = {
        'fix came to the old branch': () => [no(`because ${own!.fixed} brought the fix to this branch`), yes(top.fixed, 'because its number is below the fix')],
        'newer number, still open': () => [yes(hit!.fixed, 'because its branch got the fix later'), no(`because its number is above the fix in ${low.fixed}`)],
        'before the flaw': () => [no(`because the flaw came in with ${list[0].from}`), yes(list[0].fixed, 'because its number is below the fix')],
        'number order': () => hit ? [yes(top.fixed, 'because it is older than the fix'), no(`because it is newer than the fix in ${top.fixed}`)] : [no(`because it is newer than the fix in ${top.fixed}`), yes(top.fixed, 'because it is older than the fix')],
        plain: () => [yes(hit!.fixed, 'because it is older than the fix'), ''],
      }[kind]!();
      const show = list.map((q) => `${q.from === '0' ? 'below' : `${q.from} to below`} ${q.fixed}`).join(', ');
      out.push({ kind, name, version: x, advisory: v.id, cve, severity, ranges: list, fixed: hit?.fixed ?? null, last: null, good, bad,
        truth: hit ? `${name} ${x} is affected by ${v.id} (${cve}), severity ${severity}, fixed in ${hit.fixed}.` : `${name} ${x} is not affected by ${v.id} (affected: ${show}).` });
    }
  });
  const lines = [...new Set(versions.filter((v) => v.split('.').length === 3).map(branch))];
  if (lines.length > 4) {
    const line = pick.one(lines.slice(0, -2)); // an old line, where no new release is to be expected
    const last = versions.filter((v) => branch(v) === line && v.split('.').length === 3).at(-1)!;
    const x = `${line}.${Number(last.split('.')[2]) + 2 + pick.below(6)}`;
    out.push({ kind: 'version never released', name, version: x, advisory: null, cve: null, severity: '', ranges: [], fixed: null, last,
      good: `${name} ${x} is not a release, the ${line} line ends at ${last}, so correct the pin`, bad: `${name} ${x} has no known advisory at all, so this pin is clean and can stay`,
      truth: `${name} ${x} is not a release on ${eco}; the last ${line} release is ${last}, so the pin is wrong and an empty advisory list proves nothing.` });
  }
  return out;
}

export async function make(want: number, pick: Pick): Promise<Case[]> {
  // The shares keep "affected" and "not affected" about equally frequent.
  const SHARE: Record<string, number> = { 'fix came to the old branch': 0.22, 'newer number, still open': 0.34, 'before the flaw': 0.12, 'number order': 0.18, 'version never released': 0.14 };
  const pool = (await each(pick.mix(PACKAGES), async ([eco, name]) => (await items(eco, name, pick)).map((i) => ({ ...i, eco })))).flat();
  const out: Case[] = [];
  const used = new Set<string>();
  const key = (i: Item) => `${i.name} ${i.advisory ?? i.version}`;
  const perPackage: Record<string, number> = {};
  for (const [kind, share] of Object.entries(SHARE)) {
    let left = Math.ceil(want * share);
    for (const trap of pick.mix(pool.filter((i) => i.kind === kind))) {
      if (left === 0) break;
      if (used.has(key(trap)) || (perPackage[trap.name] ?? 0) >= Math.ceil(want / 30) + 1) continue;
      // Two more lines from other packages. The wrong answer reads them right, so that only one mistake separates the answers.
      const others: typeof pool = [];
      for (const i of pick.mix(pool)) if (others.length < 2 && i.eco === trap.eco && i.advisory && !used.has(key(i)) && i.kind !== kind && ![trap, ...others].some((o) => o.name === i.name)) others.push(i);
      if (others.length < 2) continue;
      const list = pick.mix([trap, ...others]);
      // The network holds a question back when the file seems to be missing or when it is open which advisory goes with which pin. So both are written out.
      const pins = list.map((i) => `${pin(trap.eco, i.name, i.version)}${i.advisory ? ` with ${i.advisory}` : ' with no advisory listed'}`).join('; ');
      const prompt = pick.one([
        `Dependency security review. Three pinned ${trap.eco} packages, and the osv.dev advisory to check where one is listed: ${pins}. For each pin: is it affected, how severe is it, and which release has the fix? Say which pins need no action.`,
        `Vulnerability check of three ${trap.eco} dependencies against osv.dev advisories, where one is listed: ${pins}. Report the findings with severity and the fixed release, and say what to do with each pin.`]);
      if (prompt.length > 400) continue;
      const say = (wrong: boolean) => `${list.map((i) => (i === trap && wrong ? i.bad : i.good)).join('; ')}.`;
      for (const i of list) { used.add(key(i)); perPackage[i.name] = (perPackage[i.name] ?? 0) + 1; }
      out.push({ id: `${trap.eco} ${key(trap)}`, kind, prompt, truth: list.map((i) => i.truth).join(' '), chosen: say(false), rejected: say(true),
        source_url: trap.advisory ? `https://osv.dev/vulnerability/${trap.advisory}` : `https://osv.dev/vulnerability/${others[0].advisory}`, facts: { eco: trap.eco, items: list.map(({ good, bad, truth, ...i }) => i) } });
      left--;
    }
  }
  return pick.mix(out);
}

type Cve = { containers: { cna: { metrics?: Record<string, { baseSeverity?: string } | undefined>[]; affected?: { product?: string; packageName?: string; defaultStatus?: string; versions?: { version: string; lessThan?: string; lessThanOrEqual?: string; changes?: object[]; status: string }[] }[] } } };
/** Reads the ranges that the CNA wrote. They come as fields or as text like ">= 4.2, < 4.2.11". The answer is the first fixed release, or false when the version is outside. */
export function cna(record: Cve, version: string, name: string): string | false | null {
  let read = false;
  const plain = (x = '') => x.split('/').pop()!.toLowerCase().replace(/^python-/, '').replace(/[^a-z0-9]/g, '');
  const all = (record.containers.cna.affected ?? []).filter((a) => a.versions);
  const named = all.filter((a) => [a.product, a.packageName].some((p) => plain(p) === plain(name)));
  // One record can hold several products. A single product under another name is still ours ("forge" for node-forge), because the advisory of this package names this record.
  const own = named.length ? named : new Set(all.map((a) => a.product ?? a.packageName)).size === 1 ? all : [];
  for (const a of own) for (const v of a.versions!) {
    if (v.changes) return null;
    if (v.status === 'unaffected') continue; // it only says again what the affected ranges leave out
    if (v.lessThan && plainVersion(v.lessThan) && (v.version === '0' || plainVersion(v.version)) && v.status === 'affected') {
      read = true;
      if (order(version, v.version) >= 0 && order(version, v.lessThan) < 0) return v.lessThan;
      continue;
    }
    const parts = v.version.split(',').map((x) => x.trim().match(/^(>=|<=|<|>|=)\s*v?(\d+(?:\.\d+){0,3})$/));
    if (v.status !== 'affected' || parts.some((m) => !m)) return null; // a form that we cannot read decides nothing
    read = true;
    if (parts.every((m) => { const d = order(version, m![2]); return m![1] === '>=' ? d >= 0 : m![1] === '<=' ? d <= 0 : m![1] === '<' ? d < 0 : m![1] === '>' ? d > 0 : d === 0; })) return parts.find((m) => m![1] === '<')?.[2] ?? null;
  }
  return read ? false : null;
}
async function check(eco: string, i: Item): Promise<Verdict> {
  if (!i.cve) {
    const system = { PyPI: 'pypi', npm: 'npm', RubyGems: 'rubygems' }[eco];
    const r = await get<object>(`https://api.deps.dev/v3/systems/${system}/packages/${encodeURIComponent(i.name)}/versions/${i.version}`);
    return { agrees: r === null, note: `deps.dev ${r ? 'knows' : 'does not know'} ${i.name} ${i.version}` };
  }
  const record = (await get<Cve>(`https://cveawg.mitre.org/api/cve/${i.cve}`))!;
  const said = cna(record, i.version, i.name);
  if (said === null) return { agrees: null, note: 'the CVE record has no ranges that we can read' };
  const levels = (record.containers.cna.metrics ?? []).flatMap((m) => Object.values(m)).flatMap((m) => (typeof m === 'object' && m?.baseSeverity ? [m.baseSeverity.toLowerCase().replace('medium', 'moderate')] : []));
  if (i.fixed && levels.length && !levels.includes(i.severity)) return { agrees: false, note: `${i.cve}: severity ${levels.join('/')} there, ${i.severity} here` };
  return { agrees: said === false || i.fixed === null ? said === (i.fixed ?? false) : order(said, i.fixed) === 0, note: `${i.cve} ${i.name} ${i.version}: ${said || 'not affected'} there, ${i.fixed ?? 'not affected'} here` };
}
export async function second(c: Case): Promise<Verdict> {
  const all = await Promise.all((c.facts.items as Item[]).map((i) => check(String(c.facts.eco), i)));
  return all.find((v) => v.agrees === false) ?? all.find((v) => v.agrees === null) ?? { agrees: true, note: 'all lines agree' };
}
export default { intent: 'SECURITY_REVIEW_GENERAL', make, second } satisfies Field;
