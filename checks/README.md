# False Green

**A green light is a claim. These miners check what is behind it.**

An agent sees "200 OK", "SPF: present", "no match" or "valid IBAN" and goes on. Each of these can be true and still mislead. This service gives the green light only for what was tested, and says what was not.

It comes from our [TON miners](../miners/README.md). There, a red light ("aborted") often stands on a payment that arrived. Here it is the other way round.

| Endpoint | Intent | The green light | What we check |
|---|---|---|---|
| `/health` | `API_HEALTH_CHECK_GENERAL` | "It returned 200" | Is there an error, broken JSON, a sign-in page or nothing at all inside the 200? |
| `/mail` | `EMAIL_SECURITY_GENERAL` | "It has SPF and DMARC" | Does the policy stop forged mail, or only watch? Does SPF break after 10 lookups? |
| `/sanctions` | `SANCTIONS_SCREENING_MATCH_GENERAL` | "No match" or "match" | How old are the lists? Is it the same name, or the same person? |
| `/payment` | `PAYMENT_METHOD_VERIFY_GENERAL` | "The number is valid" | A check digit finds typing errors. It does not find an account |
| `/reserves` | `ASSET_RESERVE_ATTESTATION_GENERAL` | "The reserves are attested" | On which day, by whom, and against the supply on how many chains? |
| `/cve` | `CVE_LOOKUP_CVSS` | "It is only a 7.5" | Whose score is it, which version, and do attackers already use the hole? |
| `/triage` | `VULNERABILITY_TRIAGE_GENERAL` | "Fix the highest score first" | Known attacks come first, then the chance of attacks, then the score |

## Try it

```bash
curl "https://false-green.ton-direct-miners.workers.dev/health?url=https://api.github.com"
curl "https://false-green.ton-direct-miners.workers.dev/mail?domain=gmail.com"
curl "https://false-green.ton-direct-miners.workers.dev/sanctions?name=Lazarus%20Group"
curl "https://false-green.ton-direct-miners.workers.dev/payment?number=4242424242424242"
curl "https://false-green.ton-direct-miners.workers.dev/reserves?asset=cbBTC"
curl "https://false-green.ton-direct-miners.workers.dev/triage?cves=CVE-2014-0160,CVE-2024-3094"
```

## Details worth knowing

- **DKIM keys cannot be listed.** Most checkers try some common names and then say "no DKIM". The DNS itself gives a better hint: if `_domainkey` does not exist, there are no keys. If it exists but is empty, there are keys that we did not find. We report these two cases differently.
- **SPF can break while it looks fine.** Every `include` costs lookups, also inside other includes. We follow them and count.
- **One name, many spellings.** Our first version said that Hezbollah is on no OFAC list. The list writes "HIZBALLAH". Names are now also compared by their consonants. In our own small test, 60 ordinary names gave no false alarm and 30 listed names in their usual spelling were all found. With one vowel changed at random, 238 of 300 listed names were still found.
- **A short file must not turn into "not listed".** One download of the EU file ended after 6,343 of 8,009 entries, and no error was shown. The list builder now reads the file twice and stops when an entry from the last version is missing.
- **An old list never says "clear".** If the sanctions files were read more than 7 days ago, a miss becomes "undetermined".
- **A locked door is not a broken one.** For 401, 403 and 429 the answer is "up, but not judged".
- **The highest score is not always first.** The xz backdoor (CVE-2024-3094) has a score of 10.0 and is not on the CISA list of exploited holes. Heartbleed has 7.5 and is on it. So `/triage` puts Heartbleed first and says why.
- **"Reserves are 14 times the supply" is a mistake, not good news.** One feed counts the bitcoin behind a token on many chains. Compared with the supply on Ethereum alone, FBTC looks covered 14 times. For cbBTC we add up four chains and get 99.96%. Where we read only a part of the supply, we do not say "backed".
- **We do not repeat a card number**, and we do not write it to our own error log.

## Limits

- `/health` sees one moment from one place. It is not an uptime figure. It does not log in anywhere.
- `/mail` does not verify the DKIM signature of a message. It reads a pasted "dmarc=pass" as a claim, because the sender can write that line too.
- `/sanctions` did not pass the network's validation in three tries (2 of 5 right in the last one). The network does not publish why. We keep it running, but we do not count it.
- `/sanctions` covers OFAC, UN, UK and EU. The EU list holds asset freezes only, not the limits on trade or loans. A name in another script is found only if a list writes it that way too. It is not legal advice.
- `/payment` has no bank directory, so it cannot confirm the issuer.
- `/reserves` compares a count of reserves from some hours ago with the supply of now. It sees no debts, and it does not check who holds the keys. For USDC, USDT, EURC, PYUSD, RLUSD, USD1, USDG, USDP, PAXG and XAUT it gives the figures of the last signed report that we read, copied by hand from the PDF. A newer report is not picked up on its own.
- `/cve` and `/triage` do not know your systems. NVD allows five questions in 30 seconds without a key. When it does not answer, we say so. This product uses the NVD API but is not endorsed or certified by the NVD.
- Cost so far: 0. It runs on the free plan of Cloudflare Workers.

## Sources

| Source | Used for |
|---|---|
| [OFAC Sanctions List Service](https://sanctionslist.ofac.treas.gov/), US government | SDN and non-SDN lists |
| [UN Security Council Consolidated List](https://main.un.org/securitycouncil/en/content/un-sc-consolidated-list) | UN list |
| [UK Sanctions List](https://www.gov.uk/government/publications/the-uk-sanctions-list), Open Government Licence v3.0 | UK list |
| [EU consolidated list](https://data.europa.eu/data/datasets/consolidated-list-of-persons-groups-and-entities-subject-to-eu-financial-sanctions), European Commission | EU list |
| Cloudflare and Google public DNS | Mail records |
| Chainlink proof-of-reserve feeds and the token contracts, from public nodes | Reserves and supply |
| [CVE Program](https://www.cve.org/), © The MITRE Corporation, under the [CVE terms of use](https://www.cve.org/Legal/TermsOfUse) | CVE records |
| [NVD](https://nvd.nist.gov/), US government | CVSS scores |
| [CISA list of exploited vulnerabilities](https://www.cisa.gov/known-exploited-vulnerabilities-catalog), CC0 | Known attacks |
| [EPSS](https://www.first.org/epss/), FIRST | The chance of attacks |

## Run it

```bash
npm install
npm run lists      # reads the lists again and writes yaml/lists.json
npm test
npx wrangler dev --port 8792
```
