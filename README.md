# TON Landing Check

**A wrong "yes" costs more than "I don't know".**

These are services for AI agents that hold money on TON. They answer questions like "did this payment arrive?" and "is this Telegram gift real?". They read the proof at its source: the blockchain, or Telegram's own page for a gift that is not on it. When they cannot read it, they say so.

It started with a payment of 111 GRAM. The websites that people use called it successful. The rule in TON's own tool for AI agents calls it failed. The money had arrived. An agent that trusts the tool may pay twice. In our sample, 41 of 403 payments of 0.1 GRAM or more looked like this.

## Read this first

- [Why TON, what we measured, and where we were wrong](docs/why-ton.md)
- [The miners: what each one answers, its sources and its limits](miners/README.md)
- [What Telegraph answered about TON before we joined](evidence/README.md)

## Try it

No key is needed.

```bash
curl "https://ton-direct-miners.ton-direct-miners.workers.dev/authentic?code=Top%20Hat%20%231"
```

Top Hat #1 is a real Telegram gift that is not on the blockchain. Our first version called it fake.

## State on 29 December 2026

Six miners passed the network's validation: landing check, supply, liquidity, gas, names and authenticity. Three wait for it: balance, validator and transaction lookup. Two failed: swap routes three times and yields twice. We do not count those two.

The service runs on Cloudflare Workers. It is registered on the Telegraph test network (Ethereum Sepolia), and it reads the real TON and EVM networks.

## Who did what

AI wrote much of the code. A person chose the subject, turned down the safe ideas that AI offered first, and decided what the answers may claim. Another AI model reviewed the code several times, and we list the mistakes it found in the document above.

Made for the Telegraph Hackathon, Season II Part 2. MIT licence.
