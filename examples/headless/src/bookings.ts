/** How OnSeason's checkout states and webhook events move an order along. */
import type { CheckoutStatus, WebhookEvent } from '@onseason/distribution-api-sdk';

import {
    findOrderByCheckout,
    findOrderByReservation,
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
        case 'channel.test':
            console.log(`Test delivery: ${event.data.message}`);
            return undefined;
        default:
            // A type newer than this SDK version: take it, so it isn't sent again.
            return undefined;
    }
}
