# BankAuctions.in Live Auction Scraper

An Apify Actor built with **TypeScript, Crawlee's CheerioCrawler, and Apify SDK**. It discovers auction detail pages from the BankAuctions.in homepage and the site's city directory, then saves one normalized dataset row per unique listing ID.

## What it collects

- Listing ID
- Institution
- Property details
- City
- Reserve price (numeric INR and original text)
- Auction date (ISO date and original text)
- Application last date (ISO date/time and original text)
- Auction end date/time (when present)
- Listing URL
- Source page and scrape timestamp

The Actor deduplicates by listing ID and skips auctions whose end date is already in the past. If an end date is unavailable, it falls back to the auction start date; records without a parseable date are retained for review.

## Crawl scope

1. Starts from the homepage by default.
2. Seeds the two known city listing URLs directly: `/city/bangalore/` and `/city/bengaluru/`. This avoids relying on a homepage city-directory link that may not appear in the server-rendered HTML.
3. Visits those two city listing pages and follows their auction links and common pagination links.
5. Visits auction detail pages discovered from those Bengaluru/Bangalore listings and extracts labeled fields.
6. Does not enqueue homepage auction links, because those can lead to listings from any city.
7. Restricts requests to `bankauctions.in` and `www.bankauctions.in`.

The Actor intentionally does not crawl other city directories or bank directory pages.

## Architecture

The Actor is a small, single-process crawling pipeline. Apify provides the Actor lifecycle and dataset; Crawlee manages the request queue, retries, rate limits, and HTML fetching; the Cheerio router decides what each page means and extracts auction records.

```mermaid
flowchart TD
    A["Apify Actor starts"] --> B["Read Actor input"]
    B --> C["Normalize start URLs and crawl limits"]
    C --> D["Read HTTP(S)_PROXY environment variables"]
    D --> E["Create CheerioCrawler"]
    E --> F["Request queue + concurrency/rate/retry controls"]

    F --> G["START: homepage"]
    G --> J["Seed Bangalore + Bengaluru city URLs"]
    J --> K["LIST: Bangalore/Bengaluru listing pages"]
    K --> L["Pagination links"]
    K --> M["Auction detail links"]
    L --> K
    H --> N["AUCTION: detail page"]
    M --> N

    N --> O["Parse labels, dates, price, location"]
    O --> P{"Listing ID present and not duplicate?"}
    P -- No --> Q["Skip record"]
    P -- Yes --> R{"Auction still current?"}
    R -- No --> Q
    R -- Yes --> S["Add derived flags"]
    S --> T["Apify Dataset: one row per listing"]
```

### Component responsibilities

| Component | Responsibility |
|---|---|
| `src/main.ts` | Initializes the Apify Actor, reads input, configures the optional proxy and creates/runs the crawler. |
| `src/routes.ts` | Contains the page handlers, link discovery, parsing, live-auction checks, deduplication and dataset writes. |
| `CheerioCrawler` | Fetches HTML pages and manages the crawl queue, concurrency, request rate and retries. |
| `Cheerio` | Reads server-rendered HTML using CSS selectors; it does not run browser JavaScript. |
| `Apify Dataset` | Stores the normalized output rows for export or later integrations. |

### How one listing travels through the system

1. The Actor starts from the configured URL (normally the homepage).
2. The `START` handler directly queues `/city/bangalore/` and `/city/bengaluru/`, rather than depending on homepage links.
3. Each `LIST` handler queues auction detail pages and pagination pages from those two city directories. Other city pages are not enqueued.
5. The `AUCTION` handler extracts labeled fields, parses Indian date formats and reserve prices, and checks whether the auction has expired.
6. A listing ID is used as the in-memory deduplication key. Valid records get the Electronic City proximity and next-30-days flags, then are written to the Apify Dataset.

### Important boundaries and current limitations

- This `apify-ready` branch does not configure or read a local HTTP(S) proxy. It lets the Apify Actor use its runtime network environment. If the target website requires a proxy from Apify's cloud environment, configure that separately using Apify-supported proxy settings; never reuse a local `127.0.0.1` proxy address in the cloud.
- The current discovery path is homepage → city directory → Bangalore/Bengaluru city pages → auction detail pages. Other city directories and bank directory pages are not crawled.
- Deduplication uses an in-memory set, so it applies within one Actor run; it is not a persistent cross-run database.
- The Electronic City proximity and 30-day fields are classification flags, not crawl filters. The crawl scope itself is limited to the site's Bangalore/Bengaluru city directories, and it retains all property types found there.
- The current live check uses the auction end date where available, otherwise the auction start date. Missing/unparseable dates are retained but marked as not fully verified.
- This is a Cheerio-based HTTP crawler, not a full browser. Pages whose listing links or data are only created by client-side JavaScript may require another discovery strategy.

## Input

| Field | Default | Description |
|---|---:|---|
| `startUrls` | `https://bankauctions.in/` | Starting URL list |
| `maxListings` | `10` | Maximum unique rows; `0` means unlimited |
| `maxRequestsPerCrawl` | `10` | Maximum pages fetched; `0` means unlimited |

## Test run

Use this small test input first. The Actor will now discover only listings linked from the Bangalore and Bengaluru city pages:

```json
{
  "startUrls": [{ "url": "https://bankauctions.in/" }],
  "maxListings": 5,
  "maxRequestsPerCrawl": 10
}
```

Check that each saved item has a listing ID and listing URL, reserve price is numeric, dates are parsed when present, and listing IDs are unique.

## Full crawl

After validating the test dataset, use:

```json
{
  "startUrls": [{ "url": "https://bankauctions.in/" }],
  "maxListings": 0,
  "maxRequestsPerCrawl": 0
}
```

A full crawl can visit the Bangalore and Bengaluru listing pages and their auction detail pages. Monitor runtime and Apify usage, and use reasonable request rates. The site structure and robots/terms may change; revalidate selectors periodically.


## Gmail alerts for new matching auctions

The Actor can send an instant Gmail notification when it discovers a new unique listing that matches both conditions:
- The property is classified as near Electronic City or its surrounding areas.
- The auction date is within the next 30 days.

Email delivery uses Gmail SMTP through Nodemailer. Configure these as **Apify Actor environment variables/secrets**, not in GitHub or Actor input:
- `GMAIL_USER`: Gmail sender address.
- `GMAIL_APP_PASSWORD`: a Google App Password for that Gmail account (not the normal Gmail login password).
- `ALERT_EMAIL_TO`: destination email address; optional, defaults to `GMAIL_USER`.

To create a Gmail App Password, enable 2-Step Verification on the Google account and generate an App Password in Google Account security settings. Keep it private and never commit it to the repository.

The Actor uses the named Apify Key-Value Store `BANK_AUCTION_ALERTS` to persist listing IDs across runs. The first completed scan establishes a baseline and does not email every existing matching listing. Later runs send one email per newly discovered matching listing. A listing is marked as notified only after Gmail accepts the message. This notification history is separate from each run's Apify Dataset.

If Gmail credentials are missing, crawling and Dataset storage still work; the Actor logs a warning when a new matching listing is found. Configure the secrets before expecting email delivery.

## Development

```bash
npm install
npm run build
```

Run locally with Apify CLI after configuring a local Actor input:

```bash
apify run
```

Deploy only after reviewing the build and test results:

```bash
apify push
```

## Limitations

- The Actor relies on the site's current server-rendered HTML and labeled detail-page fields.
- City pages may contain historical entries; expired auctions are filtered using auction end date when available.
- Missing or changed labels can cause fields to be null. Inspect the dataset and logs after test runs.
- A listing on this portal is a discovery lead, not proof of title, possession, legal status, or investment suitability.
