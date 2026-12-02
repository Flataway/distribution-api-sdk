/**
 * Calls the API through the built SDK with a real partner key: the nightly
 * smoke run. Reads, a quote, and the errors the SDK maps. It books nothing.
 *
 *     ONSEASON_API_KEY=... ONSEASON_ENVIRONMENT=STAGING pnpm smoke
 *
 * ONSEASON_BASE_URL instead of ONSEASON_ENVIRONMENT calls another address.
 */
import {
    AuthenticationError,
    type Environment,
    NotFoundError,
    OnSeason,
    PermissionError,
    RequestValidationError,
} from '../dist/index.js';

const apiKey = process.env.ONSEASON_API_KEY;
if (!apiKey) {
    console.error('Set ONSEASON_API_KEY, and ONSEASON_ENVIRONMENT or ONSEASON_BASE_URL');
    process.exit(1);
}
const where = process.env.ONSEASON_BASE_URL
    ? { baseUrl: process.env.ONSEASON_BASE_URL }
    : { environment: (process.env.ONSEASON_ENVIRONMENT ?? 'STAGING') as Environment };

const onseason = new OnSeason({ apiKey, ...where });
const results: Array<[string, boolean, string]> = [];

async function step(name: string, run: () => Promise<string>): Promise<void> {
    try {
        results.push([name, true, await run()]);
    } catch (error) {
        results.push([name, false, error instanceof Error ? `${error.name}: ${error.message}` : String(error)]);
    }
}

let listingID: string | undefined;

await step('partner.get', async () => {
    const partner = await onseason.partner.get();
    return `payment method ${partner.paymentMethod}`;
});
await step('partner.setup', async () => {
    const setup = await onseason.partner.setup();
    return `ready: ${setup.ready}`;
});
await step('listings.list', async () => {
    const page = await onseason.listings.list({ limit: 5 });
    listingID = page.data[0]?.id;
    return `${page.data.length} of ${page.meta.total}`;
});
await step('listings.iterate (first 30)', async () => {
    let count = 0;
    for await (const listing of onseason.listings.iterate({ limit: 10 })) {
        if (!listing.id) throw new Error('listing without id');
        if (++count === 30) break;
    }
    return `${count} listings over pages of 10`;
});
await step('listings.get', async () => {
    if (!listingID) throw new Error('no listing');
    const listing = await onseason.listings.get(listingID);
    return listing.name;
});
await step('availability.get', async () => {
    if (!listingID) throw new Error('no listing');
    const page = await onseason.availability.get(listingID, { limit: 7 });
    return `${page.data.length} days`;
});
await step('search.query', async () => {
    const result = await onseason.search.query({ limit: 5 });
    return `${result.listings.length} of ${result.meta.total}`;
});
await step('reviews.list', async () => {
    if (!listingID) throw new Error('no listing');
    const page = await onseason.reviews.list(listingID, { limit: 5 });
    return `${page.data.length} reviews`;
});
await step('quotes.create', async () => {
    if (!listingID) throw new Error('no listing');
    const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
    try {
        const quote = await onseason.quotes.create({
            listingID,
            checkInDate: day(120),
            checkOutDate: day(123),
            guests: 2,
        });
        return `${quote.totalPrice} ${quote.currency}, base ${quote.components.basePrice.amount}`;
    } catch (error) {
        // Not bookable on those dates is still the API answering as documented.
        if (error instanceof Error && 'status' in error && error.status === 400) return `refused: ${error.message}`;
        throw error;
    }
});
await step('reservations.list', async () => {
    const page = await onseason.reservations.list({ limit: 5 });
    return `${page.data.length} of ${page.meta.total}`;
});
await step('webhooks.get', async () => {
    try {
        const app = await onseason.webhooks.get();
        return `${app.urls.length} url, ${app.events.length} events`;
    } catch (error) {
        // A partner that hasn't set its webhook up yet: the API answering as documented.
        if (error instanceof NotFoundError) return 'no webhook app yet (404)';
        throw error;
    }
});
await step('apiKeys.list', async () => `${(await onseason.apiKeys.list()).length} keys`);
await step('error: unknown reservation → NotFoundError', async () => {
    try {
        await onseason.reservations.get('00000000-0000-0000-0000-000000000000');
        throw new Error('no error');
    } catch (error) {
        if (error instanceof NotFoundError || error instanceof PermissionError) return error.name;
        throw error;
    }
});
await step('error: bad key → AuthenticationError', async () => {
    try {
        await new OnSeason({ apiKey: 'wrong', ...where }).listings.list();
        throw new Error('no error');
    } catch (error) {
        if (error instanceof AuthenticationError) return `${error.name} (${error.status})`;
        throw error;
    }
});
await step('error: bad quote → RequestValidationError, nothing sent', async () => {
    try {
        await onseason.quotes.create({ listingID: 'x', checkInDate: 'soon', checkOutDate: 'later', guests: 0 });
        throw new Error('no error');
    } catch (error) {
        if (error instanceof RequestValidationError) return `${error.issues.length} issues: ${error.message}`;
        throw error;
    }
});

for (const [name, ok, detail] of results) {
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}: ${detail}`);
}
const failed = results.filter(([, ok]) => !ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
