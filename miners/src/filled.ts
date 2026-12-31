import { EVM_ADDRESS, chainsIn, findChain, findTonAddress } from './chains';
import { digitsOf } from './num';
import { blocksIn, rangeIn, usualGas } from './services';

/*
 * A person who tries a check by hand often sends one sentence in "question" and no field. The things that these checks need have a
 * fixed form: an address, a hash, a chain, a number. So code copies them out of the sentence. Nothing is guessed: what is not there stays empty.
 */
const NAME = /(?<![\w@.-])(?:[a-z0-9-]+\.)+(?:eth|ton|t\.me|com|org|net|io|gov|edu|dev|app|xyz|info|co|ai|tech|cloud|finance|online|site|page|link|gg|tv|to|cc|biz|int|mil|me|us|ca|au|nz|in|sg|hk|kr|cn|tw|jp|uk|ie|de|fr|es|pt|it|nl|be|ch|at|se|no|dk|fi|pl|cz|ua|br|mx|ar|cl|za|ru|eu)\b/i;
const HASH = /(?<![0-9a-fx])0x[0-9a-f]{64}(?![0-9a-f])/i, TON_HASH = /(?<![\w+/=-])(?:[0-9a-f]{64}|(?=[\w+/-]*\d)(?=[\w+/-]*[a-z])(?=[\w+/-]*[A-Z])[\w+/-]{43}=)(?![\w+/=])/;
const TOKEN = /\b(USDC|USDT|DAI|WETH|stETH|wstETH|WBTC|cbBTC|PYUSD|USDe|sUSDe|USDS|sUSDS|LINK|UNI|AAVE|MKR|SHIB|PEPE|EURC|FRAX|LUSD|crvUSD|GHO|rETH|cbETH|tsTON|stTON|USDY|sfrxETH|weETH|NOT|DOGS|jUSDT|jUSDC|ETH|BTC|TON|GRAM|POL)\b/;
const RECORD = /\b(AAAA|CNAME|MX|NS|TXT|SOA|CAA|SRV|PTR|DNSKEY|DS|A)\b(?=\s+records?\b|\s*[,?]|\s+for\b)/;
const block = (s: string) => /\b(?:blocks?|height)(?:\s+(?:number|height|no\.?))?\s*#?\s*(0x[0-9a-f]{1,8}\b|\d{1,3}(?:,\d{3})+|\d{1,9})\b/i.exec(s)?.[1]?.replace(/,/g, '') ?? '';
/** An identifier with a check digit, or a code that stands beside its own name. */
const code = (s: string) => /\b(?:97[89][- ]?(?:\d[- ]?){9}\d|(?:\d[- ]?){14}\d|(?:\d[- ]?){12,13}\d|(?:\d[- ]?){11}\d|(?:\d[- ]?){9}[\dXx]|\d{8})\b/.exec(s.replace(/\b(ISBN|EAN|GTIN|UPC)[- ]?1[0-4]\b/gi, '$1'))?.[0].replace(/[- ]/g, '') ?? '';

const rangeSaid = (s: string) => { try { return !!rangeIn(s); } catch { return true; } };
/** The value without which a check cannot start. The network often sends the chain alone, and the rest stands only in the question. */
const MAIN: Record<string, string[]> = { '/balance': ['address'], '/at-block': ['address', 'block'], '/gas': ['block'], '/verify': ['tx_hash'], '/tx': ['tx_hash'], '/supply': ['token'], '/liquidity': ['pool'], '/dns': ['name'], '/validator': ['validator'], '/hashprice': ['block_height'], '/crossing': ['reference'], '/yield': ['protocol', 'asset', 'project', 'symbol'] };
const SIDE = new Set(['question', 'format', 'chain', 'chains', 'network', 'record_type', 'unit', 'metric', 'fees']);

export function filled(path: string, q: URLSearchParams): URLSearchParams {
  const has = (k: string) => !!q.get(k)?.trim(), main = MAIN[path];
  const s = (q.get('question') ?? '').trim(), raw = s; if (!s || s.length > 6000 || (main ? path === '/at-block' ? main.every(has) : main.some(has) : false) || [...q].some(([k, v]) => !SIDE.has(k) && !(path === '/at-block' && main!.includes(k)) && v.trim()) || (!main && [...q].some(([k, v]) => k !== 'question' && k !== 'format' && v.trim()))) return q;
  // A value that the caller sent stays as it is.
  const out = new URLSearchParams(q), put = (k: string, v: string | null | undefined) => { if (v && !has(k)) out.set(k, v); };
  const ton = findTonAddress(s), evm = EVM_ADDRESS.exec(s)?.[0], named = NAME.exec(s)?.[0], address = ton ?? evm ?? (/\.(?:eth|ton|t\.me)$/i.test(named ?? '') ? named : ''), chain = findChain(s.replace(/\bbase(?=[\s-]+(?:fees?|supply|rates?|prices?|apy|yield|assets?|units?|layers?|case|currency|reward|gas|cost)\b)|\b(?:data|knowledge|code|user|cost) ?base\b/gi, ' ')), hash = HASH.exec(s)?.[0] ?? TON_HASH.exec(s)?.[0], token = TOKEN.exec(s.replace(/\bnative\s+(?:ETH|TON|POL)\b/gi, ' '))?.[1];
  if (path === '/balance') { put('address', address); put('chain', chain); if (address && !/^(?:ETH|TON|GRAM|POL)$/.test(token ?? '')) put('token', token); }
  else if (path === '/at-block') { if (/\bsupply\b/i.test(s) && !/\bbalance\b/i.test(s) && (evm || token && !/^(?:ETH|BTC|TON|GRAM|POL)$/.test(token))) { put('metric', 'total supply'); put('address', evm ?? token); } put('address', address); put('block', block(s)); put('chain', chain); if (/\b(?:transaction count|nonce|number of transactions)\b/i.test(s)) put('metric', 'transaction count'); }
  else if (path === '/gas') { put('chain', chain); const n = block(s), units = /(\d[\d,]*)[- ]?(?:units? of )?gas\b(?! price)/i.exec(s)?.[1]; put('block', blocksIn(s) || !units && (rangeSaid(s) || usualGas(s)) ? s : units && units.replace(/,/g, '') !== n ? (n ? `block ${n} for ${units} gas` : `${units} gas`) : n); }
  else if (path === '/verify' || path === '/tx') {
    put('tx_hash', hash);
    if (hash) {
      put('chain', chain ?? (ton ? 'ton' : ''));
      // The person who asks "did it reach X?" must not get "yes" for a payment to someone else.
      const wallets = [...new Set(s.match(/\b0x[0-9a-fA-F]{40}\b/g) ?? [])], role = (x: string): string => { const i = s.indexOf(x), b = s.slice(Math.max(0, i - 32), i), f = s.slice(i + x.length, i + x.length + 24); return /\b(?:contract|token)\b[^.?!]{0,16}$/i.test(b) ? 'token' : /\b(?:from|sender|sent by|paid by|payer)\b[^.?!]{0,14}$/i.test(b) || /^\s*(?:really\s+|ever\s+|actually\s+)?(?:send|sent|sends|pay|paid|pays|transfer(?:red)?)\b/i.test(f) ? 'from' : /\b(?:to|recipient|reach(?:ed)?|payee|receiver)\b[^.?!]{0,14}$/i.test(b) || /^\s*(?:receive[ds]?|get|got)\b/i.test(f) ? 'to' : ''; };
      if (path === '/verify' && wallets.length === 2) { const r = wallets.map(role); if (r[0] && r[1] && r[0] !== r[1]) wallets.forEach((x, i) => put(r[i]!, x)); }
      const at = address ? s.indexOf(address) : -1, before = at < 0 ? '' : s.slice(Math.max(0, at - 32), at);
      if (path === '/tx') put('account', ton);
      else if (wallets.length > 1) { /* two addresses: only their roles above count, and a role that is not clear is not guessed */ }
      else if (address && /\b(?:contract|token)\b[^.?!]{0,16}$/i.test(before)) put('token', address);
      else if (address) put(/\b(?:from|sender|sent by|paid by|payer)\b[^.?!]{0,14}$/i.test(before) ? 'from' : 'to', address);
      const sums = [...s.matchAll(/(?<![\w.])(\d[\d,]*(?:\.\d+)?)\s*(USDC|USDT|DAI|WETH|ETH|TON|GRAM|POL|BNB)\b/g)];
      if (path === '/verify' && sums.length === 1 && !/\b(?:fees?|gas)\b[^.?!]{0,20}$/i.test(s.slice(0, sums[0]!.index))) { put('amount', sums[0]![1]!.replace(/,/g, '')); if (!out.get('token')) put('token', sums[0]![2]); }
    }
  }
  else if (path === '/supply') { put('token', ton ?? evm ?? token); if (out.get('token')) put('chain', chain); }
  else if (path === '/liquidity') { put('pool', ton ?? evm); const pair = [...new Set([...s.matchAll(new RegExp(TOKEN.source, 'g'))].map((m) => m[1]!))]; if (!ton && !evm && pair.length === 2 && !/\b(?:v2|v4|curve|balancer|sushi\w*|pancake\w*|aerodrome|velodrome|camelot)\b/i.test(s)) put('pool', `${pair.join('/')}${/\b(0\.01|0\.05|0\.3|1)\s?% (?:fee|pool|tier)/i.exec(s)?.[0].replace(/^/, ' ') ?? ''}`); if (out.get('pool')) put('chain', chain); }
  else if (path === '/dns') { const host = /(?<![\w@.-])(?:_[a-z0-9-]+\.)+(?:[a-z0-9-]+\.)+[a-z]{2,20}(?![\w-])/i.exec(s)?.[0] ?? named ?? /(?<![\w@.-])(?:[a-z0-9-]+\.)+[a-z][a-z-]{1,20}(?![\w-])/i.exec(s.replace(/\b(?:e\.g|i\.e|etc)\.?/gi, ' '))?.[0]; put('name', host); if (host) { const two = /\b(AAAA|CNAME|MX|NS|TXT|SOA|CAA|SRV|DS|A)\s+(?:and|or|and also)\s+(?:an?\s+)?(AAAA|CNAME|MX|NS|TXT|SOA|CAA|SRV|DS|A)\s+records?\b/.exec(s); put('record_type', two && two[1] !== two[2] ? `${two[1]},${two[2]}` : RECORD.exec(s)?.[1]); } }
  else if (path === '/validator') { const n = /\b(?:validator|index)\s*(?:index|number|no\.?|#)?\s*#?(\d{1,8})\b/i.exec(s)?.[1]; put('validator', /\b0x[0-9a-f]{96}\b/i.exec(s)?.[0] ?? n ?? ton); if (out.get('validator')) put('chain', chain); }
  else if (path === '/authentic') put('code', (/\b(?:vin|vehicle|chassis)\b/i.test(s) ? /\b(?=[A-Z0-9]*\d)(?=[A-Z0-9]*[A-Z])[A-HJ-NPR-Z0-9]{17}\b/.exec(s)?.[0] : '') || code(s));
  else if (path === '/hashprice') { put('block_height', block(s)); if (/\b(?:144|average|mean|day(?:'s)? of)\b[^.?!]{0,40}\b(?:blocks?|fees?)\b|\bfees?\b[^.?!]{0,40}\b(?:144|average|mean)\b/i.test(s)) put('fees', 'average'); put('unit', /(?<![\w.,/-])\d[\d,]*(?:\.\d+)?\s*[TPE]H(?:\/s|ps)?\b/.exec(s)?.[0] ?? /(?<![\w-])[TPE]H(?:\/s|ps)?\b/.exec(s)?.[0]); const j = /(\d+(?:\.\d+)?)\s*(?:J\/TH|W\/TH|joules? per (?:TH|terahash))/i.exec(s)?.[1]; put('efficiency', j && `${j} J/TH`); }
  else if (path === '/crossing') { const header = hash && /\bblock\b[^.?!]{0,120}\bhash\b|\bhash of\b[^.?!]{0,40}\bblock\b|\bblock ?hash\b|\b(?:state|receipts?)[- ]?root\b/i.test(s) && !/\b(?:tx|txn|transaction|transfer|bridge\w*)\b/i.test(s); const settled = !hash && !address && /\bfinal(?:i[sz]ed|ity)?\b/i.test(s) && block(s); put('reference', header || settled || !hash && evm && chainsIn(s).length > 0 ? s.slice(0, 3900) : hash); if (hash || settled) put('chains', chain); }
  else if (path === '/route') { const s = digitsOf(raw).replace(/\b(?:at least|a minimum of|minimum|no less than|not less than|more than|less than|over|under|above|below)\s+\d[\d.,]*(?=\s*[A-Za-z])/gi, ' '); const names = [...new Set([...s.matchAll(new RegExp(TOKEN.source, 'g'))].map((m) => m[1]!))], sold = new RegExp(`(?<![\\w.,])(\\d{1,3}(?:[ \\u00a0\\u202f]\\d{3})+|\\d[\\d.,]*\\d|\\d)\\s*${TOKEN.source}`).exec(s); if (names.length === 2 && sold && !/\b(?:buy|get|receive|obtain|acquire)\s+(?:exactly\s+|about\s+)?$/i.test(s.slice(0, sold.index)) && !/[-−]\s*$/.test(s.slice(0, sold.index))) { put('amount', /[ \u00a0\u202f]/.test(sold[1]!) && /\b(?:version|v|wallet|account|chain id|step|option|slippage)\s*$/i.test(s.slice(0, sold.index)) ? sold[1]!.replace(/^\d+[ \u00a0\u202f]/, '').replace(/[ \u00a0\u202f]/g, '') : sold[1]!.replace(/[ \u00a0\u202f]/g, '')); put('from', sold[2]); put('to', names.find((n) => n !== sold[2])); put('chain', chain); } }
  else if (path === '/invoice') { if (hash) { put('tx_hash', hash); put('chain', chain); } else if (address) { put('to', address); put('token', token); put('amount', new RegExp(`(\\d[\\d,]*(?:\\.\\d+)?)\\s*(?:${token ?? 'TON'})\\b`).exec(s)?.[1]?.replace(/,/g, '')); put('memo', /\b(?:memo|comment|reference)\s*(?:is|:|of)?\s*["'“]?([\w#-]{2,60})/i.exec(s)?.[1]); } }
  else if (path === '/yield') { const all = [...new Set([...s.matchAll(/\b(Aave(?:\s+V?[123]\b)?|Compound(?:\s+(?:V?[123]|III)\b)?|Morpho|Spark(?:Lend)?|Lido|Rocket ?Pool|Tonstakers|Ethena|Sky|Ondo|bemo|Renzo|Kelp|Puffer|Swell|StakeWise|Maple|Frax)\b/gi)].map((m) => m[1]!.replace(/III/, 'V3')))]; /* two names ask for a comparison, and the asset alone gives one */ if (new Set(all.map((x) => x.slice(0, 4).toLowerCase())).size === 1) put('protocol', all[0]); put('asset', token); if (out.get('protocol') || out.get('asset')) put('chain', chain); }
  else if (path === '/signed') { const sum = /\b(?:[0-9a-f]{128}|[0-9a-f]{96}|[0-9a-f]{64}|[0-9a-f]{40}|[0-9a-f]{32})\b/i.exec(s)?.[0], doc = /\b(?:bytes?|word|text|string|characters?|contents?|message|contain(?:s|ing|ed)?|holds?|holding)\s+(?:are |is |of |exactly |only |just |the |text |string |words? |sentence |phrase |message )*(?:["“]([^"”]{1,400})["”]|['‘`]([^'’`]{1,400})['’`](?!\w)|(?!(?:are|is|of|in|to|and|with|the|a|that|does|was|file|matches?)\b)([\w.-]{1,60}))/i.exec(s); if (sum && doc) { const feed = /\b(?:one|a|single|trailing|final|followed by (?:one|a)?)\s*(?:LF|line ?feed|newline)\b/i.test(s) && !/\b(?:without|no|not)\b(?:(?!\b(?:one|and|but|with|plus|single)\b)[^.;:]){0,50}(?:LF|line ?feed|newline)\b/i.test(s); put('checksum', sum); put('document', `${doc[1] ?? doc[2] ?? doc[3]}${feed ? '\n' : ''}`); } }
  return out;
}
