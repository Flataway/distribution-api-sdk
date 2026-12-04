/**
 * What this site remembers: the quotes it made and your orders. In memory,
 * so it's gone on restart: USE YOUR DATABASE HERE.
 *
 * An order is your own record of a booking, one per quote. Its ID is the
 * checkout's `reference`, so asking OnSeason again for the same order returns
 * the same checkout, and webhooks find the order again by checkout or
 * reservation ID.
 */
import 'server-only';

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
    listingName: string;
    roomType?: string;
    checkInDate: string;
    checkOutDate: string;
    guests: number;
    guestName: string;
    guestEmail: string;
    totalPrice: number;
    currency: string;
    /** The terms the guest booked under, from the quote. */
    terms?: { freeUntil: string | null; description: string };
    checkoutID?: string;
    reservations: Array<{ id: string; code: string | null }>;
    refundedCents: number;
    /** Why it wasn't booked, in OnSeason's words. */
    reason?: string;
}

export interface SavedQuote {
    quote: Quote;
    listingName: string;
    roomType?: string;
    expiresAt: number;
}

interface Store {
    quotes: Map<string, SavedQuote>;
    orders: Map<string, Order>;
    /** Webhook event IDs already handled: a delivery can come more than once. */
    events: Set<string>;
}

// On globalThis, so Next's hot reload in development keeps it.
const store: Store = ((globalThis as { __stays?: Store }).__stays ??= {
    quotes: new Map(),
    orders: new Map(),
    events: new Set(),
});

/** Keeps a quote until its token expires; the browser gets only its ID, never the token. */
export function saveQuote(quote: Quote, listingName: string, roomType?: string): string {
    const id = randomUUID();
    const expiresAt = quote.quoteTokenExpiresAt
        ? Date.parse(quote.quoteTokenExpiresAt)
        : Date.now() + 30 * 60 * 1000;
    store.quotes.set(id, { quote, listingName, ...(roomType && { roomType }), expiresAt });
    return id;
}

export function findQuote(id: string): SavedQuote | undefined {
    const saved = store.quotes.get(id);
    if (!saved || saved.expiresAt < Date.now()) {
        store.quotes.delete(id);
        return undefined;
    }
    return saved;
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
    store.orders.set(created.id, created);
    return created;
}

export function getOrder(id: string): Order | undefined {
    return store.orders.get(id);
}

export function updateOrder(id: string, change: Partial<Order>): Order | undefined {
    const order = store.orders.get(id);
    if (!order) return undefined;
    const updated = { ...order, ...change };
    store.orders.set(id, updated);
    return updated;
}

export function findOrderByQuote(quoteId: string): Order | undefined {
    return [...store.orders.values()].find((order) => order.quoteId === quoteId);
}

export function findOrderByCheckout(checkoutID: string): Order | undefined {
    return [...store.orders.values()].find((order) => order.checkoutID === checkoutID);
}

export function findOrderByReservation(reservationID: string): Order | undefined {
    return [...store.orders.values()].find((order) =>
        order.reservations.some((reservation) => reservation.id === reservationID),
    );
}

/** Whether this webhook event was already handled. */
export function seen(eventID: string): boolean {
    return store.events.has(eventID);
}

/**
 * Records an event as handled. Call it after applying the event, in the same
 * database transaction: marked first, an event whose change failed would be
 * skipped when OnSeason sends it again.
 */
export function markSeen(eventID: string): void {
    store.events.add(eventID);
}
