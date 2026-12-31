import { Actor } from 'apify';
import { CheerioCrawler, log } from 'crawlee';
import { getCrawlHealth, router, setMaxListings } from './routes.js';
import { completeInitialAlertBaseline, verifyGmailConfiguration } from './email.js';

interface StartUrlInput {
    url: string;
}

interface ActorInput {
    startUrls?: Array<string | StartUrlInput>;
    maxListings?: number;
    maxRequestsPerCrawl?: number;
    verifyGmail?: boolean;
}

function normalizeStartUrls(input: ActorInput['startUrls']): string[] {
    const values = (input ?? [{ url: 'https://bankauctions.in/' }])
        .map((item) => (typeof item === 'string' ? item : item.url))
        .filter((url): url is string => typeof url === 'string' && url.length > 0);

    const allowed = values.filter((url) => {
        try {
            const parsed = new URL(url);
            return ['bankauctions.in', 'www.bankauctions.in'].includes(parsed.hostname)
                && (parsed.protocol === 'https:' || parsed.protocol === 'http:');
        } catch {
            return false;
        }
    });

    return allowed.length > 0 ? allowed : ['https://bankauctions.in/'];
}

async function main(): Promise<void> {
    await Actor.init();

    const input = (await Actor.getInput<ActorInput>()) ?? {};

    if (input.verifyGmail === true) {
        await verifyGmailConfiguration();
        await Actor.exit();
        return;
    }

    const startUrls = normalizeStartUrls(input.startUrls);
    const maxListings = Math.max(0, Number(input.maxListings ?? 20));
    const maxRequestsPerCrawl = Math.max(0, Number(input.maxRequestsPerCrawl ?? 20));
    const isFullScan = maxListings === 0 && maxRequestsPerCrawl === 0;

    setMaxListings(maxListings);

    log.info('Starting BankAuctions.in crawler', {
        startUrls,
        maxListings: maxListings || 'unlimited',
        maxRequestsPerCrawl: maxRequestsPerCrawl || 'unlimited',
        isFullScan,
    });

    const crawler = new CheerioCrawler({
        requestHandler: router,
        maxConcurrency: 1,
        maxRequestsPerMinute: 20,
        maxRequestRetries: 2,
        requestHandlerTimeoutSecs: 60,
        ...(maxRequestsPerCrawl > 0 ? { maxRequestsPerCrawl } : {}),
    });

    Actor.on('aborting', async () => {
        log.warning('Abort requested; stopping the crawler.');
        await crawler.teardown();
    });

    await crawler.run(startUrls.map((url) => ({ url, label: 'START' })));

    // A limited diagnostic run must not declare the initial baseline complete.
    // Only a successful unrestricted crawl can enable future "new listing" emails.
    const health = getCrawlHealth();
    log.info('Crawl summary', health);

    if (isFullScan && health.listPagesVisited > 0) {
        await completeInitialAlertBaseline();
    } else if (isFullScan) {
        log.warning('Full crawl did not successfully process a listing page; initial alert baseline remains open.');
    } else {
        log.info('Limited crawl completed; initial alert baseline remains open.');
    }

    log.info('Crawl finished.');
    await Actor.exit();
}

main().catch(async (error: unknown) => {
    log.exception(error as Error, 'Actor failed');
    await Actor.fail(error instanceof Error ? error.message : String(error));
});
