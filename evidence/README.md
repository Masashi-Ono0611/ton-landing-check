# What the network answers about TON today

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

## How it was asked

- Server: `@telegraphprotocol/telegraph-protocol-mcp` 2.4.4, over stdio
- Client: our own script on the official MCP SDK (`ton-landing-check-client` 0.1.0), not a chat app
- Network: Ethereum Sepolia (`eip155:11155111`), paid in test USDC from escrow
- Escrow deposit: `0x84c1522df7dd171e15e1a0b946a94d8e5d748061cc7445d1168e14359b96eaef`
- Full replies with receipt hashes: [mcp-usage.jsonl](mcp-usage.jsonl). They contain text written by third-party miners.
