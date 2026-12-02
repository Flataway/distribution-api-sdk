'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState, useTransition } from 'react';

import { bookingStatus, cancelBooking } from './actions';
import styles from './page.module.css';

/** While a paid booking is being confirmed: ask every two seconds, and show the result once it's in. */
export function WhenConfirmed({ orderId }: { orderId: string }) {
    const router = useRouter();
    useEffect(() => {
        let stopped = false;
        const started = Date.now();
        const look = async () => {
            while (!stopped && Date.now() - started < 3 * 60_000) {
                await new Promise((resolve) => setTimeout(resolve, 2_000));
                const status = await bookingStatus(orderId).catch(() => undefined);
                if (status && status !== 'confirming' && status !== 'paying') return router.refresh();
            }
        };
        void look();
        return () => {
            stopped = true;
        };
    }, [orderId, router]);
    return null;
}

/** Cancel in two steps: the first press asks, the second does it. */
export function CancelControl({ orderId }: { orderId: string }) {
    const [asking, setAsking] = useState(false);
    const [error, setError] = useState<string>();
    const [pending, startTransition] = useTransition();

    if (!asking) {
        return (
            <button className="button quiet" type="button" onClick={() => setAsking(true)}>
                Cancel this booking
            </button>
        );
    }
    return (
        <div className={styles.confirm} role="group" aria-label="Cancel this booking">
            <p>Cancel this booking? The terms above decide what comes back to you.</p>
            <div className={styles.actions}>
                <button
                    className="button danger"
                    type="button"
                    disabled={pending}
                    onClick={() =>
                        startTransition(async () => {
                            const result = await cancelBooking(orderId);
                            if (result.error) setError(result.error);
                        })
                    }
                >
                    {pending ? 'One moment…' : 'Yes, cancel it'}
                </button>
                <button className="button quiet" type="button" disabled={pending} onClick={() => setAsking(false)}>
                    Keep it
                </button>
            </div>
            {error && (
                <p className="error" role="alert">
                    {error}
                </p>
            )}
        </div>
    );
}
