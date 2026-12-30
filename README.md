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
2. Collects homepage auction detail links.
3. Discovers the complete city directory at `/city/`.
4. Visits each city page and follows auction links and common pagination links.
5. Visits auction detail pages and extracts labeled fields.
6. Restricts requests to `bankauctions.in` and `www.bankauctions.in`.

The Actor intentionally does not crawl bank directory pages in this first version.

## Input

| Field | Default | Description |
|---|---:|---|
| `startUrls` | `https://bankauctions.in/` | Starting URL list |
| `maxListings` | `10` | Maximum unique rows; `0` means unlimited |
| `maxRequestsPerCrawl` | `10` | Maximum pages fetched; `0` means unlimited |

## Test run

Use this small test input first:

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

A full crawl can visit many city pages and auction detail pages. Monitor runtime and Apify usage, and use reasonable request rates. The site structure and robots/terms may change; revalidate selectors periodically.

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
