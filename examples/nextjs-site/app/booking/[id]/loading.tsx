'use client';

/**
 * While the booking page loads. Back from paying, that is while the stay is
 * being booked (the page waits for it), so it shows the booking's progress;
 * any other visit is only a moment.
 */
import { useSearchParams } from 'next/navigation';

import { Confirming } from '@/components/Confirming';

import styles from './page.module.css';

export default function Loading() {
    const paid = useSearchParams().get('paid') === '1';
    return (
        <section className={styles.booking} aria-busy="true">
            <h1>{paid ? 'Confirming your booking' : 'Your booking'}</h1>
            {paid ? <Confirming /> : <p className="muted">One moment.</p>}
        </section>
    );
}
