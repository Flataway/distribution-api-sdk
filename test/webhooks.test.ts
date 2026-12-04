import { createHmac } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { verifyWebhook, WebhookVerificationError } from '../src';

const secret = 'whsec_test_secret';
const t = 1_796_000_000;
const now = new Date(t * 1000);

const event = {
    id: '1e7a5c3d-9b2f-4d68-a4c1-7f3e0b8d6a92',
    type: 'channel.checkout.completed',
    createdAt: '2026-12-02T12:00:00.000Z',
    channelID: '9d2b4f61-7e3c-4a8b-8f15-6c0e2a7d9b33',
    data: {
        checkoutID: '3a9e7c12-58b4-4f0d-a6e2-91c4b7d03f58',
        code: 'OS-CH-7XM42P',
        reference: 'order-1',
        status: 'completed',
        payment: { method: 'LINK' },
        paymentMethod: 'LINK',
        currency: 'EUR',
        totalCents: 41_43,
        commissionCents: 300,
        listingID: '6f1c2a9e-4b7d-4e2a-9c31-0d8e5f7a2b41',
        checkInDate: '2027-04-01',
        checkOutDate: '2027-04-04',
        reservations: [{ id: 'c84d2e6f-1a3b-4c95-b7e8-2f6a0d9c4e17', code: 'OS-CH-7XM42P', unitID: null, status: 'CONFIRMED' }],
        failureReason: null,
    },
};
const body = JSON.stringify(event);

/** Signs the way OnSeason does, with node:crypto. */
function sign(content: string, at = t, key = secret): string {
    return `t=${at},v1=${createHmac('sha256', key).update(`${at}.${content}`).digest('hex')}`;
}

describe('verifyWebhook', () => {
    it('answers the event for a delivery signed with your secret', async () => {
        const verified = await verifyWebhook({ body, signature: sign(body), secret, now });

        expect(verified).toEqual(event);
    });

    it('takes the body as bytes too', async () => {
        const bytes = new TextEncoder().encode(body);

        await expect(verifyWebhook({ body: bytes, signature: sign(body), secret, now })).resolves.toEqual(event);
    });

    it('takes the body as an ArrayBuffer, and as a Buffer that is part of a larger one', async () => {
        const bytes = new TextEncoder().encode(body);
        const inLarger = Buffer.from(`xx${body}yy`).subarray(2, 2 + bytes.length);

        await expect(verifyWebhook({ body: bytes.buffer, signature: sign(body), secret, now })).resolves.toEqual(event);
        await expect(verifyWebhook({ body: inLarger, signature: sign(body), secret, now })).resolves.toEqual(event);
    });

    it('accepts a delivery signed with any of several secrets, as after a rotation', async () => {
        const old = 'whsec_old_secret';

        await expect(
            verifyWebhook({ body, signature: sign(body, t, old), secret: [secret, old], now }),
        ).resolves.toEqual(event);
        await expect(
            verifyWebhook({ body, signature: sign(body), secret: [secret, old], now }),
        ).resolves.toEqual(event);
        await expect(
            verifyWebhook({ body, signature: sign(body, t, 'whsec_other'), secret: [secret, old], now }),
        ).rejects.toBeInstanceOf(WebhookVerificationError);
    });

    it.each([
        ['no secret', ''],
        ['an empty list', []],
        ['an empty secret in the list', [secret, '']],
    ])('refuses %s as a mistake in the call', async (_, value) => {
        await expect(verifyWebhook({ body, signature: sign(body), secret: value, now })).rejects.toBeInstanceOf(
            TypeError,
        );
    });

    it('accepts a delivery when any of several v1 signatures matches', async () => {
        const signature = `t=${t},v1=${'0'.repeat(64)},${sign(body).split(',')[1]}`;

        await expect(verifyWebhook({ body, signature, secret, now })).resolves.toEqual(event);
    });

    it('checks the shape against the spec when asked', async () => {
        await expect(
            verifyWebhook({ body, signature: sign(body), secret, now, validate: true }),
        ).resolves.toEqual(event);

        const broken = JSON.stringify({ ...event, data: { ...event.data, totalCents: 'a lot' } });
        await expect(
            verifyWebhook({ body: broken, signature: sign(broken), secret, now, validate: true }),
        ).rejects.toBeInstanceOf(WebhookVerificationError);
    });

    it.each([
        ['a changed body', () => ({ body: body.replace('EUR', 'USD'), signature: sign(body) })],
        ['a wrong secret', () => ({ body, signature: sign(body, t, 'whsec_other') })],
        ['no signature', () => ({ body, signature: null })],
        ['a malformed header', () => ({ body, signature: 'v1=abc' })],
        ['a delivery older than a day', () => ({ body, signature: sign(body, t - 86_401) })],
        ['a delivery from the future', () => ({ body, signature: sign(body, t + 86_401) })],
    ])('refuses %s', async (_, input) => {
        await expect(verifyWebhook({ ...input(), secret, now })).rejects.toBeInstanceOf(
            WebhookVerificationError,
        );
    });

    it('takes a delivery retried hours later, within the day', async () => {
        const later = new Date((t + 17 * 3600) * 1000);

        await expect(verifyWebhook({ body, signature: sign(body), secret, now: later })).resolves.toEqual(event);
    });

    it('refuses a parsed body, which can no longer be checked', async () => {
        await expect(
            verifyWebhook({ body: event as unknown as string, signature: sign(body), secret, now }),
        ).rejects.toThrow(/raw request body/);
    });
});
