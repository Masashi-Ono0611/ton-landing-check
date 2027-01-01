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
it('needs the whole text and the right kind of value', () => {
  const M = '900150983cd24fb0d6963f7d28e17f72'; expect(first('/signed', `Is ${M} the MD5 of exactly three ASCII letters abc with no newline?`)).toMatchObject({ authentic: true });
  expect(first('/signed', `Is ${M} the SHA-256 of exactly three ASCII letters abc with no newline?`)).toMatchObject({ authentic: false }); expect(first('/signed', `Is ${M} the MD5 of a file containing exactly three ASCII letters abc without spaces, followed by a CRLF?`)?.authentic ?? null).not.toBe(true);
});
it('hashes one letter with an accent', () => { expect(first('/signed', 'A label is the single precomposed character é, encoded in UTF-8 as bytes C3 A9 without a newline. The archive lists SHA-256 4a99557e4033c3539de2eb65472017cad5f9557f7a0625a09f1c3f6e2ba69c4c. Does the label pass verification?')).toMatchObject({ authentic: true }); });
it('builds no file from a mark in front or a byte behind', () => { for (const x of ['a UTF-8 file with a BOM containing the single character é', 'the single character é followed by a null byte in UTF-8', 'a UTF-8 file containing the single character é and a CRLF']) expect(first('/signed', `Is 66ddcd97cfdeabb2f6fb8a999b4bc76f the MD5 of ${x}?`)?.authentic ?? null, x).not.toBe(true); });
