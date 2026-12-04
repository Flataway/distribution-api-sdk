import { readFileSync } from 'node:fs';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { isClientSide } from '../src/client';

import {
    AuthenticationError,
    type Environment,
    ENVIRONMENTS,
    BadRequestError,
    ConflictError,
    NotFoundError,
    OnSeason,
    OnSeasonError,
    PermissionError,
    RateLimitError,
    RequestValidationError,
    ServerError,
    VERSION,
} from '../src';

import { apiError, client, fakeFetch, json, page } from './helpers';

const quote = { listingID: '6f1c2a9e-4b7d-4e2a-9c31-0d8e5f7a2b41', checkInDate: '2027-04-01', checkOutDate: '2027-04-04', guests: 2 };

describe('every request', () => {
    it('goes to baseUrl with the key, JSON and the SDK version', async () => {
        const { fetch, calls } = fakeFetch(json(200, page([], 1, 1)));

        await client(fetch).listings.list({ limit: 5 });

        const [call] = calls;
        expect(call?.url).toBe('https://api.example.com/api/v1/listing?limit=5');
        expect(call?.init.headers.get('x-calry-api-key')).toBe('test-key');
        expect(call?.init.headers.get('accept')).toBe('application/json');
        expect(call?.init.headers.get('user-agent')).toBe(`onseason-distribution-api-sdk/${VERSION}`);
    });

    it.each([
        'https://api.example.com',
        'https://api.example.com/',
        'https://api.example.com/api/v1',
        'https://api.example.com/api/v1/',
    ])('takes baseUrl %s with or without /api/v1', async (baseUrl) => {
        const { fetch, calls } = fakeFetch(json(200, { id: '6f1c2a9e-4b7d-4e2a-9c31-0d8e5f7a2b41' }));

        await client(fetch, { baseUrl }).listings.get('6f1c2a9e-4b7d-4e2a-9c31-0d8e5f7a2b41');

        expect(calls[0]?.url).toBe('https://api.example.com/api/v1/listing/6f1c2a9e-4b7d-4e2a-9c31-0d8e5f7a2b41');
    });

    it('sends a body as JSON', async () => {
        const { fetch, calls } = fakeFetch(json(201, { quoteToken: 'q' }));

        await client(fetch).quotes.create(quote);

        expect(calls[0]?.init.method).toBe('POST');
        expect(calls[0]?.init.headers.get('content-type')).toBe('application/json');
        expect(JSON.parse(String(calls[0]?.init.body))).toEqual(quote);
    });
});

describe('environment', () => {
    it.each([
        [undefined, 'https://zepl-staging.onseason.ai'],
        ['STAGING', 'https://zepl-staging.onseason.ai'],
        ['PRODUCTION', 'https://zepl.onseason.ai'],
    ] as const)('%s calls %s', async (environment, host) => {
        const { fetch, calls } = fakeFetch(json(200, page([], 1, 1)));

        await new OnSeason({ apiKey: 'k', fetch, ...(environment && { environment }) }).listings.list();

        expect(calls[0]?.url).toBe(`${host}/api/v1/listing`);
        expect(ENVIRONMENTS[environment ?? 'STAGING']).toBe(host);
    });

    it('takes only STAGING or PRODUCTION', () => {
        for (const environment of ['production', 'Staging', 'DEV', '']) {
            expect(
                () => new OnSeason({ apiKey: 'k', environment: environment as Environment }),
            ).toThrow(/STAGING' or 'PRODUCTION/);
        }
    });

    it('refuses both an environment and a baseUrl', () => {
        expect(
            () => new OnSeason({ apiKey: 'k', environment: 'PRODUCTION', baseUrl: 'https://api.example.com' }),
        ).toThrow(/not both/);
    });
});

describe('new OnSeason()', () => {
    afterEach(() => {
        delete (globalThis as { window?: unknown }).window;
        delete (globalThis as { document?: unknown }).document;
    });

    it('needs an apiKey, and a usable baseUrl when one is given', () => {
        expect(() => new OnSeason({ apiKey: '' })).toThrow(/apiKey/);
        expect(() => new OnSeason({ apiKey: 'k', baseUrl: '' })).toThrow(/baseUrl/);
        expect(() => new OnSeason({ apiKey: 'k', baseUrl: 'not a url' })).toThrow(/not a URL/);
        expect(() => new OnSeason({ apiKey: 'k', baseUrl: 'ftp://api.example.com' })).toThrow(/http/);
    });

    it('refuses to run in a browser, where the key would show', () => {
        Object.assign(globalThis, { window: {}, document: {} });
        vi.stubGlobal('process', undefined);
        try {
            expect(() => new OnSeason({ apiKey: 'k', baseUrl: 'https://api.example.com' })).toThrow(/browser/);
            expect(
                () => new OnSeason({ apiKey: 'k', baseUrl: 'https://api.example.com', dangerouslyAllowBrowser: true }),
            ).not.toThrow();
        } finally {
            vi.unstubAllGlobals();
        }
    });

    it('runs under a test DOM such as jsdom, which is still Node', () => {
        Object.assign(globalThis, { window: {}, document: {} });

        expect(() => new OnSeason({ apiKey: 'k', baseUrl: 'https://api.example.com' })).not.toThrow();
    });

    const browser = { window: {}, document: {}, navigator: { userAgent: 'Mozilla/5.0' } };
    it.each<[string, Parameters<typeof isClientSide>[0], boolean]>([
        ['a browser page', browser, true],
        ['a web worker', { WorkerGlobalScope: class {}, navigator: { userAgent: 'Mozilla/5.0' } }, true],
        ['React Native', { navigator: { product: 'ReactNative' } }, true],
        ['Node', { process: { versions: { node: '22.0.0' } } }, false],
        ['Node with jsdom', { ...browser, process: { versions: { node: '22.0.0' } } }, false],
        ['Deno', { Deno: {}, navigator: { userAgent: 'Deno/2.0' } }, false],
        ['Bun', { Bun: {}, process: { versions: { node: '22.0.0' } } }, false],
        ['Vercel Edge', { EdgeRuntime: 'edge-runtime', navigator: {} }, false],
        ['Cloudflare Workers', { navigator: { userAgent: 'Cloudflare-Workers' } }, false],
        ['a server runtime it does not know, without a DOM', {}, false],
    ])('%s: client side %s', (_, scope, expected) => {
        expect(isClientSide(scope)).toBe(expected);
    });
});

describe('errors', () => {
    it.each([
        [400, BadRequestError],
        [401, AuthenticationError],
        [403, PermissionError],
        [404, NotFoundError],
        [409, ConflictError],
        [429, RateLimitError],
        [500, ServerError],
    ])('throws the error of a %i', async (status, ErrorClass) => {
        const { fetch } = fakeFetch(apiError(status, 'No'));

        const error = await client(fetch).quotes.create(quote).catch((e: unknown) => e);

        expect(error).toBeInstanceOf(ErrorClass);
        expect(error).toBeInstanceOf(OnSeasonError);
        expect(error).toMatchObject({ status, message: 'No' });
    });

    it('carries the validation details and errorCode', async () => {
        const details = [{ property: 'guests', messages: ['guests must not be less than 1'] }];
        const { fetch } = fakeFetch(
            apiError(400, 'Validation Failed', { details, errorCode: 'OFFER_NOT_AVAILABLE' }),
        );

        const error = await client(fetch).quotes.create(quote).catch((e: unknown) => e);

        expect(error).toMatchObject({ details, errorCode: 'OFFER_NOT_AVAILABLE' });
    });

    it('copes with an error that is not JSON, e.g. from a proxy', async () => {
        const { fetch } = fakeFetch(new Response('<html>Bad Gateway</html>', { status: 502 }));

        const error = await client(fetch).quotes.create(quote).catch((e: unknown) => e);

        expect(error).toBeInstanceOf(ServerError);
        expect(error).toMatchObject({ status: 502, body: '<html>Bad Gateway</html>' });
    });
});

describe('checking requests', () => {
    it('refuses a body the API would reject, without sending it', async () => {
        const { fetch, calls } = fakeFetch(json(201, {}));

        const error = await client(fetch)
            .quotes.create({ ...quote, checkInDate: 'next week', guests: 0 })
            .catch((e: unknown) => e);

        expect(error).toBeInstanceOf(RequestValidationError);
        expect((error as RequestValidationError).issues.map(({ path }) => path.join('.'))).toEqual(
            expect.arrayContaining(['checkInDate', 'guests']),
        );
        expect(calls).toHaveLength(0);
    });

    it('sends it anyway with validateRequests: false', async () => {
        const { fetch, calls } = fakeFetch(apiError(400, 'Validation Failed'));

        await expect(
            client(fetch, { validateRequests: false }).quotes.create({ ...quote, guests: 0 }),
        ).rejects.toBeInstanceOf(BadRequestError);
        expect(calls).toHaveLength(1);
    });
});

describe('partner.get', () => {
    it('answers your settings, not a list of one', async () => {
        const { fetch, calls } = fakeFetch(json(200, [{ paymentMethod: 'LINK' }]));

        await expect(client(fetch).partner.get()).resolves.toEqual({ paymentMethod: 'LINK' });
        expect(calls[0]?.url).toBe('https://api.example.com/api/v1/channels');
    });
});

describe('VERSION', () => {
    it('is the version in package.json (pnpm version-packages keeps them in step)', () => {
        const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

        expect(VERSION).toBe(version);
    });
});

describe('IDs in the path', () => {
    const ok = () => json(200, {});
    // Every method that puts an ID in the path, called with the ID given.
    const methods: Array<[string, (onseason: OnSeason, id: string) => Promise<unknown>]> = [
        ['listings.get', (o, id) => o.listings.get(id)],
        ['listings.units', (o, id) => o.listings.units(id)],
        ['availability.get', (o, id) => o.availability.get(id)],
        ['availability.units', (o, id) => o.availability.units(id, { checkIn: '2027-04-01', checkOut: '2027-04-04' })],
        ['checkouts.get', (o, id) => o.checkouts.get(id)],
        ['checkouts.abandon', (o, id) => o.checkouts.abandon(id)],
        ['reservations.get', (o, id) => o.reservations.get(id)],
        ['reservations.cancel', (o, id) => o.reservations.cancel(id)],
        ['reviews.list', (o, id) => o.reviews.list(id)],
        ['apiKeys.delete', (o, id) => o.apiKeys.delete(id)],
    ];

    it.each(methods)('%s keeps a / in the ID inside the ID', async (_name, call) => {
        const { fetch, calls } = fakeFetch(ok());

        await call(client(fetch), '../reservation').catch(() => undefined);

        const [sent] = calls;
        expect(sent?.url).toContain('/..%2Freservation');
        // What fetch really requests: the ID stays one part of the path.
        expect(new URL(sent!.url).pathname).toMatch(/\/\.\.%2Freservation(\/|$)/);
    });

    it.each(methods)('%s refuses ., .., their encoded forms and an empty ID, sending nothing', async (_name, call) => {
        for (const id of ['.', '..', '%2e%2e', '.%2E', '']) {
            const { fetch, calls } = fakeFetch(ok());

            await expect(call(client(fetch), id)).rejects.toBeInstanceOf(RequestValidationError);
            expect(calls).toHaveLength(0);
        }
    });

    it('encodes other characters too', async () => {
        const { fetch, calls } = fakeFetch(ok());

        await client(fetch).reservations.get('a b?c#d');

        expect(calls[0]?.url).toBe('https://api.example.com/api/v1/reservation/a%20b%3Fc%23d');
    });
});
