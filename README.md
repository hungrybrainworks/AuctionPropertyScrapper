# BankAuctions.in Auction Scraper

A small, part-time side project that explores automated discovery of bank-auction property listings in Bengaluru using Apify, TypeScript, and Crawlee.

The goal is to build a useful personal research dataset and eventually add reliable notifications and Excel reporting. This is an experimental scraper, not a verified property-data service. Always confirm auction details with the bank and the official sale notice.

## Current scope

- Starts from the BankAuctions.in homepage.
- Explicitly seeds the Bangalore and Bengaluru city directories.
- Follows auction detail links and common pagination links on the same site.
- Keeps valid Bangalore/Bengaluru listings across property types; Electronic City is a classification, not a dataset filter.
- Skips listings whose auction end date has passed. If an end date is unavailable, it falls back to the end of the auction start date. Listings with dates that cannot be parsed are retained for review.
- Extracts and normalizes listing information, then stores one row per listing ID within a single Actor run.

### Location classification

`nearElectronicCity` is true when the city/property text contains one of these areas:

- Electronic City (including Phase 1 and Phase 2)
- Doddathoguru
- Neeladri Nagar
- Hosa Road
- Singasandra
- Bommasandra
- Hebbagodi
- Huskur
- Chandapura
- Attibele

`auctionWithin30Days` is true when the parsed auction start date is between today and 30 days ahead, inclusive, using the Asia/Kolkata calendar. `auctionDaysRemaining` records the day difference. These flags do not filter out other Bengaluru listings.

## Current dataset fields

Each saved row can include:

| Field | Meaning |
|---|---|
| `listingId` | Source listing identifier |
| `institution` | Bank/financial institution |
| `propertyDetails` | Property description |
| `city` | City/location text from the listing |
| `nearElectronicCity` | Derived locality flag |
| `auctionWithin30Days` | Derived 30-day date flag |
| `auctionDaysRemaining` | Days until auction start |
| `reservePriceInr` | Parsed reserve price in INR, when available |
| `reservePriceText` | Original reserve-price text |
| `auctionDate` / `auctionDateRaw` | Normalized and original auction start date |
| `applicationLastDate` / `applicationLastDateRaw` | Normalized and original application deadline |
| `auctionEndDateTime` | Parsed auction end date/time, when available |
| `listingUrl` | Auction detail page |
| `sourcePage` | City/list page from which the detail page was discovered |
| `scrapedAt` | Collection timestamp |
| `isLive` | Whether the listing passed the current expiry checks |
| `liveStatusVerified` | Whether a usable auction date/end date was parsed |

Some source fields may be null or incomplete. The scraper does not independently verify legal status, title, possession, encumbrances, or whether a bank has withdrawn or amended a sale.

## Input and run limits

The Actor input schema currently exposes these defaults:

| Input | Actor input default | Behavior |
|---|---:|---|
| `startUrls` | BankAuctions.in homepage | Starting page; only BankAuctions.in URLs are accepted |
| `maxListings` | `20` | Maximum unique auction rows saved in this run; `0` means unlimited |
| `maxRequestsPerCrawl` | `0` | Maximum pages fetched; `0` means unlimited |
| `verifyGmail` | `false` | When true, performs SMTP verification only and exits |

Note: the TypeScript fallback for `maxRequestsPerCrawl` is 20 when the input property is omitted, but the published Actor input schema currently supplies a default of 0. Therefore, a normal run launched with the schema defaults is capped at 20 saved listings but does **not** have a 20-request cap. Set `maxRequestsPerCrawl` to `20` explicitly for a bounded diagnostic run.

Example bounded diagnostic input:

```json
{
  "startUrls": [{ "url": "https://bankauctions.in/" }],
  "maxListings": 20,
  "maxRequestsPerCrawl": 20,
  "verifyGmail": false
}
```

For an unrestricted crawl, set both numeric limits to `0`. Avoid unrestricted runs while developing or troubleshooting; inspect the request count and crawl duration first.

## Where data is stored today

The crawler currently calls `Actor.pushData(row)`. This writes records to the **default Dataset belonging to that individual Actor run**.

- Open the Actor in Apify Console and select a run to inspect that run's Dataset.
- Each new run gets its own default Dataset.
- Listing IDs are deduplicated in memory within one run only.
- There is no persistent, consolidated master Dataset yet. The same listing can therefore appear again in a later run.
- The named Key-Value Store described below stores alert state; it is not the auction-record database.

Apify Dataset browser: https://console.apify.com/storage?tab=datasets

## Gmail alerts: current behavior

Alerts are intended for listings satisfying both conditions:

1. `nearElectronicCity === true`
2. `auctionWithin30Days === true`

Configure these Apify Actor environment variables/secrets:

- `GMAIL_USER`: Gmail sender account.
- `GMAIL_APP_PASSWORD`: Google App Password, not the normal Gmail password.
- `ALERT_EMAIL_TO`: optional recipient; defaults to `GMAIL_USER`.

Never commit credentials to GitHub or put them in Actor input. Use Google's 2-Step Verification and an App Password where supported.

### SMTP diagnostic

Run with `verifyGmail: true` to check SMTP connectivity/authentication without crawling listings or sending an email. A successful Actor run alone is not proof that SMTP authentication succeeded; inspect the run log for the explicit verification-success message.

### Baseline and duplicate suppression

Alert state is stored in the named Apify Key-Value Store `bank-auction-alerts`.

- Before the initial baseline is complete, matching listings are recorded as baseline entries and no email is sent.
- The baseline is marked complete only after an unrestricted crawl has successfully processed at least one listing page.
- After baseline completion, a previously unseen matching listing can trigger an email.
- A listing is marked as sent only after the SMTP send operation succeeds, allowing a later retry if sending fails.

Important limitations:

- The baseline is not currently backed by a persistent/resumable crawl queue. A later run starts discovery again from the configured start URLs.
- Limited runs do not complete the baseline.
- Gmail delivery and the baseline workflow still need an end-to-end test using the configured Apify secrets and a genuinely new matching listing.

## Development

Requirements: Node.js 20 or later.

```bash
npm install
npm run build
npm test
```

The GitHub Actions workflow is intended to run the TypeScript build and parser/locality tests for changes targeting `apify-ready`. Check the latest workflow result before treating a change as validated.

## Side-project roadmap

The project is intentionally being developed incrementally alongside other commitments. Priorities are ordered to keep each step small and testable.

### Next

1. **Make the run limits consistent** — align the Actor input schema, code defaults, and README so the default run has both a 20-listing and 20-request cap.
2. **Create a persistent master dataset** — store records in a named Dataset shared across runs, and use listing ID based persistence to avoid cross-run duplicates.
3. **Make the initial baseline resumable** — persist discovery progress using an Apify Request Queue so a capped run can continue on a later run. Only enable new-listing alerts after the baseline has genuinely finished.
4. **Add Excel export** — generate an `.xlsx` workbook from the master dataset with:
   - All Bengaluru auction listings
   - Electronic City area shortlist
   - Auctions within the next 30 days
   - Summary counts and useful filters
5. **Verify Gmail end to end** — test SMTP authentication, baseline suppression, a new matching alert, and retry behavior without exposing credentials.

### Later / optional

- Add an Apify Schedule for a low-frequency daily run after reliability is established.
- Add Google Sheets integration if it provides more value than downloading the Excel workbook.
- Improve monitoring for crawl failures, changed site markup, missing fields, and duplicate listings.
- Consider adding other auction portals only after the BankAuctions.in flow is stable.

## Known limitations and responsible use

- The source website can change its HTML, pagination, labels, or access behavior; extraction completeness is not guaranteed.
- Cheerio parses server-rendered HTML. Pages that require client-side JavaScript may need a different approach.
- The current dataset is per-run, not a persistent master collection.
- The current crawler has no cross-run record deduplication or resumable baseline queue.
- Parsed auction information is a research lead only. Verify reserve price, dates, eligibility, deposits, property identity, legal documents, and sale status from the official bank notice before taking action.
