import { describe, expect, it } from 'vitest';

import { OnSeasonError } from '../src';

import { client, fakeFetch, json, page } from './helpers';

/** Answers page N of `pages` from the ?page= the SDK asks for. */
function pagedFetch(pages: string[][]) {
    return fakeFetch(({ url }) => {
        const current = Number(new URL(url).searchParams.get('page') ?? 1);
        const ids = pages[current - 1] ?? [];
        return json(200, page(ids.map((id) => ({ id })), current, pages.length, 2));
    });
}

async function collect<T>(items: AsyncIterable<T>): Promise<T[]> {
    const all: T[] = [];
    for await (const item of items) all.push(item);
    return all;
}

describe('iterate()', () => {
    it('goes through every page, in order', async () => {
        const { fetch, calls } = pagedFetch([['a', 'b'], ['c', 'd'], ['e']]);

        const reservations = await collect(client(fetch).reservations.iterate({ limit: 2 }));

        expect(reservations.map(({ id }) => id)).toEqual(['a', 'b', 'c', 'd', 'e']);
        expect(calls.map(({ url }) => new URL(url).searchParams.get('page'))).toEqual(['1', '2', '3']);
        expect(new URL(calls[0]!.url).searchParams.get('limit')).toBe('2');
    });

    it('starts at the page you give', async () => {
        const { fetch } = pagedFetch([['a', 'b'], ['c', 'd'], ['e']]);

        const listings = await collect(client(fetch).listings.iterate({ page: 2 }));

        expect(listings.map(({ id }) => id)).toEqual(['c', 'd', 'e']);
    });

    it('fetches no more pages than you read', async () => {
        const { fetch, calls } = pagedFetch([['a', 'b'], ['c', 'd'], ['e']]);

        for await (const listing of client(fetch).listings.iterate()) {
            if (listing.id === 'b') break;
        }

        expect(calls).toHaveLength(1);
    });

    it('walks listings by name, which stays put while listings change, unless you pass a sort', async () => {
        const byName = pagedFetch([['a'], ['b']]);
        await collect(client(byName.fetch).listings.iterate());
        expect(byName.calls.map(({ url }) => new URL(url).searchParams.get('sort'))).toEqual(['name', 'name']);

        const byRank = pagedFetch([['a']]);
        await collect(client(byRank.fetch).listings.iterate({ sort: 'rank' }));
        expect(new URL(byRank.calls[0]!.url).searchParams.get('sort')).toBe('rank');

        const onePage = pagedFetch([['a']]);
        await client(onePage.fetch).listings.list();
        expect(new URL(onePage.calls[0]!.url).searchParams.get('sort')).toBeNull();
    });

    it('reads search results from `listings`', async () => {
        const { fetch } = fakeFetch(({ url }) => {
            const current = Number(new URL(url).searchParams.get('page'));
            const { data, meta } = page([{ id: `s${current}` }], current, 2);
            return json(200, { listings: data, meta });
        });

        const results = await collect(client(fetch).search.iterate());

        expect(results.map(({ id }) => id)).toEqual(['s1', 's2']);
    });

    it('stops rather than loop when the API points back to an earlier page', async () => {
        const { fetch } = fakeFetch(json(200, { data: [{ id: 'a' }], meta: { total: 2, limit: 1, totalPages: 2, current: 1, next: 1 } }));

        await expect(collect(client(fetch).listings.iterate())).rejects.toBeInstanceOf(OnSeasonError);
    });
});
