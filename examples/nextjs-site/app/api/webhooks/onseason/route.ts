/**
 * POST /api/webhooks/onseason: point your webhook here. Checks the signature
 * against the raw body, handles each event once, and answers fast.
 */
import { verifyWebhook, WEBHOOK_SIGNATURE_HEADER, WebhookVerificationError } from '@onseason/distribution-api-sdk';

import { applyEvent } from '@/lib/bookings';
import { markSeen, seen } from '@/lib/store';

export async function POST(request: Request) {
    const secret = process.env.ONSEASON_WEBHOOK_SECRET;
    if (!secret) return Response.json({ error: 'ONSEASON_WEBHOOK_SECRET is not set' }, { status: 500 });

    let event;
    try {
        event = await verifyWebhook({
            // The raw body: the signature covers these exact bytes, so never parse it first.
            body: await request.text(),
            signature: request.headers.get(WEBHOOK_SIGNATURE_HEADER),
            secret,
        });
    } catch (error) {
        if (error instanceof WebhookVerificationError) return Response.json({ error: error.message }, { status: 400 });
        throw error;
    }

    if (!seen(event.id)) {
        // Applied, then marked: in your database, both in one transaction.
        const order = applyEvent(event);
        markSeen(event.id);
        console.log(`${event.type}${order ? `: order ${order.id} is ${order.status}` : ''}`);
    }
    return new Response(null, { status: 204 });
}
