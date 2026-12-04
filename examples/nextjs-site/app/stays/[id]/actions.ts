'use server';

/**
 * The stay page's server actions: they run on the server, with the key, and
 * the browser only sees what they return. The quote token never leaves the
 * server: the browser gets a quote ID to book with.
 */
import {
    BadRequestError,
    ConflictError,
    OnSeasonError,
    type QuotePrice,
    RequestValidationError,
} from '@onseason/distribution-api-sdk';
import { redirect } from 'next/navigation';
import { z } from 'zod';

import { onseason } from '@/lib/onseason';
import { statusOf } from '@/lib/bookings';
import { createOrder, findOrderByQuote, findQuote, saveQuote, updateOrder } from '@/lib/store';

export type Result<T> = { ok: true; value: T } | { ok: false; error: string };

export interface RoomChoice {
    roomType: string;
    count: number;
    minimumNights: number;
}

export interface PricedStay {
    quoteId: string;
    checkInDate: string;
    checkOutDate: string;
    guests: number;
    roomType?: string;
    totalPrice: number;
    currency: string;
    price: QuotePrice;
    cancellation?: { refundable: boolean; freeUntil: string | null; terms: string };
}

/** What went wrong, in words for the guest. */
function explain(error: unknown): string {
    if (error instanceof ConflictError) return 'Those dates were just taken. Try other dates.';
    if (error instanceof BadRequestError || error instanceof RequestValidationError) return error.message;
    if (error instanceof OnSeasonError) return 'Booking is not available right now. Try again in a moment.';
    throw error;
}

/** A multi-unit stay's room types free for the dates. */
export async function findRooms(listingID: string, checkInDate: string, checkOutDate: string): Promise<Result<RoomChoice[]>> {
    try {
        const { roomTypes } = await onseason().availability.units(listingID, { checkIn: checkInDate, checkOut: checkOutDate });
        return {
            ok: true,
            value: roomTypes.flatMap(({ roomType, count, minimumNights }) =>
                roomType && count > 0 ? [{ roomType, count, minimumNights }] : [],
            ),
        };
    } catch (error) {
        return { ok: false, error: explain(error) };
    }
}

/** Prices the stay; the quote stays on the server. */
export async function priceStay(input: {
    listingID: string;
    listingName: string;
    checkInDate: string;
    checkOutDate: string;
    guests: number;
    roomType?: string;
}): Promise<Result<PricedStay>> {
    try {
        const quote = await onseason().quotes.create({
            listingID: input.listingID,
            checkInDate: input.checkInDate,
            checkOutDate: input.checkOutDate,
            guests: input.guests,
            ...(input.roomType && { roomType: input.roomType }),
        });
        const policy = quote.cancellationPolicy;
        return {
            ok: true,
            value: {
                quoteId: saveQuote(quote, input.listingName, input.roomType),
                checkInDate: quote.checkInDate,
                checkOutDate: quote.checkOutDate,
                guests: quote.guests,
                ...(input.roomType && { roomType: input.roomType }),
                totalPrice: quote.totalPrice,
                currency: quote.currency,
                price: quote.components,
                ...(policy && {
                    cancellation: {
                        refundable: policy.refundable,
                        freeUntil: policy.freeCancellationUntil,
                        terms: policy.description,
                    },
                }),
            },
        };
    } catch (error) {
        return { ok: false, error: explain(error) };
    }
}

const Guest = z.object({
    quoteId: z.uuid(),
    firstName: z.string().trim().min(1, 'Add your first name'),
    lastName: z.string().trim().min(1, 'Add your last name'),
    email: z.email('Add an email address we can send the booking to'),
    phone: z.string().trim().optional(),
});

/**
 * Books the priced stay: the guest goes straight to OnSeason's payment page
 * and comes back to their booking, /booking/<order id>. One order per quote:
 * booking the same quote again, after a lost answer or a second click, books
 * the same order.
 */
export async function bookStay(_state: { error?: string }, form: FormData): Promise<{ error?: string }> {
    const parsed = Guest.safeParse(Object.fromEntries(form));
    if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Check your details' };
    const { quoteId, firstName, lastName, email, phone } = parsed.data;
    const saved = findQuote(quoteId);
    const quoteToken = saved?.quote.quoteToken;
    if (!saved || !quoteToken) return { error: 'That price has expired. Check the price again.' };
    const { quote } = saved;
    const guest = { firstName, lastName, email, ...(phone && { phone }) };

    const existing = findOrderByQuote(quoteId);
    if (existing && existing.status !== 'paying' && existing.status !== 'not_booked') {
        redirect(`/booking/${existing.id}`);
    }

    let next: string;
    try {
        const order = existing ?? createOrder({
            quoteId,
            listingID: quote.listingID,
            listingName: saved.listingName,
            ...(saved.roomType && { roomType: saved.roomType }),
            checkInDate: quote.checkInDate,
            checkOutDate: quote.checkOutDate,
            guests: quote.guests,
            guestName: `${firstName} ${lastName}`,
            guestEmail: email,
            totalPrice: quote.totalPrice,
            currency: quote.currency,
            ...(quote.cancellationPolicy && {
                terms: {
                    freeUntil: quote.cancellationPolicy.freeCancellationUntil,
                    description: quote.cancellationPolicy.description,
                },
            }),
        });
        // The order ID is the reference. Sent again once the first answer is in,
        // OnSeason answers this same checkout. Two sent at the same moment can
        // still race: BookingPanel disables "Book and pay" while one is on its way.
        const checkout = await onseason().checkouts.create({
            quoteToken,
            guest,
            reference: order.id,
            returnURL: `${process.env.SITE_URL ?? 'http://localhost:3000'}/booking/${order.id}`,
        });
        if (!checkout.payment.url) return { error: 'Booking is not available right now. Try again in a moment.' };
        // A new checkout after one that failed or expired starts the order again.
        updateOrder(order.id, { checkoutID: checkout.id, status: statusOf(checkout.status) });
        console.log(`order ${order.id}: checkout ${checkout.id}, the guest goes to the payment page`);
        next = checkout.payment.url;
    } catch (error) {
        return { error: explain(error) };
    }
    // Outside the try: redirect() works by throwing.
    redirect(next);
}
