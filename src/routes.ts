import { Actor } from 'apify';
import { createCheerioRouter } from '@crawlee/cheerio';
import { log } from 'crawlee';
import type { CheerioCrawlingContext } from '@crawlee/cheerio';
import { notifyForNewAuction } from './email.js';

const ALLOWED_HOSTS = new Set(['bankauctions.in', 'www.bankauctions.in']);
const BASE_URL = 'https://bankauctions.in/';
const router = createCheerioRouter<CheerioCrawlingContext>();

let maxListings = 0;
let savedCount = 0;
let listPagesVisited = 0;
let auctionPagesVisited = 0;
const seenListingIds = new Set<string>();

export function setMaxListings(value: number): void {
    maxListings = Math.max(0, value);
}

function cleanText(value: string): string {
    return value
        // Repair the common UTF-8-as-Windows-1252 mojibake sequence for the rupee sign.
        .replace(/\u00e2\u201a\u00b9/g, '\u20b9')
        .replace(/\s+/g, ' ')
        .replace(/\u00a0/g, ' ')
        .trim();
}

function isAllowedUrl(rawUrl: string, baseUrl: string): boolean {
    try {
        const url = new URL(rawUrl, baseUrl);
        return ALLOWED_HOSTS.has(url.hostname) && (url.protocol === 'https:' || url.protocol === 'http:');
    } catch {
        return false;
    }
}

export function parseIndianDate(raw: string): { date: string | null; dateTime: string | null; epoch: number | null } {
    const match = raw.match(/(\d{1,2})[-/](\d{1,2})[-/](\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)?)?/i);
    if (!match) return { date: null, dateTime: null, epoch: null };

    const day = Number(match[1]);
    const month = Number(match[2]);
    const year = Number(match[3]);
    let hour = Number(match[4] ?? 0);
    const minute = Number(match[5] ?? 0);
    const second = Number(match[6] ?? 0);
    const meridiem = (match[7] ?? '').toLowerCase();

    if (meridiem === 'pm' && hour < 12) hour += 12;
    if (meridiem === 'am' && hour === 12) hour = 0;

    const check = new Date(Date.UTC(year, month - 1, day));
    if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) {
        return { date: null, dateTime: null, epoch: null };
    }

    const date = `${year.toString().padStart(4, '0')}-${month.toString().padStart(2, '0')}-${day.toString().padStart(2, '0')}`;
    const dateTime = match[4]
        ? `${date}T${hour.toString().padStart(2, '0')}:${minute.toString().padStart(2, '0')}:${second.toString().padStart(2, '0')}+05:30`
        : null;
    const epoch = Date.UTC(year, month - 1, day, hour - 5, minute - 30, second);

    return { date, dateTime, epoch };
}

const ELECTRONIC_CITY_AREAS = [
    'electronic city',
    'electronic city phase 1',
    'electronic city phase 2',
    'doddathoguru',
    'neeladri nagar',
    'hosa road',
    'singasandra',
    'bommasandra',
    'hebbagodi',
    'huskur',
    'chandapura',
    'attibele',
];

export function isNearElectronicCity(city: string, propertyDetails: string): boolean {
    const locationText = cleanText(`${city} ${propertyDetails}`).toLowerCase();
    return ELECTRONIC_CITY_AREAS.some((area) => locationText.includes(area));
}

function getDaysUntilAuction(auctionDate: string | null): number | null {
    if (!auctionDate) return null;

    // Use India-local calendar dates so the 30-day flag is not affected by UTC boundaries.
    const indiaToday = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Kolkata',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    }).format(new Date());

    const todayUtc = Date.parse(`${indiaToday}T00:00:00Z`);
    const auctionUtc = Date.parse(`${auctionDate}T00:00:00Z`);
    if (!Number.isFinite(todayUtc) || !Number.isFinite(auctionUtc)) return null;

    return Math.round((auctionUtc - todayUtc) / 86_400_000);
}

export function parseRupees(raw: string): number | null {
    const match = raw.match(/([0-9][0-9,]*(?:\\.[0-9]+)?)/);
    if (!match) return null;

    const amount = Number(match[1].replace(/,/g, ''));
    if (!Number.isFinite(amount)) return null;

    const normalized = raw.toLowerCase();
    const multiplier = /\\b(crore|crores|cr)\\b/.test(normalized)
        ? 10_000_000
        : /\\b(lakh|lakhs|lac|lacs)\\b/.test(normalized)
            ? 100_000
            : 1;

    return Math.round(amount * multiplier);
}

export function getCrawlHealth(): {
    listPagesVisited: number;
    auctionPagesVisited: number;
    savedCount: number;
} {
    return { listPagesVisited, auctionPagesVisited, savedCount };
}

function getLabelValues($: CheerioCrawlingContext['$']): Map<string, string> {
    const values = new Map<string, string>();

    $('tr').each((_, row) => {
        const cells = $(row).children('th, td');
        if (cells.length < 2) return;
        const label = cleanText($(cells[0]).text()).replace(/:$/, '').toLowerCase();
        const value = cleanText(cells.slice(1).map((__, cell) => $(cell).text()).get().join(' '));
        if (label && value) values.set(label, value);
    });

    $('dt').each((_, element) => {
        const label = cleanText($(element).text()).replace(/:$/, '').toLowerCase();
        const value = cleanText($(element).next('dd').text());
        if (label && value && !values.has(label)) values.set(label, value);
    });

    return values;
}

function findValue(values: Map<string, string>, ...labels: string[]): string {
    for (const requested of labels) {
        const key = requested.toLowerCase();
        const exact = values.get(key);
        if (exact) return exact;

        for (const [label, value] of values.entries()) {
            if (label.startsWith(key)) return value;
        }
    }
    return '';
}

async function enqueueBySelector(
    context: CheerioCrawlingContext,
    selector: string,
    label: string,
    sourcePage: string,
    transform?: (url: URL) => boolean,
): Promise<void> {
    await context.enqueueLinks({
        selector,
        label,
        strategy: 'same-domain',
        transformRequestFunction: (request) => {
            if (!isAllowedUrl(request.url, BASE_URL)) return null;
            const parsed = new URL(request.url);
            if (transform && !transform(parsed)) return null;
            request.userData = { ...request.userData, sourcePage };
            return request;
        },
    });
}

router.addHandler('START', async (context) => {
    const { request, log } = context;
    log.info(`Starting Bangalore-only discovery from: ${request.url}`);

    // The homepage's city-directory link is not reliably present in the
    // server-rendered HTML. Seed the two known city pages explicitly so the
    // crawl does not depend on a homepage CSS selector.
    await context.enqueueLinks({
        urls: [
            'https://bankauctions.in/city/bangalore/',
            'https://bankauctions.in/city/bengaluru/',
        ],
        label: 'LIST',
    });
});

router.addHandler('CITY_INDEX', async (context) => {
    const { request, log } = context;
    log.info(`Discovering city pages: ${request.url}`);

    // BankAuctions.in exposes separate /city/bangalore/ and
    // /city/bengaluru/ directories. Include both spellings, and no other city.
    const bangaloreCityPaths = new Set(['/city/bangalore/', '/city/bengaluru/']);
    await enqueueBySelector(
        context,
        'a[href*="/city/"]',
        'LIST',
        request.url,
        (url) => bangaloreCityPaths.has(url.pathname),
    );
});

router.addHandler('LIST', async (context) => {
    const { request, log } = context;
    listPagesVisited += 1;
    if (maxListings > 0 && savedCount >= maxListings) return;

    log.info(`Discovering auction links: ${request.url}`);

    await enqueueBySelector(context, 'a[href*="/auction/"]', 'AUCTION', request.url);

    // Support common next-page and numbered-page link patterns.
    await enqueueBySelector(
        context,
        'a[rel="next"], a.next, .pagination a[href], a[href*="page="]',
        'LIST',
        request.url,
    );
});

router.addHandler('AUCTION', async (context) => {
    const { request, $, log } = context;
    if (maxListings > 0 && savedCount >= maxListings) return;
    if (!isAllowedUrl(request.url, BASE_URL)) {
        log.warning(`Skipping off-domain URL: ${request.url}`);
        return;
    }

    auctionPagesVisited += 1;
    const values = getLabelValues($);
    const pageText = cleanText($('body').text());
    const title = cleanText($('h1').first().text());
    const listingId = findValue(values, 'listing id') || pageText.match(/Listing ID\s*:?\s*(\d+)/i)?.[1] || '';

    if (!listingId) {
        log.warning(`Could not identify a listing ID; skipping ${request.url}`);
        return;
    }
    if (seenListingIds.has(listingId)) {
        log.debug(`Duplicate listing ID ${listingId}; skipping.`);
        return;
    }

    const institution = findValue(values, 'institution');
    const propertyDetails = findValue(values, 'property details') || title;
    const city = findValue(values, 'city/state', 'city');
    const reservePriceText = findValue(values, 'reserve price');
    const auctionStartRaw = findValue(values, 'start date and time of auction', 'auction date');
    const auctionEndRaw = findValue(values, 'end date and time of auction');
    const applicationLastDateRaw = findValue(values, 'application submission deadline', 'application last date');

    const auctionStart = parseIndianDate(auctionStartRaw);
    const auctionEnd = parseIndianDate(auctionEndRaw);
    const applicationLastDate = parseIndianDate(applicationLastDateRaw);

    // City pages can contain historical rows. Keep only auctions whose end date has not passed.
    // If an end date is absent, use the start date as a fallback. Unknown dates remain visible.
    const auctionEndEpoch = auctionEnd.epoch === null
        ? null
        : auctionEnd.dateTime
            ? auctionEnd.epoch
            : Date.parse(`${auctionEnd.date}T23:59:59+05:30`);
    const fallbackEndOfAuctionDay = auctionStart.date
        ? Date.parse(`${auctionStart.date}T23:59:59+05:30`)
        : null;

    if (auctionEndEpoch !== null && auctionEndEpoch < Date.now()) {
        log.debug(`Skipping expired auction ${listingId}.`);
        return;
    }
    if (auctionEndEpoch === null && fallbackEndOfAuctionDay !== null && fallbackEndOfAuctionDay < Date.now()) {
        log.debug(`Skipping past auction ${listingId}.`);
        return;
    }

    const sourcePage = typeof request.userData.sourcePage === 'string' ? request.userData.sourcePage : request.url;
    const daysUntilAuction = getDaysUntilAuction(auctionStart.date);
    const nearElectronicCity = isNearElectronicCity(city, propertyDetails);

    const row = {
        listingId,
        institution: institution || null,
        propertyDetails: propertyDetails || null,
        city: city || null,
        nearElectronicCity,
        auctionWithin30Days: daysUntilAuction !== null && daysUntilAuction >= 0 && daysUntilAuction <= 30,
        auctionDaysRemaining: daysUntilAuction,
        reservePriceInr: parseRupees(reservePriceText),
        reservePriceText: reservePriceText || null,
        auctionDate: auctionStart.date,
        auctionDateRaw: auctionStartRaw || null,
        applicationLastDate: applicationLastDate.dateTime ?? applicationLastDate.date,
        applicationLastDateRaw: applicationLastDateRaw || null,
        auctionEndDateTime: auctionEnd.dateTime,
        listingUrl: request.url,
        sourcePage,
        scrapedAt: new Date().toISOString(),
        isLive: true,
        liveStatusVerified: auctionEnd.epoch !== null || auctionStart.epoch !== null,
    };

    seenListingIds.add(listingId);
    savedCount += 1;
    await Actor.pushData(row);
    await notifyForNewAuction(row);
    log.info(`Saved auction ${listingId} (${savedCount}${maxListings > 0 ? `/${maxListings}` : ''}).`);
});

export { router };
