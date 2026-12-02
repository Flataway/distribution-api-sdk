/**
 * Search: a place, dates and guests, and the stays you can sell. Rendered on
 * the server with the SDK, so the results are in the page search engines read;
 * the form is a plain GET form.
 */
import Link from 'next/link';

import { StayCard } from '@/components/StayCard';
import { StayStubFields } from '@/components/StayStubFields';
import { nights, plural } from '@/lib/format';
import { onseason } from '@/lib/onseason';

import styles from './page.module.css';

type Query = Record<string, string | string[] | undefined>;

const isDate = (value: unknown): value is string => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);

/** The search from the URL. Dates count only as a valid pair. */
function readSearch(query: Query) {
    const one = (key: string) => (typeof query[key] === 'string' ? (query[key] as string).trim() : '');
    const checkInDate = one('checkInDate');
    const checkOutDate = one('checkOutDate');
    const datesValid = isDate(checkInDate) && isDate(checkOutDate) && nights(checkInDate, checkOutDate) > 0;
    const guests = Math.max(1, Math.min(30, Number(one('guests')) || 2));
    const page = Math.max(1, Number(one('page')) || 1);
    return {
        location: one('location') || undefined,
        ...(datesValid ? { checkInDate, checkOutDate } : {}),
        guests,
        page,
        datesInvalid: Boolean(checkInDate || checkOutDate) && !datesValid,
    };
}

export default async function SearchPage({ searchParams }: { searchParams: Promise<Query> }) {
    const search = readSearch(await searchParams);
    const { datesInvalid, ...params } = search;
    const results = await onseason().search.query({ ...params, limit: 12 });
    const dated = Boolean(search.checkInDate && search.checkOutDate);

    const link = (change: Record<string, string | number | undefined>) => {
        const next = new URLSearchParams();
        for (const [key, value] of Object.entries({ ...params, ...change })) {
            if (value !== undefined && value !== '') next.set(key, String(value));
        }
        return `/?${next}`;
    };
    const stayQuery = dated
        ? new URLSearchParams({ checkInDate: search.checkInDate!, checkOutDate: search.checkOutDate!, guests: String(search.guests) })
        : undefined;

    return (
        <>
            <section className={styles.intro}>
                <h1>Where to, and when?</h1>
                <p className="muted">Holiday homes you can book straight away. Add your dates to see only what’s free.</p>
                <form className={styles.search} action="/">
                    <label className={styles.place}>
                        <span>Where</span>
                        <input name="location" defaultValue={search.location} placeholder="A city, a region, anywhere" />
                    </label>
                    <StayStubFields
                        initial={{ checkInDate: search.checkInDate, checkOutDate: search.checkOutDate, guests: search.guests }}
                    />
                    <button className={`button ${styles.go}`} type="submit">
                        Search
                    </button>
                </form>
                {datesInvalid && <p className="error">Pick a check-out date after the check-in date.</p>}
            </section>

            <p className={styles.count}>
                {results.meta.total === 0
                    ? dated
                        ? 'Nothing is free for those dates. Try other dates or fewer guests.'
                        : 'No stays match that search.'
                    : dated
                      ? `${plural(results.meta.total, 'stay')} free for ${plural(nights(search.checkInDate!, search.checkOutDate!), 'night')}`
                      : `${plural(results.meta.total, 'stay')}`}
            </p>

            <ul className={styles.grid}>
                {results.listings.map((stay) => (
                    <li key={stay.id}>
                        <StayCard stay={stay} href={`/stays/${stay.id}${stayQuery ? `?${stayQuery}` : ''}`} dated={dated} />
                    </li>
                ))}
            </ul>

            {(results.meta.previous || results.meta.next) && (
                <nav className={styles.pages} aria-label="Pages">
                    {results.meta.previous ? (
                        <Link className="button quiet" href={link({ page: results.meta.previous })}>
                            Previous
                        </Link>
                    ) : (
                        <span />
                    )}
                    <span className="muted">
                        Page {results.meta.current} of {results.meta.totalPages}
                    </span>
                    {results.meta.next ? (
                        <Link className="button quiet" href={link({ page: results.meta.next })}>
                            Next
                        </Link>
                    ) : (
                        <span />
                    )}
                </nav>
            )}
        </>
    );
}
