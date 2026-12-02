/**
 * What the guest sees while a paid stay is being booked: the payment is in,
 * the stay is being booked (a spinner), and the code is still to come. A stay
 * is usually booked within seconds; after 12 it says it's taking longer, and
 * that the page needs nothing from them.
 *
 * CSS only, no JavaScript: it is also the loading screen, which shows before
 * the page's scripts run.
 */
import styles from './Confirming.module.css';

export function Confirming({ paymentReceived = true }: { paymentReceived?: boolean }) {
    const steps = [
        { label: paymentReceived ? 'Payment received' : 'Receiving your payment', state: paymentReceived ? 'done' : 'active' },
        { label: 'Booking your stay', note: 'with the host, usually in a few seconds', state: paymentReceived ? 'active' : 'waiting' },
        { label: 'Your booking code', state: 'waiting' },
    ] as const;

    return (
        <div className={styles.confirming} role="status" aria-live="polite">
            <ol className={styles.steps}>
                {steps.map((step) => (
                    <li key={step.label} className={styles.step} data-state={step.state}>
                        <span className={styles.mark} aria-hidden="true" />
                        <span>
                            {step.label}
                            {'note' in step && step.state === 'active' && <span className={styles.note}> {step.note}</span>}
                            <span className="visually-hidden">
                                {step.state === 'done' ? ', done' : step.state === 'active' ? ', in progress' : ', to come'}
                            </span>
                        </span>
                    </li>
                ))}
            </ol>
            <div className={styles.hints}>
                <p className={styles.now}>Keep this page open: your booking appears here.</p>
                <p className={styles.later}>
                    This is taking a little longer than usual. You don’t need to do anything: this page shows your booking as soon as
                    it’s confirmed.
                </p>
            </div>
        </div>
    );
}
