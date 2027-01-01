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
| `/price` | `CRYPTO_PRICE_USD` | "BTC is at this price" | When was the price written, and is it late? |
| `/fx` | `CURRENCY_EXCHANGE_CONVERT` | "100 dollars is this many euros" | Of what time is the rate, and does a second source agree? |
| `/macro` | `MACRO_ECONOMIC_INDICATOR_GENERAL` | "The latest rate is this" | Which year is "latest", and is it a count or an estimate? |
| `/forecast` | `WEATHER_FORECAST_GENERAL` | "It will be 18 degrees" | Does a second forecast agree, and which place of that name is it? |
| `/storm` | `STORM_ALERT_GENERAL` | "No storm alert" | Did we read the official alerts at all? |
| `/recorded` | `WEATHER_FORECAST_VERIFY_GENERAL` | "That day had 13 degrees" | Who measured it, how far away, and on how many reports? |
| `/air` | `AIR_QUALITY_INDEX_GENERAL` | "The air is good" | Was it measured here and now, or is there only no data? |
| `/travel` | `TRAVEL_DISRUPTION_GENERAL` | "LAX is closed" | Closed to airlines, or only to some private aircraft? |
| `/registry` | `CORPORATE_REGISTRY_LOOKUP_GENERAL` | "The company is active" | When did somebody last check that record? |
| `/vendor` | `VENDOR_VERIFY_GENERAL` | "The VAT number is valid" | Whose number is it? |
| `/papers` | `ACADEMIC_SEARCH_GENERAL` | "There is a paper on it" | Was the paper retracted? |
| `/packages` | `SECURITY_REVIEW_GENERAL` | "0 known flaws" | Does this version exist at all? |
| `/patch` | `CODE_PATCH_VERIFY_GENERAL` | "No check failed" | Did any check run? |
| `/facility` | `DATACENTER_TELEMETRY_VERIFY_GENERAL` | "Our PUE is 1.2" | Do the two meters give that number, and is the reading live or a yearly average? |
| `/sla` | `SLA_COMPLIANCE_GENERAL` | "99.9% uptime" | Who counted, and what does a partial outage weigh? |
| `/power` | `GRID_POWER_PRICE_GENERAL` | "Power costs this much" | Is it this place, this hour and this market? |
| `/rates` | `LOAN_INTEREST_RATE_QUOTE_GENERAL` | "The rate is 4.22%" | Which rate, of which day, and can you get it? |
| `/cert` | `SSL_VERIFICATION_CERT` | "It has a padlock" | Is the chain trusted, does the name fit, and when does it end? |
| `/scan` | `URL_SCAN_VERDICT` | "No threat found" | Which lists were read, how old is the domain, and where does the link lead? |
| `/evidence` | `RESEARCH_QUERY_GENERAL` | "Studies show" | Which studies, of which kind, and what do they conclude in their own words? |
| `/down` | `SERVER_UPTIME_MONITOR_GENERAL` | "All systems operational" | Which parts and incidents are open on the status page now, and does our own request agree? When a site is silent to us, do three other places get an answer? |
| `/picture` | `IMAGE_VERIFICATION_GENERAL` | "This photo shows ..." | Does the claim fit what can be seen, and what does the file say about its origin? Was it changed after its content credential was signed? Code calculates the hashes and the signature. For a file of NASA or Wikimedia Commons the record of the publisher stands beside it. A look alone never gives "real" or "fake". |
| `/write` | `TEXT_GENERATION_GENERAL` | "Exactly 50 words" | Is it 50? Code counts words, sentences, lines, bullets, forbidden words and forbidden letters. The answer is only the text; a remark stands below it only when something is not met. |
| `/rewrite` | `LANGUAGE_GENERATION_GENERAL` | "Same text, better tone" | Is each number of the old text still in the new one, with its sign? Did a new one come in? |
| `/synthesis` | `RESEARCH_SYNTHESIS_GENERAL` | "Research agrees" | How many studies are for, against or undecided, in their own words, and why do they differ? Results with intervals in the question are pooled by code (random effects, I²). |
| `/code` | `CODE_GENERATION_GENERAL` | "Here is the code" | Does a second reading get the same results by hand? What was assumed? Was it run? (No.) |
| `/task` | `TASK_COMPLETION_GENERAL` | "Task completed" | Which parts are done, and which only sound done? A telephone number, mail address or link that the task does not give is never filled in. |
| `/search` | `WEB_SEARCH_GENERAL` | "The web says so" | What do the sources say, in their own words, with the link and the day? What did no source speak of? |
| `/lock` | `TRAVEL_TRANSIT_LOCK_GENERAL` | "The fare is locked" | A ticket, a hold with an end, or only a seat? Has the end passed, counted in one time zone? |
| `/liveness` | `KYC_BIOMETRIC_LIVENESS_GENERAL` | "KYC passed" | A living person, the right person, and a good document are three things. Which of them do these numbers show? |
| `/voice` | `TEXT_TO_SPEECH_GENERAL` | "The voice read it without a doubt, so it read it right" | How is each number, date, price and short form spoken, and which words have two readings? It writes the script, and makes no sound file |
| `/landing` | `URL_SAFE_GENERAL` | "It is on no list, so it is safe" | What does the page at the end of the link ask for: a password, secret words, a command to paste, a program to run? |
| `/ip` | `THREAT_IP_REPUTATION_GENERAL` | "It is on a blocklist" | Which list, and does it name an attacker or only a Tor exit? |
| `/indicator` | `THREAT_INTELLIGENCE_INDICATOR` | "It was reported" | Reported by whom, and as what: an attacker, a fake page, malware, or only a shared exit? |
| `/attribution` | `TEXT_AUTHENTICITY_CHECK_GENERAL` | "Einstein said it" | Does the line stand on the page of that person with a source, or in the part for lines that the person never said? |
| `/quote` | `FX_NOW_EUR` | "This is our rate" | How far is it from the middle rate, and what does that cost on 1,000 dollars? |
| `/contract` | `SMART_CONTRACT_AUDIT_GENERAL` | "The source is verified" | Who can replace the code, and with how many keys? |
| `/tx-risk` | `TRANSACTION_RISK_GENERAL` | "Low risk" | Does this transaction exist, and what does it allow? |
| `/order` | `PURCHASE_ORDER_VERIFY_GENERAL` | "The order is approved" | Do its own lines add up, and did the goods arrive? |
| `/ledger` | `INVOICE_LEDGER_RECONCILE_GENERAL` | "The totals agree" | Do the lines agree too, or do two errors cancel out? |
| `/temperature` | `WEATHER_CHECK_TEMPERATURE` | "It is 11°C" | Is it a thermometer or a model? How old is the reading, how far away, and at which height? |
| `/grammar` | `GRAMMAR_SPELL_CHECK_GENERAL` | "Here is the corrected text" | Did the model change only the errors? Code makes the changes, so nothing else can move. |
| `/extract` | `CONTENT_EXTRACTION_GENERAL` | "Total: $18" | Does this value stand in the text, and next to this label? Or is it the subtotal, or invented? |
| `/review` | `CODE_REVIEW_GENERAL` | "Looks good to me" | Which line is meant? A finding without a real line is left out, and then the verdict is not "no problem". |
| `/moderate` | `CONTENT_MODERATION_GENERAL` | "Harmful words found" | Does the author say it, or report it? A victim who quotes an insult is not flagged. |
| `/sentiment` | `SENTIMENT_ANALYSIS_GENERAL` | "Positive" | Positive about what? The other side is named, and so is irony. |
| `/classify` | `TEXT_CLASSIFICATION_GENERAL` | "Category: billing" | Is it one of your categories, and was it a close call? |
| `/entities` | `ENTITY_EXTRACTION_GENERAL` | "Location: York" | Where exactly does it stand? York inside New York is not a second place. |
| `/keywords` | `KEYWORD_EXTRACTION_GENERAL` | "Main topics" | Does each keyword really stand in the text, and how often? |
| `/translate` | `LANGUAGE_TRANSLATION_GENERAL` | "Here is the translation" | Is every number, link and placeholder still there? If one is lost, it tries again, then warns. |
| `/rate` | `LLM_OUTPUT_EVALUATION_GENERAL` | "A confident answer" | Is it right? Each error quotes the output, and a published rule counts the score. |
| `/fulfilled` | `TASK_EXECUTION_QUALITY_GENERAL` | "Done!" | Which part does the report show, and which does it only claim? |
| `/similar` | `SEMANTIC_SIMILARITY_GENERAL` | "86% similar" | "Approved" and "not approved" are close in words. Is the meaning the opposite? |
| `/obligations` | `CONTRACT_OBLIGATION_AUDIT_GENERAL` | "The contract is in order" | Which date has passed without a word on delivery? Which duty has no deadline at all? |
| `/ticket` | `CUSTOMER_TICKET_RESOLUTION_GENERAL` | "Ticket closed" | Who says that it is solved: the agent, or the customer? |
| `/fraud` | `FRAUD_DETECTION_GENERAL` | "Low risk" | Which signs stand in the text? A bare number gets no score. |
| `/ai-text` | `AI_TEXT_DETECTION_GENERAL` | "99% AI" | Nobody can prove it from the text. The estimate stays between 0.1 and 0.9 and shows cues for both sides. |
| `/overlap` | `PLAGIARISM_DETECTION_GENERAL` | "Original" | Compared with what? Code finds each equal passage and looks for quotation marks. |
| `/regression` | `REGRESSION_VERIFY_GENERAL` | "Nothing broke" | Did the check run again, and was it green before? |
| `/factcheck` | `FACT_CHECK_GENERAL` | "True", from the memory of a model | Which sentence of which page decides it? |
| `/answer` | `QUESTION_ANSWERING_GENERAL` | A fluent answer | Where does it stand, in the given text or on a page? |
| `/summary` | `TEXT_SUMMARIZATION_GENERAL` | A smooth summary | Is each number and name in the text? What was left out? |
| `/usage` | `CLOUD_RESOURCE_USAGE_GENERAL` | "Mean CPU 24%" | What is the peak against the limit? |
| `/telegraph` | `TELEGRAPH_KNOWLEDGE_GENERAL` | An answer about the protocol | Does the documentation say it today? |
| `/profile` | `B2B_IDENTITY_ENRICHMENT_GENERAL` | A full company record | From which year is the number, and which fields have no open data? |
| `/wash` | `WASH_TRADING_DETECTION_GENERAL` | High volume | How much of it only goes back and forth? |
| `/signup` | `FRAUD_RISK_GENERAL` | A new account | What speaks against it, and what did we look up? |
| `/stock` | `STOCK_PRICE_US_EQUITY` | A US share | What is it worth now, and how old is that price? |
| `/geo` | `IP_GEOLOCATION_GENERAL` | An IP address | Where is it, and how much does that place mean? |
| `/event` | `EVENT_OUTCOME_RESOLUTION_GENERAL` | "YES" without a record | Which record settles it, and can anybody read the same one? |
| `/game` | `GAME_RESULT_GENERAL` | A score from one page | Do the pages of both teams give the same score? |
| `/headlines` | `NEWS_HEADLINES_GENERAL` | A list of new posts | Which paper reported it, and on which day? |
| `/news` | `NEWS_SEARCH_GENERAL` | Ten links | Do the names of the question stand in the report? |
| `/bot` | `SOCIAL_BOT_DETECTION_GENERAL` | "Surely a bot" | What do the times and texts of its posts show? |
| `/credit` | `CREDIT_SCORE_VERIFY_GENERAL` | A score and a ratio | Is the score possible, and is the ratio calculated right? |
| `/fare` | `FARE_RULE_VERIFY_GENERAL` | "Your ticket is flexible" | What does the page of the airline say today? |
| `/returns` | `RETURN_POLICY_VERIFY_GENERAL` | "30 days, as always" | Which window counts for these goods, and from which day? |
| `/carrier` | `CARRIER_SERVICEABILITY_GENERAL` | "We ship everywhere" | Do the country, the weight and the goods fit? |
| `/delivery` | `DELIVERY_WINDOW_VERIFY_GENERAL` | "Arrives in 2 days" | Is it an estimate or a guarantee, and which days count? |
| `/shipment` | `SHIPMENT_DELAY_RISK_GENERAL` | "92% on time" | Where does the number start, and what does each factor add? |
| `/vessel` | `VESSEL_TELEMETRY_VERIFY_GENERAL` | A dot on a map | How old is the report, and does it fit the status that the crew typed? |
| `/sensor` | `SENSOR_TELEMETRY_VERIFY_GENERAL` | A sensor that answers | When was the value measured, is it in range, and is the message signed? |
| `/ports` | `PORT_SCAN_AUDIT_GENERAL` | A scan that only lists numbers | Which open port is a danger, and why? |
| `/original` | `CONTENT_VERIFICATION_GENERAL` | A quote that looks right | Which word is not in the original? |
| `/hash` | `MALWARE_DETECTION_HASH` | A hash that no list knows | Is the file known malware, a known file, or unknown? |
| `/parcel` | `PACKAGE_STATUS_GENERAL` | A tracking number as proof of shipment | Can this number be real, and is it of that carrier? |
| `/satellite` | `SATELLITE_IMAGERY_ANALYSIS_GENERAL` | A place | What do the newest clear pixels show, and what changed? |
| `/speech` | `SPEECH_TO_TEXT_GENERAL` | A sound file | What is said, when, and what is hard to hear? |
| `/caption` | `IMAGE_CAPTIONING_GENERAL` | A picture | What does it show to a person who cannot see it? |
| `/embed` | `EMBEDDING_GENERATION_GENERAL` | A text | Which vector does an open model give for it? |
| `/media` | `MEDIA_FORENSIC_VERIFY_GENERAL` | A real looking picture | What does the file say about itself, and what can it not say? In a JPEG, code also calculates the hashes and the signature of a content credential (C2PA). |

`/similar`, `/down`, `/game`, `/shipment`, `/vessel`, `/event`, `/code`, `/facility`, `/lock`, `/attribution` and `/ip` answer with one JSON string: the
finding in words, ready to read or to quote. Add `format=json` for every field: the status, the numbers, the sources and the time.

## Try it

```bash
curl "https://false-green.ton-direct-miners.workers.dev/health?url=https://api.github.com"
curl "https://false-green.ton-direct-miners.workers.dev/mail?domain=gmail.com"
curl "https://false-green.ton-direct-miners.workers.dev/sanctions?name=Lazarus%20Group"
curl "https://false-green.ton-direct-miners.workers.dev/payment?number=4242424242424242"
curl "https://false-green.ton-direct-miners.workers.dev/reserves?asset=cbBTC"
curl "https://false-green.ton-direct-miners.workers.dev/triage?cves=CVE-2014-0160,CVE-2024-3094"
curl "https://false-green.ton-direct-miners.workers.dev/price?symbol=BTC"
curl "https://false-green.ton-direct-miners.workers.dev/fx?from_currency=USD&to_currency=EUR&amount=100"
curl "https://false-green.ton-direct-miners.workers.dev/macro?indicator=unemployment%20rate&country=Japan"
curl "https://false-green.ton-direct-miners.workers.dev/forecast?location=Austin,%20Texas&window_hours=48"
curl "https://false-green.ton-direct-miners.workers.dev/storm?location=Manila"
curl "https://false-green.ton-direct-miners.workers.dev/recorded?location=London&date=2026-12-26"
curl "https://false-green.ton-direct-miners.workers.dev/air?location=Los%20Angeles"
curl "https://false-green.ton-direct-miners.workers.dev/travel?route_or_flight=JFK%20to%20LAX"
curl "https://false-green.ton-direct-miners.workers.dev/registry?company=Wirecard%20AG&jurisdiction=Germany"
curl "https://false-green.ton-direct-miners.workers.dev/vendor?vendor=Acme%20Trading&vat_number=IE6388047V"
curl "https://false-green.ton-direct-miners.workers.dev/papers?query=10.1016/S0140-6736(20)31180-6"
curl "https://false-green.ton-direct-miners.workers.dev/packages?target=npm%20lodash%2099.9.9"
curl "https://false-green.ton-direct-miners.workers.dev/patch?patch=cli/cli@trunk"
curl "https://false-green.ton-direct-miners.workers.dev/sla?service=GitHub%20Pull%20Requests&period=last%2090%20days"
curl "https://false-green.ton-direct-miners.workers.dev/power?node_or_zone=TH_NP15_GEN-APND&interval_start=2026-12-28T17:00:00Z"
curl "https://false-green.ton-direct-miners.workers.dev/rates?rate=3-month%20term%20SOFR"
curl "https://false-green.ton-direct-miners.workers.dev/cert?host=expired.badssl.com"
curl "https://false-green.ton-direct-miners.workers.dev/scan?url=http://paypa1-login.com/verify"
curl "https://false-green.ton-direct-miners.workers.dev/ip?ip=185.220.101.1"
curl "https://false-green.ton-direct-miners.workers.dev/contract?contract=0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48"
curl "https://false-green.ton-direct-miners.workers.dev/tx-risk?transaction=Send%2010%20ETH%20to%200x1CAb8177ACe78b1B6B1c393371F4f2dCAE40CbEB"
curl "https://false-green.ton-direct-miners.workers.dev/order?order=10%20x%20Widget%20@%2025.00,%204%20x%20Gear%20@%2012.50,%20total%20310.00"
curl "https://false-green.ton-direct-miners.workers.dev/ledger?invoice=INV-1%20500;%20INV-2%20300&ledger=INV-1%20480;%20INV-2%20320"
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
- **A price has an age.** Each Chainlink feed must be written again after a set time. When it is more than 5 minutes late, `/price` gives no current price, only the last one with its time.
- **WBTC is not BTC.** `/price` does not guess from a similar name, and it does not look up a contract address. Toncoin (TON) is now called GRAM, and both names give the same coin.
- **"Latest" can be a year old.** `/macro` always names the year. When a year has no value, it names the nearest one that has, but does not put it in the answer field.
- **A question is read in full, or not answered.** `/price`, `/fx` and `/macro` accept a whole sentence. If one word, number or sign in it is not understood, they refuse. "Baby Doge" is then not Dogecoin, and Tokyo is not Japan.
- **Two sources that differ give no single amount.** When the Chainlink feeds and the European Central Bank are more than 1.5% apart, `/fx` shows both and leaves the answer field empty.
- **99.9% can be 99.83%.** On 29 December 2026 the status page of GitHub showed 99.9% for pull requests over 90 days, which is its target. The page counts a partial outage for 30% of its time. Counted in full, the same outages give 99.83%, which misses the target. We checked the 30% against the published numbers of all 11 parts. "Degraded performance" counts for nothing at all: OpenAI showed 99.98% for conversations over 30 days with about 44 hours of it.
- **An airport can be "closed" and full of passengers.** On 29 December 2026 the FAA page listed Los Angeles, Las Vegas and San Diego under "closures". The notices were only for private aircraft that come without a schedule. `/travel` reads the notice and says so.
- **"Florida" is also a town in Cuba.** Our own `/storm` once gave the weather of that town. A US state or a country now gives its largest city, and the answer says that it is only that.
- **BMW AG is not in the company register.** Its legal name is Bayerische Motoren Werke. `/registry` follows the well-known name through Wikidata, only when exactly one item has that name, and says that it did.
- **Wirecard is "active".** The company went bankrupt in 2020. The global register still lists it as active, because nobody renewed the record. `/registry` shows when the check was due.
- **A package that does not exist has 0 known flaws.** Ask a flaw database about lodash 99.9.9 and it finds nothing. `/packages` first asks if the version was ever released. For a real version with 0 known flaws it still does not say "secure". Our own first version made the opposite mistake: it did not know PHP packages, so it called `smarty/smarty` a package that does not exist. Now it reads Packagist too, and a "not found" names the places where it did not look.
- **A valid VAT number can belong to somebody else.** A false invoice can carry the real number of a real company. `/vendor` compares the names. Germany does not show the name, so there we say "valid, owner not confirmed".
- **Term SOFR is not SOFR**, and LIBOR has ended. `/rates` does not give a similar rate in place of the one that was asked for.
- **"DD" is also called Germany.** Our country list first took the old code of East Germany, and every German company was "not found". A test of 16 real companies showed it before release.
- **The answer to a text is kept for up to 24 hours** (3 hours when it reads a page), under a hash of the question, so that the same question does not use up the allowance of the day. An answer can quote your text, for example a corrected sentence. A timer empties the whole store at most about a day after the first entry. So do not send secrets.
- **We do not repeat a card number**, and we do not write it to our own error log.

## Limits

- `/health` sees one moment from one place. It is not an uptime figure. It does not log in anywhere.
- `/mail` does not verify the DKIM signature of a message. It reads a pasted "dmarc=pass" as a claim, because the sender can write that line too.
- `/sanctions` failed the validation of the network three times (2 of 5 right in the third one), and passed at a later try (5 of 5).
- `/sanctions` covers OFAC, UN, UK and EU. The EU list holds asset freezes only, not the limits on trade or loans. A name in another script is found only if a list writes it that way too. It is not legal advice.
- `/payment` cannot confirm the issuer. The bank, country and type of a card come from a public list of 374,788 BINs that volunteers keep. It is from February 2025, and it has mistakes. A BIN that starts with 65 can be Discover, RuPay or Elo, so without a line in the list we do not name the network.
- `/reserves` compares a count of reserves from some hours ago with the supply of now. It sees no debts, and it does not check who holds the keys. For USDC, USDT, EURC, PYUSD, RLUSD, USD1, USDG, USDP, PAXG and XAUT it gives the figures of the last signed report that we read, copied by hand from the PDF. A newer report is not picked up on its own.
- `/cve` and `/triage` do not know your systems. NVD allows five questions in 30 seconds without a key. When it does not answer, we say so. This product uses the NVD API but is not endorsed or certified by the NVD.
- `/price` and `/fx` give a middle price, not one that you can trade at. The feeds for currencies stand still while the markets are closed. Without a feed for both sides, `/fx` uses the daily rate of the European Central Bank. The bank gives it for information only, not for transactions.
- `/macro` has yearly totals for whole countries. It has no monthly figures and no parts of the total, such as youth unemployment.
- `/forecast` compares two forecasts in the United States only. Elsewhere it has one, and no chance of rain, because the source gives none there.
- `/sla` also takes the numbers of a question: outage time, failed and total requests, or a measured uptime, with a target. This is only arithmetic, and the answer says so. A result such as 99.9496% stays below a target of 99.95%, also when a report rounds it up.
- `/storm` reads official alerts in the United States only. Its grade uses our own fixed limits. It is not a warning service.
- `/recorded` has an airport within 80 km, not the city centre: of the six nearest ones, the closest with reports for at least 18 hours of that day. The answer names it and its distance. Outside the United States airports give no amount of rain. There, and where no airport is near, it gives an estimate of a NASA model and marks it as one.
- `/air` has the official index for North America only. Elsewhere it needs 3 public sensors within 25 km. In our test Tokyo, Delhi and Beijing had too few, so it gave no value there.
- `/travel` reads the US aviation authority only. It cannot see a single flight.
- `/registry` knows only companies with an LEI. Most small companies have none. `/vendor` knows the EU and Northern Ireland only.
- `/down` asks three other places only when a site is silent to us. [Globalping](https://globalping.io) runs them, and its measurements are public. It gets the name of the host only, never a path or the question, and only for a front door such as `www.example.com`.
- `/papers` compares words in titles, in Crossref and in arXiv. It does not read the papers. A retraction can reach Crossref late.
- `/packages` reads lists of known flaws. It does not read code, contracts or web sites.
- `/patch` reads public repositories on GitHub. It counts the results of CI and does not run the code.
- **A cloud region can be down for months, and the average hides it.** The history of AWS lists EC2 in `me-central-1` (UAE) and `me-south-1` (Bahrain) with an event from March 2026 that had no end on 29 December 2026. A question about "AWS" without a region gets the answer for `us-east-1`, and the answer names the other two.
- `/sla` knows only the outages that a company publishes. A contract counts the failed requests of one customer. AWS and Google list incidents by region and do not give an uptime. Slack, Azure and many smaller services have no record that we can read, and get no number.
- `/power` has day-ahead prices for California, New York and some European zones, and no real-time prices. For Great Britain it has the index of short-term trades for each half hour, not the day-ahead auction. We found no licence text for the prices of the two US grids, only that they are public.
- `/rates` has the newest value only. From Canada it reads the policy rate and the usual prime rate, and from the US Treasury the average rates on bills, notes and bonds. From the Federal Reserve (H.15) it reads the US prime rate, the discount window rate and the Treasury yields, one term at a time. It has no mortgage rates: the terms of Freddie Mac do not let a program collect them.
- `/carrier` and `/delivery` know UPS, Royal Mail, PostNL and Purolator only for parcels at home. For a place abroad they say that they do not know. The pages of FedEx, Parcelforce and OnTrac refuse a program, so there is no answer about them.
- `/ports` reads the scan that you paste. It connects to a public host only on the ports that you name, three at most, and it never scans a range.
- `/original` finds a text only if one of its sources holds it. "Not verified" does not mean that a text is false.
- `/hash` knows files, and it does not see the file itself. `/parcel` checks the number and sees no scans of a carrier.
- Cost so far: data 0; hosting 5 USD, for one month of the paid plan of Cloudflare Workers from 30 December 2026. Before that it ran on the free plan. The models stop at 100,000 neurons a day (at most about 1 USD; 200,000 on 1 January 2027, about 2 USD), because everybody can call them without a key.

## Sources

| Source | Used for |
|---|---|
| [OFAC Sanctions List Service](https://sanctionslist.ofac.treas.gov/), US government | SDN and non-SDN lists |
| [UN Security Council Consolidated List](https://main.un.org/securitycouncil/en/content/un-sc-consolidated-list) | UN list |
| [UK Sanctions List](https://www.gov.uk/government/publications/the-uk-sanctions-list), Open Government Licence v3.0 | UK list |
| [EU consolidated list](https://data.europa.eu/data/datasets/consolidated-list-of-persons-groups-and-entities-subject-to-eu-financial-sanctions), European Commission | EU list |
| [MET Norway](https://api.met.no/), CC BY 4.0 | Forecasts |
| [US National Weather Service](https://www.weather.gov/documentation/services-web-api) | Forecasts and alerts in the United States |
| [National Centers for Environmental Information](https://www.ncei.noaa.gov/products/land-based-station/global-historical-climatology-network-daily) (NOAA), GHCN-Daily | The official high, low, rain and snow of a day in the United States |
| [Aviation Weather Center](https://aviationweather.gov/), US government, and the [Iowa Environmental Mesonet](https://mesonet.agron.iastate.edu/) | Weather stations, their reports now and in the past |
| [GeoNames](https://www.geonames.org/), CC BY 4.0. We kept only some columns | Places |
| [OpenStreetMap](https://www.openstreetmap.org/copyright) through Nominatim, © OpenStreetMap contributors, ODbL | Places that are not in GeoNames' list of cities |
| [NASA POWER](https://power.larc.nasa.gov/) | Estimates of temperature and rain for past days |
| [AirNow](https://www.airnow.gov/), US EPA and partner agencies. Preliminary data | Air quality in North America |
| [Sensor.Community](https://sensor.community/), ODbL | Air quality in other places |
| [CIRCL hashlookup](https://www.circl.lu/services/hashlookup/), CC BY | Known malware and known software files |
| [Wikisource](https://en.wikisource.org/), [Wikiquote](https://en.wikiquote.org/), CC BY-SA 4.0 | The original of a text |
| [Federal Register](https://www.federalregister.gov/), through its public API, US government | The original of a public notice |
| [State Department, 14 FAM 760](https://fam.state.gov/FAM/14FAM/14FAM0760.html) | Mail to US embassies in `/carrier` |
| [FAA National Airspace System status](https://nasstatus.faa.gov/) | Airport delays |
| [Wikidata](https://www.wikidata.org/), CC0 | Well-known names of companies, and the record for `/profile` |
| [GLEIF](https://www.gleif.org/), CC0 | Company records |
| [VIES](https://ec.europa.eu/taxation_customs/vies/), European Commission | VAT numbers |
| [Crossref](https://www.crossref.org/), with the Retraction Watch data | Papers and retractions |
| [DataCite](https://datacite.org/), CC0 | Preprints of arXiv |
| [OSV](https://osv.dev/) and [deps.dev](https://deps.dev/), CC BY 4.0 | Known flaws and released versions |
| [Elpriset just nu.se](https://www.elprisetjustnu.se/elpris-api) and [Hva koster strømmen.no](https://www.hvakosterstrommen.no/strompris-api), open for any use | Power prices in Sweden and Norway |
| [California ISO](https://oasis.caiso.com/), [New York ISO](https://www.nyiso.com/), and SMARD.de of the Bundesnetzagentur, directly or through [Energy-Charts](https://www.energy-charts.info/), CC BY 4.0 | Power prices |
| [Elexon](https://www.elexon.co.uk/bsc/data/balancing-mechanism-reporting-agent/copyright-licence-bmrs-data/): contains BMRS data © Elexon Limited copyright and database right 2026 | Power prices of Great Britain |
| [New York Fed](https://www.newyorkfed.org/markets/reference-rates), [ECB](https://data.ecb.europa.eu/), [Bank of England](https://www.bankofengland.co.uk/boeapps/database/) (Open Government Licence v3.0), [Federal Reserve H.15](https://www.federalreserve.gov/releases/h15/) | Interest rates |
| [Cloudflare Workers AI](https://developers.cloudflare.com/workers-ai/) (`gpt-oss-20b` and `gpt-oss-120b`, else `llama-4-scout`; `bge-m3` for `/similar`) | Reads the text for `/grammar`, `/extract`, `/review` and the checks of texts after them, except `/regression` on a repository, `/profile`, `/wash` and `/media`. Code then looks up each quote. On the free allowance of the day; when it is used up, the answer is "not checked" |
| Public status pages of each company, [Google Cloud](https://status.cloud.google.com/summary) and [AWS Health](https://health.aws.amazon.com/health/status). Targets from the SLA page of each company | Outages and SLA targets |
| [BIN list of venelinkochev](https://github.com/venelinkochev/bin-list-data) (CC BY 4.0; we use 5 of its 10 columns) | Bank, country and type of a card BIN |
| [GitHub API](https://docs.github.com/en/rest) | Results of CI for `/patch` and `/regression` |
| [Operational data from the Luleå demosite in WEDISTRICT](https://zenodo.org/records/14163174), RISE, CC BY 4.0; we make hourly tables of it. Not in git: run `scripts/lulea.py` before a deploy | Hourly power and temperatures of one data centre, January to June 2023 |
| Pages of [Google](https://datacenters.google/efficiency/), [AWS](https://sustainability.aboutamazon.com/products-services/aws-cloud) and [Microsoft](https://datacenters.microsoft.com/sustainability/efficiency/), read on 2026-12-30 | Published PUE values |
| Public [Upptime](https://github.com/upptime/upptime) repositories (data under the ODbL) | Uptime of one public site, for `/sla` |
| Transfer events from public nodes | `/wash` |
| [Earth Search](https://earth-search.aws.element84.com/v1) and the open [Sentinel-2 archive](https://registry.opendata.aws/sentinel-2-l2a-cogs/) on AWS; contains modified Copernicus Sentinel data | `/satellite` |
| [disposable-email-domains](https://github.com/disposable-email-domains/disposable-email-domains), CC0 | Throwaway mail domains for `/signup` |
| Cloudflare Workers AI: `whisper-large-v3-turbo`, `llama-4-scout` (`gemma-3-12b-it` when it fails on a picture), `bge-m3` | `/speech`, `/caption`, `/embed` |
| [Wikipedia](https://en.wikipedia.org/w/api.php) (CC BY-SA 4.0) | Pages for `/factcheck` and `/answer`, quoted with their link |
| [Telegraph documentation](https://anjoman.ai/docs) | Pages for `/telegraph`, quoted with their link |
| Cloudflare and Google public DNS | Mail records |
| [IP Geolocation by DB-IP](https://db-ip.com), CC BY 4.0. Not in git: run `node scripts/geo.ts` with the two free files before a deploy | Places and networks of IP addresses |
| [International football results](https://github.com/martj42/international_results) and [openfootball](https://github.com/openfootball/football.json), both CC0. Not in git: run `node scripts/games.ts` before a deploy | Results of men's national teams since 1872 and of clubs in league games since 2010 |
| [Current events on Wikipedia](https://en.wikipedia.org/wiki/Portal:Current_events) (CC BY-SA 4.0), and the [GDELT Project](https://www.gdeltproject.org/) | News |
| Published on-time figures: [Sea-Intelligence](https://www.sea-intelligence.com/press-room/432-global-schedule-reliability-improves-marginally-in-nov-2026) (container ships, November 2026), [ShipMatrix, in FreightWaves](https://www.freightwaves.com/?p=569371) (US parcels, December 2025), [AirportPace](https://airportpace.com/reports/october-2026-flights/) (US flights, October 2026) | The start of the delay risk. Only the figures, each with its link |
| Season pages of teams, and pages of finals, on Wikipedia (CC BY-SA 4.0) | Results of games |
| Public API of [Bluesky](https://docs.bsky.app/), and of [Hacker News](https://github.com/HackerNews/API) with its [search](https://hn.algolia.com/api) | Posts of one account |
| Official pages and guides of 14 airlines, 2 railways, 19 parcel services and 20 shops, read on 2026-12-30 (`src/policies.json`, each row with its link) | Fares, coverage, transit days and returns |
| [Fintraffic / digitraffic.fi](https://www.digitraffic.fi/en/marine-traffic/), license CC 4.0 BY | Reports of ships near Finland |
| [USGS water services](https://waterservices.usgs.gov/), [NOAA tide stations](https://tidesandcurrents.noaa.gov/) and [NOAA buoys](https://www.ndbc.noaa.gov/), public domain | Gauges and buoys |
| Chainlink proof-of-reserve feeds and the token contracts, from public nodes | Reserves and supply |
| Chainlink price feeds on BNB Chain, Arbitrum, Ethereum and Base, from public nodes. Addresses from the [Chainlink directory](https://data.chain.link/) | Prices of coins, currencies and US shares |
| [ECB euro reference rates](https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html), European Central Bank, free of charge there | Currencies |
| [World Bank](https://data.worldbank.org/), World Development Indicators, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | Unemployment, inflation and GDP growth |
| [CVE Program](https://www.cve.org/), © The MITRE Corporation, under the [CVE terms of use](https://www.cve.org/Legal/TermsOfUse) | CVE records |
| [NVD](https://nvd.nist.gov/), US government | CVSS scores |
| [CISA list of exploited vulnerabilities](https://www.cisa.gov/known-exploited-vulnerabilities-catalog), CC0 | Known attacks |
| [EPSS](https://www.first.org/epss/), FIRST | The chance of attacks |
| The server itself, over TLS. Certificate dates of sites on Cloudflare: [Cert Spotter](https://sslmate.com/ct_search_api/), from public logs | Certificates |
| [Cloudflare 1.1.1.2](https://developers.cloudflare.com/1.1.1.1/setup/#1111-for-families), the [warning list of CERT Polska](https://cert.pl/en/warning-list/), [RDAP.org](https://about.rdap.org/) | Links |
| [Spamhaus DROP](https://www.spamhaus.org/drop/terms/) (© The Spamhaus Project SLU), [CINS Army](https://cinsscore.com/), [blocklist.de](https://www.blocklist.de/en/export.html), the [Tor exit list](https://check.torproject.org/), [Team Cymru](https://www.team-cymru.com/ip-asn-mapping) | IP addresses |
| [Emerging Threats](https://rules.emergingthreats.net/) compromised IPs, [IPsum](https://github.com/stamparm/ipsum) (BSD and The Unlicense) | More IP lists. IPsum counts how many of its 30+ lists name an address |
| [USAspending.gov](https://api.usaspending.gov/) | Purchase orders of the US federal government |
| [Sourcify](https://sourcify.dev/) and public nodes | Contracts and transactions |

## Run it

```bash
npm install
npm run lists      # reads the lists again and writes yaml/lists.json
node scripts/bins.ts   # card number ranges, needed once in a new copy
node scripts/games.ts  # results of football teams, needed once in a new copy
uv run --no-project --with openpyxl python3 scripts/lulea.py <folder>   # the data centre in Luleå, from the two files of its Zenodo record
npm test
npx wrangler dev --port 8792
```
