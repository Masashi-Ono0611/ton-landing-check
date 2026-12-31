const POWER = /(?:\$\s?(\d*\.?\d+)|(\d*\.?\d+)\s*(cents?|¢|dollars?|usd))\s*(?:per|a|an|\/)\s*(?:kwh|kilowatt[- ]?hour)/i;
const ASKS = /\b(?:profit\w*|worth|break[- ]?even|pays?|loss|earn\w*|margin|viable)\b/i;

/**
 * "Is mining profitable at 0.08 dollars per kWh with a machine of 17.5 J/TH?": the income of one TH/s against its power.
 * One TH/s at J joules per TH draws J watts, so it uses J x 24 / 1000 kWh a day.
 */
export function profit(asked: string, a: Record<string, unknown>): Record<string, unknown> {
  const m = POWER.exec(asked), even = a.break_even_usd_per_kwh, joules = a.efficiency_j_per_th, income = a.hashprice_usd_per_ph_day;
  if (!m || !ASKS.test(asked) || typeof even !== 'number' || typeof joules !== 'number' || typeof income !== 'number') return {};
  const price = Number(m[1] ?? m[2]) / (/^(?:cent|¢)/i.test(m[3] ?? '') ? 100 : 1);
  if (!(price > 0) || price > 5) return {};
  const cost = (joules * 24 * price) / 1000, gain = income / 1000, left = gain - cost, good = left > 0;
  const lead = good ? 'Yes, it covers its power' : 'No, it loses money', rest = good ? `$${left.toFixed(4)} is left` : `$${(-left).toFixed(4)} is lost`;
  return {
    power_price_usd_per_kwh: price,
    power_cost_usd_per_th_day: Number(cost.toFixed(6)),
    margin_usd_per_th_day: Number(left.toFixed(6)),
    answer: `${lead} at $${price} per kWh: a machine of ${joules} J/TH earns about $${gain.toFixed(4)} and uses about $${cost.toFixed(4)} of power per TH/s each day, so ${rest}. The two are equal at about $${even} per kWh. The machine, cooling and pool fees are not counted. ${a.answer}`,
  };
}
