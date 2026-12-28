# "Failed" payments that arrived: why TON needs a landing check now

**In our sample, one in ten TON payments of 0.1 GRAM or more was flagged "aborted" even though the money arrived.** An AI agent that trusts that flag may pay twice.

## Why now

In 2026 TON became a payment network for people who never chose a blockchain, and for software that pays on its own.

| 2026 | What changed | Source |
|---|---|---|
| Apr 9 | Sub-second blocks went live | [TON Core](https://t.me/toncore/104) |
| Apr 24 | A 6x fee cut was announced | [TON Core](https://t.me/toncore/106) |
| May 1 | Agentic Wallets and TON MCP: agents can hold and send funds | [TON Dev News](https://t.me/tondev_news/297) |
| Jun 15 | The coin was renamed from Toncoin to GRAM | [TON Dev News](https://t.me/tondev_news/305) |
| Oct 11 | Gram Wallet, a self-custody wallet inside Telegram | [Anatolii Makosov](https://t.me/anatolii_makosov/159) |

One detail of Gram Wallet matters most here: you can send GRAM to a person who [has never opened the wallet](https://t.me/anatolii_makosov/160). On TON, a payment to an address with no contract yet is recorded as "aborted", because there is no code to run. The coins are still credited. So the easier TON makes a first payment, the more payments may look like failures.

## Where TON stands in Telegraph

Telegraph sells verified answers to agents. TON is giving agents wallets. The two do not meet yet:

- None of the 3,133 registered Miners mentions TON (28 December 2026).
- None of the 137 Intent definitions mentions TON. Ethereum appears ten times.
- We asked six TON questions through Telegraph's MCP server before our miners were live. [None returned a usable TON value](../evidence/README.md). One provider sent the USDT supply of Ethereum instead.
- `ONCHAIN_TX_LOOKUP_GENERAL` takes only a hash and a chain. On TON, a node finds a transaction by account, so a hash alone forces you to trust somebody's index.

## What we measured

We read 883 plain coin transfers directly from public TON nodes, in three time windows between 22 and 28 December 2026. "Plain" means no contract call.

| Transfer size | Transfers | Flagged aborted | Of those, credited | Of those, returned |
|---|---|---|---|---|
| All | 883 | 360 | 354 | 6 |
| 0.1 GRAM or more | 403 | 41 | 41 | 0 |
| 1 GRAM or more | 315 | 17 | 17 | 0 |

The largest credited payment flagged as aborted was about 156 GRAM. The 41 payments went to 41 different recipients from 38 senders, so this is not one spammer. A contract can also accept coins and then send them back in a new message. This count does not cover that case, but the Miner checks for it.

This is a sample of three short windows, not a full count of the network. Small transfers include a lot of spam, which is why we show the larger sizes separately. `miners/scripts/census.ts` repeats the measurement.

## Four things we disagree with

**1. "Never trust a success status" is only half of the advice.** It is the standard warning on TON, and it is correct: a payment can bounce after the wallet shows success. But in our sample of real payments, the common error was the opposite one. A false "failed" is also worse for an agent, because the natural reaction is to send again.

**2. TON gave agents hands before it gave them eyes.** TON's own MCP tool reports a transfer as `failed` if [any transaction in the trace was aborted](https://github.com/ton-connect/kit/blob/3ed85b16aa8b9db328641224027d99d54182c2cb/packages/walletkit/src/utils/toncenter/isTransactionFailed.ts), and its [send skill](https://github.com/ton-org/skills/blob/800407ecdc60224f23992c8ebd4956c070641952/wallets/ton-send/SKILL.md) tells the agent to poll for that status. We ran that status code on real transactions: a 111 GRAM first payment that arrived came back as `failed`, exactly like a payment that bounced. [Tonscan](https://tonscan.org/tx/00bfd95d2446e77f6728908bc0fc78e25413b500fcbd0be1575eda18f0b08536) calls the same payment a successful transfer. So a person sees success while the agent's tool sees failure. In the other direction, tokens that a contract accepts and then sends back involve no abort, so the transfer can be reported as `completed`. The token case comes from reading the source. The published package, `@ton/mcp` 0.1.13, contains the same rule. We read it there, but did not run it, because some of its libraries had known security problems on 29 December 2026.

**3. Telegraph's crypto Intents assume Ethereum.** On Ethereum, one receipt settles everything, so a hash is a complete question. On TON, one payment is several transactions on several accounts. A chain-neutral Intent needs an optional account field, and an answer that can say "returned" or "pending".

**4. More AI knowledge does not fix this.** We asked three AI models 12 questions about TON without search. They explained bounces and forged deposit notices well. They still cannot tell whether *your* payment arrived, because that answer is on the chain and not in the model. For the same reason, we do not submit quiz questions as evaluation data. Every row is about a real transaction.

## What we built

**TON Landing Check** follows a payment to its last message and answers `landed`, `returned`, `failed`, `pending` or `undetermined`. It reads TON nodes directly, with no indexer in between. It rejects forged deposit notices and tokens that only borrow a well-known name.

### A wrong "yes" costs more than "I don't know"

This is the rule behind every miner here, and we learned it from our own wrong answers:

| What we asked our own miner | What it said | The truth | What it says now |
|---|---|---|---|
| Did this 20 GRAM payment arrive? | It does not exist | It did arrive. The receiving account was deleted later, and on TON that cuts the history chain | `undetermined`, with the reason |
| Is the contract at the official @durov address genuine? | Genuine | It is an empty contract. Telegram never issued that item | `not_genuine`, "never issued" |
| Is the gift Top Hat #1 genuine? | Not genuine | It is real, but it lives only inside Telegram, not on TON | `genuine`, but not on the blockchain now |

Each answer sounded sure, and each one could have cost somebody money. So a miner may say yes or no only when it read the proof. When a source does not answer, the miner says so.

### The same idea, applied to what Telegram users own

Telegram usernames, +888 numbers and gifts are contracts on TON. People pay real money for them, and copies are easy to make. We read those contracts too:

- **An NFT can claim any collection.** The name, the picture and the collection field are chosen by whoever deploys the contract. Only the collection can say which address belongs to item number 1, so we ask the collection. We cover 126 gift collections, and we rebuilt each collection address from Telegram's own contract code instead of copying a list from a marketplace.
- **An address can be right and the item still not exist.** Anyone can place the empty contract at the official address of a username that Telegram never sold. This has happened to @durov, and it fooled our first version.
- **"@durov is not on TON" does not mean "@durov is free".** Most usernames live only inside Telegram. The answer says so, because a buyer could read it the wrong way.
- **An auction leaves a story on the chain.** The record of @news shows a bid of 994,000 GRAM, and the refund of 916,000 GRAM to the bidder before it. `/tx` tells it in plain words, read from the contract messages.
- **Famous names attract scams.** Strangers send tiny payments to them with a link in the comment. We tell the agent that a comment exists, and we do not pass the link on.
- **The gift metadata names people.** The public file of a gift can hold the name and the Telegram ID of its first receiver. We do not return them.

## Where our own work is weak

- On TON we need the sender or recipient address. We cannot answer from a hash alone, and that is the same gap we criticise above.
- For very busy accounts such as exchanges, older transactions come back as `undetermined`.
- For tokens outside a short known list, we rely on what the token's own contract reports, and the answer says so.
- The link between Gram Wallet and aborted flags is our reasoning from how TON works. We have not measured Gram Wallet payments separately.
