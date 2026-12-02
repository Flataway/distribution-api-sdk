/**
 * One stay: what it is, then the booking panel. The stay is rendered on the
 * server (and in the page's metadata), so search engines read it.
 */
import { NotFoundError, PermissionError } from '@onseason/distribution-api-sdk';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { cache } from 'react';

import { clock, plural } from '@/lib/format';
import { onseason } from '@/lib/onseason';

import { BookingPanel } from './BookingPanel';
import styles from './page.module.css';

type Params = Promise<{ id: string }>;
type Query = Promise<Record<string, string | string[] | undefined>>;

/** One fetch per request, for the page and its metadata. */
const getStay = cache(async (id: string) => {
    try {
        return await onseason().listings.get(id);
    } catch (error) {
        if (error instanceof NotFoundError || error instanceof PermissionError) notFound();
        throw error;
    }
});

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
    const stay = await getStay((await params).id);
    const photo = stay.thumbnailURL ?? stay.pictures.find((picture) => picture.url)?.url;
    return {
        title: stay.name,
        description: stay.description?.slice(0, 160),
        ...(photo && { openGraph: { images: [photo] } }),
    };
}

export default async function StayPage({ params, searchParams }: { params: Params; searchParams: Query }) {
    const [{ id }, query] = await Promise.all([params, searchParams]);
    const stay = await getStay(id);
    const one = (key: string) => (typeof query[key] === 'string' ? (query[key] as string) : undefined);

    const photos = stay.pictures.map((picture) => picture.url).filter((url): url is string => Boolean(url)).slice(0, 5);
    const place = [stay.address?.city, stay.address?.state, stay.address?.country].filter(Boolean).join(', ');
    const facts = [
        stay.maxOccupancy ? `Sleeps ${stay.maxOccupancy}` : undefined,
        stay.bedroomCount != null ? plural(stay.bedroomCount, 'bedroom') : undefined,
        stay.bathroomCount != null ? plural(stay.bathroomCount, 'bathroom') : undefined,
    ].filter(Boolean);
    const rooms = (stay.rooms?.data ?? []).filter((room) => room.beds && room.beds.length > 0);
    const amenities = Object.entries(stay.amenities?.categories ?? {})
        .flatMap(([, category]) => category.values ?? [])
        .map((value) => value.name)
        .filter((name): name is string => Boolean(name));
    const checkIn = clock(stay.checkIn?.start);
    const checkOut = clock(stay.checkOut?.start ?? stay.checkOut?.end);
    const backQuery = new URLSearchParams(
        Object.entries({ checkInDate: one('checkInDate'), checkOutDate: one('checkOutDate'), guests: one('guests') }).filter(
            (entry): entry is [string, string] => Boolean(entry[1]),
        ),
    );

    return (
        <article className={styles.stay}>
            <Link href={`/?${backQuery}`} className={styles.back}>
                ← All stays
            </Link>
            <header className={styles.heading}>
                <h1>{stay.name}</h1>
                <p className="muted">
                    {place}
                    {facts.length > 0 && ` · ${facts.join(' · ')}`}
                </p>
            </header>

            {photos.length > 0 && (
                <div className={styles.gallery} data-count={photos.length}>
                    {photos.map((url, index) => (
                        <img key={url} src={url} alt={index === 0 ? stay.name : ''} loading={index === 0 ? 'eager' : 'lazy'} />
                    ))}
                </div>
            )}

            <div className={styles.columns}>
                <div className={styles.details}>
                    {stay.description && (
                        <section>
                            <h2>About this place</h2>
                            <p className={styles.description}>{stay.description}</p>
                        </section>
                    )}

                    {rooms.length > 0 && (
                        <section>
                            <h2>Where you’ll sleep</h2>
                            <ul className={styles.rooms}>
                                {rooms.map((room, index) => (
                                    <li key={room.id ?? index}>
                                        <strong>{room.name || room.type || `Room ${index + 1}`}</strong>
                                        <span className="muted">
                                            {room.beds!.map((bed) => `${bed.count ?? 1} × ${bed.name ?? bed.type ?? 'bed'}`).join(', ')}
                                        </span>
                                    </li>
                                ))}
                            </ul>
                        </section>
                    )}

                    {(checkIn || checkOut) && (
                        <section>
                            <h2>Arriving and leaving</h2>
                            <dl className={styles.times}>
                                {checkIn && (
                                    <>
                                        <dt>Check in</dt>
                                        <dd>from {checkIn}</dd>
                                    </>
                                )}
                                {checkOut && (
                                    <>
                                        <dt>Check out</dt>
                                        <dd>by {checkOut}</dd>
                                    </>
                                )}
                            </dl>
                        </section>
                    )}

                    {amenities.length > 0 && (
                        <section>
                            <h2>What’s there</h2>
                            <ul className={styles.amenities}>
                                {[...new Set(amenities)].slice(0, 24).map((name) => (
                                    <li key={name}>{name}</li>
                                ))}
                            </ul>
                        </section>
                    )}
                </div>

                <BookingPanel
                    listingID={stay.id}
                    listingName={stay.name}
                    multiUnit={stay.propertyType !== 'SINGLE_UNIT'}
                    leftPayment={one('left') === '1'}
                    initial={{
                        ...(one('checkInDate') && { checkInDate: one('checkInDate') }),
                        ...(one('checkOutDate') && { checkOutDate: one('checkOutDate') }),
                        guests: Number(one('guests') ?? 2) || 2,
                    }}
                />
            </div>
        </article>
    );
}
