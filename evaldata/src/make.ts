// Makes rows, compares each one with a second source, and writes only those that were not contradicted.
// Usage: EVAL_SECRET=<word> EVAL_CACHE=<dir> node src/make.ts <field> <count> <private folder> <batch name>
// Everything it writes is private: half of the uploaded rows are used in hidden tests.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { each, faults, picker, type Case, type Field } from './lib.ts';
import { report as shortcuts } from './shortcuts.ts';

const [name, count, folder, batch] = process.argv.slice(2);
if (!process.env.EVAL_SECRET) throw new Error('Set EVAL_SECRET. With a known word anybody could rebuild the questions.');
if (!folder || !existsSync(folder) || !batch) throw new Error('Give a field, a count, an existing private folder and a batch name.');
if (!['quakes', 'weather', 'dependencies', 'power', 'papers'].includes(name) || !/^[\w-]+$/.test(batch)) throw new Error('Unknown field or bad batch name.');
const field = (await import(`./${name}.ts`)).default as Field;
const PRIVATE = { flag: 'wx', mode: 0o600 } as const;
const base = `${folder}/${name}-${batch}`;
if (existsSync(`${base}.jsonl`)) throw new Error('This batch exists.');
const old = new Set(readdirSync(folder).filter((f) => f.startsWith(`${name}-`) && f.endsWith('.cases.json')).flatMap((f) => (JSON.parse(readFileSync(`${folder}/${f}`, 'utf8')) as Case[]).map((c) => c.id)));

const made = (await field.make(Number(count), picker(`${process.env.EVAL_SECRET} ${name} ${batch}`))).filter((c) => !old.has(c.id));
const sound = made.filter((c) => { const f = faults(c); if (f.length) console.log('left out', c.kind, '|', f.join('; ')); return !f.length; });
const checks = await each(sound, async (c) => field.second(c).catch((e: Error) => ({ agrees: null, note: `error: ${e.message}` })), 4);
// A row needs a second source that agrees. The one exception is a DOI that does not exist: no library can confirm what is missing.
const kept = sound.filter((c, i) => checks[i].agrees === true || (checks[i].note.startsWith('not in PubMed, as expected') && c.kind === 'DOI does not exist'));
const tally = (list: Case[]) => list.reduce<Record<string, number>>((t, c) => ({ ...t, [c.kind]: (t[c.kind] ?? 0) + 1 }), {});
sound.forEach((c, i) => { if (checks[i].agrees === false) console.log('contradicted', c.kind, '|', checks[i].note.slice(0, 160)); });
const notes = checks.filter((c) => c.agrees === null).reduce<Record<string, number>>((t, c) => ({ ...t, [c.note.slice(0, 60)]: (t[c.note.slice(0, 60)] ?? 0) + 1 }), {});
const summary = { field: name, intent: field.intent, batch, made: made.length, unsound: made.length - sound.length, second_source: { agrees: checks.filter((c) => c.agrees === true).length, contradicts: checks.filter((c) => c.agrees === false).length, not_covered: notes }, kept: tally(kept), shortcuts: shortcuts(kept) };
writeFileSync(`${base}.jsonl`, kept.map((c) => JSON.stringify({ prompt: c.prompt, truth: c.truth, chosen: c.chosen, rejected: c.rejected, label_kind: 'preference_pair', provenance: { source_kind: 'generated', source_url: c.source_url } })).map((l) => `${l}\n`).join(''), PRIVATE);
writeFileSync(`${base}.cases.json`, JSON.stringify(kept, null, 1), PRIVATE);
writeFileSync(`${base}.summary.json`, JSON.stringify(summary, null, 1));
console.log(JSON.stringify(summary, null, 1));
