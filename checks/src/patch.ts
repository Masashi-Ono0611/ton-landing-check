import { InputError, UpstreamError, clean, type Answer } from './errors.ts';
import { grabJson, list } from './get.ts';

/**
 * A green tick on a commit can mean "all tests passed", "every job was skipped" or "nothing ran at all".
 * This counts what really ran.
 */
type Run = { name: string; status: string; conclusion: string | null; html_url?: string | null };
type Status = { context: string; state: string };
export type Tally = { passed: string[]; failed: string[]; cancelled: string[]; waiting: string[]; idle: string[] };

export function tally(runs: Run[], statuses: Status[]): Tally {
  const t: Tally = { passed: [], failed: [], cancelled: [], waiting: [], idle: [] };
  for (const r of runs) (r.status !== 'completed' ? t.waiting : r.conclusion === 'success' ? t.passed : r.conclusion === 'cancelled' ? t.cancelled : ['skipped', 'neutral', 'stale'].includes(r.conclusion ?? '') ? t.idle : t.failed).push(r.name);
  for (const s of statuses) (s.state === 'success' ? t.passed : s.state === 'pending' ? t.waiting : t.failed).push(s.context);
  return t;
}

export type Target = { repo: string; kind: 'pull' | 'run' | 'ref'; id: string };
const NAME = '[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})/[A-Za-z0-9._-]{1,100}';
export function target(text: string): Target {
  const t = text.trim();
  // "pinning our workflow to actions/checkout revision 11bd…": one repository and one full commit, wherever they stand in the sentence.
  const full = [...new Set(t.match(/(?<![\w])[0-9a-f]{40}(?![\w])/gi) ?? [])], repos = [...new Set([...t.matchAll(/(?<![\w./-])([A-Za-z0-9][\w-]*\/[\w.-]*\w)(?![\w/])/g)].map((m) => m[1]!))]; if (full.length === 1 && repos.length === 1 && /\bgithub\b|\brepo\w*\b|\bworkflow\b/i.test(t)) return { repo: repos[0]!, kind: 'ref', id: full[0]!.toLowerCase() };
  const url = new RegExp(`github\\.com/(${NAME})/(pull|commit|actions/runs|tree)/([\\w./-]+)`, 'i').exec(t);
  if (url) { const id = url[3]!.replace(/[.,/]+$/, ''); const kind = url[2]!.toLowerCase(); return { repo: url[1]!, kind: kind === 'pull' ? 'pull' : kind === 'actions/runs' ? 'run' : 'ref', id: kind === 'tree' ? id : id.split('/')[0]! }; }
  const repo = new RegExp(`(?:github\\.com/|^|[\\s"'(])(${NAME})(?=[\\s@#,:;"')?]|\\.?$)`).exec(t);
  if (!repo) throw new InputError('Give the GitHub repository and the commit, pull request or run, for example cli/cli#9000 or a link.');
  const name = repo[1]!.replace(/\.git$/, ''), rest = t.slice(repo.index + repo[0].length);
  const pull = /^#(\d{1,7})\b/.exec(rest)?.[1] ?? /\b(?:pr|pull(?: request)?|merge request)\s*(?:number|no\.?)?\s*#?\s*(\d{1,7})\b/i.exec(t)?.[1] ?? /(?:^|\s)#(\d{1,7})\b/.exec(rest)?.[1];
  if (pull) return { repo: name, kind: 'pull', id: pull };
  const run = /\brun(?: id)?\s*#?\s*(\d{8,13})\b/i.exec(t)?.[1];
  if (run) return { repo: name, kind: 'run', id: run };
  const sha = /(?<![\w])(?=[0-9a-f]*\d)[0-9a-f]{7,40}(?![\w])/i.exec(rest)?.[0];
  if (sha) return { repo: name, kind: 'ref', id: sha.toLowerCase() };
  const said = /\b(?:commit|sha|rev(?:ision)?)\s*:?\s*([0-9a-f]{7,40})\b/i.exec(t)?.[1] ?? /^@([0-9a-f]{40})\b/i.exec(rest)?.[1];
  if (said) return { repo: name, kind: 'ref', id: said.toLowerCase() };
  const branch = /^@([\w./-]{1,100})/.exec(rest)?.[1] ?? /\bbranch\s+["']?([\w./-]{1,100})/i.exec(rest)?.[1] ?? /\b(main|master|trunk|develop)\b/i.exec(rest)?.[1];
  return { repo: name, kind: 'ref', id: branch ?? 'HEAD' };
}

export type Api = <T>(path: string) => Promise<T | null>;
const kept = new Map<string, { at: number; value: unknown }>();
/** GitHub counts calls without a key per network address, and a Worker shares its address with others. The key can only read public data. */
export const github = (key?: string): Api => async <T>(path: string) => {
  const hit = kept.get(path);
  if (hit && Date.now() - hit.at < 60_000) return hit.value as T;
  const res = await fetch(`https://api.github.com/repos/${path}`, { headers: { accept: 'application/vnd.github+json', 'user-agent': 'false-green', 'x-github-api-version': '2022-11-28', ...(key ? { authorization: `Bearer ${key}` } : {}) }, signal: AbortSignal.timeout(9000) });
  if (res.status === 404 || res.status === 422) { await res.body?.cancel(); return null; }
  if (!res.ok) { await res.body?.cancel(); throw new UpstreamError(`GitHub: HTTP ${res.status}, ${res.headers.get('x-ratelimit-remaining')} calls left`); }
  const value = (await res.json()) as T;
  if (kept.size > 200) kept.clear();
  kept.set(path, { at: Date.now(), value });
  return value;
};

const some = (l: string[]) => `${l.slice(0, 4).map((x) => `"${clean(x, 60)}"`).join(', ')}${l.length > 4 ? ` and ${l.length - 4} more` : ''}`;
const n = (k: number, w: string) => `${k} ${w}${k === 1 ? '' : 's'}`;

type Osv = { aliases?: string[]; affected?: { package?: { name?: string; ecosystem?: string }; ranges?: { type?: string; events?: { introduced?: string; fixed?: string }[] }[] }[] };
/** "Which version fixes CVE-2021-44228 in log4j-core?": the ranges of the public OSV record, and not the memory of a model. Null when it is no such question. */
export async function fixes(text: string, read = (id: string) => grabJson<Osv>(`https://api.osv.dev/v1/vulns/${id}`, {}, 10).catch(() => null)): Promise<Answer | null> {
  const cves = [...new Set((text.match(/\bCVE-\d{4}-\d{4,7}\b/gi) ?? []).map((x) => x.toUpperCase()))], cve = cves[0];
  if (cves.length !== 1 || !cve || /github\.com|\b[\w.-]+\/[\w.-]+\b/i.test(text) || !/\b(?:versions?|fix\w*|patch\w*|upgrade|update)\b/i.test(text)) return null;
  const first = await read(cve), more = await Promise.all((first?.aliases ?? []).filter((x) => x.startsWith('GHSA-')).slice(0, 2).map(read)), asked = text.toLowerCase();
  const rows = [first, ...more].flatMap((r) => r?.affected ?? []).flatMap((a) => { const name = a.package?.name; if (!name || !a.package?.ecosystem) return []; return (a.ranges ?? []).filter((r) => r.type !== 'GIT').flatMap((r) => (r.events ?? []).flatMap((e, i, all) => (e.fixed ? [{ name, home: a.package!.ecosystem!, from: all.slice(0, i).reverse().find((x) => x.introduced)?.introduced ?? '0', fixed: e.fixed }] : []))); });
  const named = rows.filter((r) => r.name.toLowerCase().split(/[:/@]/).some((w) => w.length > 2 && asked.includes(w))), all = [...new Map((named.length ? named : rows).map((r) => [`${r.home}|${r.name}|${r.from}|${r.fixed}`, r])).values()].slice(0, 8), as_of = new Date().toISOString();
  if (!all.length && (!first || more.some((r) => !r))) return { status: 'source_not_available', cve, fixed: [], source: 'OSV', as_of, answer: `Not checked: the public OSV record of ${cve} could not be read now, or it has none. We do not give a version from memory.` };
  if (!all.length) return { status: 'no_fixed_version', cve, fixed: [], source: 'OSV', as_of, answer: `The public OSV record of ${cve} names no fixed version of a package, so we do not give one from memory. Look in the advisory of the maker.` };
  const homes = new Set(all.map((r) => r.home)).size > 1, title = (r: { name: string; home: string }) => (homes ? `${r.name} in ${r.home}` : r.name), names = [...new Set(all.map(title))];
  return { status: 'fixed_versions', cve, fixed: all, source: 'OSV (open source vulnerabilities)', as_of,
    answer: `${cve} is fixed in: ${names.map((n) => `${clean(n, 80)} ${list(all.filter((r) => title(r) === n).map((r) => `${clean(r.fixed, 30)}${r.from === '0' ? '' : ` (for versions from ${clean(r.from, 30)})`}`))}`).join('; ')}. This is what the public OSV record says for this one flaw. A later flaw in the same package can need a newer version, so take the newest release of your line.` };
}
export async function patch(q: { patch: string }, api: Api = github()): Promise<Answer> {
  if (!q.patch.trim()) throw new InputError('Give "patch": a repository with a commit, pull request or CI run.');
  if (q.patch.length > 600) throw new InputError('"patch" is too long.');
  let found: Target;
  try { found = target(q.patch); } catch (e) {
    if (!(e instanceof InputError)) throw e;
    return { status: 'undetermined', conclusion: null, passed: null, commit: null, pipeline: null, source: null, as_of: new Date().toISOString(), answer: 'Not known: no public GitHub repository is named here, so no CI result was read, and that is not a pass. Send the repository with the commit, pull request or run. Only a run that ended as a success on exactly this commit counts: a skipped job, a cancelled run or a pass on an older commit does not.' };
  }
  const { repo, kind, id } = found;
  const base = { repository: repo, source: 'GitHub API: check runs and commit statuses', as_of: new Date().toISOString() };
  const none = (what: string): Answer => ({ ...base, status: 'not_found', conclusion: null, passed: null, commit: null, pipeline: null, answer: `Not known: GitHub shows no ${what} in ${repo} to the public. It does not exist, or the repository is private. That is not a pass.` });
  if (kind === 'run') {
    const r = await api<{ name: string; status: string; conclusion: string | null; head_sha: string; html_url: string; event: string }>(`${repo}/actions/runs/${id}`);
    if (!r) return none(`run ${id}`);
    const jobs = await api<{ total_count: number; jobs: Run[] }>(`${repo}/actions/runs/${id}/jobs?per_page=100`);
    const t = tally(jobs?.jobs ?? [], []), ok = r.status === 'completed' && r.conclusion === 'success', real = ok && t.passed.length > 0;
    const word = r.status !== 'completed' ? 'pending' : (r.conclusion ?? 'neutral');
    return { ...base, status: real ? 'passed' : ok ? 'nothing_ran' : word === 'pending' ? 'pending' : 'not_passed', conclusion: ok && !real ? 'skipped' : word, passed: real, commit: r.head_sha, pipeline: r.html_url, checks_passed: t.passed.length, checks_failed: t.failed.length, checks_skipped: t.idle.length, checks_waiting: t.waiting.length,
      answer: `${real ? `Yes: the run "${clean(r.name)}" passed, with ${n(t.passed.length, 'job')} done${t.idle.length ? ` and ${t.idle.length} skipped (${some(t.idle)})` : ''}.` : ok ? `No proof: the run "${clean(r.name)}" is marked as a success, but none of its jobs did any work.` : word === 'pending' ? `Not yet: the run "${clean(r.name)}" has not ended.` : `No: the run "${clean(r.name)}" ended as ${word}${t.failed.length ? `. Failed: ${some(t.failed)}` : ''}.`} It tested commit ${r.head_sha.slice(0, 12)}. It says nothing about later commits.` };
  }
  let ref = id, note = '';
  if (kind === 'pull') {
    const p = await api<{ head: { sha: string }; merged: boolean; state: string; draft: boolean }>(`${repo}/pulls/${id}`);
    if (!p?.head?.sha) return none(`pull request ${id}`);
    ref = p.head.sha;
    note = ` This is the newest commit of pull request ${id}, which is ${p.merged ? 'merged' : p.state === 'open' ? 'open' : 'closed without a merge'}.${p.merged ? ' The merged code can still differ, because the main branch can have moved since.' : ''}`;
  }
  if (!/^[0-9a-f]{40}$/.test(ref)) { // a branch can move between two calls, so fix the commit first
    const c = await api<{ sha: string }>(`${repo}/commits/${encodeURIComponent(ref)}`);
    if (!c?.sha) return none(ref === 'HEAD' ? 'commit' : `commit or branch ${ref}`);
    ref = c.sha;
  }
  const at = ref;
  const first = await api<{ total_count: number; check_runs: (Run & { head_sha: string })[] }>(`${repo}/commits/${at}/check-runs?per_page=100`);
  if (!first) return none(`commit ${ref}`);
  const more = await Promise.all(Array.from({ length: Math.min(4, Math.ceil(first.total_count / 100) - 1) }, (_, i) => api<{ check_runs: Run[] }>(`${repo}/commits/${at}/check-runs?per_page=100&page=${i + 2}`)));
  const old = await api<{ sha: string; total_count: number; statuses: Status[] }>(`${repo}/commits/${at}/status?per_page=100`);
  const runs = [...first.check_runs, ...more.flatMap((m) => m?.check_runs ?? [])];
  const missing = first.total_count > runs.length || (old?.total_count ?? 0) > (old?.statuses.length ?? 0);
  const sha = ref;
  const t = tally(runs, old?.statuses ?? []), ran = t.passed.length + t.failed.length + t.cancelled.length;
  const [status, conclusion] = t.failed.length ? ['not_passed', 'failure'] : t.cancelled.length ? ['not_passed', 'cancelled'] : t.waiting.length ? ['pending', 'pending'] : missing ? ['undetermined', null] : !ran ? ['nothing_ran', t.idle.length ? 'skipped' : 'neutral'] : ['passed', 'success'];
  // GitHub keeps results in two places. A reader wants to know that both were read, and what each one held.
  const both = ` ${old ? 'Read in both places where GitHub keeps results' : 'GitHub gave no answer for the commit statuses, so this rests on the check runs alone'}: ${first.total_count > runs.length ? `${runs.length} of ${first.total_count}` : runs.length} check run${runs.length === 1 ? '' : 's'}${old ? ` and ${n(old.statuses.length, 'commit status').replace('statuss', 'statuses')}` : ''} (${t.passed.length} passed, ${t.failed.length} failed, ${t.cancelled.length} cancelled, ${t.waiting.length} waiting, ${t.idle.length} skipped or neutral).`;
  const passed = status === 'passed' ? true : status === 'undetermined' ? null : false;
  const first_ = status === 'passed' ? `Yes: all ${n(t.passed.length, 'check')} that ran passed.` : status === 'nothing_ran' ? `No proof: ${t.idle.length ? `${n(t.idle.length, 'check')} ${t.idle.length === 1 ? 'is' : 'are'} listed, but all were skipped or neutral, so nothing was tested` : 'GitHub lists no check for this commit, so none can be shown to have run. GitHub deletes the checks of old commits after about 400 days'}. A page without a red mark is not a pass.` : status === 'pending' ? `Not yet: ${n(t.waiting.length, 'check')} still ${t.waiting.length === 1 ? 'runs' : 'run'} (${some(t.waiting)}).` : status === 'undetermined' ? 'Not known: this commit has more checks than could be read.' : t.failed.length ? `No: ${n(t.failed.length, 'check')} failed (${some(t.failed)}).` : `No: ${n(t.cancelled.length, 'check')} ${t.cancelled.length === 1 ? 'was' : 'were'} cancelled (${some(t.cancelled)}).`;
  return { ...base, status: status!, conclusion, passed, commit: sha, pipeline: `https://github.com/${repo}/commit/${sha}/checks`, checks_passed: t.passed.length, checks_failed: t.failed.length, checks_cancelled: t.cancelled.length, checks_skipped: t.idle.length, checks_waiting: t.waiting.length,
    answer: `${first_} Commit ${sha} of ${repo}.${both}${t.idle.length && ran ? ` ${t.idle.length} more ${t.idle.length === 1 ? 'was' : 'were'} skipped or neutral and tested nothing: ${some(t.idle)}.` : ''}${note}${status === 'passed' ? ' A pass covers only what these checks test.' : ''}` };
}
