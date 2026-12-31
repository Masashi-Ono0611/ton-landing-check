import { EVM_ADDRESS, findChain, findTonAddress } from './chains';

/*
 * A person who tries a check by hand often sends one sentence in "question" and no field. The things that these checks need have a
 * fixed form: an address, a hash, a chain, a number. So code copies them out of the sentence. Nothing is guessed: what is not there stays empty.
 */
const NAME = /(?<![\w@.-])(?:[a-z0-9-]+\.)+(?:eth|ton|t\.me|com|org|net|io|gov|edu|dev|app|xyz|info|co|ai|tech|cloud|finance|online|site|page|link|gg|tv|to|cc|biz|int|mil|me|us|ca|au|nz|in|sg|hk|kr|cn|tw|jp|uk|ie|de|fr|es|pt|it|nl|be|ch|at|se|no|dk|fi|pl|cz|ua|br|mx|ar|cl|za|ru|eu)\b/i;
const HASH = /(?<![0-9a-fx])0x[0-9a-f]{64}(?![0-9a-f])/i, TON_HASH = /(?<![\w+/=-])(?:[0-9a-f]{64}|(?=[\w+/-]*\d)(?=[\w+/-]*[a-z])(?=[\w+/-]*[A-Z])[\w+/-]{43}=)(?![\w+/=])/;
const TOKEN = /\b(USDC|USDT|DAI|WETH|stETH|wstETH|WBTC|cbBTC|PYUSD|USDe|sUSDe|USDS|sUSDS|LINK|UNI|AAVE|MKR|SHIB|PEPE|EURC|FRAX|LUSD|crvUSD|GHO|rETH|cbETH|tsTON|NOT|DOGS|jUSDT|jUSDC|ETH|BTC|TON|GRAM|POL)\b/;
const RECORD = /\b(AAAA|CNAME|MX|NS|TXT|SOA|CAA|SRV|PTR|DNSKEY|DS|A)\b(?=\s+records?\b|\s*[,?]|\s+for\b)/;
const block = (s: string) => /\b(?:blocks?|height)(?:\s+(?:number|height|no\.?))?\s*#?\s*(\d{1,3}(?:,\d{3})+|\d{1,9})\b/i.exec(s)?.[1]?.replace(/,/g, '') ?? '';
/** An identifier with a check digit, or a code that stands beside its own name. */
const code = (s: string) => /\b(?:97[89][- ]?(?:\d[- ]?){9}\d|(?:\d[- ]?){14}\d|(?:\d[- ]?){12,13}\d|(?:\d[- ]?){11}\d|(?:\d[- ]?){9}[\dXx]|\d{8})\b/.exec(s.replace(/\b(ISBN|EAN|GTIN|UPC)[- ]?1[0-4]\b/gi, '$1'))?.[0].replace(/[- ]/g, '') ?? '';

export function filled(path: string, q: URLSearchParams): URLSearchParams {
  const s = (q.get('question') ?? '').trim(); if (!s || s.length > 6000 || [...q].some(([k, v]) => k !== 'question' && k !== 'format' && v.trim())) return q;
  const out = new URLSearchParams(q), put = (k: string, v: string | null | undefined) => { if (v) out.set(k, v); };
  const ton = findTonAddress(s), evm = EVM_ADDRESS.exec(s)?.[0], named = NAME.exec(s)?.[0], address = ton ?? evm ?? (/\.(?:eth|ton|t\.me)$/i.test(named ?? '') ? named : ''), chain = findChain(s.replace(/\bbase(?=[\s-]+(?:fees?|supply|rates?|prices?|apy|yield|assets?|units?|layers?|case|currency|reward|gas|cost)\b)|\b(?:data|knowledge|code|user|cost) ?base\b/gi, ' ')), hash = HASH.exec(s)?.[0] ?? TON_HASH.exec(s)?.[0], token = TOKEN.exec(s.replace(/\bnative\s+(?:ETH|TON|POL)\b/gi, ' '))?.[1];
  if (path === '/balance') { put('address', address); put('chain', chain); if (address && !/^(?:ETH|TON|GRAM|POL)$/.test(token ?? '')) put('token', token); }
  else if (path === '/at-block') { put('address', address); put('block', block(s)); put('chain', chain); if (/\b(?:transaction count|nonce|number of transactions)\b/i.test(s)) put('metric', 'transaction count'); }
  else if (path === '/gas') { put('chain', chain); const n = block(s), units = /(\d[\d,]*)[- ]?(?:units? of )?gas\b(?! price)/i.exec(s)?.[1]; put('block', units && units.replace(/,/g, '') !== n ? (n ? `block ${n} for ${units} gas` : `${units} gas`) : n); }
  else if (path === '/verify' || path === '/tx') {
    put('tx_hash', hash);
    if (hash) {
      put('chain', chain ?? (ton ? 'ton' : ''));
      // The person who asks "did it reach X?" must not get "yes" for a payment to someone else.
      const at = address ? s.indexOf(address) : -1, before = at < 0 ? '' : s.slice(Math.max(0, at - 32), at);
      if (path === '/tx') put('account', ton);
      else if (address && /\b(?:contract|token)\b[^.?!]{0,16}$/i.test(before)) put('token', address);
      else if (address) put(/\b(?:from|sender|sent by|paid by|payer)\b[^.?!]{0,14}$/i.test(before) ? 'from' : 'to', address);
      const sums = [...s.matchAll(/(?<![\w.])(\d[\d,]*(?:\.\d+)?)\s*(USDC|USDT|DAI|WETH|ETH|TON|GRAM|POL|BNB)\b/g)];
      if (path === '/verify' && sums.length === 1 && !/\b(?:fees?|gas)\b[^.?!]{0,20}$/i.test(s.slice(0, sums[0]!.index))) { put('amount', sums[0]![1]!.replace(/,/g, '')); if (!out.get('token')) put('token', sums[0]![2]); }
    }
  }
  else if (path === '/supply') { put('token', ton ?? evm ?? token); if (out.get('token')) put('chain', chain); }
  else if (path === '/liquidity') { put('pool', ton ?? evm); if (out.get('pool')) put('chain', chain); }
  else if (path === '/dns') { const host = named ?? /(?<![\w@.-])(?:[a-z0-9-]+\.)+[a-z][a-z-]{1,20}(?![\w-])/i.exec(s.replace(/\b(?:e\.g|i\.e|etc)\.?/gi, ' '))?.[0]; put('name', host); if (host) put('record_type', RECORD.exec(s)?.[1]); }
  else if (path === '/validator') { const n = /\b(?:validator|index)\s*(?:index|number|no\.?|#)?\s*#?(\d{1,8})\b/i.exec(s)?.[1]; put('validator', /\b0x[0-9a-f]{96}\b/i.exec(s)?.[0] ?? n ?? ton); if (out.get('validator')) put('chain', chain); }
  else if (path === '/authentic') put('code', code(s));
  else if (path === '/hashprice') { put('block_height', block(s)); if (/\b(?:144|average|mean|day(?:'s)? of)\b[^.?!]{0,40}\b(?:blocks?|fees?)\b|\bfees?\b[^.?!]{0,40}\b(?:144|average|mean)\b/i.test(s)) put('fees', 'average'); put('unit', /(?<![\w-])[TPE]H(?:\/s|ps)?\b/.exec(s)?.[0]); const j = /(\d+(?:\.\d+)?)\s*(?:J\/TH|W\/TH|joules? per (?:TH|terahash))/i.exec(s)?.[1]; put('efficiency', j && `${j} J/TH`); }
  else if (path === '/crossing') { put('reference', hash); if (hash) put('chains', chain); }
  else if (path === '/invoice') { if (hash) { put('tx_hash', hash); put('chain', chain); } else if (address) { put('to', address); put('token', token); put('amount', new RegExp(`(\\d[\\d,]*(?:\\.\\d+)?)\\s*(?:${token ?? 'TON'})\\b`).exec(s)?.[1]?.replace(/,/g, '')); put('memo', /\b(?:memo|comment|reference)\s*(?:is|:|of)?\s*["'“]?([\w#-]{2,60})/i.exec(s)?.[1]); } }
  else if (path === '/yield') { const all = [...new Set([...s.matchAll(/\b(Aave(?:\s+V?[123]\b)?|Compound(?:\s+(?:V?[123]|III)\b)?|Morpho|Spark(?:Lend)?|Lido|Rocket ?Pool|Tonstakers|Ethena|Sky)\b/gi)].map((m) => m[1]!.replace(/III/, 'V3')))]; /* two names ask for a comparison, and the asset alone gives one */ if (new Set(all.map((x) => x.slice(0, 4).toLowerCase())).size === 1) put('protocol', all[0]); put('asset', token); if (out.get('protocol') || out.get('asset')) put('chain', chain); }
  else if (path === '/signed') { const sum = /\b(?:[0-9a-f]{128}|[0-9a-f]{96}|[0-9a-f]{64}|[0-9a-f]{40}|[0-9a-f]{32})\b/i.exec(s)?.[0], doc = /\b(?:bytes?|word|text|string|characters?|contents?|message|contain(?:s|ing|ed)?|holds?|holding)\s+(?:are |is |of |exactly |only |just |the |text |string |words? |sentence |phrase |message )*(?:["“]([^"”]{1,400})["”]|['‘`]([^'’`]{1,400})['’`](?!\w)|(?!(?:are|is|of|in|to|and|with|the|a|that|does|was|file|matches?)\b)([\w.-]{1,60}))/i.exec(s); if (sum && doc) { const feed = /\b(?:one|a|single|trailing|final|followed by (?:one|a)?)\s*(?:LF|line ?feed|newline)\b/i.test(s) && !/\b(?:without|no|not)\b(?:(?!\b(?:one|and|but|with|plus|single)\b)[^.;:]){0,50}(?:LF|line ?feed|newline)\b/i.test(s); put('checksum', sum); put('document', `${doc[1] ?? doc[2] ?? doc[3]}${feed ? '\n' : ''}`); } }
  return out;
}
