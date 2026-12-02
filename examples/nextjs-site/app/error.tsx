'use client';

import styles from './status.module.css';

/** When OnSeason can't be reached, or something else fails: say so, and offer to try again. */
export default function Error({ reset }: { error: Error; reset: () => void }) {
    return (
        <section className={styles.message}>
            <h1>Stays can’t be shown right now</h1>
            <p className="muted">The booking service didn’t answer. Try again in a moment.</p>
            <button className="button" type="button" onClick={reset}>
                Try again
            </button>
        </section>
    );
}
