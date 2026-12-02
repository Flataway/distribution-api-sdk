import styles from './page.module.css';

/** While the booking is read, or a paid one confirmed: the page's own shape. */
export default function Loading() {
    return (
        <section className={styles.booking} aria-busy="true">
            <h1>Your booking</h1>
            <div className={`${styles.code} ${styles.pending}`}>
                <span>Your booking code</span>
                <strong aria-hidden="true" />
            </div>
            <p className="muted">One moment: checking your booking.</p>
        </section>
    );
}
