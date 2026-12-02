/**
 * The stay stub: check-in, the nights between, check-out. A stay is two dates
 * with nights between, so the site shows it the same way everywhere: as the
 * search bar, in the booking panel, and on the booking page.
 */
import { nights, plural, shortDate } from '@/lib/format';

import styles from './StayStub.module.css';

/** The stub as dates to read. */
export function StayStub({
    checkInDate,
    checkOutDate,
    guests,
}: {
    checkInDate: string;
    checkOutDate: string;
    guests?: number;
}) {
    const count = nights(checkInDate, checkOutDate);
    return (
        <div className={styles.stub}>
            <div className={styles.half}>
                <span className={styles.label}>Check in</span>
                <span className={styles.date}>{shortDate(checkInDate, true)}</span>
            </div>
            <div className={styles.notch} aria-label={plural(count, 'night')}>
                <span className={styles.nights}>{count}</span>
                <span className={styles.nightsLabel}>{count === 1 ? 'night' : 'nights'}</span>
            </div>
            <div className={styles.half}>
                <span className={styles.label}>Check out</span>
                <span className={styles.date}>{shortDate(checkOutDate, true)}</span>
            </div>
            {guests !== undefined && (
                <div className={`${styles.half} ${styles.guests}`}>
                    <span className={styles.label}>Guests</span>
                    <span className={styles.date}>{guests}</span>
                </div>
            )}
        </div>
    );
}
