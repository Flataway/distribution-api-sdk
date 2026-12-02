/**
 * Checking that a webhook delivery is OnSeason's, and recent. Every delivery
 * carries
 *
 *     x-zepl-signature-webhook: t=<unix seconds>,v1=<signature>
 *
 * where the signature is HMAC-SHA256 of `<t>.<raw body>` with your webhook
 * secret, in hex. Uses Web Crypto, so it runs on Node 20+, Deno, Bun and edge
 * runtimes alike.
 */
import { safeParse } from 'zod/mini';

import { englishErrors } from './core/call';
import type { WebhookEvent } from './generated/models';
import { WebhookEvent as WebhookEventSchema } from './generated/zod/models/webhookEvent.zod';
import { WebhookVerificationError } from './core/errors';

/** The header a delivery's signature comes in. */
export const WEBHOOK_SIGNATURE_HEADER = 'x-zepl-signature-webhook';

/**
 * How old a delivery may be. OnSeason retries a failed delivery for up to
 * about 17 hours with the headers of its first attempt, so this is a day.
 */
export const WEBHOOK_TOLERANCE_SECONDS = 24 * 60 * 60;

export interface VerifyWebhookInput {
    /** The request body exactly as received: a string or bytes, not parsed JSON. */
    body: string | Uint8Array;
    /** The x-zepl-signature-webhook header. */
    signature: string | null | undefined;
    /** Your webhook secret, from creating the webhook app or rotating its secret. */
    secret: string;
    /** Defaults to a day; see WEBHOOK_TOLERANCE_SECONDS. */
    toleranceSeconds?: number;
    /** Also check the event's shape against the spec. Off by default. */
    validate?: boolean;
    /** For tests: the time to check against. */
    now?: Date;
}

/**
 * The event, once its signature is right and it is recent enough. Throws
 * WebhookVerificationError otherwise: answer such a request with 400.
 *
 * A delivery can arrive more than once: handle each event `id` once.
 */
export async function verifyWebhook(input: VerifyWebhookInput): Promise<WebhookEvent> {
    const { body, signature, secret } = input;
    if (typeof body !== 'string' && !(body instanceof Uint8Array)) {
        throw new TypeError(
            'verifyWebhook needs the raw request body (a string or bytes), not parsed JSON: the signature covers the exact bytes sent',
        );
    }
    if (!secret) {
        throw new TypeError('verifyWebhook needs your webhook secret');
    }
    if (!signature) {
        throw new WebhookVerificationError(`No ${WEBHOOK_SIGNATURE_HEADER} header`);
    }

    const parts = signature.split(',').map((part) => part.trim().split('='));
    const t = parts.find(([key]) => key === 't')?.[1];
    const signatures = parts.filter(([key]) => key === 'v1').map(([, value]) => value ?? '');
    const timestamp = Number(t);
    if (!t || !Number.isInteger(timestamp) || signatures.length === 0) {
        throw new WebhookVerificationError(
            `${WEBHOOK_SIGNATURE_HEADER} is not in the form t=<unix seconds>,v1=<signature>`,
        );
    }

    const tolerance = input.toleranceSeconds ?? WEBHOOK_TOLERANCE_SECONDS;
    const now = Math.floor((input.now ?? new Date()).getTime() / 1000);
    if (Math.abs(now - timestamp) > tolerance) {
        throw new WebhookVerificationError(
            `The delivery was signed at ${timestamp}, more than ${tolerance} seconds from now`,
        );
    }

    const text = typeof body === 'string' ? body : new TextDecoder().decode(body);
    const expected = await hmacHex(secret, `${t}.${text}`);
    if (!signatures.some((candidate) => equalInConstantTime(candidate, expected))) {
        throw new WebhookVerificationError('The signature does not match: check the secret and that the body is the raw body');
    }

    let event: unknown;
    try {
        event = JSON.parse(text);
    } catch (error) {
        throw new WebhookVerificationError('The signed body is not JSON', { cause: error });
    }
    if (input.validate) {
        const result = safeParse(WebhookEventSchema, event, { error: englishErrors });
        if (!result.success) {
            throw new WebhookVerificationError(
                `The event doesn't match the spec: ${result.error.issues[0]?.message ?? 'see cause'}`,
                { cause: result.error },
            );
        }
    }
    return event as WebhookEvent;
}

async function hmacHex(secret: string, content: string): Promise<string> {
    const encoder = new TextEncoder();
    const key = await globalThis.crypto.subtle.importKey(
        'raw',
        encoder.encode(secret),
        { name: 'HMAC', hash: 'SHA-256' },
        false,
        ['sign'],
    );
    const signed = await globalThis.crypto.subtle.sign('HMAC', key, encoder.encode(content));
    return Array.from(new Uint8Array(signed), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** Compares without stopping at the first difference, so timing reveals nothing. */
function equalInConstantTime(a: string, b: string): boolean {
    if (a.length !== b.length) return false;
    let difference = 0;
    for (let i = 0; i < a.length; i++) {
        difference |= a.charCodeAt(i) ^ b.charCodeAt(i);
    }
    return difference === 0;
}
