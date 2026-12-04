# Patterns: book, come back, webhook

The three places an integration usually goes wrong, as code. They work with any server framework; a Next.js note follows each. `onseason` is the client from SKILL.md, and `db` stands for your database.

## Your orders

One order is one stay for one guest. It is created when the stay is priced, so its ID exists before booking and can be the checkout's `reference`. A guest who changes the stay gets a new order.

```ts
import {
    type CheckoutStatus,
    type OnSeason,
    verifyWebhook,
    WEBHOOK_SIGNATURE_HEADER,
    type WebhookEvent,
    WebhookVerificationError,
} from '@onseason/distribution-api-sdk';

declare const onseason: OnSeason;

type OrderStatus = 'quoted' | 'paying' | 'confirming' | 'booked' | 'not_booked' | 'cancelled';

interface Order {
    id: string;
    status: OrderStatus;
    quoteToken?: string; // never leaves your server
    quoteTokenExpiresAt?: string;
    checkoutID?: string; // the latest checkout
    code?: string; // the booking code to show the guest
    totalCents?: number; // exact, in minor units
    currency?: string;
    reservationIDs: string[];
    refundedCents: number;
    failureReason?: string;
}

declare const db: {
    orders: {
        create(fields: Omit<Order, 'id'>): Promise<Order>;
        get(id: string): Promise<Order | undefined>;
        update(id: string, fields: Partial<Order>): Promise<Order>;
        /** The order whose latest checkout this is. */
        findByCheckout(checkoutID: string): Promise<Order | undefined>;
        findByReservation(reservationID: string): Promise<Order | undefined>;
    };
    events: {
        seen(eventID: string): Promise<boolean>;
        markSeen(eventID: string): Promise<void>;
    };
};
```

## Moving an order along, never backwards

Both the guest's return and the webhook use this. Deliveries can come late or twice, so a state is only ever replaced by a later one.

```ts
const STEP: Record<OrderStatus, number> = {
    quoted: 0,
    paying: 1,
    confirming: 2,
    booked: 3,
    not_booked: 3,
    cancelled: 4,
};

function statusOf(checkout: CheckoutStatus): OrderStatus {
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

/** Applies a checkout's state, from checkouts.get() or a checkout event. */
async function applyCheckout(
    order: Order,
    checkout: {
        status: CheckoutStatus;
        reservations: { id: string }[];
        failureReason?: string | null;
    },
): Promise<Order> {
    const next = statusOf(checkout.status);
    if (STEP[next] <= STEP[order.status]) return order;
    return db.orders.update(order.id, {
        status: next,
        reservationIDs: checkout.reservations.map((reservation) => reservation.id),
        ...(checkout.failureReason && { failureReason: checkout.failureReason }),
    });
}
```

## 1. Price, then book

Show the guest the price, the cancellation terms and any pay-at-property charges from the quote, then book. The quote token stays in your database.

```ts
export async function priceStay(stay: {
    listingID: string;
    checkInDate: string; // YYYY-MM-DD
    checkOutDate: string;
    guests: number;
}) {
    const quote = await onseason.quotes.create(stay);
    const order = await db.orders.create({
        status: 'quoted',
        ...(quote.quoteToken && { quoteToken: quote.quoteToken }),
        ...(quote.quoteTokenExpiresAt && { quoteTokenExpiresAt: quote.quoteTokenExpiresAt }),
        reservationIDs: [],
        refundedCents: 0,
    });
    // What the guest's browser gets: your order ID, never the token.
    return {
        orderID: order.id,
        totalPrice: quote.totalPrice,
        currency: quote.currency,
        cancellationPolicy: quote.cancellationPolicy,
        payAtProperty: quote.payAtProperty,
    };
}

/** Answers the payment page to send the guest to. */
export async function book(
    orderID: string,
    guest: { firstName: string; lastName: string; email: string; phone?: string },
): Promise<string> {
    const order = await db.orders.get(orderID);
    if (!order?.quoteToken || !order.quoteTokenExpiresAt) throw new Error('No such quote');
    if (new Date(order.quoteTokenExpiresAt) <= new Date()) {
        throw new Error('The price has expired: price the stay again');
    }
    // Sent again once the first answer is in (a retry, a resubmit), this answers
    // the same checkout. Two at the same moment can race: disable the button
    // until the answer is back.
    const checkout = await onseason.checkouts.create({
        quoteToken: order.quoteToken,
        guest,
        reference: order.id,
        returnURL: `${process.env.SITE_URL}/booking/${order.id}`,
    });
    // Store the amounts now: checkouts.get() doesn't answer them.
    await db.orders.update(order.id, {
        status: 'paying',
        checkoutID: checkout.id,
        code: checkout.code,
        totalCents: checkout.totalCents,
        currency: checkout.currency,
    });
    if (!checkout.payment.url) throw new Error('This checkout can no longer be paid');
    return checkout.payment.url;
}
```

Next.js: put both in a `'use server'` actions file, and `redirect()` to the URL `book` answers.

## 2. The guest comes back

`returnURL` gets `?checkout=<id>`, and `&paid=1` when the card was held. Do this on the server when the page loads; the page shows the order it answers.

```ts
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function onReturn(orderID: string, paid: boolean): Promise<Order> {
    const order = await db.orders.get(orderID);
    if (!order?.checkoutID) throw new Error('No such booking');
    let checkout = await onseason.checkouts.get(order.checkoutID);

    // Being booked, or paid a moment before OnSeason heard of it: wait a little.
    const deadline = Date.now() + 30_000;
    const waiting = () =>
        checkout.status === 'authorized' ||
        checkout.status === 'processing' ||
        (paid && checkout.status === 'pending');
    while (waiting() && Date.now() < deadline) {
        await sleep(1_000);
        checkout = await onseason.checkouts.get(order.checkoutID);
    }

    // Left the payment page: free the dates. Or offer checkout.payment.url to finish paying.
    if (!paid && checkout.status === 'pending' && checkout.canCancel) {
        checkout = await onseason.checkouts.abandon(order.checkoutID, {
            reason: 'The guest left the payment page',
        });
    }
    return applyCheckout(order, checkout);
}
```

What the page shows:

| Order | Page |
| --- | --- |
| `booked` | "You're booked", with `order.code` |
| `confirming`, or `paying` with `paid=1` | "Confirming your booking", refreshing every few seconds |
| `not_booked`, with `paid=1` | "Not booked: you weren't charged", with `order.failureReason`, and a way to try again |
| Without `paid=1` | They left the payment page: back to the stay, to try again |

Next.js: call `onReturn` in the page (a server component). A `loading.tsx` shows while it waits, and must not need JavaScript: it renders before the page's scripts run.

## 3. The webhook

```ts
export async function POST(request: Request): Promise<Response> {
    let event: WebhookEvent;
    try {
        event = await verifyWebhook({
            body: await request.text(), // the raw body: never parse it first
            signature: request.headers.get(WEBHOOK_SIGNATURE_HEADER),
            secret: process.env.ONSEASON_WEBHOOK_SECRET!,
        });
    } catch (error) {
        if (error instanceof WebhookVerificationError) {
            return new Response(error.message, { status: 400 });
        }
        throw error;
    }
    // Record first, then answer. Anything other than 2xx is delivered again.
    if (!(await db.events.seen(event.id))) {
        await applyEvent(event);
        await db.events.markSeen(event.id);
    }
    return new Response(null, { status: 204 });
}

async function applyEvent(event: WebhookEvent): Promise<void> {
    switch (event.type) {
        case 'channel.checkout.completed':
        case 'channel.checkout.failed':
        case 'channel.checkout.expired':
        case 'channel.checkout.cancelled': {
            // Only the order's latest checkout: an older one's events change nothing.
            const order = await db.orders.findByCheckout(event.data.checkoutID);
            if (order) await applyCheckout(order, event.data);
            return;
        }
        case 'channel.booking.cancelled': {
            const order = await db.orders.findByReservation(event.data.reservationID);
            if (order && STEP.cancelled > STEP[order.status]) {
                await db.orders.update(order.id, { status: 'cancelled' });
            }
            return;
        }
        case 'channel.payment.refunded': {
            // refundedCents is the running total, so a repeat or late delivery can't count twice.
            const order = await db.orders.findByCheckout(event.data.checkoutID);
            if (order && event.data.refundedCents > order.refundedCents) {
                await db.orders.update(order.id, { refundedCents: event.data.refundedCents });
            }
            return;
        }
        default:
            // channel.test, or a type newer than your SDK version: nothing to do, still answer 2xx.
            return;
    }
}
```

Next.js: this is `app/api/webhooks/onseason/route.ts` as it stands. Express: mount it with `express.raw({ type: 'application/json' })` and pass `req.body` as `body`.
