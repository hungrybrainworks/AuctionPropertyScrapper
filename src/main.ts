import { Actor } from 'apify';
import { CheerioCrawler, log, ProxyConfiguration } from 'crawlee';
import { router, setMaxListings } from './routes.js';

interface StartUrlInput {
    url: string;
}

interface ActorInput {
    startUrls?: Array<string | StartUrlInput>;
    maxListings?: number;
    maxRequestsPerCrawl?: number;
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

function getProxyUrl(): string | undefined {
    // Supports the lowercase environment variables commonly configured by PX
    // as well as the uppercase variants used by other environments.
    return process.env.HTTPS_PROXY
        ?? process.env.https_proxy
        ?? process.env.HTTP_PROXY
        ?? process.env.http_proxy;
}

async function main(): Promise<void> {
    await Actor.init();

    const input = (await Actor.getInput<ActorInput>()) ?? {};
    const startUrls = normalizeStartUrls(input.startUrls);
    const maxListings = Math.max(0, Number(input.maxListings ?? 10));
    const maxRequestsPerCrawl = Math.max(0, Number(input.maxRequestsPerCrawl ?? 10));

    setMaxListings(maxListings);

    const proxyUrl = getProxyUrl();
    const proxyConfiguration = proxyUrl
        ? new ProxyConfiguration({ proxyUrls: [proxyUrl] })
        : undefined;

    log.info('Starting BankAuctions.in crawler', {
        startUrls,
        maxListings: maxListings || 'unlimited',
        maxRequestsPerCrawl: maxRequestsPerCrawl || 'unlimited',
        proxyEnabled: Boolean(proxyConfiguration),
    });

    const crawler = new CheerioCrawler({
        requestHandler: router,
        ...(proxyConfiguration ? { proxyConfiguration } : {}),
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
    log.info('Crawl finished.');
    await Actor.exit();
}

main().catch(async (error: unknown) => {
    log.exception(error as Error, 'Actor failed');
    await Actor.fail(error instanceof Error ? error.message : String(error));
});
