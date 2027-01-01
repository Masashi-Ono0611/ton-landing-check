# TON Landing Check

These are services for AI agents that hold money on TON. They answer questions like "did this payment arrive?" and "is this Telegram gift real?". They read the record that decides the question: the blockchain, or Telegram's own page for a gift that is not on it. When they cannot read it, they say so.

It started with a payment of 111 GRAM. The websites that people use called it successful. The rule in TON's own tool for AI agents calls it failed. The money had arrived. An agent that trusts the tool may pay twice. In our sample, 115 of 1,086 payments of 0.1 GRAM or more looked like this. All 115 had arrived.

## Read this first

- [Why TON, what we measured, and where we were wrong](docs/why-ton.md)
- [The TON miners: what each one answers, its sources and its limits](miners/README.md)
- [False Green: the same doubt, outside TON](checks/README.md)
- [What Telegraph answered about TON, before and after we joined](evidence/README.md)
- [Evaluation rows: questions whose wrong answer sounds sure](evaldata/README.md)

## Watch

[A two-minute video](https://youtu.be/mtjVDr3Uyvc): one real payment, and the sources that do not agree about it.

## Try it

No key is needed. In a browser: [follow a payment](https://ton-direct-miners.ton-direct-miners.workers.dev/).

```bash
curl "https://ton-direct-miners.ton-direct-miners.workers.dev/authentic?code=Top%20Hat%20%231"
```

Top Hat #1 is a real Telegram gift that is not on the blockchain. Our first version called it fake.

The other half is **False Green**: a green light that proves less than it seems. Wikipedia answers this wrong request with "200 OK" and an error inside.

```bash
curl "https://false-green.ton-direct-miners.workers.dev/health?url=https%3A%2F%2Fen.wikipedia.org%2Fw%2Fapi.php%3Faction%3Dnothing%26format%3Djson"
```

**Ask any of the 110 services** on [one page](https://false-green.ton-direct-miners.workers.dev/). Each has an example, and you can type your own question.

## State on 1 January 2027

110 of our miners are switched on in the network, each for a different question. No question has two miners. The two tables with all of them are in [miners/README.md](miners/README.md) and [checks/README.md](checks/README.md).

102 of them passed the graded check of the network, with 365 right answers to 438 graded questions. Two more passed a check that only looks if the service answers. For the other six the network could not grade any question, so they have no result.

Many did not pass at first, and we do not hide it:

| What failed | What happened then |
|---|---|
| Finding the best swap route | Never passed. The questions of the test were about other things than our answers. We stopped work on it, and it is not among the 110 |
| Sanctions names | Failed three times, then passed 5 of 5 on 30 December |
| Yields, invoice check, weather forecast, past weather, classes of text, duties in a contract, place of an IP address | Failed at least once. We corrected or replaced them, and they passed later |

"Passed" means that the network asked two to five questions, and more than half of the answers were right. It is a small test. When we change a registration, the network tests that miner again. In the scoring that runs all day, about half of our answers still get zero points, and some of them are plain refusals: a question without the one fact that we need.

The service runs on Cloudflare Workers. It is registered on the Telegraph test network (Ethereum Sepolia), and it reads the real TON and EVM networks.

## A harder test, and we still fail much of it

On 31 December we let another AI write 107 new questions, one for each of the 107 miners that were active then. It got the description of each service and our older test questions, and it had to choose other subjects. Our services had never seen the new questions. The same AI model graded the answers in a second step.

Then we corrected faults and did it again, with 107 new questions each time. There were twenty-five sets in two days.

| Set | Day | Right | Partly right | Wrong or no real answer |
|---|---|---|---|---|
| 1 | 31 December | 32 | 44 | 31 |
| 2 | 1 January | 38 | 50 | 19 |
| 3 | 1 January | 39 | 40 | 28 |
| 4 | 1 January | 42 | 44 | 21 |
| 5 | 1 January | 40 | 46 | 21 |
| 6 | 1 January | 40 | 47 | 20 |
| 7 | 1 January | 40 | 51 | 16 |
| 8 | 1 January | 43 | 46 | 18 |
| 9 | 1 January | 41 | 43 | 23 |
| 10 | 1 January | 46 | 43 | 18 |
| 11 | 1 January | 50 | 42 | 15 |
| 12 | 1 January | 49 | 40 | 18 |
| 13 | 1 January | 42 | 46 | 19 |
| 14 | 1 January | 53 | 38 | 16 |
| 15 | 1 January | 54 | 33 | 20 |
| 16 | 1 January | 52 | 35 | 20 |
| 17 | 1 January | 51 | 41 | 15 |
| 18 | 1 January | 63 | 29 | 15 |
| 19 | 1 January | 51 | 38 | 18 |
| 20 | 1 January | 59 | 30 | 18 |
| 21 | 1 January | 59 | 32 | 16 |
| 22 | 1 January | 58 | 31 | 18 |
| 23 | 1 January | 58 | 33 | 16 |
| 24 | 1 January | 59 | 30 | 18 |
| 25 | 1 January | 55 | 32 | 20 |

Each row shows the first answers, before we corrected anything in that set. So we got better after the first set, and then we stayed near the same level for eight sets. Sets 14 to 25 had 51 to 63 right answers, and one set can be easier than another, so the honest level is somewhere between the two. Wrong answers do not fall: they go up and down between 15 and 20. In set 20, 3 of the 18 wrong answers only said that our language model had used up its daily allowance, which we count as wrong. In set 21, one answer counts as wrong although the grader erred: it took a false check digit of a postal number for a true one. We did not change its grade. In set 22 the same happened twice: with a check digit, and with a severity score that NVD itself gives as 9.8. So about half of the first answers are fully right, and about one in five or six is wrong. The set changes each time, so a difference of a few answers means nothing.

The grades stand as the AI gave them. We found a few that are wrong. It called our right register number of the bank HSBC a mistake. In the fifth set it says that the postal number RR000000019CA is valid, but the eight digits 00000001 need the check digit 4.

In the first set, half of the answers came within 2.7 seconds, and the slowest took 30. Most mistakes are in reading the question, not in the data. For example, a bus pass had ten journeys and four were used, and we paid back all ten. We correct such cases on the same day, but that proves little about the next new question, so we do not count them as passed.

All questions, answers and grades are public: [set 1](evidence/new-questions-2026-12-31.jsonl), [set 2](evidence/new-questions-2027-01-01.jsonl), [set 3](evidence/new-questions-2027-01-01-set3.jsonl), [set 4](evidence/new-questions-2027-01-01-set4.jsonl), [set 5](evidence/new-questions-2027-01-01-set5.jsonl), [set 6](evidence/new-questions-2027-01-01-set6.jsonl), [set 7](evidence/new-questions-2027-01-01-set7.jsonl), [set 8](evidence/new-questions-2027-01-01-set8.jsonl), [set 9](evidence/new-questions-2027-01-01-set9.jsonl), [set 10](evidence/new-questions-2027-01-01-set10.jsonl), [set 11](evidence/new-questions-2027-01-01-set11.jsonl), [set 12](evidence/new-questions-2027-01-01-set12.jsonl), [set 13](evidence/new-questions-2027-01-01-set13.jsonl), [set 14](evidence/new-questions-2027-01-01-set14.jsonl), [set 15](evidence/new-questions-2027-01-01-set15.jsonl), [set 16](evidence/new-questions-2027-01-01-set16.jsonl), [set 17](evidence/new-questions-2027-01-01-set17.jsonl), [set 18](evidence/new-questions-2027-01-01-set18.jsonl), [set 19](evidence/new-questions-2027-01-01-set19.jsonl), [set 20](evidence/new-questions-2027-01-01-set20.jsonl), [set 21](evidence/new-questions-2027-01-01-set21.jsonl), [set 22](evidence/new-questions-2027-01-01-set22.jsonl), [set 23](evidence/new-questions-2027-01-01-set23.jsonl), [set 24](evidence/new-questions-2027-01-01-set24.jsonl) and [set 25](evidence/new-questions-2027-01-01-set25.jsonl).

## Who did what

AI wrote much of the code. A person chose the subject, turned down the safe ideas that AI offered first, and decided what the answers may claim. Another AI model reviewed the code several times, and we list the mistakes it found in the document above.

Made for the Telegraph Hackathon, Season II Part 2. MIT licence.
