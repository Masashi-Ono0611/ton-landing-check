import { InputError, clean, type Answer } from './errors.ts';
import { grabJson } from './get.ts';

type Row = Record<string, unknown> & { message?: string };
export type Look = (kind: string, value: string) => Promise<Row | null>;
const live: Look = (kind, value) => grabJson<Row>(`https://hashlookup.circl.lu/lookup/${kind}/${value}`, {}, 9);
const KIND: Record<number, [string, string]> = { 32: ['md5', 'MD5'], 40: ['sha1', 'SHA-1'], 64: ['sha256', 'SHA-256'] };
/** The hash of a file without content. It says nothing about any program. */
const EMPTY = new Set(['d41d8cd98f00b204e9800998ecf8427e', 'da39a3ee5e6b4b0d3255bfef95601890afd80709', 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855']);
/** The test file that every antivirus program reports, by agreement. It does no harm. */
const EICAR = new Set(['44d88612fea8a8f36de82e1278abb02f', '3395856ce81f2b7382dee72602f798b642f14140', '275a021bbfb6489e54d471899f7db9d1663fc695ec2fe2a2c4538aabf651fd0f']);
const text = (v: unknown, max = 100) => (typeof v === 'string' && v && v !== 'NULL' ? clean(v, max) : null);

/** Short texts that people hash to try a tool. Lists of malware hold some of them, and a file of four letters is no malware. */
const TINY = ['{}', '[]', '{ }', '[ ]', 'null', '{\n}', '""', ' ', '  ', '\t', '\r', '\0', 'test', 'Test', 'TEST', 'hello', 'Hello', 'hello world', 'Hello World', 'Hello, World!', 'Hello, world!', 'Hello World!', 'hello world!', 'abc', 'a', 'foo', 'bar', 'foobar', 'admin', 'password', 'ok', 'OK', 'yes', 'no', 'true', 'false', 'on', 'off', 'up', 'down', 'none', '123', '1234', '12345', '123456', '12345678', '123456789', 'qwerty', 'letmein', 'root', 'user', 'guest', 'secret', '0', '1', 'null', 'The quick brown fox jumps over the lazy dog', 'The quick brown fox jumps over the lazy dog.', ''];
async function tiny(h: string, name: string): Promise<{ say: string; feed: boolean; size: number } | null> {
  const kind = name === 'MD5' ? 'MD5' : name;
  for (const feed of [false, true]) for (const say of TINY) {
    const b = new TextEncoder().encode(feed ? `${say}\n` : say);
    // MD5 is known to the runtime of Cloudflare only. Elsewhere it is no reason to stop.
    const d = await crypto.subtle.digest(kind, b).catch(() => null); if (!d) return null;
    if ([...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, '0')).join('') === h) return { say, feed, size: b.length };
  }
  return null;
}
export async function hash(q: { indicator: string }, look: Look = live): Promise<Answer> {
  const found = [...new Set((q.indicator.slice(0, 4000).match(/(?<![0-9a-z])(?:[0-9a-f]{64}|[0-9a-f]{40}|[0-9a-f]{32})(?![0-9a-z])/gi) ?? []).map((x) => x.toLowerCase()))];
  if (!found.length) throw new InputError('No file hash was found. Give an MD5 (32 characters), SHA-1 (40) or SHA-256 (64), only 0-9 and a-f. We do not check addresses or domains here.');
  if (found.length > 1) throw new InputError('More than one hash was given. Ask for one at a time.');
  const h = found[0]!, [kind, name] = KIND[h.length]!, as_of = new Date().toISOString(), url = `https://hashlookup.circl.lu/lookup/${kind}/${h}`, base = { hash: h, kind: name, as_of, source: 'CIRCL hashlookup (CC BY), https://www.circl.lu/services/hashlookup/' };
  if (EMPTY.has(h)) return { ...base, status: 'empty_file', malicious: false, known_as: null, answer: `This is the ${name} of an empty file: 0 bytes, so there is no code in it that could do harm. It says nothing about the file that you meant to check. It often means that the hash was made from a file that was not read, so make the hash again. No list has to be asked for this. In general, "no match" on a list is not a clean verdict, and a list that did not answer is an unknown, not a third "no match".` };
  if (EICAR.has(h)) return { ...base, status: 'test_file', malicious: true, known_as: 'EICAR test file', source: 'the published hashes of the EICAR test file', answer: `Yes, it is flagged: this ${name} is the EICAR test file, which antivirus programs report as malware by agreement, to test that they work. It does no harm itself.` };
  const word = await tiny(h, name);
  if (word) {
    // The question can be what the list says, so the list comes first. What we worked out does not depend on it.
    const got = await look(kind, h).then((r) => (!r || (r.message && !r['SHA-1'] && !r.MD5) ? { bad: null, say: 'has no record of this hash' } : text(r[name], 64)?.toLowerCase() !== h ? null : ((bad, file, pack) => ({ bad, say: `has a record of it${file ? `: the file name ${file}` : ''}${text(r.FileSize, 12) ? `, ${text(r.FileSize, 12)} byte${text(r.FileSize, 12) === '1' ? '' : 's'}` : ''}${pack ? `, seen in ${pack}` : ''}. ${bad ? `The record also carries the mark "KnownMalicious" with the source ${bad}` : 'The record carries no mark as malware'}` }))(text(r.KnownMalicious), text(r.FileName, 160)?.split('/').at(-1), r.ProductCode && typeof r.ProductCode === 'object' ? text((r.ProductCode as Row).ProductName) : null))).catch(() => null);
    const blank = /[!-~]/.test(word.say) ? null : (({ ' ': 'a single space', '  ': 'two spaces', '\t': 'a tab', '\r': 'a carriage return', '\0': 'a zero byte', '': 'a line feed' } as Record<string, string>)[word.say] ?? 'white space'), what = blank ?? `the text "${word.say}"`, size = `${word.size} byte${word.size === 1 ? '' : 's'}`;
    return { ...base, status: 'known_text', malicious: false, known_as: what, source: `${base.source}, and our own calculation`, answer: `CIRCL hashlookup ${got ? got.say : 'gave no usable answer just now, so we do not know what it says'}. Reputation label: ${got?.bad ? '"flagged by one source, not confirmed"; this does not support a malware alert by itself' : got ? '"no evidence of malware", which is not the same as "safe"' : '"unknown"'}. Our own calculation: ${what}${word.feed && word.say ? ' and a line feed' : ''}, ${size}, has exactly this ${name}, so that is very probably the content.${got?.bad ? ' Collections of malware also hold such tiny files, because people upload them, and the mark does not say what the file did.' : ''} ${name === 'SHA-256' ? 'Check that the file on your disk really has this hash and size.' : `The hash alone is no proof, because two files with one ${name} can be made on purpose: check the size (${size}), look at the content and compare a SHA-256 before you close the case.`}${blank ? ' If the file should hold data, it is damaged or was not written.' : ''}` };
  }
  const r = await look(kind, h);
  if (!r || (r.message && !r['SHA-1'] && !r.MD5)) return { ...base, status: 'unknown', malicious: null, known_as: null, answer: `Unknown: this ${name} is neither in the list of known malware nor among the known software files of CIRCL hashlookup. That is not a sign that the file is clean: new and changed malware is unknown to every list at first. Do not run it on the strength of this answer; scan the file itself.` };
  const back = text(r[name === 'MD5' ? 'MD5' : name], 64)?.toLowerCase(); if (back !== h) return { ...base, status: 'unknown', malicious: null, known_as: null, answer: 'Not checked: the source did not repeat the hash that we asked for, so we give no result.' };
  const bad = text(r.KnownMalicious), file = text(r.FileName, 160)?.split('/').at(-1) || null, pack = r.ProductCode && typeof r.ProductCode === 'object' ? text((r.ProductCode as Row).ProductName) : null, others = (['MD5', 'SHA-1', 'SHA-256'] as const).flatMap((k) => { const v = text(r[k], 64); return v && k !== name ? [`${k} ${v.toLowerCase()}`] : []; });
  const same = others.length ? ` The same file: ${others.join(', ')}.` : '';
  const num = bad ? await smallNumber(h, name) : null; if (num) return { ...base, status: 'known_text', malicious: false, known_as: `the number ${num}`, answer: `CIRCL hashlookup has a record of it${file ? ` under the file name ${file}` : ''}, with a mark of known malware from the source ${bad}. Reputation label: "flagged by one source, not confirmed"; this does not support a malware alert by itself. Our own calculation: it is the ${name} of a text that holds only the number ${num}, so the file can hold no program, and very many harmless files have the same content.${same} It says nothing about the other files of the application. Source: ${url} .` };
  // One letter or one number is in many harmless files too. A mark of one list on it is no proof.
  const size = Number(text(r.FileSize, 12)); if (bad && Number.isInteger(size) && size > 0 && size <= 2) return { ...base, status: 'known_text', malicious: false, known_as: file, answer: `CIRCL hashlookup has a record of it: ${file ? `the file name ${file}, ` : ''}${size} byte${size === 1 ? '' : 's'}. The record also carries a mark of known malware with the source ${bad}. Reputation label: "flagged by one source, not confirmed"; this does not support a malware alert by itself, because ${size} byte${size === 1 ? '' : 's'} hold no program that could run as a file of its own, and the same content can stand in many harmless files.${same} It says nothing about the other files of the application. Source: ${url} .` };
  if (bad) return { ...base, status: 'malicious', malicious: true, known_as: file, answer: `Yes, malicious: this ${name} is listed as known malware (list: ${bad})${file ? `, seen under the name ${file}` : ''}. Do not run the file; keep the machine apart if it ran already.${same} This source does not name the family of the malware. Source: ${url} .` };
  return { ...base, status: 'known_file', malicious: false, known_as: file ?? pack, answer: `Not listed as malware: this ${name} belongs to a known file${file ? `, ${file}` : ''}${pack ? `, part of ${pack}` : ''}. The list holds files of published software, so ${name === 'SHA-256' ? 'the file is the same as the published one, bit by bit' : `the file is very probably the published one. But two different files can be made with the same ${name}, so compare the SHA-256 of your file before you trust it`}. A published file can still be old or misused.${same} Source: ${url} .` };
}

/** A file that holds one whole number below 1,000, with or without a line feed. Lists of malware carry such files too, as settings of a game for example. */
export async function smallNumber(h: string, name: string): Promise<string | null> {
  const enc = new TextEncoder(), all = Array.from({ length: 1000 }, (_, i) => String(i)).flatMap((x) => [x, `${x}\n`]);
  const hits = await Promise.all(all.map(async (x) => { const d = await crypto.subtle.digest(name, enc.encode(x)).catch(() => null); return d && [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('') === h ? x.trim() : null; }));
  return hits.find((x) => x !== null) ?? null;
}
