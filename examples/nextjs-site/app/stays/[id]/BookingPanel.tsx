'use client';

/**
 * The booking panel: dates and guests, a room for a stay with several, the
 * price, then the guest's details. Each step calls a server action; nothing
 * here holds the key or the quote token.
 */
import { useActionState, useState, useTransition } from 'react';

import { type StayDates, StayStubFields } from '@/components/StayStubFields';
import { money, nights, plural, shortDate } from '@/lib/format';

import { bookStay, findRooms, type PricedStay, priceStay, type RoomChoice } from './actions';
import styles from './BookingPanel.module.css';

export function BookingPanel({
    listingID,
    listingName,
    multiUnit,
    leftPayment,
    initial,
}: {
    listingID: string;
    listingName: string;
    multiUnit: boolean;
    /** Back from the payment page without paying. */
    leftPayment: boolean;
    initial: Partial<StayDates>;
}) {
    const [dates, setDates] = useState<Partial<StayDates>>(initial);
    const [rooms, setRooms] = useState<RoomChoice[]>();
    const [roomType, setRoomType] = useState<string>();
    const [quote, setQuote] = useState<PricedStay>();
    const [error, setError] = useState<string>();
    const [pricing, startPricing] = useTransition();
    const [booking, book, submitting] = useActionState(bookStay, {});

    const datesReady = Boolean(
        dates.checkInDate && dates.checkOutDate && nights(dates.checkInDate, dates.checkOutDate) > 0 && (dates.guests ?? 0) > 0,
    );
    const needsRoom = multiUnit && !roomType;

    // New dates: the rooms and the price found for the old ones no longer apply.
    const changeDates = (next: Partial<StayDates>) => {
        setDates(next);
        setRooms(undefined);
        setRoomType(undefined);
        setQuote(undefined);
        setError(undefined);
    };

    const seeRooms = () =>
        startPricing(async () => {
            setError(undefined);
            const found = await findRooms(listingID, dates.checkInDate!, dates.checkOutDate!);
            if (!found.ok) return setError(found.error);
            setRooms(found.value);
            if (found.value.length === 0) setError('No rooms are free for those dates.');
        });

    const checkPrice = () =>
        startPricing(async () => {
            setError(undefined);
            const priced = await priceStay({
                listingID,
                listingName,
                checkInDate: dates.checkInDate!,
                checkOutDate: dates.checkOutDate!,
                guests: dates.guests ?? 2,
                ...(roomType && { roomType }),
            });
            if (!priced.ok) return setError(priced.error);
            setQuote(priced.value);
        });

    return (
        <aside className={styles.panel} aria-label="Book this stay">
            {leftPayment && !quote && (
                <p className={styles.notice} role="status">
                    You left the payment page, so nothing was booked or charged.
                </p>
            )}
            <StayStubFields className={styles.stub} initial={initial} onChange={changeDates} />

            {multiUnit && rooms && rooms.length > 0 && (
                <fieldset className={styles.rooms}>
                    <legend>Choose a room</legend>
                    {rooms.map((room) => (
                        <label key={room.roomType} className={styles.room}>
                            <input
                                type="radio"
                                name="roomType"
                                value={room.roomType}
                                checked={roomType === room.roomType}
                                onChange={() => {
                                    setRoomType(room.roomType);
                                    setQuote(undefined);
                                }}
                            />
                            <span>{room.roomType}</span>
                            <span className="muted">{plural(room.count, 'left', 'left')}</span>
                        </label>
                    ))}
                </fieldset>
            )}

            {!quote &&
                (multiUnit && !rooms ? (
                    <button className="button" type="button" disabled={!datesReady || pricing} onClick={seeRooms}>
                        {pricing ? 'Looking…' : 'See free rooms'}
                    </button>
                ) : (
                    <button className="button" type="button" disabled={!datesReady || needsRoom || pricing} onClick={checkPrice}>
                        {pricing ? 'Checking…' : 'Check the price'}
                    </button>
                ))}

            {!datesReady && !quote && <p className={styles.hint}>Pick your dates to see the price.</p>}

            {quote && (
                <>
                    <dl className={styles.folio}>
                        <dt>
                            {plural(nights(quote.checkInDate, quote.checkOutDate), 'night')}
                            {quote.roomType && `, ${quote.roomType}`}
                        </dt>
                        <dd>{money(quote.price.basePrice.amount, quote.currency, true)}</dd>
                        {quote.price.fees && quote.price.fees.amount > 0 && (
                            <>
                                <dt>Fees</dt>
                                <dd>{money(quote.price.fees.amount, quote.currency, true)}</dd>
                            </>
                        )}
                        {quote.price.taxes && quote.price.taxes.amount > 0 && (
                            <>
                                <dt>Taxes</dt>
                                <dd>{money(quote.price.taxes.amount, quote.currency, true)}</dd>
                            </>
                        )}
                        {quote.price.discounts && quote.price.discounts.amount > 0 && (
                            <>
                                <dt>Discount</dt>
                                <dd>−{money(quote.price.discounts.amount, quote.currency, true)}</dd>
                            </>
                        )}
                        <dt className={styles.total}>Total</dt>
                        <dd className={styles.total}>{money(quote.totalPrice, quote.currency, true)}</dd>
                    </dl>

                    {quote.cancellation && (
                        <div className={styles.terms}>
                            <p className={styles.termsHeadline}>
                                {quote.cancellation.freeUntil
                                    ? `Free cancellation until ${shortDate(quote.cancellation.freeUntil.slice(0, 10), true)}`
                                    : quote.cancellation.refundable
                                      ? 'Cancellation terms'
                                      : 'Non-refundable'}
                            </p>
                            <p>{quote.cancellation.terms}</p>
                        </div>
                    )}

                    <form action={book} className={styles.guest}>
                        <input type="hidden" name="quoteId" value={quote.quoteId} />
                        <div className={styles.names}>
                            <label>
                                First name
                                <input name="firstName" autoComplete="given-name" required />
                            </label>
                            <label>
                                Last name
                                <input name="lastName" autoComplete="family-name" required />
                            </label>
                        </div>
                        <label>
                            Email
                            <input type="email" name="email" autoComplete="email" required />
                        </label>
                        <label>
                            <span>
                                Phone <span className={styles.optional}>(optional)</span>
                            </span>
                            <input type="tel" name="phone" autoComplete="tel" />
                        </label>
                        <button className="button" type="submit" disabled={submitting}>
                            {submitting ? 'One moment…' : `Book and pay ${money(quote.totalPrice, quote.currency, true)}`}
                        </button>
                        <p className={styles.hint}>You’ll pay on a secure payment page, then see your booking.</p>
                    </form>
                </>
            )}

            {(error ?? booking.error) && (
                <p className={`error ${styles.message}`} role="alert">
                    {error ?? booking.error}
                </p>
            )}
        </aside>
    );
}
