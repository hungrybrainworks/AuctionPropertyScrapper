# BankAuctions.in Live Auction Scraper

An Apify Actor built with TypeScript, Crawlee's CheerioCrawler, and the Apify SDK. It discovers auction detail pages from the BankAuctions.in Bangalore and Bengaluru city directories and stores one normalized row per unique listing ID per run.

## Scope and output

The crawler:
- Seeds `/city/bangalore/` and `/city/bengaluru/` directly.
- Follows listing pagination and auction detail links on `bankauctions.in`.
- Retains all valid Bangalore/Bengaluru auction property types; it does not filter the dataset to Electronic City.
- Skips auctions whose end date has passed. When no end date is available, it uses the auction start date as a fallback. Records with unparseable dates remain in the dataset for review.
- Deduplicates listing IDs within each run.

Dataset fields include listing ID, institution, property details, city, reserve price, auction date, application deadline, auction end date/time, listing URL, source page, scrape timestamp, and derived flags:
- `nearElectronicCity`: matches Electronic City, Doddathoguru, Neeladri Nagar, Hosa Road, Singasandra, Bommasandra, Hebbagodi, Huskur, Chandapura, or Attibele.
- `auctionWithin30Days`: auction start date is today through 30 days from today, using the Asia/Kolkata calendar.
- `auctionDaysRemaining`: days until the auction start date; negative values are excluded for the 30-day flag.

These flags classify results; they do not remove other Bangalore/Bengaluru listings from the dataset.

## Input

| Field | Default | Description |
|---|---:|---|
| `startUrls` | BankAuctions.in homepage | Starting URL(s). Only BankAuctions.in hosts are accepted. |
| `maxListings` | `20` | Maximum unique rows to save. `0` means unlimited. |
| `maxRequestsPerCrawl` | `20` | Maximum pages to fetch. `0` means unlimited. |

A diagnostic run can use:

```json
{
  "startUrls": [{ "url": "https://bankauctions.in/" }],
  "maxListings": 5,
  "maxRequestsPerCrawl": 10
}
```

The default run is limited to 20 saved listings and 20 requests. A full crawl uses both limits as `0`. Do not use a limited run to initialize the email-alert baseline.

## Gmail alerts

For a safe SMTP connectivity/authentication check without sending an email or crawling listings, run the Actor with `verifyGmail: true`. This validates the configured Gmail credentials before enabling live alerts.

The Actor sends an email when it discovers a listing that satisfies **both** conditions:
1. `nearElectronicCity === true`
2. `auctionWithin30Days === true`

Configure these as Apify Actor environment variables/secrets:
- `GMAIL_USER`: Gmail sender account.
- `GMAIL_APP_PASSWORD`: Google App Password (not the normal Gmail password).
- `ALERT_EMAIL_TO`: optional recipient; defaults to `GMAIL_USER`.

Never commit credentials to GitHub or put them in Actor input. Enable Google 2-Step Verification before generating an App Password.

### Duplicate suppression and initial baseline

Alert state is persisted in the named Apify Key-Value Store **`bank-auction-alerts`**. The first successful unrestricted crawl records currently matching listings as the baseline without sending a historical alert flood. Later runs send one email for each previously unseen matching listing. A listing is marked as sent only after Gmail accepts the message, so a failed send can be retried on a later run.

Limited runs do not complete the baseline. A full crawl must successfully process at least one listing page before the baseline is closed. If Gmail credentials are missing, dataset collection continues and the Actor logs a warning for matching listings.

## Reliability and operating limits

- Concurrency is set to 1 and the request rate is capped at 20 requests per minute.
- Failed requests are retried twice.
- The Actor logs a crawl summary with listing pages visited, auction pages visited, and rows saved.
- A successful crawl does not prove every listing was discovered. The target site's HTML, pagination, labels, and access rules can change; inspect logs and datasets after deployment.
- Deduplication in the dataset is per run. Cross-run duplicate suppression is applied to email alerts, not to dataset rows.
- The scraper uses server-rendered HTML with Cheerio; pages that require client-side JavaScript may need a different discovery strategy.
- A portal listing is only a discovery lead, not proof of title, possession, legal status, or investment suitability.

## Development and tests

Requires Node.js 20 or later.

```bash
npm install
npm run build
npm test
```

The GitHub Actions workflow runs the compile and parser/locality unit tests on pushes and pull requests targeting `apify-ready`.

## Production deployment checklist

1. Confirm the GitHub Actions CI workflow passes.
2. Build the `apify-ready` branch in Apify and confirm the build uses the latest commit.
3. Configure the three Gmail environment variables in Apify (never in source control).
4. Run once with `verifyGmail: true` to validate SMTP authentication without sending a message.
5. Run a limited diagnostic crawl and inspect dataset fields and crawler logs.
6. Run one unrestricted crawl to establish the initial alert baseline.
7. Run another unrestricted crawl to verify repeat-run behavior and email duplicate suppression.
8. Create an Apify Schedule for the Actor using unrestricted input and a suitable cadence. Monitor the first scheduled runs, failed requests, dataset quality, and Gmail delivery.

The Actor is not considered fully operational until the first full baseline run, a subsequent alert-delivery test, and scheduled execution have all been verified.
