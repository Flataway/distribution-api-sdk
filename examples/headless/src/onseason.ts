/** The OnSeason client, made from the environment. It lives on the server only. */
import { type Environment, OnSeason } from '@onseason/distribution-api-sdk';

const apiKey = process.env.ONSEASON_API_KEY;
if (!apiKey) {
    console.error('Set ONSEASON_API_KEY (copy .env.example to .env)');
    process.exit(1);
}

export const onseason = new OnSeason({
    apiKey,
    ...(process.env.ONSEASON_BASE_URL
        ? { baseUrl: process.env.ONSEASON_BASE_URL }
        : { environment: (process.env.ONSEASON_ENVIRONMENT ?? 'STAGING') as Environment }),
});
