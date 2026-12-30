/**
 * The network often has no value for an optional field, and then puts the whole question there: "downtime=Did GitHub Actions meet its
 * 99.9% uptime in November?". Read as a value, that is wrong, and the check refuses a question that it could answer.
 * Such a sentence belongs in "question", and the field is empty.
 */
/** Not here: /signed, which reads a full sentence in its fields by itself. */
const OPTIONAL: Record<string, string[]> = {
  '/health': ['expect'], '/contract': ['chain'], '/fx': ['amount'], '/quote': ['currency', 'quoted_rate'], '/mail': ['record_type'], '/forecast': ['window_hours'], '/storm': ['window_hours'], '/ledger': ['tolerance'], '/macro': ['year'],
  '/order': ['po_number', 'vendor', 'limit'], '/payment': ['institution'], '/sanctions': ['list'], '/sla': ['period', 'downtime', 'maintenance', 'failed_requests', 'total_requests', 'measured_uptime', 'target'], '/tx-risk': ['chain'], '/classify': ['categories'],
  '/hashprice': ['block_height', 'efficiency', 'unit'], '/at-block': ['chain', 'metric'], '/authentic': ['code', 'brand'], '/dns': ['record_type', 'type'], '/balance': ['token'], '/gas': ['block'], '/supply': ['chain'],
  '/invoice': ['order_id', 'merchant', 'currency', 'to', 'amount', 'token', 'memo', 'from', 'since', 'tx_hash', 'chain'], '/verify': ['from', 'to', 'amount', 'token'], '/route': ['chain'], '/validator': ['chain'], '/yield': ['protocol', 'asset', 'chain', 'project', 'symbol'], '/tx': ['chain', 'account'],
};
const flat = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();

export function tidy(path: string, q: URLSearchParams): URLSearchParams {
  const keys = Object.hasOwn(OPTIONAL, path) ? OPTIONAL[path]! : [], out = new URLSearchParams(q), all = [...q].filter(([, v]) => v.trim());
  for (const k of keys) {
    const v = (q.get(k) ?? '').trim(); if (v.split(/\s+/).length < 5) continue;
    // A sentence that ends as a question, or that stands word for word in another field as well.
    if (!/\?["'”)\]]*$/.test(v) && !all.some(([other, w]) => other !== k && flat(w) === flat(v))) continue;
    out.delete(k); if (!(out.get('question') ?? '').trim()) out.set('question', v);
  }
  return out;
}
/** The same request with its fields put right. */
export function tidied(req: Request): Request {
  const u = new URL(req.url), q = tidy(u.pathname, u.searchParams); if (q.toString() === u.searchParams.toString()) return req;
  u.search = q.toString(); return new Request(u.toString(), req);
}
