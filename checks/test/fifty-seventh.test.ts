import { afterEach, expect, test } from 'vitest';
import { vendor } from '../src/registry.ts';

const old = globalThis.fetch; afterEach(() => { globalThis.fetch = old; });
const ask = async (who: string, name: string) => { globalThis.fetch = (async () => new Response(JSON.stringify({ isValid: true, userError: 'VALID', name, address: 'X' }))) as typeof fetch; return String((await vendor({ vendor: who, vat_number: 'FI03134717' })).answer); };
test('a university in the language of its country, and two universities of one town', async () => {
  expect(await ask('University of Helsinki', 'Helsingin Yliopisto')).toContain('very likely the same institution');
  for (const [a, b] of [['University of Turku', 'Helsingin Yliopisto'], ['Technical University of Munich', 'Technical University of Berlin'], ['University of Hamburg', 'Hamburg University of Technology'], ['University of Hamburg', 'Technische Universität Hamburg'], ['Complutense University of Madrid', 'Universidad Autónoma de Madrid']] as const) expect(await ask(a, b), `${a} / ${b}`).not.toContain('very likely the same');
});
