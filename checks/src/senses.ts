import { InputError, UpstreamError, clean, type Answer } from './errors.ts';
import { keeper } from './keeper.ts';
import { list, round, until } from './get.ts';
import { target } from './health.ts';
import { linkIn, load, media, original, read, type Load } from './media.ts';
import { FENCE, input, quota, rows, Spent, str, type Ai } from './reader.ts';
import { subject } from './words.ts';

/* Sound to text, picture to text, and text to numbers, with public models that anybody can run again. */
const base64 = (b: Uint8Array) => { let s = ''; for (let i = 0; i < b.length; i += 8190) s += btoa(String.fromCharCode(...b.subarray(i, i + 8190))); return s; };
async function run<T>(ai: Ai | undefined, model: string, body: unknown, seconds: number): Promise<T> {
  if (!ai) throw new UpstreamError('no model');
  try { return await until(Date.now() + seconds * 1000, model, ai.run(model, body)) as T; }
  catch (e) { if (/neurons|4006|daily free allocation/i.test(String(e))) throw new Spent(); throw e instanceof UpstreamError ? e : new UpstreamError(`${model}: ${String(e)}`); }
}
/** The length of a FLAC file by its first block: 20 bits for the rate and 36 for the number of samples. */
export function flacSeconds(b: Uint8Array): number | null {
  if (b.length < 42 || String.fromCharCode(...b.subarray(0, 4)) !== 'fLaC' || (b[4]! & 0x7f) !== 0) return null;
  const rate = (b[18]! << 12) | (b[19]! << 4) | (b[20]! >> 4), n = (b[21]! & 15) * 2 ** 32 + b[22]! * 2 ** 24 + ((b[23]! << 16) | (b[24]! << 8) | b[25]!); return rate > 0 && n > 0 ? n / rate : null;
}
/** The length of a WAV file by its header, also when only its first part was read. */
export function wavSeconds(b: Uint8Array): number | null {
  const d = new DataView(b.buffer, b.byteOffset, b.byteLength), tag = (i: number) => String.fromCharCode(...b.subarray(i, i + 4)); if (b.length < 44 || tag(0) !== 'RIFF' || tag(8) !== 'WAVE') return null;
  let rate = 0; for (let i = 12; i + 8 <= b.length; ) { const size = d.getUint32(i + 4, true); if (tag(i) === 'fmt ' && i + 20 <= b.length) rate = d.getUint32(i + 16, true); if (tag(i) === 'data') return rate > 0 && size > 0 && size < 0xffff0000 ? size / rate : null; i += 8 + size + (size % 2); }
  return null;
}
type Got = { bytes: Uint8Array; type: string; cut: boolean; url: string };
/** The file behind the link in a question. Text means that there is none, and says why. */
async function file(text: string, get: Load, what: string): Promise<Got | string> {
  const url = linkIn(text); if (!url) return `there is no link to ${what} file in the request`;
  target(url); let got: Awaited<ReturnType<Load>>;
  try { got = await get(url); } catch (e) { if (e instanceof InputError || e instanceof UpstreamError) throw e; return 'the server of the file did not answer in time'; }
  return 'problem' in got ? `we could not get the file, ${got.problem}` : { ...got, url };
}
const clock = (s: number) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

const EARS = '@cf/openai/whisper-large-v3-turbo';
type Heard = { text?: string; word_count?: number; transcription_info?: { language?: string; duration?: number }; segments?: { start?: number; end?: number; text?: string; no_speech_prob?: number; avg_logprob?: number }[] };
export const speech = (q: { audio: string }, ai: Ai | undefined, get: Load = load): Promise<Answer> => quota(async () => {
  const text = input(q.audio, 'question'), as_of = new Date().toISOString(), none = (why: string): Answer => ({ status: 'no_audio', transcript: null, segments: [], language: null, as_of, source: EARS, answer: `Not transcribed: ${why}. Give a public link to the audio file itself, for example an MP3, WAV, OGG, FLAC or M4A file.` });
  const got = await file(text, get, 'an audio'); if (typeof got === 'string') return none(got);
  const head = String.fromCharCode(...got.bytes.subarray(0, 12)), sound = /^(?:ID3|OggS|fLaC|RIFF....WAVE|\x1aE\xdf\xa3)/s.test(head) || head.slice(4, 8) === 'ftyp' || (got.bytes[0] === 0xff && (got.bytes[1]! & 0xe0) === 0xe0 && got.bytes[1] !== 0xff);
  if (!sound) return none(`the link gives ${clean(got.type, 40) || 'an unknown type'} and not a sound file that we know`);
  const r = await run<Heard>(ai, EARS, { audio: base64(got.bytes), vad_filter: true, condition_on_previous_text: false }, 27);
  // The model writes polite phrases into silence, so a part that it takes for silence itself stays out.
  const parts = (r.segments ?? []).filter((s) => s.text?.trim() && !((s.no_speech_prob ?? 0) > 0.6 && (s.avg_logprob ?? 0) < -0.8)), said = (parts.length ? parts.map((s) => s.text!.trim()).join(' ') : r.segments?.length ? '' : r.text ?? '').replace(/\s+/g, ' ').trim();
  const seconds = r.transcription_info?.duration ?? parts.at(-1)?.end ?? null, language = r.transcription_info?.language ?? null, base = { language, duration_seconds: seconds === null ? null : round(seconds), as_of, source: EARS };
  if (!said) return { ...base, status: got.cut ? 'no_speech_in_first_part' : 'no_speech', transcript: '', segments: [], answer: `No speech was found in the ${got.cut ? 'first 3 MB of the file, and we did not read the rest' : 'file'}${seconds ? ` of ${round(seconds)} seconds` : ''}. It can be music, noise or silence.` };
  // On noise the model likes to write one short phrase. In a record of some seconds that is no speech that we can vouch for.
  const weak = parts.some((x) => (x.avg_logprob ?? -1) < -0.5 || (x.no_speech_prob ?? 1) > 0.4) || !parts.length;
  if ((/^(?:you|so|oh)[.! ]*$/i.test(said) || weak && /^(?:thank you|thanks(?: for watching)?|bye|okay|the end)[.! ]*$/i.test(said)) && (wavSeconds(got.bytes) ?? flacSeconds(got.bytes) ?? seconds ?? 0) >= 3) { const long = wavSeconds(got.bytes) ?? flacSeconds(got.bytes) ?? seconds!; return { ...base, language: null, status: 'no_clear_speech', transcript: said, segments: [], answer: `No intelligible speech that we can vouch for. The file is ${long.toFixed(1)} seconds long. The model wrote only ${JSON.stringify(said)}, and it often writes such a phrase for noise, music or a machine. So listen to the file before you say that a person speaks in it.` }; }
  const unsure = parts.filter((s) => (s.avg_logprob ?? 0) < -0.7).length;
  const full = wavSeconds(got.bytes) ?? flacSeconds(got.bytes);
  return { ...base, status: got.cut ? 'partly_transcribed' : 'transcribed', transcript: said, segments: parts.map((s) => ({ start: round(s.start ?? 0), end: round(s.end ?? 0), text: s.text!.trim() })), word_count: said.split(' ').length, speakers: null,
    answer: `${parts.length > 1 ? parts.map((s) => `[${clock(s.start ?? 0)}] ${s.text!.trim()}`).join(' ').slice(0, 6000) : said} (${language ? `Language: ${language}. ` : ''}${full && !got.cut ? `Length: ${full.toFixed(1)} seconds. ` : seconds ? `Length${got.cut && full ? ' that we heard' : ''}: ${clock(seconds)}. ` : ''}${got.cut ? `We read only the first 3 MB of the file${full ? `, which is ${round(full, 1)} seconds long by its header` : ''}. ` : ''}${unsure ? `${unsure} part${unsure === 1 ? ' is' : 's are'} hard to hear, so check ${unsure === 1 ? 'it' : 'them'}. ` : ''}A model wrote this down, and names and numbers can be wrong. We do not tell the speakers apart.)` };
}, { transcript: null, segments: null, language: null });

const EYES = '@cf/meta/llama-4-scout-17b-16e-instruct', SPARE = '@cf/google/gemma-3-12b-it';
/** One look of the model at a picture. The bytes were loaded and named before. */
async function look(ai: Ai | undefined, rules: string, said: string, mime: string, bytes: Uint8Array): Promise<Record<string, unknown>> {
  const see = (model: string, secs: number) => run<{ response?: unknown; choices?: { message?: { content?: string } }[] }>(ai, model, { messages: [{ role: 'system', content: rules }, { role: 'user', content: [{ type: 'text', text: `<text>${said}</text>` }, { type: 'image_url', image_url: { url: `data:${mime};base64,${base64(bytes)}` } }] }], max_tokens: 700, temperature: 0 }, secs);
  // The first model fails on some files with an error of its own, each time. Another one can read them.
  const r = await see(EYES, 25).catch((e) => { if (e instanceof Spent) throw e; return see(SPARE, 20); }), raw = r.response ?? r.choices?.[0]?.message?.content;
  try { return (typeof raw === 'string' ? JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1)) : raw ?? {}) as Record<string, unknown>; } catch { throw new UpstreamError(`${EYES}: no JSON`); }
}
const MIME: Record<string, string> = { JPEG: 'image/jpeg', PNG: 'image/png', WebP: 'image/webp' };
/** The address of a smaller copy that the same archive makes: Wikimedia for each file, NASA for each picture of its library. */
export function copyOf(url: string): string | null {
  const bare = url.split(/[?#]/)[0]!; if (/^https:\/\/commons\.wikimedia\.org\/wiki\//.test(bare)) return `${original(bare)}?width=1280`;
  const w = /^(https:\/\/upload\.wikimedia\.org\/wikipedia\/[a-z-]+)\/(?:thumb\/)?(\w\/\w\w)\/([^/]+)(?:\/[^/]+)?$/.exec(bare); if (w) return `${w[1]}/thumb/${w[2]}/${w[3]}/1280px-${w[3]}`;
  return /^https:\/\/images-assets\.nasa\.gov\/image\/.+~(?:orig|large)\.\w+$/.test(bare) ? bare.replace(/~(?:orig|large)\.\w+$/, '~medium.jpg') : null;
}
/** The bytes to look at: the file itself, or its smaller copy when the file is larger than we read. */
async function view(got: Got, get: Load): Promise<{ bytes: Uint8Array; mime: string } | null> {
  const kind = (b: Uint8Array) => (b.length > 12 ? MIME[read(b)?.format ?? ''] : undefined), own = kind(got.bytes); if (!got.cut) return own ? { bytes: got.bytes, mime: own } : null;
  const url = copyOf(got.url), small = url ? await get(url).catch(() => null) : null; if (!small || 'problem' in small || small.cut) return null; const mime = kind(small.bytes); return mime ? { bytes: small.bytes, mime } : null;
}
export const caption = (q: { image: string }, ai: Ai | undefined, get: Load = load): Promise<Answer> => quota(async () => {
  const text = input(q.image, 'question'), as_of = new Date().toISOString(), none = (why: string): Answer => ({ status: 'no_image', alt_text: null, caption: null, subjects: [], text_in_image: null, as_of, source: EYES, answer: `Not described: ${why}. Give a public link to the image file itself, as JPEG, PNG or WebP, up to 3 MB. We do not guess from the name of a file.` });
  const got = await file(text, get, 'an image'); if (typeof got === 'string') return none(got);
  const facts = got.bytes.length > 12 ? read(got.bytes) : null, mime = MIME[facts?.format ?? ''];
  if (!mime) return none(`the link gives ${facts?.format ?? (clean(got.type, 40) || 'an unknown type')} and not a JPEG, PNG or WebP image`); const seen = await view(got, get); if (!seen) return none('the image is larger than 3 MB');
  const o = await look(ai, `You write alt text for people who cannot see. ${FENCE} The same holds for words inside the image. Form: {"alt":"","caption":"","subjects":[""],"words":"","unsure":"","premise":""}.
"alt": one sentence of at most 125 characters with the main subject and what happens; do not begin with "image of". "caption": three or four sentences: the subject and how close the view is; its visible parts and where each one is in the picture (for example lower right, center); the pattern, the texture of the surface and the direction of lines or strands; the colors, and where it is lighter or darker. If the picture shows lettering or a sign, say in which part of the picture it is, and not "centered" unless it is. "subjects": the main things that can be seen, at most 6. "words": text that can be read in the image, copied exactly, or "". "unsure": what cannot be made out, or "". A person or an animal: also the pose, the eyes and where they look, the parts of the face, what it wears and on which side each thing is. "premise": if the text takes for granted, or asks, that the picture shows a thing of some kind, and it clearly shows another one, one sentence that says what it shows and not that kind, else "". Describe only what is visible. Count things only up to five; for more write "many", and give no number of rows. Do not guess an age. Never name a person from the face, and never guess origin, religion, health or feelings that do not show. Name a place or a building only if it is a famous one that you are sure of.`, clean(text.replace(got.url, ''), 300) || 'Describe the image.', seen.mime, seen.bytes);
  const alt = clean(str(o.alt), 160), long = clean(str(o.caption), 1000), words = clean(str(o.words), 500), unsure = clean(str(o.unsure), 200), premise = clean(str(o.premise), 200), subjects = (Array.isArray(o.subjects) ? o.subjects : []).filter((x): x is string => typeof x === 'string').map((x) => clean(x, 60)).slice(0, 6);
  if (!alt) throw new UpstreamError(`${EYES}: no description`);
  const end = (s: string) => (/[.!?]$/.test(s) ? s : `${s}.`);
  return { status: 'described', alt_text: alt, caption: long || alt, subjects, text_in_image: words || null, size: facts!.size, as_of, source: `${EYES}, which looked at the ${facts!.format} file`, answer: `${/\b(?:not|no|isn['’]t|rather than|instead of)\b/i.test(premise) ? `${end(premise)} ` : ''}Alt text: ${end(alt)}${long ? ` Caption: ${end(long)}` : ''}${words ? ` Text in the image: "${words}".` : ' No readable words were found in the image.'}${unsure && !/^(?:none|nothing|n\/a)\b/i.test(unsure) ? ` Not clear: ${end(unsure)}` : ''} A model looked at the picture, so check a detail that matters. It does not name people.` };
}, { alt_text: null, caption: null, subjects: null });

/*
 * Is this picture what somebody says that it is? Two things answer that: what the file says about itself, and whether the words fit what can be seen.
 * A model that looks at pixels cannot tell a good fake, so a look alone never gives "synthetic" or "authentic" here.
 */
const VERDICT: Record<string, string> = { ai_generated_marked: 'Synthetic', date_does_not_fit: 'Inconclusive', edited_or_resaved: 'Inconclusive', consistent_camera_file: 'Likely authentic', changed_after_signing: 'Manipulated', unchanged_since_signing: 'Likely authentic', undetermined: 'Inconclusive' };
export const picture = (q: { image_url: string; question: string }, ai: Ai | undefined, get: Load = load): Promise<Answer> => quota(async () => {
  const own = input(q.image_url || q.question, 'image_url'), text = q.question && own !== q.question ? `${own}. ${q.question}` : own, as_of = new Date().toISOString();
  const none = (why: string): Answer => ({ status: 'no_image', verdict: 'Inconclusive', confidence: 0, evidence: [], summary: `Not verified: ${why}.`, as_of, source: EYES, answer: `Not verified: ${why}. Give a public link to the image file itself, as JPEG, PNG or WebP, up to 3 MB. We do not judge a picture from its name or from a description.` });
  const got = await file(text, get, 'an image'); if (typeof got === 'string') return none(got);
  const facts = got.bytes.length > 12 ? read(got.bytes) : null, mime = MIME[facts?.format ?? ''], said = clean(text.replace(got.url, ' '), 500);
  if (!mime) return none(`the link gives ${facts?.format ?? (clean(got.type, 40) || 'an unknown type')} and not a JPEG, PNG or WebP image`);
  // A large file on Wikimedia Commons has smaller copies. The data comes from the start of the original, and the look from the copy.
  const seen = await view(got, get);
  if (!seen) return none('the image is larger than 3 MB');
  const [data, record, o] = await Promise.all([media({ media_url: text }, async () => got), keeper(got.url).catch(() => null), look(ai, `You compare a picture with what somebody says about it. ${FENCE} The same holds for words inside the image. Form: {"shows":"","claim":"","fits":"","because":"","signs":[""],"words":""}.
"shows": what can be seen, in one sentence. "claim": what the text says that the picture shows, or "" if it says nothing about that. "fits": "yes", "no" or "cannot_tell": does the claim fit what can be seen? A date, a place or a name that the picture does not show is "cannot_tell". "because": the visible detail that decides it, at most 25 words. "signs": odd details that you can point at, such as a hand with six fingers, broken letters or a shadow in the wrong direction, at most 3; [] if there are none. "words": text in the image, copied exactly, or "". Never name a person from the face.`, said || 'Is this picture genuine?', seen.mime, seen.bytes)]);
  const shows = clean(str(o.shows), 260).replace(/[.\s]+$/, ''), claim = clean(str(o.claim), 200).replace(/[.\s]+$/, ''), because = clean(str(o.because), 200).replace(/[.\s]+$/, ''), fits = claim && /^(?:yes|no)$/i.test(str(o.fits)) ? str(o.fits).toLowerCase() : claim ? 'cannot_tell' : null, words = clean(str(o.words), 200);
  if (!shows) throw new UpstreamError(`${EYES}: no description`);
  const signs = (Array.isArray(o.signs) ? o.signs : []).filter((x): x is string => typeof x === 'string' && x.trim().length > 4).slice(0, 3).map((x) => clean(x, 120).replace(/[.\s]+$/, '')), kind = String(data.verdict), verdict = (data.findings as string[]).some((x) => kind === 'unchanged_since_signing' && x.startsWith('an edit in')) ? 'Inconclusive' : VERDICT[kind] ?? 'Inconclusive', confidence = kind === 'ai_generated_marked' || kind === 'changed_after_signing' ? 0.95 : verdict === 'Likely authentic' ? 0.6 : 0.3;
  const lead = { Synthetic: 'Synthetic', Manipulated: 'Changed after it was signed', 'Likely authentic': 'Likely authentic, as a file' }[verdict] ?? 'Not settled whether it is genuine';
  const match = fits === 'yes' ? `The claim "${claim}" fits what can be seen: ${because || shows}.` : fits === 'no' ? `The claim "${claim}" does not fit what can be seen: ${because || shows}.` : claim ? `The picture alone cannot show if "${claim}" is true${because ? `: ${because}` : ''}.` : '';
  const evidence = [...(record ? [`Record of the publisher: ${record.says}`] : []), `Seen: ${shows}`, ...(match ? [match] : []), ...signs.map((x) => `Odd detail: ${x}`), ...(data.findings as string[]).map((x) => `In the file: ${x}`)];
  const first = fits === 'no' || fits === 'yes' ? `${match} ${lead}` : `${lead}. ${match}`.trim().replace(/[.]$/, '');
  return { status: fits === 'no' ? 'claim_does_not_fit' : kind === 'undetermined' ? 'looked_at' : kind, verdict, confidence, claim: claim || null, claim_fits: fits, shows, odd_details: signs, text_in_image: words || null, evidence, summary: clean(`${first}. ${data.summary}`, 500), as_of, source: `${EYES}, which looked at the picture, and code that read the bytes of the file${record ? `; ${record.source}` : ''}`,
    answer: `${first}. The picture shows: ${shows}.${words ? ` Text in it: "${words}".` : ''} ${record ? `${record.says} ` : ''}${data.summary}${signs.length ? ` Odd details that a model points at: ${signs.join('; ')}. That is a reason to look closer, not a proof.` : ''} From the file: ${list(data.findings as string[])}. A good fake without a mark cannot be told apart this way: for that, find the first publication or ask for the original file.` };
}, { verdict: 'Inconclusive', confidence: 0, evidence: [], summary: null });

const NUMBERS = '@cf/baai/bge-m3';
/** The texts to turn into vectors: a JSON list, several quoted texts, or the one text after the request. */
export function texts(s: string): string[] {
  const at = s.indexOf('['), before = s.slice(0, Math.max(at, 0)).trim(); if (at >= 0 && /\][.\s]*$/.test(s) && (!before || /\bembeddings?\b|\bvectors?\b/i.test(before) && before.length < 160 || /^(?:please\s+)?(?:generate|create|make|compute|calculate|get|give|return|produce|embed|encode|convert|transform|turn|vectori[sz]e)\b/i.test(before))) try { const l: unknown = JSON.parse(s.slice(at, s.lastIndexOf(']') + 1)); if (Array.isArray(l) && l.length && l.every((x) => typeof x === 'string' && x.trim())) return l as string[]; } catch { /* no list */ }
  const lead = /^\s*(?:please\s+)?(?:generate|create|make|compute|calculate|get|give|return|produce|embed|encode|convert|transform|turn|vectori[sz]e|what)\b/i.test(s) || /[.!?:]\s*(?:please\s+)?(?:generate|create|make|compute|calculate|get|give|return|produce|embed)\b[^.?!]{0,60}\b(?:embeddings?|vectors?)\b/i.test(s); if (!lead && !/\b(?:encode|embed|vectori[sz]e|cosine|which (?:two|pair))\b/i.test(s.replace(/"[^"]*"|“[^”]*”|'[^']*'/g, ' '))) return [s.trim()];
  const quoted = [...s.matchAll(/"([^"]+)"|“([^”]+)”|(?<![\p{L}\p{N}])'([^']+)'(?![\p{L}\p{N}])/gu)].map((m) => (m[1] ?? m[2] ?? m[3])!.trim()).filter(Boolean); if (quoted.length) return quoted;
  const after = /^[^:\n]{3,200}:\s*([\s\S]+)$/.exec(s)?.[1]?.trim(); return [after || subject(s)];
}
/** "Which is closer to 'A': 'B' or 'C'?" gives A first and then the others. */
export const closer = (s: string): string[] | null => { if (!/\b(?:closer|closest|nearer|nearest|more (?:similar|alike|related)|most (?:similar|related)|better match|best match|rank)\b/i.test(s)) return null; const m = [...s.matchAll(/"([^"]+)"|“([^”]+)”|(?<![\p{L}\p{N}])'((?:[^']|'(?=[\p{L}\p{N}]))+)'(?![\p{L}\p{N}])/gu)].map((x) => (x[1] ?? x[2] ?? x[3])!.trim()).filter(Boolean); if (m.length < 3 || m.length > 8) return null;
  // "Is A or B closer to C?" has the measure at the end.
  const last = m.at(-1)!, before = (x: string, at: number) => /\b(?:to|than|with|as|of|for)\s*["“']$/i.test(s.slice(0, at)) && !!x; return before(last, s.lastIndexOf(last)) && !before(m[0]!, s.indexOf(m[0]!)) ? [last, ...m.slice(0, -1)] : m; };
export const embed = (q: { text: string }, ai: Ai | undefined): Promise<Answer> => quota(async () => {
  const said = input(q.text, 'question'), pick = closer(said), all = pick ?? texts(said), l = all.slice(0, 8), as_of = new Date().toISOString();
  const r = await run<{ data?: number[][] }>(ai, NUMBERS, { text: l }, 20), v = r.data ?? []; if (v.length !== l.length || v.some((x) => !Array.isArray(x) || x.length !== 1024 || x.some((n) => !Number.isFinite(n)) || !(Math.hypot(...x) > 0))) throw new UpstreamError(`${NUMBERS}: no usable vectors`);
  const unit = v.map((x) => { const n = Math.hypot(...x); return x.map((y) => Number((y / n).toFixed(6))); }), cos = unit.length > 1 ? unit.slice(1).map((x) => round(x.reduce((n, y, i) => n + y * unit[0]![i]!, 0), 4)) : [];
  const pairs = l.length <= 4 ? l.flatMap((_, i) => l.slice(i + 1).map((_x, k) => [i, i + 1 + k] as const)) : cos.map((_, i) => [0, i + 1] as const);
  const far = !pick && pairs.length > 1 ? pairs.map(([i, k]) => ({ i, k, c: round(unit[i]!.reduce((n, y, j) => n + y * unit[k]![j]!, 0), 4) })).sort((a, b) => b.c - a.c) : [], top = far.length && l.length <= 4 ? `${far[0]!.c - far[1]!.c < 0.02 ? 'Too close to call between the first two pairs' : `The nearest pair is "${clean(l[far[0]!.i]!, 80)}" and "${clean(l[far[0]!.k]!, 80)}"`}, with a cosine of ${far[0]!.c}. ` : '';
  // Who asks for "every vector" can read only the text of the answer. Three vectors are about 20,000 characters.
  const whole = l.length <= 3 && /\b(?:complete|full|entire|whole|all|every|each|return(?:ing)?|provide|numerical)\b[^.?!]{0,40}\b(?:vectors?|arrays?|embeddings|numbers|dimensions|values)\b/i.test(said.replace(/"[^"]*"|“[^”]*”|(?<!\w)'[^']*'(?!\w)/g, ' '));
  const best = pick ? cos.map((c, i) => ({ c, t: l[i + 1]! })).sort((a, b) => b.c - a.c) : [], win = best.length ? `${best[0]!.c - best[1]!.c < 0.02 ? 'Too close to call' : `"${clean(best[0]!.t, 120)}" is closer to "${clean(l[0]!, 120)}"`}. Cosine: ${best.map((x) => `"${clean(x.t, 80)}" ${x.c}`).join(', ')}. ` : '';
  return { status: 'embedded', model: 'BAAI/bge-m3', dimensions: 1024, normalized: true, count: l.length, inputs: l.map((t) => clean(t, 120)), embedding: unit[0], embeddings: unit, similarity_to_first: cos, as_of, source: `${NUMBERS} (MIT license), dense vector, scaled to length 1`,
    answer: `${win}${top}${l.length} text${l.length === 1 ? '' : 's'} as ${l.length === 1 ? 'a vector' : 'vectors'} of 1024 numbers with BAAI/bge-m3, scaled to length 1, so the dot product is the cosine. ${l.map((t, i) => `"${clean(t, 80)}" begins with [${unit[i]!.slice(0, 8).join(', ')}, …]`).join('; ')}. All 1024 numbers of each text are in the field "embeddings" of this same reply${whole ? ', and, rounded to 3 places, at the end of this text' : ''}.${cos.length ? ` ${pairs.length > 1 ? 'All pairs, from the nearest to the farthest' : 'Cosine'}: ${pairs.map(([i, k]) => ({ i, k, c: round(unit[i]!.reduce((n, y, j) => n + y * unit[k]![j]!, 0), 4) })).sort((a, b) => b.c - a.c).map(({ i, k, c }, n) => `${pairs.length > 1 ? `${n + 1}. ` : ''}"${clean(l[i]!, 50)}" and "${clean(l[k]!, 50)}" ${c}`).join('; ')}. A high cosine shows a near subject and not an equal meaning: texts that differ only by a "not" or a number can come very near.` : ''}${all.length > 8 ? ` You sent ${all.length} texts, and we took the first 8.` : ''} Compare it only with vectors of the same model.${whole ? ` ${l.map((t, i) => `Vector ${i + 1}, "${clean(t, 80)}": [${unit[i]!.map((x) => Number(x.toFixed(3))).join(',')}]`).join(' ')}` : ''}` };
}, { embedding: null, embeddings: null });
