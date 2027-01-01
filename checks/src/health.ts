import { InputError, clean, type Answer } from './errors.ts';

const MAX = 262_144;
const TIMEOUT = 12_000;
type Shot = { url: string; hops: number; status: number; ms: number; type: string; body: string; cut: boolean; headers: Headers };

/** Only public web addresses. A name that points to a private address cannot be reached from Cloudflare's network anyway. */
export function target(text: string): URL {
  if (!text) throw new InputError('Give "url": the address of the API or page to check.');
  if (text.length > 2000) throw new InputError('"url" is too long.');
  let u: URL;
  try { u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`); } catch { throw new InputError('"url" is not a web address.'); }
  u.hostname = u.hostname.replace(/\.$/, '');
  const h = u.hostname;
  if (!/^https?:$/.test(u.protocol)) throw new InputError('Only http and https addresses can be checked.');
  if (u.username || u.password) throw new InputError('Do not send a user name or password in the address.');
  if (/^[\d.]+$|^\[|(^|\.)(localhost|local|internal|test|invalid|example|onion)$/.test(h) || !h.includes('.')) throw new InputError('Only public host names can be checked.');
  if (/\.ton-direct-miners\.workers\.dev$/.test(h)) throw new InputError('This service does not grade itself.');
  if (u.port) throw new InputError('Only the standard web ports can be checked.');
  u.hash = '';
  return u;
}

async function shoot(start: URL): Promise<Shot> {
  const graph = /\/graphql\/?$/.test(start.pathname) && !start.search;
  let url = start, hops = 0, post = graph;
  const signal = AbortSignal.timeout(TIMEOUT);
  const t = Date.now();
  for (;;) {
    const res = await fetch(url.href, {
      redirect: 'manual', signal,
      headers: { accept: 'application/json, text/html;q=0.8, */*;q=0.5', 'user-agent': 'false-green/0.1 (health check)', ...(post ? { 'content-type': 'application/json' } : {}) },
      ...(post ? { method: 'POST', body: '{"query":"{__typename}"}' } : {}),
    });
    const next = [301, 302, 303, 307, 308].includes(res.status) && res.headers.get('location');
    if (next) {
      await res.body?.cancel();
      if (++hops > 5) throw new Error('more than 5 redirects');
      const to = target(new URL(next, url).href);
      if (to.origin !== url.origin || ![307, 308].includes(res.status)) post = false; // the test query goes only where the caller asked
      url = to;
      continue;
    }
    const ms = Date.now() - t; // to the first byte of the final answer
    const reader = res.body?.getReader();
    const parts: Uint8Array[] = [];
    let size = 0, cut = false;
    while (reader) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value); size += value.length;
      if (size >= MAX) { cut = true; await reader.cancel(); break; }
    }
    const all = new Uint8Array(size);
    parts.reduce((at, p) => (all.set(p, at), at + p.length), 0);
    return { url: url.href, hops, status: res.status, ms, type: (res.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase(), body: new TextDecoder().decode(all), cut, headers: res.headers };
  }
}

export type Look = { state: 'healthy' | 'unhealthy' | 'degraded' | 'undetermined'; why: string; json: boolean | null; keys: string[]; note?: string };

const BAD = /^(error|errors|fail|failed|failure|down|unhealthy|critical|major_outage|major|outage|unavailable|offline)$/i;
const WEAK = /^(degraded|degraded_performance|partial_outage|minor|warn|warning|maintenance|under_maintenance)$/i;

/** What a JSON body says about itself. Null when it says nothing. */
export function selfReport(v: unknown): { state: 'unhealthy' | 'degraded'; why: string } | null {
  if (Array.isArray(v)) return v.length === 1 && !Array.isArray(v[0]) ? selfReport(v[0]) : null; // a longer list is data about other things
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, any>;
  const full = (x: unknown) => x !== undefined && x !== null && x !== false && x !== '' && x !== 0 && !(Array.isArray(x) && !x.length) && !(typeof x === 'object' && !Object.keys(x as object).length);
  for (const k of ['error', 'errors', 'Error', 'Error Message', 'error_code', 'error_message']) if (full(o[k])) return { state: 'unhealthy', why: `the body has a filled "${k}" field` };
  for (const k of ['ok', 'success', 'healthy', 'result_ok']) if (o[k] === false) return { state: 'unhealthy', why: `the body says "${k}": false` };
  const marks = [['status', typeof o.status === 'object' && o.status ? (o.status.indicator ?? o.status.status) : o.status], ['state', o.state], ['health', typeof o.health === 'object' && o.health ? o.health.status : o.health]] as const;
  for (const [k, m] of marks) {
    if (typeof m === 'number' && m >= 400 && m < 600) return { state: 'unhealthy', why: `the body gives "${k}" as ${m}` };
    if (typeof m === 'string' && BAD.test(m.trim())) return { state: 'unhealthy', why: `the body gives "${k}" as "${m.trim().toLowerCase()}"` };
    if (typeof m === 'string' && WEAK.test(m.trim())) return { state: 'degraded', why: `the body gives "${k}" as "${m.trim().toLowerCase()}"` };
  }
  return null;
}

/** "https://a.org/x returns JSON where owner.login is set": owner.login is a field, and not a second address. */
export const withoutFields = (s: string): string => ((s.match(/https?:\/\//gi) ?? []).length === 1 && /\b(?:json|fields?|keys?|property|object)\b/i.test(s) ? s.replace(/(?<![\w./@:-])(?!www\.)[A-Za-z_]\w{0,40}(?:\.[A-Za-z_]\w{0,40}){1,4}(?=(?:\s+(?:is|are|equals?|exists?|holds?|contains?|matches|fields?|keys?|values?|property|identif\w+|has|set|and|or)\b|\s*[=:,?]))/g, ' ') : s);
/** "A message object identifying the requested DOI" and "message.DOI": the value that stands inside another field. The path is the one of the body, and nothing is said about a name that the body does not hold, unless the question wrote the whole path. */
export function inner(v: unknown, asked: string, address = ''): string {
  if (!v || typeof v !== 'object') return ''; const words = asked.replace(/https?:\/\/\S+/g, ' '), flat = (x: unknown) => (x === null ? 'null' : Array.isArray(x) ? `a list of ${x.length}` : typeof x === 'object' ? 'an object' : JSON.stringify(typeof x === 'string' ? clean(x, 120) : x));
  const own = (o: unknown, k: string) => (o && typeof o === 'object' && !Array.isArray(o) && Object.hasOwn(o, k) ? k : undefined), /* JSON keys keep their capital letters apart */ alike = (o: unknown, k: string) => (o && typeof o === 'object' && !Array.isArray(o) ? Object.keys(o).find((x) => x.toLowerCase() === k.toLowerCase()) : undefined), part = (() => { try { return decodeURIComponent(address); } catch { return address; /* "%E9" alone is no whole letter */ } })();
  const say = (path: string, x: unknown) => `"${clean(path, 80)}" is ${x === '' || Array.isArray(x) && !x.length ? 'there but empty' : flat(x)}${typeof x !== 'string' || x.length < 5 ? '' : part.endsWith(`/${x}`) ? ', the same as in the address that you gave' : part.toLowerCase().endsWith(`/${x.toLowerCase()}`) ? `, which differs from the address ("${clean(part.slice(-x.length), 120)}") in capital letters` : ''}`, out = new Map<string, string>();
  // "message.DOI" or "data[0].id", written as a path. A host name or a number has no first part that is a field of the body.
  for (const m of words.matchAll(/(?<![\w./@-])([A-Za-z_][\w-]{0,40}(?:\.[A-Za-z_][\w-]{0,40}|\[\d{1,4}\]){1,12})(?![\w/@-]|\.[A-Za-z_])/g)) {
    const steps = m[1]!.match(/[\w-]+/g)!; if (!own(v, steps[0]!) && !alike(v, steps[0]!)) continue; let at: unknown = v, path = '', lost = false, near = '';
    for (const s of steps) { const k = Array.isArray(at) && /^\d+$/.test(s) ? (Number(s) < at.length ? s : undefined) : own(at, s); if (k === undefined) { const other = alike(at, s); if (other) near = `${path ? `${path}.` : ''}${other}`; lost = true; break; } path += Array.isArray(at) ? `[${k}]` : `${path ? '.' : ''}${k}`; at = (at as Record<string, unknown>)[k]; }
    out.set(m[1]!, lost ? `"${clean(m[1]!, 80)}" is not there${near ? `: the body has "${clean(near, 80)}", with other capital letters, and that is another key` : ''}` : say(path, at));
  }
  // A field that the question names, and inside it another one that the question names too: both words must stand there.
  const low = ` ${words.toLowerCase().replace(/[^\p{L}\p{N}_]+/gu, ' ')} `, COMMON = new Set('status type version name title url link links page size count total index source date created member language'.split(' '));
  for (const [k, x] of Object.entries(v)) if (x && typeof x === 'object' && !Array.isArray(x) && k.length > 3 && low.includes(` ${k.toLowerCase()} `)) for (const [j, y] of Object.entries(x)) {
    const id = `${k}.${j}`, word = new RegExp(`(?<![\\w.-])${j.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`, COMMON.has(j.toLowerCase()) || j.length < 4 && j !== j.toUpperCase() ? '' : 'i');
    if (out.size < 5 && !out.has(id) && j.length > 1 && (!COMMON.has(j.toLowerCase()) || new RegExp(`\\b${j}\\b[^.?!]{0,12}\\b(?:field|key|value|property)\\b`, 'i').test(words)) && !Object.keys(v).some((o) => o.toLowerCase() === j.toLowerCase()) && word.test(words) && ![...out.keys()].some((o) => o.toLowerCase() === id.toLowerCase())) out.set(id, `${say(`${k}.${j}`, y)}${words.includes(j) ? '' : ' (the key is written like this)'}`);
  }
  return [...out.values()].slice(0, 5).join(', ');
}
/** What a long JSON answer holds: its fields, how long its lists are, and the first entry. "Is the list not empty?" needs no second request. */
export function shape(v: unknown, asked = '', address = ''): string {
  const flat = (x: unknown) => (x === null || ['string', 'number', 'boolean'].includes(typeof x) ? JSON.stringify(typeof x === 'string' ? clean(x, 60) : x) : Array.isArray(x) ? `a list of ${x.length}` : 'an object');
  const few = (o: object, n: number) => { const all = Object.entries(o); return `${all.slice(0, n).map(([k, x]) => `"${clean(k, 40)}": ${flat(x)}`).join(', ')}${all.length > n ? ` and ${all.length - n} more fields` : ''}`; };
  const row = (l: unknown[]) => (l[0] && typeof l[0] === 'object' && !Array.isArray(l[0]) ? `, the first with ${few(l[0], 6)}` : '');
  if (Array.isArray(v)) return `. The body is a list of ${v.length} ${v.length === 1 ? 'entry' : 'entries'}${row(v)}`;
  if (!v || typeof v !== 'object') return '';
  // The longest list, also one step deeper: {"network":{"stations":[...]}}.
  const lists = Object.entries(v).flatMap(([k, x]): [string, unknown[]][] => (Array.isArray(x) ? [[k, x]] : x && typeof x === 'object' ? Object.entries(x).flatMap(([j, y]): [string, unknown[]][] => (Array.isArray(y) ? [[`${k}.${j}`, y]] : [])) : [])).sort((a, b) => b[1].length - a[1].length), l = lists[0];
  // "... and a populated title?" The field that somebody names comes first, also when it is the thirtieth.
  const low = ` ${asked.toLowerCase().replace(/https?:\/\/\S+/g, ' ').replace(/[^\p{L}\p{N}_]+/gu, ' ')} `, own = Object.entries(v).filter(([k]) => k.length > 3 && k.toLowerCase() !== 'json' && low.includes(` ${k.toLowerCase()} `)).slice(0, 5), blank = (x: unknown) => x === null || x === '' || Array.isArray(x) && !x.length;
  const deep = inner(v, asked, address);
  if (deep) return `. The fields that you named: ${deep}${own.length ? `, ${own.map(([k, x]) => `"${clean(k, 40)}" is ${blank(x) ? 'there but empty' : flat(x)}`).join(', ')}` : ''}. The body is an object with ${few(v, 8)}`;
  return `.${own.length ? ` The fields that you named: ${own.map(([k, x]) => `"${clean(k, 40)}" is ${blank(x) ? 'there but empty' : flat(x)}`).join(', ')}.` : ''} The body is an object with ${few(v, 8)}${l ? `. "${clean(l[0], 80)}" is a list of ${l[1].length} ${l[1].length === 1 ? 'entry' : 'entries'}${row(l[1])}` : ''}`;
}
/** Judges one answer. `api` means the caller's address looks like an API, so a web page is the wrong kind of answer. */
export function judge(s: Pick<Shot, 'status' | 'type' | 'body' | 'cut'> & { headers: Headers }, api: boolean, wish: string, root = false, words = '', address = ''): Look {
  const text = s.body.trim(), asked = /^(?:top )?JSON field ([\w-]+)(?: = (.+))?$/.exec(wish), topmost = /^top /.test(wish), key = asked?.[1], must = asked?.[2]; if (key) wish = 'JSON';
  // "Valid JSON" or "HTTP 200" names a kind of answer. It is no text that stands in the body.
  const form = /^(?:an? |the |some )?(?:(?:plain|valid|well-?formed|raw|parseable|proper)\s+)*(json|html|xml)(?:\s+(?:body|response|reply|answer|object|array|data|output|document|page))*$/i.exec(wish.trim())?.[1]?.toLowerCase() ?? null, code = /^(?:http\s*|status\s*(?:code\s*)?)?(\d{3})(?:\s*(?:ok|status|response))?$/i.exec(wish.trim())?.[1] ?? null, expect = form || code || /^(?:an? )?(?:ok|success\w*|healthy|up)(?: (?:status|response|code))?$/i.test(wish.trim()) ? '' : wish;
  let value: unknown, json: boolean | null = null;
  if (text && (/json/.test(s.type) || /^[[{]/.test(text))) {
    if (s.cut) json = null;
    else try { value = JSON.parse(text); json = true; } catch { json = false; }
  }
  const keys = value && typeof value === 'object' && !Array.isArray(value) ? Object.keys(value).slice(0, 12).map((k) => clean(k, 30)) : [];
  const say = (state: Look['state'], why: string): Look => ({ state, why, json, keys });

  if (s.status >= 520 && s.status <= 530 && /error code: 1\d{3}/i.test(text)) return say('unhealthy', 'the host name does not lead to a working server');
  if (s.status === 525 || s.status === 526) return say('unhealthy', 'the TLS certificate or handshake failed');
  if (s.headers.get('cf-mitigated') || ([403, 429, 503].includes(s.status) && /captcha|challenge|access denied|just a moment/i.test(text.slice(0, 5000)))) return say('undetermined', `a bot filter answered in place of the service (HTTP ${s.status})`);
  if (s.status >= 500) return say('unhealthy', `the server reports a fault (HTTP ${s.status})`);
  // GitHub and others use 403 for this. Our address is shared with other Workers, so it says little about the service.
  if (s.status === 429 || (s.status === 403 && (s.headers.get('x-ratelimit-remaining') === '0' || /rate limit|too many requests/i.test(text.slice(0, 2000))))) return say('undetermined', `the server is up and answers, but it refuses more requests from this checker's shared address for now (HTTP ${s.status})`);
  if (s.status === 403 && /html/i.test(String(s.type ?? ''))) return say('undetermined', 'the server answers, so it is up, but it refused this request (HTTP 403). Many large sites refuse programs, so this does not show that people cannot open it');
  if (s.status === 401 || s.status === 403 || s.status === 407) return say('undetermined', `the server is up but wants credentials (HTTP ${s.status}), so what lies behind them was not seen`);
  if (s.status === 405) return say('undetermined', 'the server is up but does not allow a plain read here (HTTP 405)');
  // The host of an API often has no page at its root.
  if (s.status === 404 && api && root) return say('undetermined', 'the server is up and answers, but it has no page at this bare address (HTTP 404), which is usual for the host of an API. Give the full address of one call to check that call');
  if (s.status >= 400) return say('unhealthy', `this address does not work (HTTP ${s.status}${({ 400: ', bad request', 402: ', payment required: hosts often send this when they paused the site', 404: ', not found', 410: ', gone', 451: ', blocked for legal reasons' } as Record<number, string>)[s.status] ?? ''})`);
  if (s.status < 200 || s.status >= 300) return say('undetermined', `the server gave an unusual code (HTTP ${s.status})`);

  if (s.status === 204 && expect) return say('unhealthy', 'the server gives a success code with no content (HTTP 204), so the expected text is missing');
  if (s.status === 204) return say('healthy', 'HTTP 204, a success code that carries no content by design');
  if (!text) return say('unhealthy', 'the code is a success but the body is empty');
  if (json === false) return say('unhealthy', 'the code is a success but the JSON is broken');
  if (s.cut && (/json/.test(s.type) || /^[[{]/.test(text))) return say('undetermined', `the code is a success, but the JSON is larger than the ${MAX / 1024} KB that this service reads`);
  const own = selfReport(value);
  if (own) return say(own.state, `the code is a success but ${own.why}`);
  const page = /html/.test(s.type) || /^<(!doctype html|html)/i.test(text);
  if (page) {
    const title = clean(text.match(/<title[^>]*>([^<]{0,300})/i)?.[1] ?? '', 80);
    if (/\b(404|not found|50[0-4]|bad gateway|service unavailable|internal server error|domain (is )?for sale|account suspended|site can.t be reached)\b/i.test(title)) return say('unhealthy', 'the code is a success but the page title reports an error');
    if (api) return say('unhealthy', `the code is a success but a web page came back where an API should answer${/log ?in|sign ?in/i.test(title) || /type=["']?password/i.test(text) ? ', and it looks like a sign-in page' : ''}`);
  }
  if (!json && !page && text.length < 300 && /\b(unavailable|error|unhealthy|failed|failure|not found|down|offline)\b/i.test(text)) return say('unhealthy', 'the code is a success but the text reports a fault');
  if (form === 'json' && !json) return say('unhealthy', 'the code is a success but the body is not JSON');
  if (key && !new RegExp(`"${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"\\s*:`).test(text)) return s.cut ? say('undetermined', `the part that we read does not hold the field "${key}", and the answer is longer`) : say('unhealthy', `the body is JSON, but the field "${key}" is not in it`);
  if (key && topmost && Array.isArray(value)) return say('unhealthy', `the body is a JSON list, so no field "${key}" stands at the top of it`);
  if (key && topmost && value && typeof value === 'object' && !Object.hasOwn(value, key)) return say('unhealthy', `the body is JSON, but the field "${key}" is not at the top of it: it stands deeper inside. At the top there is ${keys.map((k) => `"${k}"`).join(', ') || 'nothing'}`);
  if (key && must) {
    // A list of entries: one of them must hold the value.
    const entries = Array.isArray(value) ? value.filter((x): x is Record<string, unknown> => !!x && typeof x === 'object' && Object.hasOwn(x, key)) : [], top = Array.isArray(value) ? (entries.find((x) => ['string', 'number', 'boolean'].includes(typeof x[key]) && String(x[key]) === must) ?? entries[0])?.[key] : value && typeof value === 'object' ? (value as Record<string, unknown>)[key] : undefined;
    if (top === undefined || (top !== null && typeof top === 'object')) return say('undetermined', `the field "${key}" is there, but not as one plain value at the top of the JSON, so we did not compare it with "${clean(must, 80)}"`);
    if (String(top) !== must) return say('unhealthy', `the field "${key}" holds "${clean(String(top), 80)}" and not "${clean(must, 80)}"`);
  }
  if (form === 'html' && !page) return say('unhealthy', 'the code is a success but the body is not a web page');
  if (form === 'xml' && !/xml/.test(s.type) && !/^<\?xml/i.test(text)) return say('unhealthy', 'the code is a success but the body is not XML');
  if (code && Number(code) !== s.status) return say('unhealthy', `the code is ${s.status}, not the expected ${code}`);
  if (expect && !text.includes(expect)) return s.cut ? say('undetermined', 'the expected text is not in the part that was read') : say('unhealthy', 'the code is a success but the expected text is missing');
  const board = (value as any)?.page && (value as any)?.status?.description, inside = json && !key && text.length > 400 ? shape(value, words, address) : '', small = json && !key && text.length <= 400 ? inner(value, words, address) : '';
  return { ...say('healthy', `HTTP ${s.status}${json ? ' with well-formed JSON and no error inside' : page ? ' with a page that does not report an error' : ' with text that reports no fault we know'}${json && !key && text.length <= 400 && value && typeof value === 'object' ? `${small ? `. The fields that you named: ${small}` : ''}. The body is ${clean(JSON.stringify(value), 220)}` : inside}${expect ? ', and the expected text is there' : ''}${key ? `, and it holds the field "${key}"${must && Array.isArray(value) ? ` with "${clean(must, 80)}" in ${value.length === 1 ? 'the one entry' : `one of the ${value.length} entries`} of its list` : ''}${value && typeof value === 'object' && ['string', 'number', 'boolean'].includes(typeof (value as Record<string, unknown>)[key]) ? ` with the value "${clean(String((value as Record<string, unknown>)[key]), 80)}"` : ''}` : ''}`), ...(typeof board === 'string' ? { note: ` This is a status page${/^all systems operational$/i.test(board.trim()) ? ', and it says that all systems are operational' : ''}. The company writes that page itself, so it is a statement and not a test.` } : {}) };
}

export async function health(q: { url: string; expect: string; question?: string }): Promise<Answer> {
  const url = target(q.url);
  if (q.expect.length > 200) throw new InputError('"expect" is too long.');
  const api = /^api[.-]|[.-]api\./.test(url.hostname) || /\/(api|graphql|v\d+)(\/|$)|\.json$/.test(url.pathname);
  const as_of = new Date().toISOString();
  const shots: (Shot | string)[] = [];
  for (let i = 0; i < 2; i++) {
    try { shots.push(await shoot(url)); } catch (e) {
      if (e instanceof InputError) throw new InputError(`The address redirects to a place that cannot be checked. ${e.message}`);
      const m = String((e as Error)?.message ?? e);
      shots.push((e as Error)?.name === 'TimeoutError' || /timed? ?out|aborted/i.test(m) ? `no answer within ${TIMEOUT / 1000} seconds` : /redirects/.test(m) ? m : 'the connection failed');
    }
  }
  const looks = shots.map((s): Look => (typeof s === 'string' ? { state: 'unhealthy', why: s, json: null, keys: [] } : judge(s, api, q.expect, target(q.url).pathname === '/' && !target(q.url).search, q.question ?? '', url.pathname)));
  const got = shots.filter((s): s is Shot => typeof s !== 'string');
  const last = got.at(-1);
  const same = looks[0]!.state === looks[1]!.state;
  const state = same ? looks[1]!.state : looks.some((l) => l.state === 'unhealthy') ? 'degraded' : 'undetermined';
  const ms = got.map((s) => s.ms);
  const false_green = shots.some((s, i) => typeof s !== 'string' && s.status >= 200 && s.status < 300 && ['unhealthy', 'degraded'].includes(looks[i]!.state));
  const head = { healthy: 'looks healthy', unhealthy: 'is not healthy', degraded: 'is not fully healthy', undetermined: got.length ? 'is up, but its health cannot be judged from outside' : 'cannot be judged from outside' }[state];
  const shown = `${url.host}${clean(url.pathname, 60)}`;
  return {
    status: state, healthy: state === 'healthy' ? true : state === 'undetermined' ? null : false, reachable: got.length > 0, false_green,
    url: `${url.origin}${url.pathname}`, final_host: last ? new URL(last.url).host : null, redirects: last?.hops ?? null, http_status: last?.status ?? null, response_ms: ms, content_type: last?.type ?? null, valid_json: looks.at(-1)!.json, top_level_keys: looks.at(-1)!.keys,
    source: 'two requests from one place in the Cloudflare network', as_of,
    answer: `${shown} ${head}: ${same ? looks[1]!.why : `two checks in a row differ. First: ${looks[0]!.why}. Then: ${looks[1]!.why}`}.${false_green ? ' A check that looks only at the status code would call this healthy.' : ''}${ms.length ? ` Time to the first byte: ${ms.join(' ms and ')} ms.` : ''}${looks.at(-1)!.note ?? ''} This is one moment seen from one place, not an uptime figure.`,
  };
}
