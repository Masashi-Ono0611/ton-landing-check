import { describe, expect, it } from 'vitest';
import { patch, target, type Api } from '../src/patch.ts';

const run = (name: string, conclusion: string | null, status = 'completed') => ({ name, status, conclusion, head_sha: 'abc1234def' });
const api = (runs: object[], statuses: object[] = [], total = runs.length): Api => async <T>(path: string) => (path.includes('/check-runs') ? { total_count: total, check_runs: path.includes('page=2') ? [] : runs } : path.includes('/status') ? { sha: 'abc1234def', total_count: statuses.length, statuses } : /\/commits\/[^/]+$/.test(path) ? { sha: 'abc1234def' } : path.includes('/pulls/') ? { head: { sha: 'abc1234def' }, merged: true, state: 'closed' } : null) as T;
const ask = (a: Api, p = 'o/r@abc1234') => patch({ patch: p }, a);

describe('patch', () => {
  it('finds the commit, pull request or run in a text', () => {
    expect(target('https://github.com/cli/cli/pull/9000/files')).toEqual({ repo: 'cli/cli', kind: 'pull', id: '9000' });
    expect(target('Did CI pass for cli/cli#9000?')).toEqual({ repo: 'cli/cli', kind: 'pull', id: '9000' });
    expect(target('facebook/react PR 31000')).toEqual({ repo: 'facebook/react', kind: 'pull', id: '31000' });
    expect(target('https://github.com/a/b/actions/runs/12345678901/job/5')).toEqual({ repo: 'a/b', kind: 'run', id: '12345678901' });
    expect(target('a/b commit 1a2b3c4d')).toEqual({ repo: 'a/b', kind: 'ref', id: '1a2b3c4d' });
    expect(target('o/r commit deadbeef')).toEqual({ repo: 'o/r', kind: 'ref', id: 'deadbeef' });
    expect(target('Did commit deadbee pass in acme/widget?')).toEqual({ repo: 'acme/widget', kind: 'ref', id: 'deadbee' });
    expect(target('a/b')).toEqual({ repo: 'a/b', kind: 'ref', id: 'HEAD' });
    expect(() => target('my last patch')).toThrow(/repository/);
  });
  it('calls a commit green only when something ran', async () => {
    expect(await ask(api([run('test', 'success'), run('docs', 'skipped')]))).toMatchObject({ passed: true, conclusion: 'success', answer: expect.stringContaining('tested nothing: "docs"') });
    expect(await ask(api([]))).toMatchObject({ passed: false, status: 'nothing_ran', conclusion: 'neutral' });
    expect(await ask(api([run('test', 'skipped')]))).toMatchObject({ passed: false, status: 'nothing_ran', conclusion: 'skipped' });
    expect(await ask(api([run('test', 'success'), run('e2e', null, 'in_progress')]))).toMatchObject({ passed: false, conclusion: 'pending' });
    expect(await ask(api([run('test', 'success'), run('e2e', 'timed_out')]))).toMatchObject({ passed: false, conclusion: 'failure' });
    expect(await ask(api([run('test', 'success')], [{ context: 'ci/old', state: 'error' }]))).toMatchObject({ passed: false, conclusion: 'failure' });
    expect(await ask(api([run('test', 'success')], [], 150))).toMatchObject({ passed: null, status: 'undetermined' });
  });
  it('says that a merged branch was tested before the merge, and does not guess about a hidden repository', async () => {
    expect((await ask(api([run('t', 'success')]), 'o/r#5')).answer).toContain('merged code can still differ');
    expect(await ask(async () => null, 'Is my last patch safe to merge?')).toMatchObject({ passed: null, status: 'undetermined' });
    expect(await ask(async () => null)).toMatchObject({ passed: null, status: 'not_found' });
  });
});
