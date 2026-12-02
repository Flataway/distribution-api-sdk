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
export function statusOf(checkout: CheckoutStatus['status']): OrderStatus {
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

/** Applies one webhook event to the order it is about, if there is one. */
export function applyEvent(event: WebhookEvent): Order | undefined {
    switch (event.type) {
        case 'channel.checkout.completed':
        case 'channel.checkout.failed':
        case 'channel.checkout.expired':
        case 'channel.checkout.cancelled': {
            const order = findOrderByCheckout(event.data.checkoutID);
            if (!order) return undefined;
            return updateOrder(order.id, {
                status: statusOf(event.data.status),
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
            return order && updateOrder(order.id, { refundedCents: event.data.refundedCents });
        }
        default:
            // channel.test, or a type newer than this SDK version: take it, so it isn't sent again.
            return undefined;
    }
}
