import { clean } from './errors.ts';
import { grabJson } from './get.ts';

/** What the publisher itself says about a picture. Two archives have a public record for each file: the image library of NASA and Wikimedia Commons. */
export type Keeper = { says: string; source: string };
const bare = (v: unknown) => clean(String(v ?? '').replace(/<[^<>]*>/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&(?:nbsp|#160);/g, ' '), 1500);
const cut = (s: string, max = 320) => { if (s.length <= max) return s; const i = s.slice(0, max).lastIndexOf('. '); return i > 60 ? s.slice(0, i + 1) : `${s.slice(0, s.lastIndexOf(' ', max))} ...`; };
type Get = <T>(url: string) => Promise<T | null>;
export async function keeper(url: string, get: Get = (u) => grabJson(u, {}, 6, 1)): Promise<Keeper | null> {
  const nasa = /^https:\/\/images-assets\.nasa\.gov\/(?:image|video|audio)\/([\w.-]+)\//.exec(url)?.[1] ?? /^https:\/\/images\.nasa\.gov\/details\/([\w.-]+)/.exec(url)?.[1];
  if (nasa) {
    const r = await get<{ collection?: { items?: { data?: Record<string, unknown>[] }[] } }>(`https://images-api.nasa.gov/search?nasa_id=${encodeURIComponent(nasa)}`), d = r?.collection?.items?.[0]?.data?.[0]; if (!d) return null;
    return { says: `The image library of NASA has a record with this number, ${clean(nasa, 60)}${d.date_created ? `, dated ${String(d.date_created).slice(0, 10)}` : ''}: "${cut(bare(d.description ?? d.title))}" The picture comes from the server of that library, so this copy is the one that NASA publishes.`, source: `https://images.nasa.gov/details/${nasa}` };
  }
  const name = /^https:\/\/commons\.wikimedia\.org\/wiki\/(?:File:|Special:FilePath\/)([^?#]+)/i.exec(url)?.[1] ?? /^https:\/\/upload\.wikimedia\.org\/wikipedia\/commons\/(?:thumb\/)?\w\/\w\w\/([^/?#]+)/.exec(url)?.[1]; if (!name) return null;
  let title: string; try { title = decodeURIComponent(name); } catch { return null; }
  const r = await get<{ query?: { pages?: Record<string, { title?: string; imageinfo?: { timestamp?: string; user?: string; extmetadata?: Record<string, { value?: unknown }> }[] }> } }>(`https://commons.wikimedia.org/w/api.php?${new URLSearchParams({ action: 'query', titles: `File:${title}`, redirects: '1', prop: 'imageinfo', iiprop: 'extmetadata|timestamp|user', format: 'json' })}`);
  const page = Object.values(r?.query?.pages ?? {})[0], i = page?.imageinfo?.[0], m = i?.extmetadata; if (!i) return null; const about = bare(m?.ImageDescription?.value), by = clean(bare(m?.Artist?.value), 80), when = clean(bare(m?.DateTimeOriginal?.value), 40);
  const made = /[^.]*\b(?:exposure fusion|focus stack\w*|composite|montage|stitch\w*|panoram\w*|HDR|photoshopped|retouched|digitally altered|manipulated|collage|cropped)\b[^.]*/i.exec(about)?.[0]?.trim();
  return { says: `On Wikimedia Commons, ${by ? `${by} is named as the author` : 'no author is named'}${when ? `, taken on ${when}` : ''}, uploaded ${String(i.timestamp ?? '').slice(0, 10)}.${about ? ` The description says: "${cut(about)}"` : ''}${made ? ` So the page itself tells how the picture was made: "${clean(made, 160)}".` : ''} The uploader writes this record.`, source: `https://commons.wikimedia.org/wiki/${encodeURIComponent((page!.title ?? `File:${title}`).replace(/ /g, '_')).replace('%3A', ':')}` };
}
