// Registers one miner YAML on the Telegraph testnet (Ethereum Sepolia).
// Usage: node scripts/register.ts <yaml file name> [--send] [--update <registration id>]
//        node scripts/register.ts --deregister <registration id> [--send]   ends a miner that must not run any more
// Without --send it only reads. The key is read from the macOS Keychain and is never printed.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { createPublicClient, createWalletClient, http, parseAbi } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { sepolia } from 'viem/chains';

const DIAMOND = '0x72a70e949362670Bf8bceAd24eFC5b8f950aa08b';
const USDC = '0xcc194e1a843B658526D0D5C431f670028582Ae17';
const WALLET = '0x0e2a6fDd16B57854485FAF2d2Ee524831083F001';
// Two services share this wallet: the TON miners here, and the False Green miners in ../checks.
const HOMES = [[new URL('../yaml/', import.meta.url), 'https://ton-direct-miners.ton-direct-miners.workers.dev'], [new URL('../../checks/yaml/', import.meta.url), 'https://false-green.ton-direct-miners.workers.dev']] as const;
const BOND = 5_000_000n; // 5 test USDC, to mint and allow at one time
const NEXT = 100_000n; // one more miner took 0.07 test USDC
const MIN_PRICE = 10_000n; // $0.01, the lowest price allowed

const erc20 = parseAbi([
  'function mint(address,uint256)',
  'function approve(address,uint256) returns (bool)',
  'function balanceOf(address) view returns (uint256)',
  'function allowance(address,address) view returns (uint256)',
]);
const registry = parseAbi([
  'function registerMiner(string,bytes32,address,uint256,string[]) returns (uint256)',
  'function updateMiner(uint256,string,bytes32,address,uint256,string[])',
  'function deregisterMiner(uint256)',
  'function minerBondOf(address) view returns (uint256,uint256,uint256)',
]);

const chain = createPublicClient({ chain: sepolia, transport: http('https://ethereum-sepolia-rpc.publicnode.com') });
if ((await chain.getChainId()) !== 11155111) throw new Error('Wrong chain.');
const signer = () => {
  const key = execFileSync('security', ['find-generic-password', '-s', 'telegraph-hackathon-sepolia', '-a', WALLET, '-w'], { encoding: 'utf8' }).trim();
  const account = privateKeyToAccount((key.startsWith('0x') ? key : `0x${key}`) as `0x${string}`);
  if (account.address !== WALLET) throw new Error('The key does not match the wallet.');
  return { account, wallet: createWalletClient({ account, chain: sepolia, transport: http('https://ethereum-sepolia-rpc.publicnode.com') }) };
};
const done = async (name: string, hash: `0x${string}`) => {
  const receipt = await chain.waitForTransactionReceipt({ hash, confirmations: 2, timeout: 180_000 });
  console.log(name, receipt.status, hash);
  if (receipt.status !== 'success') throw new Error(`${name} failed.`);
  return receipt;
};

const [first, ...rest] = process.argv.slice(2);
const end = first === '--deregister' && /^\d+$/.test(rest[0] ?? '') && (rest.length === 1 || (rest.length === 2 && rest[1] === '--send')) ? BigInt(rest[0]) : null;
if (first === '--deregister' && end === null) throw new Error('Use --deregister <registration id>.');
if (end !== null) {
  const change = { address: DIAMOND, abi: registry, functionName: 'deregisterMiner', args: [end] } as const;
  await chain.simulateContract({ ...change, account: WALLET });
  if (rest[1] !== '--send') console.log('This would end miner', String(end), '- add --send to do it.');
  else await done('deregister', await signer().wallet.writeContract(change));
  process.exit(0);
}
const [file, flags] = [first, rest];
if (!file) throw new Error('Give a YAML file name.');
if (flags.length !== new Set(flags).size || flags.filter((f) => f === '--update').length > 1 || flags.some((f, i) => !['--send', '--update'].includes(f) && !(flags[i - 1] === '--update' && /^\d+$/.test(f)))) throw new Error('Unknown option.');
const send = flags.includes('--send');
const update = flags.includes('--update') ? BigInt(flags[flags.indexOf('--update') + 1]) : null;

const home = HOMES.find(([dir]) => existsSync(new URL(file, dir)));
if (!home) throw new Error('No such YAML file.');
const [dir, BASE] = home;
const bytes = readFileSync(new URL(file, dir));
// The registry parses YAML strictly and rejects a file for good. A colon inside an unquoted value is the mistake we made.
execFileSync('ruby', ['-ryaml', '-e', 't = STDIN.read; d = YAML.safe_load(t); walk = ->(n) { if n.is_a?(Psych::Nodes::Mapping); k = n.children.each_slice(2).map { |a, _| a.value }; abort "repeated key: #{k.tally.select { |_, c| c > 1 }.keys}" if k.uniq.size != k.size; end; (n.children || []).each(&walk) }; walk.(YAML.parse(t)); abort "not a map" unless d.is_a?(Hash) && d["name"].is_a?(String); im = d["intent_mapping"]; abort "bad mapping" unless im.is_a?(Hash); abort "an intent has no mapping" unless (ids = (d["semantics"] || {})["supported_intents"]).is_a?(Array) && ids.all? { |i| im[i].is_a?(Hash) }; im.each { |k, v| (v["output"] || {}).each { |f, o| abort "#{k}.#{f} has no path" unless o.is_a?(Hash) && [o["path"], o["formula"]].any? { |x| x.is_a?(String) && !x.strip.empty? } } }'], { input: bytes });
const intents = [...bytes.toString().matchAll(/^\s+- ([A-Z][A-Z0-9_]+)$/gm)].map((m) => m[1]);
if (intents.length !== 1) throw new Error(`Expected one intent, found ${intents.length}.`);
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
const url = `${BASE}/${file}`;
const served = await fetch(url);
if (!served.ok || sha(new Uint8Array(await served.arrayBuffer())) !== sha(bytes)) throw new Error('The served YAML differs from the local file.');

const read = async () => ({
  usdc: await chain.readContract({ address: USDC, abi: erc20, functionName: 'balanceOf', args: [WALLET] }),
  allowance: await chain.readContract({ address: USDC, abi: erc20, functionName: 'allowance', args: [WALLET, DIAMOND] }),
  bond: await chain.readContract({ address: DIAMOND, abi: registry, functionName: 'minerBondOf', args: [WALLET] }),
});
console.log({ url, hash: `0x${sha(bytes)}`, intents, ...(await read()) });

const args = [url, `0x${sha(bytes)}`, WALLET, MIN_PRICE, intents] as const;
const call = { address: DIAMOND, abi: registry, functionName: 'registerMiner', args } as const;

if (send) {
  const { account, wallet } = signer();
  const now = await read();
  if (update === null && now.usdc < NEXT) await done('mint', await wallet.writeContract({ address: USDC, abi: erc20, functionName: 'mint', args: [WALLET, BOND] }));
  if (update === null && now.allowance < NEXT) await done('approve', await wallet.writeContract({ address: USDC, abi: erc20, functionName: 'approve', args: [DIAMOND, BOND] }));
  if (update === null) {
    await chain.simulateContract({ ...call, account });
    const hash = await wallet.writeContract(call);
    await done('register', hash);
    // Another miner can take the id between a dry run and the real call, so read it from the event.
    const { logs } = await chain.getTransactionReceipt({ hash });
    const ids = new Set(logs.filter((l) => l.address.toLowerCase() === DIAMOND.toLowerCase() && BigInt(l.topics[2] ?? 0) === BigInt(WALLET)).map((l) => BigInt(l.topics[1]!)));
    console.log('miner id', ids.size === 1 ? String([...ids][0]) : `unclear, read the events of ${hash}`);
  } else {
    const change = { address: DIAMOND, abi: registry, functionName: 'updateMiner', args: [update, ...args] } as const;
    await chain.simulateContract({ ...change, account });
    await done('update', await wallet.writeContract(change));
  }
  console.log(await read());
}
