/**
 * Your booking backend: the API your site, app or booking bot calls. It holds
 * the OnSeason key and keeps your own orders in step with OnSeason.
 */
import {
    BadRequestError,
    ConflictError,
    NotFoundError,
    PermissionError,
    RequestValidationError,
    verifyWebhook,
    WEBHOOK_SIGNATURE_HEADER,
    WebhookVerificationError,
} from '@onseason/distribution-api-sdk';
import { QuoteRequestSchema } from '@onseason/distribution-api-sdk/schemas';
import { Hono } from 'hono';
import { z } from 'zod';

import { applyEvent, statusOf } from './bookings';
import { onseason } from './onseason';
import { createOrder, findOrderByQuote, findQuote, getOrder, markSeen, saveQuote, seen, updateOrder } from './store';

export const app = new Hono().basePath('/api');

/** SDK errors as plain answers for your own client: never OnSeason's internals. */
app.onError((error, c) => {
    // A request that failed our own checks, or the SDK's schemas: both zod.
    if (error instanceof z.ZodError) {
        return c.json({ error: error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ') }, 400);
    }
    if (error instanceof RequestValidationError || error instanceof BadRequestError) {
        return c.json({ error: error.message }, 400);
    }
    if (error instanceof NotFoundError || error instanceof PermissionError) {
        return c.json({ error: 'Not found' }, 404);
    }
    if (error instanceof ConflictError) {
        return c.json({ error: error.message }, 409);
    }
    console.error(error);
    return c.json({ error: 'The booking service is not answering right now' }, 502);
});

const date = z.iso.date();

/** GET /api/stays?checkInDate=2027-04-01&checkOutDate=2027-04-04&guests=2&location=Lisbon&page=1 */
app.get('/stays', async (c) => {
    const query = z
        .object({
            checkInDate: date.optional(),
            checkOutDate: date.optional(),
            guests: z.coerce.number().int().min(1).optional(),
            location: z.string().min(1).optional(),
            page: z.coerce.number().int().min(1).default(1),
        })
        .parse(c.req.query());
    return c.json(await onseason.search.query({ ...query, limit: 12 }));
});

/** GET /api/stays/:id: one stay, with photos, rooms and house rules. */
app.get('/stays/:id', async (c) => c.json(await onseason.listings.get(c.req.param('id'))));

/**
 * POST /api/quotes { listingID, checkInDate, checkOutDate, guests }
 * The quote token, which books the stay, stays here; your client gets a quote ID.
 */
app.post('/quotes', async (c) => {
    // The API's own rules for a quote request, from the SDK.
    const body = QuoteRequestSchema.parse(await c.req.json());
    const quote = await onseason.quotes.create(body);
    return c.json(
        {
            quoteId: saveQuote(quote),
            listingID: quote.listingID,
            checkInDate: quote.checkInDate,
            checkOutDate: quote.checkOutDate,
            guests: quote.guests,
            totalPrice: quote.totalPrice,
            currency: quote.currency,
            price: quote.components,
            cancellationPolicy: quote.cancellationPolicy,
        },
        201,
    );
});

/**
 * POST /api/bookings { quoteId, guest }
 * Books the quoted stay: answers the payment page to send the guest to. The
 * stay is booked once they pay. One order per quote: sending it again, after
 * a lost answer or a second click, books the same order.
 */
app.post('/bookings', async (c) => {
    const { quoteId, guest } = z
        .object({
            quoteId: z.uuid(),
            guest: z.object({
                firstName: z.string().min(1),
                lastName: z.string().min(1),
                email: z.email(),
                phone: z.string().min(5).optional(),
            }),
        })
        .parse(await c.req.json());
    const quote = findQuote(quoteId);
    if (!quote?.quoteToken) {
        return c.json({ error: 'The quote has expired: ask for a new one' }, 410);
    }
    const existing = findOrderByQuote(quoteId);
    if (existing && existing.status !== 'paying' && existing.status !== 'not_booked') {
        return c.json({ error: `The booking is already ${existing.status}`, orderId: existing.id }, 409);
    }
    const order =
        existing ??
        createOrder({
            quoteId,
            listingID: quote.listingID,
            checkInDate: quote.checkInDate,
            checkOutDate: quote.checkOutDate,
            guests: quote.guests,
            guestEmail: guest.email,
            totalPrice: quote.totalPrice,
            currency: quote.currency,
        });

    // The order ID is the reference. Sent again once the first answer is in,
    // OnSeason answers this same checkout instead of a second one. Two sent at
    // the same moment can still race: have your client wait for the answer
    // before it lets the guest send again.
    const checkout = await onseason.checkouts.create({
        quoteToken: quote.quoteToken,
        guest,
        reference: order.id,
        // The guest comes back here after paying, with ?checkout=<id>.
        returnURL: `${process.env.SITE_URL ?? 'http://localhost:3000'}/booking/${order.id}`,
    });
    updateOrder(order.id, {
        checkoutID: checkout.id,
        // A new checkout after one that failed or expired starts the order again.
        status: statusOf(checkout.status),
        ...(checkout.payment.url && { paymentURL: checkout.payment.url }),
    });
    return c.json({ orderId: order.id, status: 'paying', paymentURL: checkout.payment.url, expiresAt: checkout.expiresAt }, 201);
});

/**
 * GET /api/bookings/:id: your order and where it stands. Until it's booked it
 * also asks OnSeason, so it is right before the webhook arrives (or locally,
 * where the webhook can't reach you). Put your own sign-in in front.
 */
app.get('/bookings/:id', async (c) => {
    let order = getOrder(c.req.param('id'));
    if (!order) return c.json({ error: 'No such booking' }, 404);
    if ((order.status === 'paying' || order.status === 'confirming') && order.checkoutID) {
        const checkout = await onseason.checkouts.get(order.checkoutID);
        order =
            updateOrder(order.id, {
                status: statusOf(checkout.status),
                reservations: checkout.reservations.map(({ id, code }) => ({ id, code })),
                ...(checkout.failureReason && { reason: checkout.failureReason }),
            }) ?? order;
    }
    return c.json(order);
});

/**
 * DELETE /api/bookings/:id: the guest gives up, or cancels. Not paid yet:
 * abandons the checkout and frees the dates. Booked: cancels it; the booked
 * terms decide the refund.
 *
 * PUT YOUR OWN SIGN-IN IN FRONT, and check the order is the guest's: as it
 * stands, anyone who has an order ID can cancel that booking.
 */
app.delete('/bookings/:id', async (c) => {
    const order = getOrder(c.req.param('id'));
    if (!order) return c.json({ error: 'No such booking' }, 404);
    if (order.status === 'paying' && order.checkoutID) {
        const checkout = await onseason.checkouts.abandon(order.checkoutID, { reason: 'The guest gave up' });
        return c.json(updateOrder(order.id, { status: statusOf(checkout.status) }));
    }
    if (order.status === 'booked') {
        for (const reservation of order.reservations) {
            await onseason.reservations.cancel(reservation.id, { reason: 'Cancelled by the guest' });
        }
        return c.json(updateOrder(order.id, { status: 'cancelled' }));
    }
    return c.json({ error: `The booking is already ${order.status}` }, 409);
});

/**
 * POST /api/webhooks/onseason: where OnSeason's webhook goes. Checks the
 * signature against the raw body, handles each event once, answers fast.
 */
app.post('/webhooks/onseason', async (c) => {
    const secret = process.env.ONSEASON_WEBHOOK_SECRET;
    if (!secret) return c.json({ error: 'ONSEASON_WEBHOOK_SECRET is not set' }, 500);
    let event;
    try {
        // The raw body: the signature covers these exact bytes, so never parse it first.
        event = await verifyWebhook({
            body: await c.req.text(),
            signature: c.req.header(WEBHOOK_SIGNATURE_HEADER),
            secret,
        });
    } catch (error) {
        if (error instanceof WebhookVerificationError) return c.json({ error: error.message }, 400);
        throw error;
    }
    if (!seen(event.id)) {
        // Applied, then marked: in your database, both in one transaction.
        const order = applyEvent(event);
        markSeen(event.id);
        console.log(`${event.type}${order ? `: order ${order.id} is ${order.status}` : ''}`);
    }
    return c.body(null, 204);
});
