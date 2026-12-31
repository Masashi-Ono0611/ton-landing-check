import { expect, it } from 'vitest';
import { filled } from '../src/filled';
import { shortAddress, wrongLength } from '../src/limit';

const got = (path: string, question: string, field: string) => filled(path, new URLSearchParams({ question })).get(field);
it('passes on the name of a protocol that is on no list', () => {
  expect(got('/yield', 'What does the protocol MoonBankFi pay on USDC deposits?', 'protocol')).toBe('MoonBankFi');
  expect(got('/yield', 'What does MoonBankFi pay on USDC?', 'protocol')).toBe('MoonBankFi');
  expect(got('/yield', 'What does Aave pay on USDC?', 'protocol')).toBe('Aave');
  expect(got('/yield', 'What is the best yield on USDC on Ethereum?', 'protocol')).toBeNull();
  expect(got('/yield', 'Which protocol does Ethereum offer for USDC?', 'protocol')).toBeNull();
});
it('passes on a token that is on no list', () => {
  expect([got('/route', 'How much USDC do I get for 100 FOOBARCOIN on Ethereum?', 'from'), got('/route', 'How much USDC do I get for 100 FOOBARCOIN on Ethereum?', 'to')]).toEqual(['FOOBARCOIN', 'USDC']);
});
it('says that a product number has the wrong length', () => {
  expect(wrongLength('Is ISBN 123 a valid book number?')?.answer).toMatch(/^No: 123 is not an ISBN\. An ISBN has 10 or 13 digits, and this has 3/);
  for (const s of ['Is ISBN 978-0-306-40615-7 valid?', 'Is ISBN 0-306-40615-2 valid?', 'Is ISBN 978 0 306 40615 7 valid?', 'Is ISBN-13 9780306406157 valid?', 'What is ISBN 13?', 'Is ISBN 0 8044 2957 X valid?', 'Is ISBN 9780306406157 2 of 3?', 'Is IMEI 35 209900 176148 1 valid?']) expect(wrongLength(s), s).toBeNull();
});
it('says that an address is not whole', () => {
  expect(shortAddress('What is the ETH balance of the address 0x123?')?.answer).toMatch(/^0x123 is not an address.*This one has 3, so a part of it is missing/);
  expect(shortAddress(`What is the ETH balance of 0x${'a'.repeat(40)}?`)).toBeNull();
});
