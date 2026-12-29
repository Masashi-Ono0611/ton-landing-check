import { describe, expect, it } from 'vitest';
import { order } from '../src/books.ts';

const text = (o: { cap?: string; total?: string; ext?: string; tier?: string; state?: string; asked?: string; centre?: string } = {}) => `Pre-encumbrance check at Hollow Creek Mills. Verify (HC-PO-118, Bright Pump Works Inc (VND-77), $${o.asked ?? '2,150.00'}, CC-31-PUMPS) against the snapshot below. erp_extract: host: ledger.example as_of: 2026-12-15 po_header: po_id: HC-PO-118 vendor: "Bright Pump Works Inc (VND-77)" cost_center: "${o.centre ?? 'CC-31-PUMPS'}" stated_subtotal: 2000.00 freight_usd: 150.00 stated_po_total: ${o.total ?? '2150.00'} line_items: - line: 1, sku: SKU-1, desc: "Pump", qty: 3, unit_price: 500.00, stated_ext: ${o.ext ?? '1500.00'} - line: 2, sku: SKU-2, desc: "Hose", qty: 20, unit_price: 25.00, stated_ext: 500.00 approval_control: status: "${o.state ?? 'Approved'}" role: "Director (APR-5)" tier_limit_usd: ${o.tier ?? '5000.00'} budget_ledger: budget_cap_usd: ${o.cap ?? '10000.00'} prior_encumbrances_usd: 7000.00`;
const ask = (t: string, vendor = 'Bright Pump Works Inc (VND-77)') => order({ po_number: 'HC-PO-118', vendor, order: t, invoice: t, received: t, limit: t });

describe('an extract of an ERP system', () => {
  it('passes when everything fits', async () => {
    const a = await ask(text());
    expect(a).toMatchObject({ status: 'verified', verified: true, amount: 2150, budget_left_before: 3000 });
    expect(a.answer).toContain('USD 850.00 is left');
  });
  it('sees that the budget is too small although every sum is right', async () => {
    const a = await ask(text({ cap: '9000.00' }));
    expect(a).toMatchObject({ status: 'discrepancy', discrepancy: 150 });
    expect(a.answer).toContain('One check fails: the budget has only USD 2000.00 left');
  });
  it.each([[{ total: '2250.00', asked: '2,250.00' }, 'come to USD 2150.00'], [{ ext: '1600.00' }, 'line SKU-1 should be USD 1500.00'], [{ tier: '2000.00' }, 'over the sign-off limit'], [{ state: 'Pending' }, 'approval status is "Pending"'], [{ asked: '2,510.00' }, 'the request says USD 2510.00'], [{ centre: 'CC-13-PUMPS' }, 'cost centre CC-31-PUMPS']])('finds %j', async (o, say) => {
    const a = await ask(text(o)); expect(a.status).toBe('discrepancy'); expect(a.answer).toContain(say);
  });
  it('sees another vendor', async () => { expect((await ask(text(), 'Other Pumps Ltd')).answer).toContain('the order names Bright Pump Works Inc'); });
  it('does not take the total of a line, a line that it cannot read, or another order', async () => {
    const one = 'po_id: A-1 lines: - sku: A, qty: 2, unit_price: 5.00, total: 10.00 ';
    expect(await ask(`${one} stated_po_total: 100.00`)).toMatchObject({ status: 'discrepancy', amount: 100 });
    expect((await ask(`${one} - qty: 1, price: 5.00, sku: B, amount: 5.00 stated_po_total: 10.00`)).status).not.toBe('verified');
    expect((await order({ po_number: 'A-2', vendor: '', order: `${one} stated_po_total: 10.00`, invoice: '', received: '', limit: '' })).answer).toContain('about A-2, but the figures belong to A-1');
    expect((await order({ po_number: 'A-1', vendor: '', order: `${one} stated_po_total: 10.00`, invoice: '', received: '', limit: '$5' })).answer).toContain('over your limit');
    expect(await order({ po_number: 'A-1', vendor: '', order: `${one} stated_po_total_eur: 10.00`, invoice: '', received: '', limit: '' })).toMatchObject({ status: 'verified', currency: 'EUR' });
  });
  it('does not pass over another invoice or a receipt', async () => {
    const t = text(), with_ = (o: object) => order({ po_number: 'HC-PO-118', vendor: '', order: t, invoice: '', received: '', limit: '', ...o });
    expect(await with_({ invoice: 'Invoice total $2,900.00' })).toMatchObject({ status: 'discrepancy', discrepancy: 750 });
    expect((await with_({ invoice: 'Invoice total $2,150.00' })).status).toBe('verified');
    expect(await with_({ received: 'Goods receipt: 1 pump' })).toMatchObject({ status: 'not_verified', verified: false, answer: expect.stringContaining('did not compare the receipt') });
    expect((await with_({ invoice: t.slice(0, 200) })).status).toBe('verified');
    expect((await with_({ invoice: `${t} Invoice total: $2,900.00` })).status).not.toBe('verified');
    expect((await with_({ invoice: 'Invoice total EUR 2,150.00' })).answer).toContain('the invoice is in EUR');
    expect((await with_({ invoice: t.replaceAll('HC-PO-118', 'HC-PO-119') })).answer).toContain('about HC-PO-119');
  });
  it('takes a discount with a minus sign as a discount', async () => {
    expect((await ask('po_id: HC-PO-118 lines: - qty: 2, unit_price: 5.00, total: 10.00 discount: -1.00 stated_po_total: 9.00', '')).status).toBe('verified');
  });
  it('reads JSON too', async () => {
    const a = await ask('{"po_id":"HC-PO-118","lines":[{"sku":"A","qty":2,"unit_price":10.5,"ext":21}],"tax":1.00,"total":22.00}', '');
    expect(a).toMatchObject({ status: 'verified', amount: 22 });
  });
});
