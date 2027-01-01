import { InputError, UpstreamError, clean, type Answer } from './errors.ts';
import { seal } from './seal.ts';
import { list } from './get.ts';
import { target } from './health.ts';

/*
 * What a media file says about itself: camera data, editing programs, the mark of a generator, content credentials and the tables of the last JPEG save.
 * It reads bytes and not the picture. A file without marks is not real because of that, and the answer says so.
 */
const MAX = 3_000_000;
export type Load = (url: string) => Promise<{ bytes: Uint8Array; type: string; cut: boolean } | { problem: string }>;
/** The first link in a text. "(see https://a.com/b)" ends at the bracket that was opened outside, and "photo(1).png" does not. */
export function linkIn(text: string): string | null {
  const raw = /https?:\/\/[^\s<>"'\]]+/i.exec(text)?.[0] ?? ''; let deep = 0, end = 0;
  for (; end < raw.length; end++) { if (raw[end] === '(') deep++; else if (raw[end] === ')' && --deep < 0) break; }
  return raw.slice(0, end).replace(/[.,;:!?*]+$/, '') || null;
}
/** The page about a file on Wikimedia is not the file. */
export const original = (url: string) => url.replace(/^(https:\/\/(?:commons\.wikimedia|[a-z-]{2,12}\.wikipedia)\.org\/wiki\/)File:/i, '$1Special:FilePath/');
export const load: Load = async (url) => {
  let u = target(original(url)); const signal = AbortSignal.timeout(15000);
  for (let hop = 0; hop < 6; hop++) {
    const res = await fetch(u.href, { redirect: 'manual', signal, headers: { 'user-agent': 'false-green-checks/1.0 (+https://github.com/Masashi-Ono0611/ton-landing-check)', accept: 'image/*,video/*,audio/*,*/*;q=0.5' } }), to = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && to) { await res.body?.cancel(); u = target(new URL(to, u).href); continue; }
    if (!res.ok || !res.body) return { problem: `the server answered ${res.status}` };
    const reader = res.body.getReader(), parts: Uint8Array[] = []; let n = 0, cut = false;
    for (;;) { const { done, value } = await reader.read(); if (done) break; const keep = value.subarray(0, MAX - n); parts.push(keep); n += keep.length; if (keep.length < value.length) { cut = true; await reader.cancel(); break; } }
    const bytes = new Uint8Array(n); let at = 0; for (const p of parts) { bytes.set(p, at); at += p.length; }
    return { bytes, type: res.headers.get('content-type') ?? '', cut };
  }
  return { problem: 'too many redirects' };
};
const latin = (b: Uint8Array, a = 0, z = b.length) => { let s = ''; for (let i = a; i < Math.min(z, b.length); i += 8192) s += String.fromCharCode(...b.subarray(i, Math.min(i + 8192, z))); return s; };
type Facts = { /** The chunks of a WebP file. */ parts?: string[]; color?: string; kind?: string; format: string; size: string | null; tags: Record<string, string>; gps: boolean; at?: string; exif: boolean; /** The second directory of the EXIF block, which holds a small preview: its size in bytes, 0 for a directory without a picture, null for none. */ thumb?: number | null; c2pa: boolean; ai: string | null; notes: string[]; quality: number | null; density: string | null; jfif?: string };
/** The numbers of the EXIF standard (CIPA DC-008). */
const PROGRAM: Record<string, string> = { 1: 'manual', 2: 'normal program', 3: 'aperture priority', 4: 'shutter priority', 5: 'creative program', 6: 'action program', 7: 'portrait mode', 8: 'landscape mode' }, METER: Record<string, string> = { 1: 'average', 2: 'center-weighted average', 3: 'spot', 4: 'multi-spot', 5: 'pattern', 6: 'partial' };
/** What a viewer must do with the stored picture (EXIF tag 274). */
const TURN: Record<string, string> = { 1: 'the picture is stored upright, and a viewer must not turn it', 2: 'a viewer must mirror it from left to right', 3: 'a viewer must turn it by 180 degrees', 4: 'a viewer must mirror it from top to bottom', 5: 'a viewer must mirror it from left to right and then turn it by 90 degrees to the left (270 degrees clockwise)', 6: 'a viewer must turn the stored picture by 90 degrees clockwise (to the right)', 7: 'a viewer must mirror it from left to right and then turn it by 90 degrees clockwise', 8: 'a viewer must turn the stored picture by 90 degrees to the left (270 degrees clockwise)' };
const TAGS: Record<number, string> = { 0x10f: 'make', 0x110: 'model', 0x112: 'orientation', 0x131: 'software', 0x132: 'modified', 0x9003: 'taken', 0x9004: 'digitized', 0x13b: 'artist', 0x8298: 'copyright', 0x829a: 'exposure', 0x8827: 'iso', 0x829d: 'aperture', 0x9209: 'flash', 0x8822: 'program', 0x9207: 'metering', 0x920a: 'focal', 0xa001: 'space', 0xa408: 'contrast', 0xa409: 'saturation', 0xa40a: 'sharpness', 0xa404: 'zoom', 0xa405: 'focal35', 0xa434: 'lens', 0xa002: 'width', 0xa003: 'height', 0xa403: 'white_balance', 0x9204: 'bias', 0x9010: 'offset' };
/** The camera block (EXIF), which is a small TIFF file. */
export function exif(b: Uint8Array, f: Facts) {
  if (b.length < 14) return; const d = new DataView(b.buffer, b.byteOffset, b.byteLength), le = b[0] === 0x49, u16 = (i: number) => (i + 2 <= b.length ? d.getUint16(i, le) : 0), u32 = (i: number) => (i + 4 <= b.length ? d.getUint32(i, le) : 0);
  if (u16(2) !== 42) return; f.exif = true;
  // Degrees, minutes and seconds stand as three fractions, and N, S, E or W beside them.
  const spot = (g: number): string | null => {
    const ref: Record<number, string> = {}, deg: Record<number, number> = {}; let high: number | null = null, below = false, named = false;
    for (let i = 0, n = Math.min(u16(g), 40); i < n; i++) {
      const e = g + 2 + i * 12, tag = u16(e), p = u32(e + 8);
      if ((tag === 1 || tag === 3) && e + 9 <= b.length) ref[tag] = String.fromCharCode(b[e + 8]!);
      if (tag === 5) { below = b[e + 8] === 1; named = true; } if (tag === 6 && u16(e + 2) === 5) { const y = u32(p + 4); if (y) high = u32(p) / y; }
      if ((tag === 2 || tag === 4) && u16(e + 2) === 5 && u32(e + 4) === 3) { const v = [0, 8, 16].map((o) => { const y = u32(p + o + 4); return y ? u32(p + o) / y : o === 16 && u32(p + o) === 0 ? 0 : NaN; }); deg[tag] = v[0]! + v[1]! / 60 + v[2]! / 3600; }
    }
    const lat = deg[2], lon = deg[4]; if (lat === undefined || lon === undefined || !(lat <= 90) || !(lon <= 180) || !/^[NS]$/.test(ref[1] ?? '') || !/^[EW]$/.test(ref[3] ?? '') || (!lat && !lon)) return null;
    if (Number.isNaN(lat + lon)) return null;
    return `${lat.toFixed(5)}° ${ref[1]}, ${lon.toFixed(5)}° ${ref[3]}, ${high !== null && high < 20_000 ? `altitude ${Number(high.toFixed(1))} m ${below ? 'below' : 'above'} sea level` : named ? 'and a mark for the altitude but no altitude value' : 'no altitude'}`;
  };
  const dir = (at: number, deep: number) => {
    if (deep > 3 || at < 8 || at + 2 > b.length) return;
    for (let i = 0, n = Math.min(u16(at), 200); i < n; i++) {
      const e = at + 2 + i * 12, tag = u16(e), type = u16(e + 2), count = u32(e + 4), name = TAGS[tag];
      if (tag === 0x8769) dir(u32(e + 8), deep + 1); else if (tag === 0x8825) { const g = u32(e + 8); f.gps = g > 0 && u16(g) > 1; if (f.gps) f.at = spot(g) ?? undefined; }
      else if (name && type === 2) { const p = count > 4 ? u32(e + 8) : e + 8, v = clean(latin(b, p, p + Math.min(count, 120)).replace(/\0[\s\S]*$/, ''), 80); if (v) f.tags[name] = v; }
      else if (name && (type === 3 || type === 4)) f.tags[name] = String(type === 3 ? u16(e + 8) : u32(e + 8));
      else if (name && type === 10) { const p = u32(e + 8), y = u32(p + 4) | 0; if (y) f.tags[name] = String(Math.round((u32(p) | 0) / y * 1e5) / 1e5); }
      else if (name && type === 5) { const p = u32(e + 8), y = u32(p + 4); if (y) f.tags[name] = String(Math.round(u32(p) / y * 1e5) / 1e5); }
    }
  };
  dir(u32(4), 0);
  // The first directory ends with the place of the next one (IFD1). There the tags 0x201 and 0x202 give the start and the length of the preview.
  const first = u32(4), link = first + 2 + u16(first) * 12, next = first >= 8 && link + 4 <= b.length ? u32(link) : undefined; if (next === undefined) return; if (!next) { f.thumb = null; return; } if (next < 8 || next + 2 > b.length) return;
  let start = 0, size = 0; for (let i = 0, n = Math.min(u16(next), 60); i < n; i++) { const e = next + 2 + i * 12, tag = u16(e); if (tag === 0x201 || tag === 0x111) start = u32(e + 8); if (tag === 0x202 || tag === 0x117) size = u16(e + 2) === 3 ? u16(e + 8) : u32(e + 8); } f.thumb = start > 0 && size > 0 && start + size <= b.length ? size : 0;
}
const GEN = /\b(midjourney|dall[-· ]?e|stable diffusion|sdxl|comfyui|automatic1111|invokeai|novelai|firefly|imagen|flux(?:\.1)?(?=\b.*\b(?:dev|schnell|pro))|leonardo\.ai|ideogram|chatgpt|gpt-4o|gpt-image|sora|runway|elevenlabs|suno|udio|made with google ai|google ai|gemini)\b/i;
const EDIT = /\b(photoshop|lightroom|gimp|darktable|rawtherapee|imagemagick|digikam|dxo|on1|photos? editor|affinity|pixelmator|snapseed|facetune|picsart|canva|paint\.net|capture one|luminar|premiere|after effects|davinci|final cut|capcut|audacity|adobe audition|krita|inkscape)\b/i;
/** The text blocks of XMP: programs, history and the kind of source that the IPTC defines. */
function xmp(t: string, f: Facts) {
  // A program can keep the camera fields in the XMP block alone.
  for (const [key, name] of [['DigitalZoomRatio', 'zoom'], ['FocalLengthIn35mmFilm', 'focal35'], ['FocalLength', 'focal']] as const) { const v = new RegExp(`\\bexif:${key}(?:=["']|>)\\s*(\\d{1,7})(?:/(\\d{1,7}))?\\s*["'<]`).exec(t), n = v ? Number(v[1]) / Number(v[2] ?? 1) : NaN; if (Number.isFinite(n)) f.tags[name] ??= String(Math.round(n * 1e5) / 1e5); }
  const tool = /xmp:CreatorTool(?:>|=")([^<"]{2,80})/.exec(t)?.[1]; if (tool && !f.tags.software) f.tags.software = clean(tool, 80); else if (tool && tool !== f.tags.software) f.tags.creator_tool = clean(tool, 80);
  const kind = /digitalsourcetype\/(\w+)/i.exec(t)?.[1]; if (kind) f.tags.source_type = clean(kind, 60);
  if (kind && /trainedAlgorithmicMedia/i.test(kind)) f.ai ??= /composite/i.test(kind) ? 'the IPTC mark "composite with trained algorithmic media"' : 'the IPTC mark "trained algorithmic media", which means that an AI made it';
  const steps = (t.match(/stEvt:action/g) ?? []).length; if (steps > 1) f.notes.push(`an editing history with ${steps} steps`);
}
export function read(b: Uint8Array): Facts | null {
  const f: Facts = blank();
  // A file that ends in the middle of a field gives what was read until there.
  try { return parse(b, f); } catch (e) { if (!(e instanceof RangeError)) throw e; if (!f.format) return null; f.notes.push('the file is incomplete or damaged'); return f; }
}
const blank = (): Facts => ({ format: '', size: null, tags: {}, gps: false, exif: false, c2pa: false, ai: null, notes: [], quality: null, density: null });
function parse(b: Uint8Array, f: Facts): Facts | null {
  const d = new DataView(b.buffer, b.byteOffset, b.byteLength), head = latin(b, 0, 16);
  if (b[0] === 0xff && b[1] === 0xd8) {
    f.format = 'JPEG';
    for (let i = 2; i + 4 < b.length && b[i] === 0xff;) {
      const m = b[i + 1]!, n = d.getUint16(i + 2), at = i + 4, end = Math.min(i + 2 + n, b.length); if (m === 0xda || n < 2) break;
      const start = latin(b, at, Math.min(at + 34, end));
      if (m === 0xe0 && start.startsWith('JFIF\0') && end - at >= 12) { const unit = b[at + 7]!, n = d.getUint16(at + 8); f.jfif = `JFIF version ${b[at + 5]}.${String(b[at + 6]).padStart(2, '0')}, density unit ${unit} (${['no unit, only the shape of a dot', 'dots per inch', 'dots per centimetre'][unit] ?? 'not a known code'}), horizontal density ${n}, vertical density ${d.getUint16(at + 10)}`; f.density = unit && n > 1 ? `${unit === 2 ? Math.round(n * 2.54) : n} dots per inch` : 'no physical unit, only the shape of a dot'; }
      if (m === 0xe1 && start.startsWith('Exif\0\0')) exif(b.subarray(at + 6, end), f); else if (m === 0xe1 && start.startsWith('http://ns.adobe.com/')) xmp(latin(b, at, end), f);
      else if (m === 0xeb && /jumb|JP/.test(start)) { f.c2pa ||= /c2pa/.test(latin(b, at, end)); credentials(latin(b, at, end), f); } else if (m === 0xed && start.startsWith('Photoshop')) f.notes.push('a data block that Adobe programs write');
      else if (m === 0xfe) f.tags.comment = clean(latin(b, at, Math.min(end, at + 100)), 80);
      else if (m === 0xdb && f.quality === null && end - at >= 65 && b[at]! >> 4 === 0) { // the first value of the standard table is 16 at quality 50
        let sum = 0; for (let k = 1; k <= 64; k++) sum += b[at + k]!; const s = sum / 3688 * 100; f.quality = Math.max(1, Math.min(100, Math.round(s <= 100 ? (200 - s) / 2 : 5000 / s))); }
      else if (m >= 0xc0 && m <= 0xc2) f.size = `${d.getUint16(at + 3)}x${d.getUint16(at + 1)}`;
      i += 2 + n;
    }
  } else if (head.startsWith('\x89PNG')) {
    f.format = 'PNG';
    for (let i = 8; i + 12 <= b.length;) {
      const n = d.getUint32(i), kind = latin(b, i + 4, i + 8), end = Math.min(i + 8 + n, b.length), at = i + 8;
      if (kind === 'iCCP') f.color = `an ICC colour profile named "${clean(latin(b, at, Math.min(end, at + 80)).split('\0')[0]!, 60)}"`; else if (kind === 'sRGB') f.color = f.color && !/^only a gamma/.test(f.color) ? f.color : 'the mark for the colour space sRGB'; else if (kind === 'cICP') f.color = f.color && !/^only a gamma/.test(f.color) ? f.color : 'a mark for the colour space (cICP)'; else if (kind === 'gAMA') f.color ??= 'only a gamma value, and no colour profile';
      if (kind === 'pHYs') f.density = b[at + 8] === 1 ? `${Math.round(d.getUint32(at) * 0.0254)} dots per inch` : 'no physical unit, only the shape of a dot';
      if (kind === 'IHDR') { f.tags.interlace = b[at + 12] === 1 ? 'interlaced (method 1, Adam7)' : b[at + 12] === 0 ? 'not interlaced (method 0 in the IHDR header)' : `interlace method ${b[at + 12]}, which the standard does not know`; f.size = `${d.getUint32(at)}x${d.getUint32(at + 4)}`; const t = b[at + 9]!, WHAT: Record<number, string> = { 0: 'grey, without an alpha channel', 2: 'red, green and blue, without an alpha channel', 3: 'a palette, without an alpha channel', 4: 'grey with an alpha channel', 6: 'red, green, blue and an alpha channel' }; if (WHAT[t]) f.kind = `PNG colour type ${t} at ${b[at + 8]} bits: ${WHAT[t]}`; } if (kind === 'tRNS' && f.kind && !/a transparency part/.test(f.kind)) f.kind += ', but with a transparency part (tRNS)'; if (kind === 'caBX') { f.c2pa = true; credentials(latin(b, at, end), f); } if (kind === 'eXIf') exif(b.subarray(at, end), f);
      if (kind === 'tEXt' || kind === 'iTXt') { const t = latin(b, at, end), key = t.split('\0')[0]!, v = kind === 'iTXt' ? t.slice(key.length + 3).split('\0').slice(2).join(' ') : t.slice(key.length + 1); if (/^XML:com\.adobe\.xmp/.test(key)) xmp(t, f); else if (/^(parameters|prompt|workflow|sd-metadata|invokeai_metadata|Dream)$/i.test(key)) f.ai ??= `the block "${key}", in which an image generator keeps its prompt and settings`; else if (/^(software|source|author|title|description|comment|creation time)$/i.test(key)) f.tags[key.toLowerCase().replace(' ', '_')] = clean(v, 80); }
      if (kind === 'IEND') break; i += 12 + n;
    }
  } else if (head.startsWith('RIFF') && /WEBP|WAVE/.test(head)) {
    f.format = head.includes('WEBP') ? 'WebP' : 'WAV';
    for (let i = 12; i + 8 <= b.length;) { const kind = latin(b, i, i + 4), n = d.getUint32(i + 4, true), at = i + 8, end = Math.min(at + n, b.length);
      if (kind === 'EXIF') exif(b.subarray(latin(b, at, at + 6) === 'Exif\0\0' ? at + 6 : at, end), f); if (kind === 'XMP ') xmp(latin(b, at, end), f); if (kind === 'C2PA') { f.c2pa = true; credentials(latin(b, at, end), f); }
      if (f.format === 'WebP') (f.parts ??= []).push(kind.trim()); if (kind === 'ICCP') f.color = 'an ICC colour profile'; if (kind === 'VP8 ' && !f.size && at + 10 <= b.length && b[at + 3] === 0x9d && b[at + 4] === 1 && b[at + 5] === 0x2a) f.size = `${d.getUint16(at + 6, true) & 0x3fff}x${d.getUint16(at + 8, true) & 0x3fff}`;
      if (kind === 'VP8L' && !f.size && at + 5 <= b.length && b[at] === 0x2f) { const w = d.getUint32(at + 1, true); f.size = `${(w & 0x3fff) + 1}x${((w >>> 14) & 0x3fff) + 1}`; }
      if (kind === 'VP8X') f.size = `${1 + (d.getUint32(at + 4, true) & 0xffffff)}x${1 + (d.getUint32(at + 6, true) >>> 8)}`; if (kind === 'fmt ') f.size = `${d.getUint32(at + 4, true)} Hz, ${d.getUint16(at + 2, true)} channel`; if (kind === 'LIST') { const s = /ISFT[\s\S]{4}([\x20-\x7e]{2,60})/.exec(latin(b, at, Math.min(end, at + 2000)))?.[1]; if (s) f.tags.software = clean(s, 60); }
      if (kind === 'bext') f.notes.push('a broadcast block of a recorder'); i = at + n + (n % 2); }
  } else if (/^GIF8[79]a/.test(head)) { f.format = 'GIF'; f.size = `${d.getUint16(6, true)}x${d.getUint16(8, true)}`; }
  else if (head.slice(4, 8) === 'ftyp') {
    const brand = head.slice(8, 12).trim(), t = latin(b); f.format = /heic|heix|mif1/.test(brand) ? 'HEIC' : /avif/.test(brand) ? 'AVIF' : /M4A/.test(brand) ? 'M4A audio' : /qt/.test(brand) ? 'QuickTime video' : 'MP4 video';
    f.c2pa = /c2pa/.test(t); credentials(f.c2pa ? t : '', f); xmp(t, f); const at = t.indexOf('mvhd'); if (at > 0) { const v = b[at + 4] === 1 ? Number(d.getBigUint64(at + 8)) : d.getUint32(at + 8); if (v > 2082844800) f.tags.created = new Date((v - 2082844800) * 1000).toISOString().slice(0, 19).replace('T', ' '); }
    const e = /(Lavf[\d.]+|HandBrake [\d.]+)/.exec(t)?.[1]; if (e) f.tags.software ??= e; const make = /com\.apple\.quicktime\.(?:make|model)/.test(t); if (make) f.notes.push('camera fields of an Apple device'); const x = t.indexOf('Exif\0\0'); if (x > 0) exif(b.subarray(x + 6, Math.min(b.length, x + 60000)), f);
  } else if (head.startsWith('ID3') || (b[0] === 0xff && (b[1]! & 0xe0) === 0xe0)) { f.format = 'MP3'; const e = /(Lavf[\d.]+|LAME ?[\d.]+)/.exec(latin(b, 0, 6000))?.[1]; if (e) f.tags.software = e; }
  else if (head.startsWith('fLaC') || head.startsWith('OggS')) f.format = head.startsWith('fLaC') ? 'FLAC' : 'Ogg'; else if (head.startsWith('\x1aE\xdf\xa3')) f.format = 'WebM video'; else return null;
  // Only a field that names the program: a photo with the title "Airport runway" is not made by Runway.
  for (const v of [f.tags.software, f.tags.creator_tool, f.tags.credential_maker]) { const g = GEN.exec(v ?? ''); if (g) f.ai ??= `the name "${clean(g[0], 40)}" in the data of the file`; }
  return f;
}
/** Content credentials (C2PA): who the maker says it is. The hashes and the signature are checked in seal.ts. */
function credentials(t: string, f: Facts) {
  if (!t) return; xmp(t, f); const maker = /claim_generator(?:_info)?[\s\S]{1,40}?((?:OpenAI|Adobe|Google|Microsoft|Midjourney|Leica|Nikon|Sony|Canon|Samsung|Truepic|ChatGPT|GPT|DALL)[\x20-\x7e]{0,40})/.exec(t)?.[1]; if (maker) f.tags.credential_maker = clean(maker, 50);
  if (/c2pa\.(?:edited|color_adjustments|cropped|filtered)/.test(t) && !f.notes.includes('an edit in the content credentials')) f.notes.push('an edit in the content credentials');
}
/** The time in a camera block, which has no zone. A camera can write both times some seconds apart. */
const moment = (s: string) => Date.parse(`${s.slice(0, 10).replaceAll(':', '-')}T${s.slice(11, 19)}Z`);
const day = (s?: string) => /^(\d{4})[:-](\d\d)[:-](\d\d)/.exec(s ?? '')?.slice(1).join('-') ?? null;
/** A credential that we could check as a whole: only a JPEG that was read to its end. */
export async function media(q: { media_url: string }, get: Load = load): Promise<Answer> {
  const said = clean(q.media_url, 2500), bare = /^(?:File:)?([^:\/\\<>[\]{}|#?%]{1,200}\.(?:jpe?g|png|gif|webp|tiff?|webm|og[gva]|opus|mp3|wav|flac))$/i.exec(said)?.[1]?.trim() ?? null,
    url = linkIn(said) ?? (/^[\w-]+(\.[\w-]+)+\/\S+$/.test(said) ? said : bare ? `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(bare.replace(/ /g, '_'))}` : null), base = { as_of: new Date().toISOString(), source: 'The bytes of the file, read now by code; no look at the picture and no listening' };
  const none = (status: string, why: string): Answer => ({ ...base, status, verdict: 'not_analysed', findings: [], confidence: null, summary: why, answer: why });
  if (!url) return none('no_media', 'Not analysed: there is no link to an image, audio or video file. Forensics needs the file itself, best the original and not a copy from a chat.');
  target(url); let got: Awaited<ReturnType<Load>>;
  try { got = await get(url); } catch (e) { if (e instanceof InputError) throw e; if (e instanceof UpstreamError) throw e; got = { problem: 'the server did not answer in time' }; }
  if ('problem' in got && bare && /\b404\b/.test(got.problem)) return none('no_media', `Not analysed: "${clean(bare, 100)}" is only a name of a file, and Wikimedia Commons gave us no file with this name (${got.problem}). Give the link to the file, best to the original.`);
  if ('problem' in got) return none('file_not_available', `Not analysed: we could not get the file, ${got.problem}. This says nothing about the media.`);
  const f = got.bytes.length > 12 ? read(got.bytes) : null;
  if (!f) return none('not_media', `Not analysed: the link gives ${clean(got.type, 40) || 'an unknown type'}, and not an image, audio or video format that we read. Give the direct link to the file.`);
  const lock = f.c2pa && f.format === 'JPEG' && !got.cut ? await seal(got.bytes) : null, by = lock?.signer ? `, signed by "${clean(lock.signer, 60)}"` : '';
  const claimed = /\b(20\d\d|19\d\d)-(\d\d)-(\d\d)\b/.exec(said.replace(url, ''))?.[0] ?? null, taken = day(f.tags.taken ?? f.tags.created), changed = day(f.tags.modified), soft = [f.tags.software, f.tags.creator_tool].filter(Boolean).join(' '), edit = EDIT.exec(soft)?.[0] ?? null, camera = (f.tags.make && f.tags.model?.toLowerCase().startsWith(f.tags.make.toLowerCase()) ? f.tags.model : [f.tags.make, f.tags.model].filter(Boolean).join(' ')) || null;
  const gap = f.tags.taken && f.tags.modified && /^\d{4}:/.test(f.tags.taken) && moment(f.tags.modified) - moment(f.tags.taken) > 60_000, before = f.tags.taken && f.tags.modified && /^\d{4}:/.test(f.tags.modified) && f.tags.modified < f.tags.taken, off = claimed && taken && claimed !== taken, sized = f.tags.width && f.tags.height && f.size && !/Hz/.test(f.size) && ![`${f.tags.width}x${f.tags.height}`, `${f.tags.height}x${f.tags.width}`].includes(f.size);
  const part = got.cut ? ' in the part that we read, the first 3 MB' : '';
  const gps = f.gps ? f.at ? `GPS position ${f.at}` : 'a GPS block, but no position in it that we could read' : /^(?:JPEG|PNG|WebP)$/.test(f.format) ? `no GPS position${part}` : /\b(?:gps|geotag\w*|location|coordinates?)\b/i.test(said.replace(url, ' ')) ? `no GPS position that we know how to read in a file of this kind (${f.format})` : '';
  const findings = [
    `format ${f.format}${f.format === 'WebP' ? ' (a RIFF container)' : ''}${f.size ? `, ${f.size}` : ''}, ${got.cut ? 'more than ' : ''}${Math.round(got.bytes.length / 1024)} KB`, ...(f.ai ? [`mark of a generator: ${f.ai}`] : []), ...(f.c2pa ? [`content credentials (C2PA) are inside${f.tags.credential_maker ? `, made by ${f.tags.credential_maker}` : ''}${lock?.state === 'intact' ? `${by}. We calculated the hashes and the signature: they fit, so nothing was changed after signing` : lock?.state === 'broken' ? `${by}. We calculated the hashes and the signature: they do not fit, because ${lock.why}` : `; we did not check their signature${lock ? `, because ${lock.why}` : ''}`}`] : [`no content credentials (C2PA)${part}`]),
    ...(camera ? [`camera ${camera}${f.tags.exposure ? `, exposure ${f.tags.exposure} s` : ''}${f.tags.aperture ? `, aperture f/${f.tags.aperture}` : ''}${f.tags.iso ? `, ISO ${f.tags.iso}` : ''}${f.tags.focal ? `, focal length ${f.tags.focal} mm` : ''}${f.tags.flash === undefined ? '' : `, the flash ${Number(f.tags.flash) & 1 ? 'fired' : 'did not fire'}`}${PROGRAM[f.tags.program ?? ''] ? `, exposure program ${PROGRAM[f.tags.program!]}` : ''}${METER[f.tags.metering ?? ''] ? `, metering mode ${METER[f.tags.metering!]}` : ''}`] : [f.exif ? 'a data block (EXIF), but no camera in it' : `no camera data${part}`]), ...(gps ? [gps] : []), ...(taken ? [`time of capture ${f.tags.taken ? `${f.tags.taken} (the EXIF field DateTimeOriginal)` : `not given as such, only a time of creation: ${f.tags.created}`}`] : [`no time of capture${part}${f.format === 'JPEG' ? ' (no EXIF field DateTimeOriginal)' : ''}`]),
    ...(TURN[f.tags.orientation ?? ''] && (f.tags.orientation !== '1' || /\b(?:orient\w*|sideways|rotat\w*|upside)\b/i.test(said)) ? [`orientation tag ${f.tags.orientation}: ${TURN[f.tags.orientation!]}`] : /\b(?:orient\w*|sideways|rotat\w*)\b/i.test(said) && f.tags.orientation !== undefined && !TURN[f.tags.orientation] ? [`orientation tag ${f.tags.orientation}, which is not one of the valid values 1 to 8, so a viewer should ignore it`] : /\b(?:orient\w*|sideways|rotat\w*)\b/i.test(said) && f.format === 'JPEG' ? [`no orientation tag${part}, so a viewer shows the picture as it is stored`] : []),
    ...(/\b(?:thumbnails?|previews?|IFD1|IFD 1)\b/i.test(said) ? [f.thumb ? `an embedded EXIF thumbnail (IFD1) of ${f.thumb.toLocaleString('en-US')} bytes` : f.thumb === 0 ? 'a second EXIF directory (IFD1), but no complete thumbnail in it' : f.thumb === null ? 'no embedded EXIF thumbnail: the EXIF block has no second directory (IFD1)' : f.exif ? 'an EXIF block whose second directory (IFD1) could not be read, so we do not say if it has a thumbnail' : `no EXIF block${part}, so no EXIF thumbnail`] : []),
    ...(f.kind && /\balpha\b|\btransparen\w*|\bopaque\b|\bcolou?r type\b/i.test(said) ? [`${f.kind}${/[46] at/.test(f.kind) ? ', so it can hold transparent pixels (we did not read the pixels, so we do not say that it has some)' : ''}`] : []),
    ...(f.tags.interlace && /\binterlac\w*|\bAdam7\b|\bprogressive\b/i.test(said) ? [f.tags.interlace] : []),
    ...(f.color ? [`colour: ${f.color}`] : /^(?:PNG|WebP)$/.test(f.format) && /\bcolou?r[- ](?:profile|space|management)\b|\bICC\b/i.test(said) ? [`no colour profile and no mark for a colour space${part}`] : []),
    ...(f.exif && /\b(?:contrast|saturation|sharpness|colou?r space)\b/i.test(said) ? ([['space', 'ColorSpace', /\bcolou?r space\b/i, { 1: 'sRGB', 65535: 'uncalibrated' }], ['contrast', 'Contrast', /\bcontrast\b/i, { 0: 'normal', 1: 'soft', 2: 'hard' }], ['saturation', 'Saturation', /\bsaturation\b/i, { 0: 'normal', 1: 'low', 2: 'high' }], ['sharpness', 'Sharpness', /\bsharpness\b/i, { 0: 'normal', 1: 'soft', 2: 'hard' }]] as [string, string, RegExp, Record<string, string>][]).filter(([, , r]) => r.test(said)).map(([k, field, , names]) => (f.tags[k] === undefined ? `no EXIF field ${field}${part}` : `EXIF field ${field} ${f.tags[k]}${names[f.tags[k]!] ? ` (${names[f.tags[k]!]})` : ''}`)) : []),
    ...((f.exif || f.tags.zoom) && /\b(?:digital (?:zoom|enlargement)|zoom ratio)\b/i.test(said) ? [f.tags.zoom === undefined ? `no digital zoom field (DigitalZoomRatio) in the camera data${part}, so the file does not say if the picture was enlarged by the camera` : `digital zoom ratio ${f.tags.zoom}${f.tags.zoom === '0' || f.tags.zoom === '1' ? ', which means that no digital zoom was used' : ''}`] : []),
    ...((f.exif || f.tags.focal || f.tags.focal35) && /\bfocal length\b|\b35[- ]?mm\b/i.test(said) ? [f.tags.focal === undefined ? `no focal length field (FocalLength)${part}` : camera ? '' : `focal length ${f.tags.focal} mm`, f.tags.focal35 === undefined || f.tags.focal35 === '0' ? `no focal length for 35 mm film (FocalLengthIn35mmFilm)${part}` : `focal length for 35 mm film ${f.tags.focal35} mm`].filter(Boolean) : []),
    ...(f.exif && /\bwhite balance\b/i.test(said) ? [f.tags.white_balance === undefined ? `no white balance field${part}` : `white balance field ${f.tags.white_balance}${f.tags.white_balance === '0' ? ' (automatic)' : f.tags.white_balance === '1' ? ' (set by hand)' : ''}`] : []), ...(f.exif && /\bexposure (?:bias|compensation|correction)\b/i.test(said) ? [f.tags.bias === undefined ? `no exposure bias field${part}` : `exposure bias ${f.tags.bias} EV`] : []),
    ...(f.parts && /\bloss(?:y|less)\b|\bEXIF\b|\bXMP\b|\bchunks?\b|\bcompress\w*\b|\bencod\w*\b/i.test(said) ? [`compression ${f.parts.includes('ANMF') ? 'not read, because the file is an animation' : f.parts.includes('VP8L') ? 'lossless (a VP8L chunk)' : f.parts.includes('VP8') ? `lossy (a VP8 chunk${f.parts.includes('ALPH') ? ', with a separate ALPH chunk for transparency' : ''})` : 'not found'}`, `${f.parts.includes('EXIF') ? 'an EXIF chunk' : `no EXIF chunk${part}`} and ${f.parts.includes('XMP') ? 'an XMP chunk' : `no XMP chunk${part}`}`] : []),
    ...(f.jfif && /\bJFIF\b|\bdensity\b/i.test(said) ? [`${f.jfif}`] : []), ...(f.density ? [`print resolution in the file: ${f.density}`] : (f.format === 'PNG' || (f.format === 'JPEG' && !f.exif)) && /\b(?:dpi|ppi|density|resolution|print\w*)\b/i.test(said) ? [`no print resolution in the ${f.format === 'PNG' ? 'PNG file (no pHYs part)' : 'header of the JPEG (JFIF)'}`] : []), ...(soft ? [`last program ${clean(soft, 90)}`] : /\b(?:software|program|application|tool|created it|made it)\b/i.test(said) ? [`no name of a program${part}`] : []), ...(gap ? [`saved again on ${f.tags.modified}, after the capture`] : []), ...(before ? [`the time of the last change, ${f.tags.modified}, is before the time of capture, so one of them is wrong`] : []), ...(sized ? [`the camera data says ${f.tags.width}x${f.tags.height}, but the picture is ${f.size}: cropped or made smaller`] : []), ...(off ? [`the claimed date ${claimed} is not the date in the file, ${taken}`] : claimed && taken ? [`the claimed date fits the date in the file`] : claimed ? [`the claimed date ${claimed} cannot be compared, the file has no date`] : []),
    ...f.notes, ...(f.quality !== null ? [`last JPEG save at about quality ${f.quality}${f.quality < 80 && !camera ? ', as chat and web services do' : ''}`] : []),
  ];
  const verdict = lock?.state === 'broken' ? 'changed_after_signing' : f.ai ? 'ai_generated_marked' : off ? 'date_does_not_fit' : lock?.state === 'intact' ? 'unchanged_since_signing' : edit && /inkscape|krita|canva/i.test(edit) /* programs to draw with; a photo editor on a file without camera data still points to a resave */ && !camera && !taken && !sized && !gap && !f.notes.some((n) => /edit/.test(n)) ? 'made_with_software' /* a drawing has no capture, so its program is how it was made */ : edit || sized || gap || f.notes.some((n) => /edit/.test(n)) ? 'edited_or_resaved' : camera && taken ? 'consistent_camera_file' : 'undetermined', confidence = { changed_after_signing: lock?.picture ? 0.95 : 0.85, unchanged_since_signing: 0.9, ai_generated_marked: 0.95, date_does_not_fit: 0.7, made_with_software: 0.5, edited_or_resaved: 0.8, consistent_camera_file: 0.6, undetermined: 0.2 }[verdict];
  const summary = { changed_after_signing: `${lock?.picture ? 'Yes, the picture was changed after its content credential was signed' : 'Yes, something was changed after the signing, and the content credential does not hold any more'}: ${lock?.why}. ${lock?.picture ? 'The data does not show who did it or what the picture showed before.' : 'The hash of the picture itself is not among the broken parts, so this is a change of the record and no proof of a change of the picture.'}`, unchanged_since_signing: `The file was not changed since its content credential was signed${by ? ` by "${clean(lock!.signer!, 60)}"` : ''}: the hashes and the signature fit.${f.notes.some((n) => /edit/.test(n)) ? ' The credential itself names an edit before the signing.' : ''} We did not check who stands behind the certificate, and a true signature does not make the scene true.`, ai_generated_marked: `The file itself says that a generator made it: ${f.ai}.`, date_does_not_fit: `The date in the file (${taken}) is not the claimed one (${claimed}).`, made_with_software: `The file names the program that wrote it${edit ? ` (${edit})` : ''}, and it holds no camera and no time of a capture. So this shows how the file was made, for example drawn or exported, and it is no proof of an edit after a capture: a drawing has no capture.`, edited_or_resaved: `The file was worked on or saved again after the capture${edit ? ` (${edit})` : ''}. That can be a normal crop or a change of the content; the data does not tell which.`, consistent_camera_file: `The data fits a file straight from a camera (${camera}, ${taken}). Such data can be copied into a fake, so it is a sign and not a proof.`, undetermined: `${got.cut ? 'The first 3 MB of the file have' : 'The file has'} no data that shows its origin. Most services remove it on upload, so this is neither a sign of a fake nor of an original.` }[verdict];
  return { ...base, status: 'analysed', verdict, findings, confidence, summary, metadata: f.tags, format: f.format, bytes_read: got.bytes.length, ...(bare ? { read_from: url } : {}), answer: `${summary} Findings: ${list(findings)}. Confidence ${confidence}, for the data of the file only. We read the bytes and do not look at the picture or listen to the sound, so a splice or a cloned voice without a mark in the file would not be seen here.${bare ? ` You gave only a name, so we read the file with this name on Wikimedia Commons, ${url} . A copy elsewhere can differ.` : ''}` };
}
