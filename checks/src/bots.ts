import { InputError, UpstreamError, clean, type Answer } from './errors.ts';
import { grab, grabJson, list, round } from './get.ts';

/*
 * Is an account automated? The answer is measured from its public posts: the times, the pauses and the repeated texts. Every signal
 * is shown with its number. Nobody outside the platform can prove it, so the highest answer is "likely", unless the account says it.
 */
export type Post = { at: number; text: string; link: boolean; reply: boolean };
type Facts = { place: string; name: string; url: string; posts: Post[]; total: number | null; made: number | null; followers: number | null; follows: number | null; says: string | null };
export type Signal = { name: string; value: string; points: number };
const DAY = 86_400_000;
/** The words of an account that calls itself a bot. "This is not a bot account" says the opposite. */
export const says = (bio: string) => /\b(?:not|isn'?t|never|no|anti)\b[^.!?]{0,20}\b(?:bots?|automated)\b/i.test(bio) ? null : /\b(?:i am a bot|i'm a bot|this is a bot|automated account|bot account|unofficial bot|auto-?posts?|posts? automatically|a bot (?:that|which|for|posting))\b/i.exec(bio)?.[0] ?? null;

export function account(text: string): { place: 'bluesky' | 'hacker-news' | 'closed' | null; name: string | null; closed: string | null } {
  const url = /\bbsky\.app\/profile\/([\w.:-]+)/i.exec(text)?.[1] ?? null, hn = /\bnews\.ycombinator\.com\/user\?id=([\w-]+)/i.exec(text)?.[1] ?? null;
  if (url) return { place: 'bluesky', name: url, closed: null }; if (hn) return { place: 'hacker-news', name: hn, closed: null };
  const closed = /\b(?:x\.com|twitter|tweets?|on X|instagram|tiktok|facebook|reddit|telegram|t\.me|youtube|linkedin|threads|mastodon|discord|weibo|farcaster)\b/i.exec(text)?.[0] ?? null;
  const full = /(?<![\w@])@?((?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,})(?![\w@])/i.exec(text.replace(/https?:\/\/\S+/g, ' '))?.[1] ?? null, at = /(?<![\w.])@([\w-]{2,40})/.exec(text)?.[1] ?? null;
  // "Is user patio11's fellow contributor PaulHoule a bot?" asks about the second name.
  const beside = /\b[\w-]{2,20}['’]s\s+(?:fellow|co-?)\s?(?:contributor|user|member|commenter|poster)\s+([\w-]{2,20})\b/i.exec(text)?.[1];
  if (/\b(?:hacker ?news|HN|ycombinator)\b/i.test(text)) return { place: 'hacker-news', name: at ?? beside ?? /\b(?:user(?:name)?|account|handle)\s+(?:(?:is|called|named)\s+)?["']?(?!(?:on|at|from|is|that|which|who|called|named|posts?|has|was|the|a|an|of|in|and|with|looks?|seems?|activity)\b)([\w-]{2,20})/i.exec(text)?.[1] ?? /^\s*([\w-]{2,20})\s+(?:on|at|from)\b/i.exec(text)?.[1] ?? /\b(?:of|is|named|called|for|by|about)\s+["']?([\w-]{2,20})["']?(?:['’]s)?\s+(?:on|at|from|in)?\s*(?:the\s+)?(?:hacker ?news|HN)\b/i.exec(text)?.[1] ?? /["'“]([\w-]{2,20})["'”]/.exec(text)?.[1] ?? /* "dang, Hacker News": one word is left beside the platform */ ((w) => (w.length === 1 ? w[0]! : null))(text.replace(/\b(?:hacker ?news|HN|ycombinator|news\.ycombinator\.com)\b/gi, ' ').split(/[^\w-]+/).filter((x) => x.length > 1 && !/^(?:on|at|from|the|user|username|account|handle|of|is|in|bot|a|an)$/i.test(x))), closed: null };
  if (closed && !/\b(?:x|twitter|instagram|tiktok|facebook|reddit|telegram|youtube|linkedin|threads|discord|weibo)\.com$/i.test(full ?? '') && !full) return { place: 'closed', name: at, closed };
  if (closed) return { place: 'closed', name: at ?? full, closed };
  if (full) return { place: 'bluesky', name: full, closed: null };
  return /\bbluesky|\bbsky\b/i.test(text) && at ? { place: 'bluesky', name: `${at}.bsky.social`, closed: null } : { place: null, name: at, closed: null };
}
type Feed = { feed?: { post: { author: { handle: string }; record: { text?: string; createdAt: string; reply?: unknown; embed?: { $type?: string } }; indexedAt: string }; reason?: unknown }[] };
async function bluesky(name: string): Promise<Facts | null> {
  const x = 'https://public.api.bsky.app/xrpc/app.bsky.', who = encodeURIComponent(name);
  // The service answers 400 when no such account exists.
  const ask = async <T>(path: string) => { try { return await grabJson<T>(`${x}${path}`, {}, 10); } catch (e) { if (e instanceof UpstreamError && /HTTP 400/.test(e.message)) return null; throw e; } };
  const [p, f] = await Promise.all([ask<{ handle: string; createdAt?: string; postsCount?: number; followersCount?: number; followsCount?: number; description?: string; labels?: { val: string }[] }>(`actor.getProfile?actor=${who}`), ask<Feed>(`feed.getAuthorFeed?actor=${who}&limit=100&filter=posts_with_replies`)]);
  if (!p) return null; const label = p.labels?.some((l) => l.val === 'bot') ?? false, bio = says(p.description ?? '');
  return { place: 'Bluesky', name: p.handle, url: `https://bsky.app/profile/${p.handle}`, total: p.postsCount ?? null, made: p.createdAt ? Date.parse(p.createdAt) : null, followers: p.followersCount ?? null, follows: p.followsCount ?? null, says: label ? 'it carries the "bot" label' : bio ? `its description says "${bio}"` : null,
    posts: (f?.feed ?? []).filter((i) => !i.reason).map((i) => ({ at: Date.parse(i.post.indexedAt), text: i.post.record.text ?? '', link: /external/.test(i.post.record.embed?.$type ?? '') || /https?:\/\//.test(i.post.record.text ?? ''), reply: !!i.post.record.reply })) };
}
async function hackerNews(name: string): Promise<Facts | null> {
  const [u, r] = await Promise.all([grab(`https://hacker-news.firebaseio.com/v0/user/${encodeURIComponent(name)}.json`, {}, 10).then((x) => x?.json() as Promise<{ created: number; about?: string; submitted?: number[] } | null> | undefined), grabJson<{ hits: { created_at_i: number; title?: string; comment_text?: string; url?: string; parent_id?: number }[] }>(`https://hn.algolia.com/api/v1/search_by_date?tags=author_${encodeURIComponent(name)}&hitsPerPage=100`, {}, 10)]);
  if (!u) return null; const bio = says(u.about ?? '');
  return { place: 'Hacker News', name, url: `https://news.ycombinator.com/user?id=${name}`, total: u.submitted?.length ?? null, made: u.created * 1000, followers: null, follows: null, says: bio ? `its description says "${bio}"` : null, posts: (r?.hits ?? []).map((h) => ({ at: h.created_at_i * 1000, text: clean((h.title ?? h.comment_text ?? '').replace(/<[^<>]+>/g, ' '), 600), link: !!h.url, reply: !!h.parent_id })) };
}

const span = (ms: number) => (ms < 90_000 ? `${Math.round(ms / 1000)} seconds` : ms < 90 * 60_000 ? `${Math.round(ms / 60_000)} minutes` : ms < 2 * DAY ? `${round(ms / 3_600_000, 1)} hours` : `${round(ms / DAY, 1)} days`);
/** The signals of the posts. A person sleeps, waits for different times and does not write the same text again. */
export function measure(f: Pick<Facts, 'posts' | 'made' | 'total' | 'followers' | 'follows'>, now: number): Signal[] {
  const p = [...f.posts].filter((x) => Number.isFinite(x.at)).sort((a, b) => b.at - a.at), out: Signal[] = []; if (p.length < 2) return out;
  const days = Math.max((p[0]!.at - p.at(-1)!.at) / DAY, 1 / 24), rate = p.length / Math.max(days, 1), few = rate < 0.95, gaps = p.slice(1).map((x, i) => (p[i]!.at - x.at) / 1000);
  out.push({ name: 'posts per day', value: `${few ? Number(rate.toPrecision(2)) : round(rate, 1)} over the last ${p.length} posts${few ? ` (${p.length} posts in ${Math.round(days).toLocaleString('en-US')} days, about one every ${round(1 / rate, 1)} days)` : ''}`, points: rate > 150 ? 0.3 : rate > 60 ? 0.2 : rate > 25 ? 0.08 : 0 });
  // A person sleeps: the hours of the day in which nothing was written, over at least three days.
  if (p.length >= 30 && days >= 2.5) { const by = Array.from({ length: 24 }, (_, h) => p.filter((x) => new Date(x.at).getUTCHours() === h).length); let best = 0, from = 0; for (let h = 0; h < 24; h++) { let n = 0; while (n < 24 && by[(h + n) % 24] === 0) n++; if (n > best) { best = n; from = h; } } out.push({ name: 'quiet hours', value: best ? `${best} hour${best === 1 ? '' : 's'} in a row of each day without a post (from ${String(from).padStart(2, '0')}:00 UTC)` : 'none: each hour of the day has a post', points: 0 }); }
  else if (p.length >= 15) out.push({ name: 'quiet hours', value: `not measured: the posts cover only ${span(days * DAY)}, and a habit needs 30 posts over two and a half days`, points: 0 });
  // The spread of the pauses, so that a reader sees more than one share.
  if (gaps.length >= 8) { const g = [...gaps].sort((a, b) => a - b), at = (s: number) => { const k = (g.length - 1) * s, lo = Math.floor(k); return span((g[lo]! + (g[Math.ceil(k)]! - g[lo]!) * (k - lo)) * 1000); }; out.push({ name: 'pauses between posts', value: `median ${at(0.5)}, the middle half from ${at(0.25)} to ${at(0.75)}, the longest ${at(1)}`, points: 0 }); }
  // Regular pauses: how many gaps are nearly the same as the usual gap, or lie on a full number of five minutes.
  const mid = [...gaps].sort((a, b) => a - b)[Math.floor(gaps.length / 2)]!, same = mid > 50 ? gaps.filter((g) => Math.abs(g - mid) <= Math.max(5, mid * 0.03)).length / gaps.length : 0;
  if (p.length >= 15) { out.push({ name: 'equal pauses', value: `${Math.round(same * 100)}% of the pauses are nearly the same`, points: same > 0.6 ? 0.35 : same > 0.35 ? 0.2 : same > 0.2 ? 0.08 : 0 });
    const slot = new Map<number, number>(); for (const x of p) { const s = new Date(x.at).getUTCMinutes(); slot.set(s, (slot.get(s) ?? 0) + 1); } const top = [...slot.values()].sort((a, b) => b - a).slice(0, 2).reduce((a, b) => a + b, 0) / p.length;
    out.push({ name: 'same minute of the hour', value: `${Math.round(top * 100)}% of the posts fall on two minutes of the clock`, points: top > 0.6 ? 0.25 : top > 0.35 ? 0.12 : 0 }); }
  if (days >= 3 && p.length >= 40) { const hours = new Set(p.map((x) => new Date(x.at).getUTCHours())); let quiet = 0, run = 0; for (let h = 0; h < 48; h++) { run = hours.has(h % 24) ? 0 : run + 1; quiet = Math.max(quiet, Math.min(run, 24)); } out.push({ name: 'time to sleep', value: `the longest quiet part of the day has ${quiet} hour${quiet === 1 ? '' : 's'}`, points: quiet <= 1 ? 0.15 : quiet <= 3 ? 0.06 : 0 }); }
  const key = p.map((x) => x.text.replace(/https?:\/\/\S+|[^\p{L}\p{M}]+/gu, ' ').toLowerCase().trim()).filter((x) => x.length > 7), twice = key.length ? 1 - new Set(key).size / key.length : 0; if (key.length >= 10) out.push({ name: 'repeated texts', value: `${Math.round(twice * 100)}% of the texts repeat another one, without numbers and links`, points: twice > 0.5 ? 0.3 : twice > 0.2 ? 0.18 : twice > 0.08 ? 0.06 : 0 });
  const links = p.filter((x) => x.link).length / p.length, talk = p.filter((x) => x.reply).length / p.length; out.push({ name: 'links and replies', value: `${Math.round(links * 100)}% of the posts hold a link, ${Math.round(talk * 100)}% are replies`, points: links > 0.9 && talk < 0.05 ? 0.12 : talk > 0.4 ? -0.1 : 0 });
  if (f.made && now - f.made < 30 * DAY) out.push({ name: 'young account', value: `${Math.floor((now - f.made) / DAY)} days old`, points: 0.08 });
  if (f.followers !== null && f.follows !== null && f.follows > 1500 && f.followers < f.follows / 20) out.push({ name: 'follows many, followed by few', value: `follows ${f.follows}, followed by ${f.followers}`, points: 0.12 });
  return out;
}
/** The numbers that a question gives about an account that we cannot read. */
export function told(text: string): Signal[] {
  const t = text.replace(/(\d),(?=\d{3})/g, '$1'), n = (re: RegExp) => { const m = re.exec(t); return m ? Number(m[1]) : null; }, out: Signal[] = [];
  const perDay = n(/(\d+(?:\.\d+)?)\s*(?:posts?|tweets?|messages?|times|replies)?\s*(?:a|per|each|every|\/)\s*day/i), min = n(/every\s+(\d+(?:\.\d+)?)\s*(?:minutes?|mins?)\b/i), age = /(?:created|made|registered|joined|account (?:is|age))\D{0,12}(\d+)\s*(day|week|month|year)s?/i.exec(t), follows = n(/(?:follows|following)\D{0,5}(\d+)/i), by = n(/(\d+)\s*followers/i) ?? n(/(?:followed by|followers)\D{0,5}(\d+)/i);
  // "Created 3 days ago, posted 900 times" is 300 a day.
  const all = n(/\b(?:posted|tweeted|wrote|made|sent|has|with)\s+(?:about |over |more than |already )?(\d+)\s*(?:times|posts?|tweets?|messages?)\b(?!\s+(?:in|over|during|within|from|by|to)\b)/i), days = age ? Number(age[1]) * { day: 1, week: 7, month: 30, year: 365 }[age[2]!.toLowerCase() as 'day'] : 0, rate = perDay ?? (all !== null && days ? round(all / days, 1) : null);
  if (min === null && !/\b(?:not|never|no|isn't|aren't|without|un)\b[^.;]{0,30}\b(?:even|equal|regular|identical|exact|constant|fixed|same|evenly|clockwork)\b/i.test(t) && /\b(?:even|equal|regular|identical|exact|constant|fixed|same)\s+(?:time )?(?:intervals?|pauses?|gaps?|spacing)\b|\bevenly spaced\b|\blike clockwork\b/i.test(t)) out.push({ name: 'equal pauses', value: 'the question says that the pauses are even', points: 0.35 });
  if (rate !== null) out.push({ name: 'posts per day', value: String(rate), points: rate > 150 ? 0.4 : rate > 60 ? 0.25 : rate > 25 ? 0.1 : 0 }); if (min !== null) out.push({ name: 'equal pauses', value: `one post every ${min} minutes`, points: 0.4 });
  if (age) { const d = Number(age[1]) * { day: 1, week: 7, month: 30, year: 365 }[age[2]!.toLowerCase() as 'day']; out.push({ name: 'age of the account', value: `${d} days`, points: d < 30 ? 0.12 : 0 }); } if (follows !== null && by !== null) out.push({ name: 'follows and followers', value: `follows ${follows}, followed by ${by}`, points: follows > 1500 && by < follows / 20 ? 0.15 : 0 });
  if (/\b(?:same|identical|duplicate|copied)\s+(?:text|post|message|repl|tweet|comment)/i.test(t)) out.push({ name: 'repeated texts', value: 'the question says that texts repeat', points: 0.25 }); return out;
}
const HOW = 'What helps: 30 or more posts with their times, the age of the account, and the texts. Then look for equal pauses, no hours of sleep, repeated texts, and other accounts that post the same text in the same minute.';

export async function bot(q: { account: string }, now = Date.now()): Promise<Answer> {
  const text = clean(q.account, 1500); if (!text) throw new InputError('Give "account": for example a Bluesky handle such as name.bsky.social, or "dang on Hacker News".');
  const a = account(text), as_of = new Date(now).toISOString(), show = a.name ? clean(a.name, 80) : clean(text, 80);
  // A name alone: both places that we can read are asked, and the answer says so.
  const bare = a.place === null ? /^@?([\w-]{2,40})$/.exec(text)?.[1] ?? null : null, sky = !!bare && /^[a-z0-9-]+$/i.test(bare), both = bare ? (await Promise.all([hackerNews(bare).catch(() => null), sky ? bluesky(`${bare}.bsky.social`).catch(() => null) : null])).filter((x) => x !== null).sort((x, y) => y.posts.length - x.posts.length) : [];
  const f = a.place === 'bluesky' && a.name ? await bluesky(a.name) : a.place === 'hacker-news' && a.name ? await hackerNews(a.name) : both[0] ?? null, where = bare && f ? ` The question names no platform, so we looked for "${show}" on Hacker News${sky ? ' and on Bluesky' : ' (it cannot be a name on Bluesky)'}${both.length > 1 ? ` and found it on both. This is the one with more posts, on ${f.place}` : ` and found it on ${f.place}${sky ? ' only' : ''}`}. The same name can be another person elsewhere.` : '';
  if (!f) {
    const s = told(text), sum = Math.min(0.9, s.reduce((x, y) => x + y.points, 0)), verdict = s.length ? sum >= 0.5 ? 'likely_automated' : sum >= 0.25 ? 'mixed' : 'no_sign_of_automation' : 'unknown';
    const why = a.place === 'bluesky' || a.place === 'hacker-news' ? a.name ? `No account "${show}" was found on ${a.place === 'bluesky' ? 'Bluesky' : 'Hacker News'}.` : 'The name of the account is missing.' : a.place === 'closed' ? `We cannot read ${a.closed === 'on X' ? 'X' : clean(a.closed!, 20)}: it gives no open access to posts. So we did not look at this account.` : `The question names no platform for "${show}", and the same name can be another person elsewhere. We can read Bluesky and Hacker News.`;
    return { account: show, status: s.length ? 'from_your_numbers' : 'not_read', verdict, bot_score: s.length ? round(sum, 2) : null, signals: s.map((x) => `${x.name}: ${x.value}`), source: s.length ? 'The numbers in your question' : 'none', as_of, answer: `${why} ${s.length ? `From your numbers (${list(s.map((x) => `${x.name}: ${x.value}`))}), our fixed rule gives ${round(sum, 2)} of 1: ${verdict.replace(/_/g, ' ')}. ` : 'A yes or no without its posts would be a guess about a person, so we give none. '}${HOW}` };
  }
  const s = measure(f, now), few = f.posts.length < 15, raw = Math.max(0, Math.min(0.95, s.reduce((x, y) => x + y.points, 0))), score = f.says ? Math.max(0.98, raw) : raw, verdict = f.says ? 'automated_by_its_own_words' : few ? 'too_few_posts' : score >= 0.5 ? 'likely_automated' : score >= 0.25 ? 'mixed' : 'no_sign_of_automation', from = f.posts.length ? new Date(Math.min(...f.posts.map((p) => p.at))).toISOString().slice(0, 10) : null, last = f.posts.length ? new Date(Math.max(...f.posts.map((p) => p.at))).toISOString().slice(0, 10) : null;
  return { account: `${f.name} (${f.place})`, status: 'measured', verdict, bot_score: few && !f.says ? null : round(score, 2), signals: s.map((x) => `${x.name}: ${x.value}`), posts_read: f.posts.length, created: f.made ? new Date(f.made).toISOString().slice(0, 10) : null, source: `Public posts on ${f.place}: ${f.url}`, as_of,
    answer: `${f.says ? `Yes, ${f.name} on ${f.place} is automated by its own words: ${f.says}.` : few ? `Not enough to judge ${f.name} on ${f.place}: it has only ${f.posts.length} public posts, and we need 15.` : { likely_automated: `${f.name} on ${f.place} is likely automated`, mixed: `${f.name} on ${f.place} shows mixed signs: a part can be scheduled or automated`, no_sign_of_automation: `We see no sign that ${f.name} on ${f.place} is automated` }[verdict as 'mixed'] + ` (${round(score, 2)} of 1 by our fixed rule).`} ${s.length ? `Measured in ${f.posts.length} posts${last ? `${from && from !== last ? `, from ${from} to ${last}` : `, the last one on ${last}`}` : ''}: ${list(s.map((x) => `${x.name}: ${x.value}`))}. ` : ''}${f.made ? `The account exists since ${new Date(f.made).toISOString().slice(0, 10)}. ` : ''}This is an inference from public posts, not a proof: a person can use a planner for posts, and a good bot can write like a person. We did not look at other accounts, so this says nothing about a group that acts together.${where}` };
}
