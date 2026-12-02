/**
 * Runs the backend on Node. Hono runs as well on Bun, Deno, Cloudflare Workers
 * or Vercel: export `app.fetch` from their entry point instead (and keep the
 * orders in a database, not this process's memory).
 */
import { serve } from '@hono/node-server';

import { app } from './app';

const port = Number(process.env.PORT ?? 8787);

serve({ fetch: app.fetch, port }, () => {
    console.log(`Booking backend on http://localhost:${port}/api`);
});
