/**
 * The guest's booking: where they land after the payment page (OnSeason's
 * returnURL) and where they come back to later. Paid: it waits a few seconds
 * for the booking, so it usually opens confirmed. Left the payment page
 * without paying: the checkout is released and they go back to the stay.
 */
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';

import { StayStub } from '@/components/StayStub';
import { orderOnReturn, releaseCheckout } from '@/lib/bookings';
import { money, shortDate } from '@/lib/format';

import { CancelControl, WhenConfirmed } from './Controls';
import styles from './page.module.css';

export const metadata: Metadata = { title: 'Your booking', robots: { index: false } };

type Query = Promise<Record<string, string | string[] | undefined>>;

export default async function BookingPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Query }) {
    const [{ id }, query] = await Promise.all([params, searchParams]);
    // The payment page adds paid=1 when the guest paid; without it, they left it.
    const paid = query.paid === '1';
    const order = await orderOnReturn(id, paid);
    if (!order) notFound();

    const stay = `/stays/${order.listingID}?checkInDate=${order.checkInDate}&checkOutDate=${order.checkOutDate}&guests=${order.guests}`;
    if (order.status === 'paying' && !paid) {
        await releaseCheckout(order);
        redirect(`${stay}&left=1`);
    }

    // Paid, but not booked yet: the same page, with the code still to come.
    const confirming = order.status === 'confirming' || order.status === 'paying';
    const heading = {
        paying: 'Confirming your booking',
        confirming: 'Confirming your booking',
        booked: 'You’re booked',
        not_booked: 'Not booked',
        cancelled: 'Cancelled',
    }[order.status];

    return (
        <section className={styles.booking}>
            <h1>{heading}</h1>
            <p className={styles.place}>
                {order.listingName}
                {order.roomType && `, ${order.roomType}`}
            </p>

            <StayStub checkInDate={order.checkInDate} checkOutDate={order.checkOutDate} guests={order.guests} />

            {order.status === 'booked' &&
                order.reservations.map((reservation) => (
                    <div key={reservation.id} className={styles.code}>
                        <span>Your booking code</span>
                        <strong>{reservation.code ?? reservation.id}</strong>
                    </div>
                ))}
            {confirming && (
                <div className={`${styles.code} ${styles.pending}`} aria-live="polite">
                    <span>Your booking code</span>
                    <strong aria-hidden="true" />
                    <WhenConfirmed orderId={order.id} />
                </div>
            )}

            <div className={styles.body}>
                {(order.status === 'booked' || confirming) && (
                    <dl className={styles.facts}>
                        <dt>Paid</dt>
                        <dd>{money(order.totalPrice, order.currency, true)}</dd>
                        <dt>Guest</dt>
                        <dd>
                            {order.guestName}, {order.guestEmail}
                        </dd>
                        {order.terms && (
                            <>
                                <dt>Cancellation</dt>
                                <dd>
                                    {order.terms.freeUntil && (
                                        <strong>Free until {shortDate(order.terms.freeUntil.slice(0, 10), true)}. </strong>
                                    )}
                                    {order.terms.description}
                                </dd>
                            </>
                        )}
                    </dl>
                )}
                {confirming && (
                    <p className="muted">Your payment went through. The booking takes a few seconds; this page shows it by itself.</p>
                )}
                {order.status === 'booked' && (
                    <div className={styles.actions}>
                        <CancelControl orderId={order.id} />
                    </div>
                )}
                {order.status === 'not_booked' && (
                    <>
                        <p>{order.reason ?? 'The booking didn’t go through.'} You were not charged.</p>
                        <div className={styles.actions}>
                            <Link className="button" href={stay}>
                                Book again
                            </Link>
                        </div>
                    </>
                )}
                {order.status === 'cancelled' && (
                    <p>
                        This stay is cancelled.{' '}
                        {order.refundedCents > 0
                            ? `${money(order.refundedCents / 100, order.currency, true)} has gone back to your card.`
                            : 'Any refund goes back to the card you paid with.'}
                    </p>
                )}
            </div>
        </section>
    );
}
