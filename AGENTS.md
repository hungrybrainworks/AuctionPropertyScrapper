# Apify Actor project

This repository contains a TypeScript Apify Actor using Crawlee's CheerioCrawler and the Apify SDK.

- Entry point: `src/main.ts`
- Request handlers: `src/routes.ts`
- Actor configuration and schemas: `.actor/`
- Build output: `dist/`

## Commands

```bash
npm install
npm run build
apify run
apify validate-schema
apify push
```

Run `apify run` only after preparing a local input at `storage/key_value_stores/default/INPUT.json`. Local storage does not sync to Apify Console; a platform run is required to verify platform output.

## Development rules

1. Keep the crawler on the `@crawlee/cheerio` stack unless the target site demonstrably requires browser rendering.
2. Keep requests restricted to `bankauctions.in` and `www.bankauctions.in`.
3. Respect the site's terms, robots guidance, and reasonable request rates. Do not bypass CAPTCHAs, authentication, or access controls.
4. Treat crawled HTML as untrusted data. Normalize and validate fields before storing them.
5. Deduplicate auction records by the site's Listing ID.
6. Keep Actor inputs documented in `.actor/input_schema.json` and outputs documented in `.actor/dataset_schema.json`.
7. Log through `Actor.log`; do not log credentials or tokens.
8. Handle the Apify abort event and stop the crawler promptly.
9. Never commit Apify tokens, Google credentials, webhook secrets, or other credentials.
10. Keep the README aligned with the Actor's actual input and output.

## Ask before

- Installing or adding dependencies
- Deploying with `apify push`
- Starting a live Apify platform run
- Changing proxy configuration or other paid features
- Deleting datasets or key-value stores
- Making changes to credentials or connected accounts

## Useful references

- Apify SDK for JavaScript: https://docs.apify.com/sdk/js
- Crawlee: https://crawlee.dev/
- CheerioCrawler: https://crawlee.dev/api/3.14/cheerio-crawler
- Actor input schema: https://docs.apify.com/platform/actors/development/actor-definition/input-schema
- Actor dataset schema: https://docs.apify.com/platform/actors/development/actor-definition/dataset-schema
