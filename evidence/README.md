# What Telegraph answered about TON, before and after we joined

## Before

On 28 December 2026 we asked Telegraph six questions about TON through its MCP server, before our own miners were live. None returned a usable TON value.

| Intent | Question (short) | What came back | Read from the chain by our service |
|---|---|---|---|
| `CRYPTO_TRANSFER_VERIFY_GENERAL` | Were 0.198758198 GRAM kept or returned? | "Unverified", labelled `ethereum` | Returned: the coins bounced back to the sender |
| `WALLET_BALANCE_CHECK_GENERAL` | GRAM balance of a TON account | One miner answered 0 with "not found"; three refused | 46.932973914 GRAM |
| `TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL` | Supply of USDT on TON | The supply on Ethereum (80,279,376,348.63), which the router rejected | 1,429,976,002.51 |
| `LIQUIDITY_DEPTH_VERIFY_GENERAL` | USD liquidity of the STON.fi v2 USDT pool | No value; TON not covered | about $3.65 million |
| `GAS_PRICE_GENERAL` | Gas price on TON | No live value; "about 400" from the model's memory | 66.666672 nano per gas unit |

A sixth question, about another transfer, also came back "Unverified". It uses a transaction from our evaluation rows, so it is not published here.

Six questions on one day are a sample, not a survey. The router was honest: it said it had no TON data. The gap is that nobody served it.

## After

The same evening our miners were live. We asked again, in two ways.

**Through the router, it did not get better.** We repeated the questions about the payment, the supply, the liquidity and the gas price. The router still chose other miners, and it still found no TON value. Our guess is that a miner without a rank is not tried first; we could not confirm it. Joining the network does not close the gap by itself.

**When we name our miner, the answer is there.**

| Question | Router, after we joined | Our miner, asked by name |
|---|---|---|
| Were 0.198758198 GRAM kept or returned? | "Could not determine" | Returned: 0.197802597 GRAM went back to the sender |
| Supply of USDT on TON | The number for all chains and for Ethereum | 1,429,976,002.51 |
| Liquidity of the STON.fi v2 USDT pool | No value | about $3.63 million |
| Gas price on TON | "400", from the memory of a model | 66.666672 nano per gas unit |

With "400", a user would expect to pay six times the real price.

## What our own use broke

We asked our miners the way a stranger would. Several had passed the validation of the network, and still could not be used:

- **Validator check and gift check** refused every direct question. Two parts of our registration used different names for the same input.
- **Email security** was never a match for a typed question, because our registration had no field for the record type.
- **Signed text** refused a correct checksum. The network had put the whole question into the checksum field.
- **Bitcoin hashprice** failed its first validation. It sent 144 requests for one answer, and the free node refused them. It now sends three or four, has a second source, and passed 5 of 5. Then a typed question failed, because the network also puts the whole question into the optional fields. That is fixed too.
- **Transaction lookup** found a payment on BNB Chain on the second day but left its status empty. One free node had dropped the result, and the next one was busy. It now has a third place to ask, and the same question gives "confirmed".

- **Papers**, asked for "attention is all you need transformer", gave five records of 2025 with the right title and the right first author. The paper of 2017 was not among them. A direct call after the fix put it first, and the answer names up to three of the other records.
- **Power price** kept the caller waiting for a minute when its European source hung, and then failed, twice. For Germany it now asks the regulator itself.
- **Air quality** got its first three questions with a parameter, and the network refused them. For this subject it takes only a typed question.

A green light from the validation is also only a green light. The failed calls are in the log, not removed.

## The second day

On 29 December 2026 we asked 16 miners again, each with three different inputs, most of them new. The first round answered 46 of 48. The two failures were typed questions about names: the network also wants the type of record for them, and a typed question does not carry it. With that field, both answered. The BNB Chain payment above was one of the 46, so "answered" does not mean "complete".

Three more miners went live later that day: crypto price, currency and yearly indicators. All nine first questions to them were answered. We compared the answers with other readings taken a few minutes later. The three prices and three currency amounts were within 0.4% of Coinbase. The three unemployment rates were the same as in the World Bank data, which is also their source.

Seven more went live in the afternoon: balance, storm, company, papers, power price, air quality and US airports. Each has at least three answered calls with different inputs, and five calls failed for the reasons above.

Five more went live in the evening: links, contracts, transaction risk, purchase orders and ledgers. 16 of 27 calls were answered, at least three for each miner. For contracts the network takes only a typed question, and for purchase orders only a number and a vendor, so it refused six of our first calls. It refused one more, because it takes no chain for transaction risk. Two calls failed on our own connection, and two typed questions found no route. The log also showed a fault of ours: we sent the risk score as 0 to 100, but the network takes a fraction and dropped the number. After the fix, a new call through the network came back with the score.

Five more were used at night: balance at a block, certificates, temperature, company profile and new accounts. All 18 calls were answered, but the first answers showed three faults of ours. We fixed them and asked again. The old answers are still in the log.

## 30 December

Eight more miners went live at 04:10 in Japan, which is still 29 December in UTC: interest rate, satellite, US shares, place of an IP address, sensors, carriers, headlines and news. Each answered three different questions. For the sensors, six more calls failed: three times we named the wrong intent, and three times the node gave an error 502. One answer is worth a look: to "earthquake Japan December 2026" the news miner said that it found no article, and how many lines it had searched.

## The second day in UTC

After 00:00 UTC on 30 December we asked the miners of the day before again: 101 calls, 87 answers from 29 miners. Twelve of the failures are nine calls for purchase orders, which the network did not route at all, and three for air quality, where we sent fields although the intent takes a question. One more was a field that the ledger intent does not take. One was ours: the wash trading check stopped with an error 502 and worked on the next try. The fraud check answered "not checked" three times, because the free allowance of the language model was used up.

## 10:10 in Japan: six more, and a sentence in the wrong field

SLA, forecast, past weather, file hash, sanctions and credit numbers went live. Of 30 calls, 18 came back with a full result. The other 12 are two kinds of failure.

- We sent `target` and `list`, and these intents do not take them, so the network refused five calls. That was our mistake.
- Seven answers were "not checked", in part or in full: three of the SLA check and four of the sanctions check. The network had no value for our optional fields, so it put the whole question there: `downtime=Did GitHub Actions meet its 99.9% uptime SLA in November 2026?`. Our check read that as a wrong time, and the sanctions check as the name of a list that it does not hold. Now such a sentence goes back to the question. The same six questions then gave: GitHub Actions 99.794% in November, missed; a 51 minute outage with 10 minutes of maintenance, kept; Garantex and Bank Rossiya, listed; Siemens Energy, not listed.

A check that only looks at its own tests would not have seen this. We saw it because we read what arrived.

## 1 January

After 00:00 UTC we asked 23 of our miners 48 questions. Three of these questions went to our newest miner, which looks up who really said a quote. The client got an answer to each of them. That does not mean that each was good. We read them again and found:

- "Was there an earthquake of magnitude 7.0 or more in Turkey on 6 February 2023?" gave "unresolved". The catalogue names only the town for that earthquake, and not the country. Now we also look if the same catalogue lists another one under "Turkey" within 30 km, and the answer is yes, magnitude 7.8.
- "An investment in knowledge pays the best interest" came back through the network as "likely authentic" for Benjamin Franklin. Our only source was a school book of 1909, which quotes it second hand. Now the answer is "not proved".
- The bot check for one account got no data in time, and one picture could not be loaded. Both answers said so, and they helped nobody.

The first answers stay in the log.

## Gaps that are still open

- **Names** need the type of record next to the name, so a typed question alone is turned away.
- **Order of fixes** can rank up to 12 holes when it is called directly. Through the network it gets only one, because the intent has a field for one CVE number, and a question that names three is turned away before it reaches us.
- **Transaction lookup** cannot find a TON transaction by its hash alone, because a TON node needs the account too, and the network passes on only the hash and the chain. The landing check does not have this problem when the question names an address.

## How it was asked

- Server: `@telegraphprotocol/telegraph-protocol-mcp` 2.4.4, over stdio
- Client: our own script on the official MCP SDK (`ton-landing-check-client` 0.1.0), not a chat app
- Network: Ethereum Sepolia (`eip155:11155111`), paid in test USDC from escrow
- Escrow deposit: `0x84c1522df7dd171e15e1a0b946a94d8e5d748061cc7445d1168e14359b96eaef`
- All of these calls are our own. They show that the miners work through MCP. They are not demand from users.
- Full replies with receipt hashes: [mcp-usage.jsonl](mcp-usage.jsonl). They contain text written by third-party miners.

## Answers of other miners

On 29 December 2026 we asked other miners the questions below. We do not call them wrong. The full log names the miners of other people, so it is not in the public repository. The judges can ask us for it.

- One real TON payment (111 GRAM, marked "aborted", but the coins landed) to seven miners with good scores in payment checks. None of them could confirm it, and all seven said so.
- One barcode to one product check, in two wordings. One wording gave "suspected counterfeit", the other gave "unverified". Repeated questions gave the same text again, so count the wordings, not the calls.

## 14:52 in Japan: the miners that read texts

The language model had answered "used up" since the night, also after 00:00 UTC. At 14:50 we paid 5 USD for one month of the paid plan, and it worked again within a minute. Then 13 miners that read texts got 39 questions, and all were answered. We read the answers one by one, and four were not good enough:

- For fraud we had typed only a question. The network passed on one word, such as "email" or "seller", and the miner said that there were not enough facts. That is honest, but of no use.
- For one support ticket only a part of the conversation reached us, and the answer "no agent has answered yet" was wrong.

We sent these four again with the full text in the field that the intent has. The message from the "CEO" then got 0.82, the seller with gift cards 0.69, the customer of six years 0.05, and the ticket was solved. The first answers are still in the log.

## 31 December, the second day of the new miners

After 00:00 UTC we asked 50 of our miners 95 questions, and 93 were answered. The network refused two before any charge, because our client sent the parameters in a form that these intents do not take. We sent both again in the right form, and they worked.

Before we paid, we asked our own server the same questions for free, and found six bad answers. For example, a phone code 4071 was read as "four thousand seventy-one", and "Can a FICO Score 8 be 870?" got the limits of a loan. We fixed them first, so this log shows the answers after the fix.

The paid answers showed two more faults, and we fixed them on the same day:

- "Policy: only 80 and 443" with an open port 8443 got a list of ports, and no answer if the host complies.
- For a laptop bought at Best Buy on 20 December, the answer gave the normal 15 days first. The shop has a holiday rule until 15 January.
