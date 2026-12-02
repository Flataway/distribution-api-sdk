/**
 * The OnSeason client, for the server only: `server-only` fails the build if
 * a browser bundle ever imports this, so the key can't leak into one.
 */
import 'server-only';

import { type Environment, OnSeason } from '@onseason/distribution-api-sdk';

let client: OnSeason | undefined;

/** Made on first use, so `next build` runs without the key. */
export function onseason(): OnSeason {
    if (!client) {
        const apiKey = process.env.ONSEASON_API_KEY;
        if (!apiKey) throw new Error('Set ONSEASON_API_KEY (copy .env.example to .env.local)');
        client = new OnSeason({
            apiKey,
            ...(process.env.ONSEASON_BASE_URL
                ? { baseUrl: process.env.ONSEASON_BASE_URL }
                : { environment: (process.env.ONSEASON_ENVIRONMENT ?? 'STAGING') as Environment }),
        });
    }
    return client;
}
