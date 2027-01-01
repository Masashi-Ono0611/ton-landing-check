import { expect, it } from 'vitest';
import { first } from '../src/said.js';

const BARE = 'b94d27b9934d3e08a52e52d7da7dabfac484efe37a5380ee9088f7ace2efcde9', FED = 'a948904f2f0f479b8f8197694b30184b0d2ed1c1cd2a1ec0fb85d299a192a447';
it('counts a line feed that the question puts behind the text', () => {
  const q = (sum: string, end: string) => `A clue file contains exactly the eleven lowercase ASCII characters 'hello world' ${end}. The publisher lists SHA-256 ${sum}. Should this download pass verification?`;
  expect(first('/signed', q(BARE, 'followed by one LF byte'))).toMatchObject({ authentic: false }); expect(first('/signed', q(FED, 'followed by one LF byte'))).toMatchObject({ authentic: true });
  expect(first('/signed', q(BARE, 'with no trailing newline'))).toMatchObject({ authentic: true }); for (const end of ['followed by two LF bytes', 'followed by one CRLF pair']) expect(first('/signed', q(BARE, end))?.authentic ?? null, end).not.toBe(true);
  const M = 'b1946ac92492d2347c6235b4d2611184'; expect(first('/signed', `Is ${M} the MD5 of "hello" followed by a newline?`)).toMatchObject({ authentic: true });
  for (const x of ['not followed by a newline', 'with a newline at the beginning', 'followed by a newline, then a tab']) expect(first('/signed', `Is ${M} the MD5 of "hello" ${x}?`)?.authentic ?? null, x).not.toBe(true);
});
