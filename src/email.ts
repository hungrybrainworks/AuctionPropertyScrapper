import { Actor } from 'apify';
import nodemailer from 'nodemailer';
import { log } from 'crawlee';

export interface AuctionAlertRecord {
    listingId: string;
    institution: string | null;
    propertyDetails: string | null;
    city: string | null;
    reservePriceText: string | null;
    auctionDate: string | null;
    applicationLastDate: string | null;
    listingUrl: string;
    nearElectronicCity: boolean;
    auctionWithin30Days: boolean;
}

// Apify store names must be lowercase and may use hyphens.
const STORE_NAME = 'bank-auction-alerts';
const BASELINE_KEY = 'INITIAL_BASELINE_COMPLETE';

function escapeHtml(value: string): string {
    return value
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

function getTransport() {
    const user = process.env.GMAIL_USER;
    const appPassword = process.env.GMAIL_APP_PASSWORD;

    if (!user || !appPassword) return null;

    return nodemailer.createTransport({
        host: 'smtp.gmail.com',
        port: 465,
        secure: true,
        auth: { user, pass: appPassword },
    });
}

/**
 * Sends one email for each newly discovered matching listing.
 * The first successful full scan creates a baseline without sending a flood
 * of alerts for properties that were already listed before monitoring began.
 */
export async function notifyForNewAuction(row: AuctionAlertRecord): Promise<void> {
    // User's matching preference: Electronic City surroundings and auction within 30 days.
    if (!row.nearElectronicCity || !row.auctionWithin30Days) return;

    const store = await Actor.openKeyValueStore(STORE_NAME);
    const key = `LISTING_${row.listingId}`;
    const alreadyKnown = await store.getValue<{ status: string }>(key);

    if (alreadyKnown) return;

    const baselineComplete = await store.getValue<boolean>(BASELINE_KEY);
    if (!baselineComplete) {
        await store.setValue(key, {
            status: 'baseline',
            listingId: row.listingId,
            firstSeenAt: new Date().toISOString(),
        });
        log.info(`Added listing ${row.listingId} to the initial alert baseline; no email sent.`);
        return;
    }

    const user = process.env.GMAIL_USER;
    const to = process.env.ALERT_EMAIL_TO || user;
    const transport = getTransport();

    if (!user || !to || !transport) {
        log.warning(
            `New matching auction ${row.listingId} found, but Gmail is not configured. Set GMAIL_USER, GMAIL_APP_PASSWORD and optionally ALERT_EMAIL_TO.`,
        );
        return;
    }

    const property = row.propertyDetails || 'Property details unavailable';
    const safePropertyForSubject = property.replace(/[\r\n]+/g, ' ').slice(0, 100);
    const subject = `New Bangalore auction: ${safePropertyForSubject}`;
    const text = [
        'A new matching Bangalore property auction was discovered.',
        '',
        `Listing ID: ${row.listingId}`,
        `Property: ${property}`,
        `Location: ${row.city || 'Not specified'}`,
        `Institution: ${row.institution || 'Not specified'}`,
        `Reserve price: ${row.reservePriceText || 'Not specified'}`,
        `Auction date: ${row.auctionDate || 'Not specified'}`,
        `Application deadline: ${row.applicationLastDate || 'Not specified'}`,
        `Listing: ${row.listingUrl}`,
    ].join('\n');

    const html = `
        <h2>New matching Bangalore property auction</h2>
        <table cellpadding="6" cellspacing="0" border="0">
            <tr><td><b>Listing ID</b></td><td>${escapeHtml(row.listingId)}</td></tr>
            <tr><td><b>Property</b></td><td>${escapeHtml(property)}</td></tr>
            <tr><td><b>Location</b></td><td>${escapeHtml(row.city || 'Not specified')}</td></tr>
            <tr><td><b>Institution</b></td><td>${escapeHtml(row.institution || 'Not specified')}</td></tr>
            <tr><td><b>Reserve price</b></td><td>${escapeHtml(row.reservePriceText || 'Not specified')}</td></tr>
            <tr><td><b>Auction date</b></td><td>${escapeHtml(row.auctionDate || 'Not specified')}</td></tr>
            <tr><td><b>Application deadline</b></td><td>${escapeHtml(row.applicationLastDate || 'Not specified')}</td></tr>
        </table>
        <p><a href="${escapeHtml(row.listingUrl)}">Open auction listing</a></p>
    `;

    try {
        await transport.sendMail({
            from: user,
            to,
            subject,
            text,
            html,
        });

        // Mark only after Gmail accepts the message, so failed sends can retry later.
        await store.setValue(key, {
            status: 'sent',
            listingId: row.listingId,
            sentAt: new Date().toISOString(),
        });
        log.info(`Gmail alert sent for new matching auction ${row.listingId}.`);
    } catch (error) {
        log.warning(`Gmail alert failed for listing ${row.listingId}: ${String(error)}`);
    } finally {
        transport.close();
    }
}

export async function completeInitialAlertBaseline(): Promise<void> {
    const store = await Actor.openKeyValueStore(STORE_NAME);
    await store.setValue(BASELINE_KEY, true);
    log.info('Initial auction alert baseline completed. Future matching listings can trigger Gmail alerts.');
}


/**
 * Validates Gmail SMTP connectivity and authentication without sending an email.
 * Intended for a one-off Actor diagnostic run with verifyGmail=true.
 */
export async function verifyGmailConfiguration(): Promise<void> {
    const user = process.env.GMAIL_USER;
    const to = process.env.ALERT_EMAIL_TO || user;
    const transport = getTransport();

    if (!user || !to || !transport) {
        throw new Error('Gmail is not configured. Set GMAIL_USER and GMAIL_APP_PASSWORD; ALERT_EMAIL_TO is optional.');
    }

    try {
        await transport.verify();
        log.info(`Gmail SMTP authentication verified successfully for ${user}; no email was sent.`);
    } finally {
        transport.close();
    }
}
