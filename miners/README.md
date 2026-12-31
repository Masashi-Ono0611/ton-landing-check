# TON Direct Miners

On TON, "success" does not prove that the money arrived, and "aborted" does not prove that it did not. The case with measurements is in [why-ton.md](../docs/why-ton.md).

On TON, one transfer is a chain of messages between accounts, and each account handles its message in its own transaction. The first success only shows that the message was sent. **TON Landing Check** follows every later message and answers with one status:

| Status | Meaning |
|---|---|
| `landed` | The recipient was credited and nothing was returned |
| `returned` | The transfer bounced, or the recipient sent the full token amount, or at least 95% of the coins, back |
| `failed` | No tokens moved to the recipient, or the deposit notice was forged |
| `partly_landed` | A batch in which only some transfers landed |
| `pending` | A later message is not processed yet |
| `mismatch` | A transfer exists, but its sender, recipient, amount or token differs from the claim |
| `succeeded` | EVM only. The transaction succeeded, but it sent no coins and recorded no ERC-20 transfer, for example an approval. This is not proof of a payment, so `verified` is false and we do not advise on a second payment. Also when the named recipient is the contract that was called and the tokens went elsewhere |
| `no_transfer` | The transaction succeeded, but there is no transfer to compare with the claimed payment |
| `undetermined` | The history could not be read far enough. It never guesses |

It covers the coin (GRAM, formerly Toncoin) and jettons (TON tokens), and transfers on seven EVM chains.

## What only a TON reader can answer

Most TON services copy an indexer. These answers come from the contracts, so they can say things an indexer does not.

- **Is this Telegram gift real?** Any NFT can claim to belong to any collection. `/authentic` asks the collection for the address of that item number and compares. `src/gifts.ts` lists 126 official gift collections. We rebuilt each address from Telegram's own contract code, key and content link, and checked that the contract is on chain.
- **Who owns @news, +888 0000 1234 or foundation.ton?** `/dns` reads Telemint (the contracts behind Fragment) and TON DNS. It separates "never sold on Fragment", "in auction" and "owned", and it says when a `.ton` name can be lost: 366 days after its last renewal.
- **What did this transaction do?** `/tx` follows the messages and names them: a bid on a username, the refund of an outbid offer, a gift transfer, the start of an auction, a DNS change. A comment that holds a link or a handle is not repeated, because such comments are often scams aimed at the reader.
- **Did the buyer pay this order?** `/invoice` compares the shop's address, the sum, the token and the memo, and looks for refunds and forged deposit notices. It cannot see an order that was paid by card, and says so.
- **Which chain?** Asked for "USDC on Solana", our `/supply` once gave the number for Ethereum, without a word about it. A chain that we do not read is now an error. The public node of Solana refuses calls from our host, so we say no instead of a wrong number.
- **Is this medicine pack real?** `/authentic` reads the number of a US medicine (NDC) in the drug list of the FDA and names the product and the maker. The number can be copied, so the answer never says "genuine". A number that is not in the list is a warning, not proof of a fake. Data from openFDA (public domain). Do not rely on it for medical care.
- **Is this PDF real?** `/signed` also takes a link. It reads the PDF, checks its digital signature against the exact signed bytes, and follows the certificates to the [Adobe Approved Trust List](https://helpx.adobe.com/acrobat/kb/approved-trust-list1.html) or the European Union Trusted Lists. Two answers differ from "signature valid": bytes that were added after the signed part, and a certificate that somebody made at home with the name of an office. Our first version was wrong in the other direction. It called the official gazette of Spain "changed", because that office uses an older form of signature. We found that only because we tried real files. A form that we do not know now gives "not proven". Revocation is not checked, and the answer says so. A weak hash, or a certificate that has ended without a trusted time stamp, gives "Likely authentic" and the reason.
- **Who signed this?** `/signed` checks texts signed by TON Connect and Ethereum wallets. It refuses Telegram login data, because anybody who holds that data can sign in as the user.
- **How is this validator doing?** `/validator` reads the elector contract and accepts a wallet, a public key or an ADNL address.
- **Did the bridge transfer arrive?** `/crossing` reads the LayerZero v2 or Circle CCTP message in the first transaction and asks the other chain. For LayerZero it looks for the transaction that delivered the message. For Circle it asks the contract if the message was used.
- **What does staking pay?** `/yield` works out Tonstakers from the loan book of its pool, not from a website.

## Endpoints

| Path | Intent | Inputs |
|---|---|---|
| `/verify` | `CRYPTO_TRANSFER_VERIFY_GENERAL` | `tx_hash`, `chain`, optional `from`, `to`, `amount`, `token` |
| `/tx` | `ONCHAIN_TX_LOOKUP_GENERAL` | `tx_hash`, optional `chain`, `account` (needed for TON) |
| `/authentic` | `PRODUCT_AUTHENTICITY_GENERAL` | `product` or `code`, optional `brand` |
| `/dns` | `DNS_RECORD_LOOKUP_GENERAL` | `name`, optional `record_type` |
| `/invoice` | `COMMERCE_PURCHASE_VERIFY_GENERAL` | `to` (shop), `amount`, `memo` or `order_id`, optional `token`, `from`, `since`, `tx_hash` |
| `/signed` | `DOCUMENT_AUTHENTICITY_GENERAL` | `document`, `signature`, `signer`, optional `domain`, `timestamp`, `checksum` |
| `/validator` | `VALIDATOR_PERFORMANCE_VERIFY_GENERAL` | `validator_index`, optional `chain` |
| `/yield` | `CRYPTO_YIELD_RATE_GENERAL` | `project`, `symbol` or both, optional `chain` |
| `/route` | `OPTIMAL_EXECUTION_ROUTE_GENERAL` | `from`, `to`, `amount`, optional `chain` |
| `/balance` | `WALLET_BALANCE_CHECK_GENERAL` | `address`, `chain`, optional `token` |
| `/supply` | `TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL` | `token`, optional `chain` |
| `/liquidity` | `LIQUIDITY_DEPTH_VERIFY_GENERAL` | `pool`, `chain` |
| `/gas` | `GAS_PRICE_GENERAL` | `chain`, optional `block`: one number, or a range of up to 1,024 blocks |
| `/crossing` | `CROSS_CHAIN_STATE_VERIFY_GENERAL` | `reference` (transaction, contract, or block with a hash), `chains` |
| `/at-block` | `ONCHAIN_METRIC_VERIFY_GENERAL` | `address`, `block`, optional `chain`, `metric` |
| `/hashprice` | `MINING_HASHPRICE_VERIFY_GENERAL` | optional `block_height`, `unit`, `efficiency` |

`/route` answers with one JSON string: the finding in words, ready to read or to quote. Add `format=json` for every field.

## Where the data comes from

| Source | Used for |
|---|---|
| Public TON liteservers, over TCP | Everything on TON. Each answer is read at one block |
| PublicNode, then dRPC when PublicNode has no answer. For BNB Chain also its own public node | EVM chains and the Ethereum beacon chain |
| dRPC, Tenderly and Blast public archive nodes | Balances and transaction counts at a past block. On Ethereum and Polygon two of them must agree |
| PublicNode Bitcoin node, Chainlink BTC/USD | The income from mining |
| `nft.fragment.com` | The model, backdrop and symbol of a gift |
| `t.me/nft` | Whether a gift exists that never left Telegram. Only the title is read |
| STON.fi API | Swap simulation on STON.fi. DeDust is read from its contracts |
| Morpho API | The list and the rates of Morpho vaults |
| Cloudflare and Google DNS over HTTPS | Ordinary DNS names |
| Open Food Facts (ODbL), Open Library, NHTSA vPIC | Product, book and vehicle numbers |

No API key is needed. We do not use services whose terms forbid passing the data on, or whose terms we could not check, such as toncenter, tonapi and DefiLlama.

The public metadata of a gift can hold the name and the Telegram ID of the person who first received it. We never return them.

## Run

```bash
npm ci --ignore-scripts
npm test
npm run dev
```

Then open `http://localhost:8787/gas?chain=ton`.

## Limits

- We trust the TON node that we ask. Block proofs are not checked.
- On TON, a hash alone is not enough. Send an account of the transaction too.
- For very busy accounts, transactions beyond the last 192 can come back as `undetermined`.
- When an account is deleted, its history chain is cut. Earlier transactions then come back as `undetermined`.
- On EVM chains, native coins moved inside a contract call are not traced.
- On BNB Chain and Avalanche, transactions older than the public nodes keep cannot be checked. The answer is then `undetermined` or an error, never a guess.
- Ethereum receipts from before October 2017 do not say whether the transaction succeeded. We read it from the gas used, and assume that a recipient without code today had none then.
- For tokens outside the known list (`token_known: false`), the result relies on what the token's own contract reports.
- TON liquidity covers STON.fi pools only. Pool values trust what the pool contract reports, so a contract that imitates a pool can report false reserves.
- `/authentic` cannot prove that a physical product is genuine. A correct check digit only shows that the number is well formed, and the answer says so.
- `/route` has not passed validation. `/yield` and `/invoice` passed after we corrected them: the first now names the way that each rate was measured, the second also works out orders of web shops from the figures in the question. Then we saw that the network sent no question to `/yield`, although it was active: our file did not name the field `supply_apy`. An active miner is not always a miner that gets questions, so read the `warnings` of the registry.
- `/route` compares one or two pools per route on Uniswap v3 and v2, PancakeSwap v3, SushiSwap, Curve and Aerodrome, and splits an order over at most two routes. It does not see private market makers, so an aggregator can be better for large orders.
- `/at-block` does not give the number of transactions that an address received. On chains other than Ethereum and Polygon only one node keeps old states, and the answer says that nothing confirms it.
- `/hashprice` covers Bitcoin only. It is income before electricity and pool fees. For a past block it uses the fees of that block alone, and gives no dollar value, because the price of that day is not read. The next difficulty is not rounded in the way that Bitcoin stores it, so it can be off by up to 0.05%.
- `/validator` covers TON and Ethereum. On Ethereum it takes up to three validators in one question, and then gives each one its own entry instead of one shared value. Free Ethereum nodes keep only the last epochs, so its rate is a short sample. TON does not record the share of blocks per validator.
- `/yield` measures staking tokens over the last week, and lending rates at this moment. Extra reward tokens are left out.
- The public nodes limit the number of calls per address, and a Worker shares its address with others. A busy moment can give an error. It never gives an old or guessed value.

## Measurements and evaluation rows

`scripts/census.ts` counts how often "aborted" payments were in fact credited.

`scripts/collect.ts` collects real transactions from liteservers. `scripts/make-rows.ts` turns them into rows, and the reference answer comes from the chain trace, not from a model.
