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
    /**
     * The request body exactly as received, not parsed JSON: a string, or the
     * bytes as an ArrayBuffer or Uint8Array (a Node Buffer is one).
     */
    body: string | ArrayBuffer | Uint8Array;
    /** The x-zepl-signature-webhook header. */
    signature: string | null | undefined;
    /**
     * Your webhook secret, from creating the webhook app or rotating its
     * secret. After rotating, pass `[newSecret, oldSecret]` for a day: retries
     * of deliveries sent before the rotation still carry the old signature.
     */
    secret: string | readonly string[];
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
    const { signature } = input;
    const bytes = rawBytes(input.body);
    if (!bytes) {
        throw new TypeError(
            'verifyWebhook needs the raw request body (a string or bytes), not parsed JSON: the signature covers the exact bytes sent',
        );
    }
    const secrets = typeof input.secret === 'string' ? [input.secret] : input.secret;
    if (!Array.isArray(secrets) || secrets.length === 0 || !secrets.every((secret) => typeof secret === 'string' && secret)) {
        throw new TypeError('verifyWebhook needs your webhook secret, or a list of them');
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

    // The signature covers `<t>.` and then the body's exact bytes.
    const prefix = new TextEncoder().encode(`${t}.`);
    const content = new Uint8Array(prefix.length + bytes.length);
    content.set(prefix);
    content.set(bytes, prefix.length);
    let matched = false;
    for (const secret of secrets) {
        const expected = await hmacHex(secret, content);
        if (signatures.some((candidate) => equalInConstantTime(candidate, expected))) {
            matched = true;
            break;
        }
    }
    if (!matched) {
        throw new WebhookVerificationError('The signature does not match: check the secret and that the body is the raw body');
    }

    const text = new TextDecoder().decode(bytes);

    let event: unknown;
    try {
        event = JSON.parse(text);
    } catch (error) {
        throw new WebhookVerificationError('The signed body is not JSON', { cause: error });
    }
    if (input.validate) {
        const result = WebhookEventSchema.safeParse(event);
        if (!result.success) {
            throw new WebhookVerificationError(
                `The event doesn't match the spec: ${result.error.issues[0]?.message ?? 'see cause'}`,
                { cause: result.error },
            );
        }
    }
    return event as WebhookEvent;
}

/** The body's bytes, or undefined for anything that isn't a raw body. */
function rawBytes(body: unknown): Uint8Array | undefined {
    if (typeof body === 'string') return new TextEncoder().encode(body);
    // By tag rather than instanceof, so bytes from another realm (a test DOM, a worker) count too.
    if (Object.prototype.toString.call(body) === '[object ArrayBuffer]') {
        return new Uint8Array(body as ArrayBuffer);
    }
    if (ArrayBuffer.isView(body)) {
        return new Uint8Array(body.buffer, body.byteOffset, body.byteLength);
    }
    return undefined;
}

async function hmacHex(secret: string, content: Uint8Array<ArrayBuffer>): Promise<string> {
    const key = await globalThis.crypto.subtle.importKey(
        'raw',
        new TextEncoder().encode(secret),
        { name: 'HMAC', hash: 'SHA-256' },
        false,
        ['sign'],
    );
    const signed = await globalThis.crypto.subtle.sign('HMAC', key, content);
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
