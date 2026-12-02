/** One stay in the results: its photo, name, place and price. */
import type { SearchListing } from '@onseason/distribution-api-sdk';
import Link from 'next/link';

import { money, plural } from '@/lib/format';

import styles from './StayCard.module.css';

export function StayCard({ stay, href, dated }: { stay: SearchListing; href: string; dated: boolean }) {
    const photo = stay.thumbnailURL ?? stay.pictures?.find((picture) => picture.url)?.url;
    const place = [stay.address?.city, stay.address?.country].filter(Boolean).join(', ');
    const facts = [
        stay.maxOccupancy ? `sleeps ${stay.maxOccupancy}` : undefined,
        stay.bedroomCount ? plural(stay.bedroomCount, 'bedroom') : undefined,
    ].filter(Boolean);

    return (
        <Link href={href} className={styles.card}>
            <div className={styles.photo}>
                {photo ? <img src={photo} alt="" loading="lazy" /> : null}
            </div>
            <h2 className={styles.name}>{stay.name}</h2>
            <p className={styles.place}>
                {place}
                {facts.length > 0 && <span className={styles.facts}> · {facts.join(' · ')}</span>}
            </p>
            <p className={styles.price}>
                {dated && stay.totalPrice != null ? (
                    <>
                        <strong>{money(stay.totalPrice, stay.currency)}</strong> for your dates
                    </>
                ) : (
                    <>
                        from <strong>{money(stay.avgNightlyPrice, stay.currency)}</strong> a night
                    </>
                )}
            </p>
        </Link>
    );
}
