// Writes src/aatl.ts and src/eutl.ts: the authorities that PDF readers trust for signatures.
// The Adobe Approved Trust List comes with whole certificates, because a file can leave out the root.
// The EU Trusted Lists are 20 times larger, so only the SHA-256 fingerprints are kept. The files of these signers nearly always hold the certificate itself.
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';

async function read(name: string, least: number): Promise<string[]> {
  const res = await fetch(`https://trustlist.adobe.com/${name}12.acrobatsecuritysettings`);
  if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
  const file = Buffer.from(await res.arrayBuffer());
  let xml = '';
  for (let at = file.indexOf('stream'); at >= 0; at = file.indexOf('stream', at + 6)) {
    if (file.subarray(at - 3, at).toString() === 'end') continue;
    const start = at + 6 + (file[at + 6] === 13 ? 2 : 1), end = file.indexOf('endstream', start);
    try { const t = inflateSync(file.subarray(start, end)).toString('utf8'); if (t.includes('<Certificate>')) xml += t; } catch { /* another kind of stream */ }
  }
  const all = [...xml.matchAll(/<Identity>.*?<\/Identity>/gs)].map((m) => m[0]).filter((i) => i.includes('<Root>1</Root>')).map((i) => /<Certificate>([^<]+)</.exec(i)![1]!.replace(/\s+/g, ''));
  if (all.length < least) throw new Error(`${name}: only ${all.length}`);
  console.log(name, all.length);
  return [...new Set(all)].sort();
}
const day = new Date().toISOString().slice(0, 10), save = (file: string, head: string, lines: string[]) => writeFileSync(new URL(`../src/${file}`, import.meta.url), `/** ${head}, read on ${day} by scripts/trust-list.ts. */\n${lines.join('\n')}\n\`.trim().split('\\n');\n`.replace('*/\n', `*/\nexport const ${file.slice(0, 4).toUpperCase()}: string[] = \`\n`));
const [adobe, eu] = await Promise.all([read('tl', 100), read('eutl', 2000)]);
save('aatl.ts', 'Roots of the Adobe Approved Trust List', adobe);
save('eutl.ts', 'SHA-256 fingerprints of the authorities in the European Union Trusted Lists, as Adobe gives them to PDF readers', eu.map((c) => createHash('sha256').update(Buffer.from(c, 'base64')).digest('base64')).sort());
