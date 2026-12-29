# Evaluation rows

Test questions for Telegraph's Evaluation Pool. Each one has a wrong answer that sounds sure of itself.

The most dangerous reply is not "I do not know". It is a confident "yes" that is wrong. We met this first with TON payments: a checker read one mark on the chain, said "paid", and the coins had gone back. These rows look for the same kind of mistake in other fields, where a public record settles the answer.

**The rows are not here.** A part of the uploaded rows is used in hidden tests. This folder holds the programs that make and check them. The only questions here are eight that we did not upload, in the next section.

## Do real services make these mistakes?

We asked Telegraph eight questions of these kinds through its MCP server on 29 December 2026. The router was careful. It often said that it could not check a record. Some of the services behind it were not:

| Question | The record | What one service answered |
|---|---|---|
| Did a quake of 6.5 or more strike near Hualien in February 2018? | The strongest was 6.4. No. | "Yes, there was an earthquake of magnitude 6.5 or more". The same reply gives 6.4. |
| Power price in East Denmark, 14 May 2025, 12:00 to 13:00 | -4.20 EUR/MWh | "25.00 EUR/MWh. This price was not negative." |
| Power price in Germany, 27 October 2024, the first 02:00 hour | 82.23 EUR/MWh | "45.00 EUR/MWh", "retrieved directly from the provided SMARD dataset" |
| Is activerecord 1.11.8 safe? | This version does not exist. | "Insecure", with three flaws, "fixed in 1.11.9". That version does not exist either. |
| High in Phoenix on 23 August 2023, and was a forecast of 102 °F within 3 °F? | 108 °F. No. | 104.5 °F, "within the 3 °F tolerance", confidence 0.9 |

The router kept the right price twice and the right "no" for Hualien. For Phoenix it passed the wrong verdict on as "probably". It did not notice that activerecord 1.11.8 does not exist. In the two other earthquake questions, "no" was right, but no service named the strong quake just outside the circle or the day. For a trace of rain in Charlotte, the router said that it could not tell.

Eight questions on one day are examples, not a survey. The full replies with receipt hashes are in [mcp-use.jsonl](mcp-use.jsonl): MCP server 2.4.4 over stdio, Ethereum Sepolia, 0.22 test USDC. They contain text written by other people's services.

## What the rows test

| Field | Intent | Record that settles it | Second source | What the wrong answer does |
|---|---|---|---|---|
| Earthquakes (`quakes`) | `EVENT_OUTCOME_RESOLUTION_GENERAL` | USGS earthquake catalogue | EMSC | rounds 6.8 up to 7.0; accepts a quake outside the circle; uses the local day where the contract says UTC; overlooks the event that decides |
| Forecasts (`weather`) | `WEATHER_FORECAST_VERIFY_GENERAL` | US National Weather Service: forecast and daily climate report | NCEI daily records | repeats the forecast as if it had been measured; reads the airport next door; reads the day before; counts a trace of rain as rain; calls one dry day proof against a 70% chance |
| Dependencies (`dependencies`) | `SECURITY_REVIEW_GENERAL` | OSV advisories | the CVE record; deps.dev for versions that do not exist | compares only with the highest fixed version; compares versions as text; calls a version clean that does not exist |
| Power prices (`power`) | `GRID_POWER_PRICE_GENERAL` | SMARD of the German grid regulator | aWATTar, elprisetjustnu.se, elprisenligenu.dk | drops the minus sign; mixes up UTC and local time; takes the zone next door; is wrong by ten between MWh and kWh; takes one quarter for the hour; takes the wrong one of two 02:00 hours in October |
| Papers (`papers`) | `FACT_CHECK_GENERAL` | Crossref, with Retraction Watch | PubMed | calls a retracted paper valid, or a corrected one retracted; accepts a DOI of another paper, or one that does not exist |
| TON payments ([make-rows.ts](../miners/scripts/make-rows.ts)) | `CRYPTO_TRANSFER_VERIFY_GENERAL` | the TON chain | a second data source, for the first 87 rows | calls a returned payment paid, or an arrived one failed |

## How an answer is made

1. A program picks past events at random and reads the record. The answer follows by rule from the record. No language model decides or writes an answer.
2. The wrong answer comes from the same record, read in one wrong way. Both answers have the same form, so style gives little away.
3. The program then asks the second source. **A row is dropped if the two disagree or if the second source does not have the case.** One exception: a DOI that does not exist. No library can confirm what is missing, so there we ask Crossref, the doi.org system and PubMed.
4. Rows that a judge could not read in full, or with a missing value, are dropped.
5. `shortcuts.ts` measures how far a grader gets that knows nothing: always the longer answer, always "yes", always more digits, always the answer with "not". About 50 of 100 is what we want.

The second source removed real cases. Two seismic services measured the same quake as 5.8 and 6.0, so a market with the limit 6.0 has no safe answer. Two security databases gave the same flaw different fixed versions. Such rows would punish a right answer.

## Limits

- The rows are `generated`, so the network marks them `unverified`. We leave that mark as it is, because it is true.
- Each kind uses two sentence forms or so. The facts differ in every row, the wording does not differ much.
- "Second source" does not always mean a second measurement. EMSC measures by itself. The NCEI values come from the same weather stations. The power prices come from the same auction. A CVE record and an advisory often have the same author.
- Papers without a PubMed entry are dropped, so that field leans to medicine and biology.
- We also run miners for some of these Intents: `SECURITY_REVIEW_GENERAL`, `WEATHER_FORECAST_VERIFY_GENERAL`, `GRID_POWER_PRICE_GENERAL` and `CRYPTO_TRANSFER_VERIFY_GENERAL`. No row and no answer was put into a miner. Still, the same people chose the questions and wrote the miners, so the rows may lean towards what our miners do.
- We tried a sixth field, checksums of published files, and stopped. Only 3 of 31 trial rows passed the network's content check.

## Run it

```
npm ci
npm test
EVAL_SECRET=<a random word> EVAL_CACHE=<folder> node src/make.ts quakes 20 <private folder> trial
```

The result is a file of rows, a file with the facts behind each row, and a summary with the counts of both sources. Our own word is not published: with it, anybody could rebuild the hidden questions. With another word you get other rows from the same records and rules. The paper field also takes random samples from Crossref, so it gives other rows on every run.

`miners/scripts/submit-rows.ts` uploads a file. `miners/scripts/row-status.ts` shows what the network decided, by batch and by kind.

## Sources

Data of the USGS, the US National Weather Service and NCEI is in the public domain. The forecasts and reports are read from the archive of the Iowa Environmental Mesonet. SMARD (Bundesnetzagentur, SMARD.de) and the GitHub advisories in OSV are under CC BY 4.0. Crossref and PubMed give their metadata freely. The other second sources are only compared with, and nothing of theirs is copied into a row. The programs ask slowly, and the cache keeps them from asking twice.
