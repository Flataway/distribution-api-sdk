/**
 * What this backend remembers: the quotes it made and your orders. In memory,
 * so it's gone on restart: USE YOUR DATABASE HERE.
 *
 * An order is your own record of a booking, one per quote. Its ID is the
 * checkout's `reference`, so asking OnSeason again for the same order returns
 * the same checkout, and webhooks find the order again by checkout or
 * reservation ID.
 */
import { randomUUID } from 'node:crypto';

import type { Quote } from '@onseason/distribution-api-sdk';

/**
 * paying: the guest is on the payment page. confirming: paid, being booked.
 * booked, not_booked, cancelled: where it ended.
 */
export type OrderStatus = 'paying' | 'confirming' | 'booked' | 'not_booked' | 'cancelled';

export interface Order {
    id: string;
    /** The quote it books: booking the same quote again finds this order. */
    quoteId: string;
    createdAt: string;
    status: OrderStatus;
    listingID: string;
    checkInDate: string;
    checkOutDate: string;
    guests: number;
    guestEmail: string;
    totalPrice: number;
    currency: string;
    checkoutID?: string;
    paymentURL?: string;
    reservations: Array<{ id: string; code: string | null }>;
    refundedCents: number;
    /** Why it wasn't booked, in OnSeason's words. */
    reason?: string;
}

const quotes = new Map<string, { quote: Quote; expiresAt: number }>();
const orders = new Map<string, Order>();
/** Webhook event IDs already handled: a delivery can come more than once. */
const events = new Set<string>();

/** Keeps a quote until its token expires; the client gets only its ID, never the token. */
export function saveQuote(quote: Quote): string {
    const id = randomUUID();
    const expiresAt = quote.quoteTokenExpiresAt
        ? Date.parse(quote.quoteTokenExpiresAt)
        : Date.now() + 30 * 60 * 1000;
    quotes.set(id, { quote, expiresAt });
    return id;
}

export function findQuote(id: string): Quote | undefined {
    const saved = quotes.get(id);
    if (!saved || saved.expiresAt < Date.now()) {
        quotes.delete(id);
        return undefined;
    }
    return saved.quote;
}

export function createOrder(
    order: Omit<Order, 'id' | 'createdAt' | 'status' | 'reservations' | 'refundedCents'>,
): Order {
    const created: Order = {
        ...order,
        id: randomUUID(),
        createdAt: new Date().toISOString(),
        status: 'paying',
        reservations: [],
        refundedCents: 0,
    };
    orders.set(created.id, created);
    return created;
}

export function getOrder(id: string): Order | undefined {
    return orders.get(id);
}

export function updateOrder(id: string, change: Partial<Order>): Order | undefined {
    const order = orders.get(id);
    if (!order) return undefined;
    const updated = { ...order, ...change };
    orders.set(id, updated);
    return updated;
}

export function findOrderByQuote(quoteId: string): Order | undefined {
    return [...orders.values()].find((order) => order.quoteId === quoteId);
}

export function findOrderByCheckout(checkoutID: string): Order | undefined {
    return [...orders.values()].find((order) => order.checkoutID === checkoutID);
}

export function findOrderByReservation(reservationID: string): Order | undefined {
    return [...orders.values()].find((order) =>
        order.reservations.some((reservation) => reservation.id === reservationID),
    );
}

/** Whether this webhook event was already handled. */
export function seen(eventID: string): boolean {
    return events.has(eventID);
}

/**
 * Records an event as handled. Call it after applying the event, in the same
 * database transaction: marked first, an event whose change failed would be
 * skipped when OnSeason sends it again.
 */
export function markSeen(eventID: string): void {
    events.add(eventID);
}
