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

## State on 31 December 2026

107 of our miners are switched on in the network, each for a different question. The two tables with all of them are in [miners/README.md](miners/README.md) and [checks/README.md](checks/README.md).

Some did not pass, and we do not hide them:

| Not passed | Why |
|---|---|
| Swap routes, yields, invoice check | Two or three tries each. The questions of the test were about other things than our answers. We gave up |
| Sanctions names | Three tries. The miner stays online, but the network does not send it questions |
| Weather forecast and past weather | Our sources are not the source that the test compares with. We gave up |
| Classes of text, obligations in a contract, regressions in code, place of an IP address (first version) | Failed once. We correct them or replaced them |

"Passed" means that the network asked two to five questions, and more than half of the answers were right. It is a small test. When we change a registration, the network tests that miner again. In the scoring that runs all day, about half of our answers still get zero points, and some of them are plain refusals: a question without the one fact that we need.

The service runs on Cloudflare Workers. It is registered on the Telegraph test network (Ethereum Sepolia), and it reads the real TON and EVM networks.

## Who did what

AI wrote much of the code. A person chose the subject, turned down the safe ideas that AI offered first, and decided what the answers may claim. Another AI model reviewed the code several times, and we list the mistakes it found in the document above.

Made for the Telegraph Hackathon, Season II Part 2. MIT licence.
