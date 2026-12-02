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
        case 'channel.test':
            console.log(`Test delivery: ${event.data.message}`);
            return undefined;
        default:
            // A type newer than this SDK version: take it, so it isn't sent again.
            return undefined;
    }
}
