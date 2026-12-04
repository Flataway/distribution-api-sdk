/** How OnSeason's checkout states and webhook events move an order along. */
import 'server-only';

import type { CheckoutStatus, WebhookEvent } from '@onseason/distribution-api-sdk';

import { onseason } from './onseason';
import {
    findOrderByCheckout,
    findOrderByReservation,
    getOrder,
    type Order,
    type OrderStatus,
    updateOrder,
} from './store';

/** An order's status for a checkout's. */
export function statusOf(checkout: CheckoutStatus): OrderStatus {
    switch (checkout) {
        case 'completed':
            return 'booked';
        case 'failed':
        case 'expired':
        case 'cancelled':
            return 'not_booked';
        case 'authorized':
        case 'processing':
            return 'confirming';
        default:
            return 'paying';
    }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Reads the order's checkout from OnSeason once, and records where it is. */
export async function refreshOrder(id: string): Promise<Order | undefined> {
    const order = getOrder(id);
    if (!order?.checkoutID || (order.status !== 'paying' && order.status !== 'confirming')) return order;
    const checkout = await onseason().checkouts.get(order.checkoutID);
    return updateOrder(order.id, {
        status: statusOf(checkout.status),
        reservations: checkout.reservations.map(({ id: reservationID, code }) => ({ id: reservationID, code })),
        ...(checkout.failureReason && { reason: checkout.failureReason }),
    });
}

/**
 * The order as the guest comes back from the payment page. Paid: the stay is
 * booked a few seconds after the payment, so this waits for it, and the page
 * usually opens confirmed. OnSeason may also hear of the payment a moment
 * after the guest is back, so a paid order still "paying" waits too.
 */
export async function orderOnReturn(id: string, paid: boolean, waitMs = 30_000): Promise<Order | undefined> {
    const deadline = Date.now() + waitMs;
    let order = await refreshOrder(id);
    const waiting = (current: Order | undefined) =>
        current?.status === 'confirming' || (paid && current?.status === 'paying');
    while (waiting(order) && Date.now() < deadline) {
        await sleep(1_000);
        order = await refreshOrder(id);
    }
    return order;
}

/** The guest left the payment page without paying: release the checkout, so the dates are free again. */
export async function releaseCheckout(order: Order): Promise<Order | undefined> {
    if (!order.checkoutID) return order;
    const checkout = await onseason().checkouts.abandon(order.checkoutID, { reason: 'The guest left the payment page' });
    return updateOrder(order.id, { status: statusOf(checkout.status) });
}

/** How far along each status is. An event never moves an order back to an earlier one. */
const STAGE: Record<OrderStatus, number> = { paying: 0, confirming: 1, booked: 2, not_booked: 2, cancelled: 3 };

/**
 * Applies one webhook event to the order it is about, if there is one.
 * Deliveries can come late or out of order, so an event that would move the
 * order back changes nothing.
 */
export function applyEvent(event: WebhookEvent): Order | undefined {
    switch (event.type) {
        case 'channel.checkout.completed':
        case 'channel.checkout.failed':
        case 'channel.checkout.expired':
        case 'channel.checkout.cancelled': {
            // Only the order's latest checkout: an earlier one's events find no order.
            const order = findOrderByCheckout(event.data.checkoutID);
            if (!order) return undefined;
            const status = statusOf(event.data.status);
            if (STAGE[status] < STAGE[order.status]) return order;
            return updateOrder(order.id, {
                status,
                reservations: event.data.reservations.map(({ id, code }) => ({ id, code })),
                ...(event.data.failureReason && { reason: event.data.failureReason }),
            });
        }
        case 'channel.booking.cancelled': {
            const order = findOrderByReservation(event.data.reservationID);
            return order && updateOrder(order.id, { status: 'cancelled' });
        }
        case 'channel.payment.refunded': {
            const order = findOrderByCheckout(event.data.checkoutID);
            // A running total: a late delivery of an earlier refund can't lower it.
            return order && updateOrder(order.id, { refundedCents: Math.max(order.refundedCents, event.data.refundedCents) });
        }
        default:
            // channel.test, or a type newer than this SDK version: take it, so it isn't sent again.
            return undefined;
    }
}
