'use client';

/** The stay stub as fields to fill: the same shape, inputs in each half, the nights counted as you pick dates. */
import { useState } from 'react';

import { nights } from '@/lib/format';

import styles from './StayStub.module.css';

export interface StayDates {
    checkInDate: string;
    checkOutDate: string;
    guests: number;
}

export function StayStubFields({
    initial,
    onChange,
    className,
}: {
    initial: Partial<StayDates>;
    onChange?: (dates: Partial<StayDates>) => void;
    /** For the page around it to lay the stub out its own way. */
    className?: string;
}) {
    const [dates, setDates] = useState<Partial<StayDates>>(initial);
    const today = new Date().toISOString().slice(0, 10);
    const count = dates.checkInDate && dates.checkOutDate ? nights(dates.checkInDate, dates.checkOutDate) : 0;

    const update = (change: Partial<StayDates>) => {
        const next = { ...dates, ...change };
        setDates(next);
        onChange?.(next);
    };

    return (
        <div className={[styles.stub, styles.fields, className].filter(Boolean).join(' ')}>
            <label className={styles.half}>
                <span className={styles.label}>Check in</span>
                <input
                    type="date"
                    name="checkInDate"
                    min={today}
                    value={dates.checkInDate ?? ''}
                    onChange={(event) => update({ checkInDate: event.target.value })}
                />
            </label>
            <div className={styles.notch}>
                <span className={styles.nights}>{count > 0 ? count : '–'}</span>
                <span className={styles.nightsLabel}>{count === 1 ? 'night' : 'nights'}</span>
            </div>
            <label className={styles.half}>
                <span className={styles.label}>Check out</span>
                <input
                    type="date"
                    name="checkOutDate"
                    min={dates.checkInDate ?? today}
                    value={dates.checkOutDate ?? ''}
                    onChange={(event) => update({ checkOutDate: event.target.value })}
                />
            </label>
            <label className={`${styles.half} ${styles.guests}`}>
                <span className={styles.label}>Guests</span>
                <input
                    type="number"
                    name="guests"
                    min={1}
                    max={30}
                    value={dates.guests ?? 2}
                    onChange={(event) => update({ guests: Number(event.target.value) })}
                />
            </label>
        </div>
    );
}
