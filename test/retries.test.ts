import { describe, expect, it } from 'vitest';

import { ConnectionError, ServerError } from '../src';

import { apiError, client, fakeFetch, json, page } from './helpers';

const quote = { listingID: '6f1c2a9e-4b7d-4e2a-9c31-0d8e5f7a2b41', checkInDate: '2027-04-01', checkOutDate: '2027-04-04', guests: 2 };

describe('retries', () => {
    it('retries a read after a 503, as Retry-After asks', async () => {
        // Retry-After: 0, so the test doesn't wait.
        const { fetch, calls } = fakeFetch(
            apiError(503, 'Service Unavailable', {}, { 'retry-after': '0' }),
            json(200, page([{ id: '6f1c2a9e-4b7d-4e2a-9c31-0d8e5f7a2b41' }], 1, 1)),
        );

        const listings = await client(fetch).listings.list();

        expect(listings.data).toHaveLength(1);
        expect(calls).toHaveLength(2);
    });

    it('retries a read after a 429', async () => {
        const { fetch, calls } = fakeFetch(
            apiError(429, 'Too Many Requests', {}),
            json(200, [{ id: 'key-1' }]),
        );
        // No Retry-After: the SDK waits its own backoff (about half a second).
        const keys = await client(fetch).apiKeys.list();

        expect(keys).toHaveLength(1);
        expect(calls).toHaveLength(2);
    });

    it('stops after maxRetries and throws the last answer', async () => {
        const busy = new Response('busy', { status: 503, headers: { 'retry-after': '0' } });
        const { fetch, calls } = fakeFetch(busy, busy, busy, busy);

        await expect(client(fetch, { maxRetries: 2 }).listings.list()).rejects.toBeInstanceOf(ServerError);
        expect(calls).toHaveLength(3);
    });

    it('never retries a call that is not safe to repeat', async () => {
        const { fetch, calls } = fakeFetch(
            new Response('busy', { status: 503, headers: { 'retry-after': '0' } }),
            json(201, { quoteToken: 'q' }),
        );

        await expect(client(fetch).quotes.create(quote)).rejects.toBeInstanceOf(ServerError);
        expect(calls).toHaveLength(1);
    });

    it('retries cancelling a reservation, which answers the same when repeated', async () => {
        const { fetch, calls } = fakeFetch(
            new Response('busy', { status: 502, headers: { 'retry-after': '0' } }),
            json(200, { id: 'c84d2e6f-1a3b-4c95-b7e8-2f6a0d9c4e17', status: 'CANCELLED' }),
        );

        await expect(client(fetch).reservations.cancel('c84d2e6f-1a3b-4c95-b7e8-2f6a0d9c4e17')).resolves.toMatchObject({ status: 'CANCELLED' });
        expect(calls).toHaveLength(2);
        expect(calls[1]?.init.method).toBe('DELETE');
    });

    it('retries a read after a network failure', async () => {
        const { fetch, calls } = fakeFetch(new TypeError('fetch failed'), json(200, page([], 1, 1)));

        await expect(client(fetch).reservations.list()).resolves.toMatchObject({ data: [] });
        expect(calls).toHaveLength(2);
    });

    it('throws ConnectionError when the network fails on a call it may not repeat', async () => {
        const { fetch, calls } = fakeFetch(new TypeError('fetch failed'));

        await expect(client(fetch).quotes.create(quote)).rejects.toBeInstanceOf(ConnectionError);
        expect(calls).toHaveLength(1);
    });
});

describe('timeouts and cancelling', () => {
    /** A fetch that never answers, until its signal aborts. */
    const hanging = fakeFetch(
        ({ init }) =>
            new Promise<Response>((_, reject) => {
                init.signal?.addEventListener('abort', () => reject(init.signal?.reason));
            }),
    );

    it('gives up after timeoutMs with a ConnectionError', async () => {
        const error = await client(hanging.fetch, { timeoutMs: 20, maxRetries: 0 })
            .listings.list()
            .catch((e: unknown) => e);

        expect(error).toBeInstanceOf(ConnectionError);
        expect((error as Error).message).toMatch(/within 20 ms/);
    });

    it('takes a per-call timeout', async () => {
        const error = await client(hanging.fetch, { timeoutMs: 60_000, maxRetries: 0 })
            .listings.list(undefined, { timeoutMs: 20 })
            .catch((e: unknown) => e);

        expect(error).toBeInstanceOf(ConnectionError);
    });

    // Headers arrive, then the body stalls until the request's signal aborts it.
    const stalledBody = ({ init }: { init: RequestInit }) =>
        new Response(
            new ReadableStream({
                start(controller) {
                    init.signal?.addEventListener('abort', () => controller.error(init.signal?.reason));
                },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
        );

    it('times out while reading the answer with a ConnectionError', async () => {
        const { fetch } = fakeFetch(stalledBody);
        const error = await client(fetch, { timeoutMs: 20, maxRetries: 0 })
            .listings.list()
            .catch((e: unknown) => e);

        expect(error).toBeInstanceOf(ConnectionError);
        expect((error as Error).message).toMatch(/within 20 ms/);
    });

    it('retries a read whose answer was cut off', async () => {
        const { fetch, calls } = fakeFetch(stalledBody, json(200, page([{ id: '6f1c2a9e-4b7d-4e2a-9c31-0d8e5f7a2b41' }], 1, 1)));

        const listings = await client(fetch, { timeoutMs: 20 }).listings.list();

        expect(listings.data).toHaveLength(1);
        expect(calls).toHaveLength(2);
    });

    it("doesn't retry a call the caller cancelled", async () => {
        const { fetch, calls } = fakeFetch(
            ({ init }) =>
                new Promise<Response>((_, reject) => {
                    init.signal?.addEventListener('abort', () => reject(init.signal?.reason));
                }),
        );
        const controller = new AbortController();
        const pending = client(fetch).listings.list(undefined, { signal: controller.signal });
        controller.abort();

        await expect(pending).rejects.toThrow();
        expect(calls).toHaveLength(1);
    });
});
