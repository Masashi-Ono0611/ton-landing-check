// Signs and uploads evaluation rows to the Telegraph testnet pool.
// Usage: node scripts/submit-rows.ts <rows.jsonl> <INTENT> [--send]
// The key is read from the macOS Keychain and is never printed.
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { privateKeyToAccount } from 'viem/accounts';

const NODE = 'https://devnode.telegraphprotocol.com';
const WALLET = '0x0e2a6fDd16B57854485FAF2d2Ee524831083F001';

const [file, intent, flag] = process.argv.slice(2);
if (!file || !/^[A-Z][A-Z0-9_]+$/.test(intent ?? '')) throw new Error('Give a rows file and an intent.');
const body = readFileSync(file);
const rows = body.toString().trim().split('\n').map((l) => JSON.parse(l));
for (const r of rows) if (!r.prompt || !r.truth || !r.chosen || !r.rejected) throw new Error('A row has an empty field.');
console.log({ rows: rows.length, intent });

if (flag === '--send') {
  const key = execFileSync('security', ['find-generic-password', '-s', 'telegraph-hackathon-sepolia', '-a', WALLET, '-w'], { encoding: 'utf8' }).trim();
  const account = privateKeyToAccount((key.startsWith('0x') ? key : `0x${key}`) as `0x${string}`);
  if (account.address !== WALLET) throw new Error('The key does not match the wallet.');
  const nonce = randomBytes(16).toString('hex');
  const message = ['Telegraph eval-pool submission v1', `intent_id: ${intent}`, `body_sha256: ${createHash('sha256').update(body).digest('hex')}`, `nonce: ${nonce}`, 'chain_id: 11155111'].join('\n');
  const res = await fetch(`${NODE}/api/evalpool/submissions?intent_id=${intent}&submitter=${WALLET}`, {
    method: 'POST', body,
    headers: { 'content-type': 'application/x-ndjson', 'x-evalpool-signature': await account.signMessage({ message }), 'x-evalpool-nonce': nonce },
  });
  const reply = await res.text();
  writeFileSync(`${file}.reply-${Date.now()}.json`, reply, { flag: 'wx', mode: 0o600 }); // It holds the reasons why rows were held back, and the network does not show them again.
  console.log(res.status, reply);
  if (!res.ok) process.exitCode = 1;
}
