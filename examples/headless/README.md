# Headless example: your booking backend

A partner's own backend on the Distribution API, in [Hono](https://hono.dev). Your site, app, booking bot or AI agent calls it. It holds the API key, talks to OnSeason, and keeps your own orders in step with OnSeason's.

Guests pay on OnSeason's payment page (payment method `LINK`, which most partners have): booking answers the link to send them to, and the stay is booked once they pay. With `EXTERNAL`, you book with `onseason.reservations.create()` instead: see [Book with a reservation](https://developers.onseason.ai/docs/guides/book-with-a-reservation).

**Before you ship it, put your own sign-in in front.** As it stands, anyone who has an order ID can read that order and cancel the booking.

## Run it

```sh
# from the repository root
pnpm install
pnpm build                                  # the SDK

cd examples/headless
cp .env.example .env                        # add your partner API key
pnpm dev                                    # http://localhost:8787/api
```

Set up once with the SDK's guided setup: your webhook (pointed at `/api/webhooks/onseason`), its secret, your commission, and a test delivery.

```sh
npx @onseason/distribution-api-sdk setup
```

## The API it gives your client

| Route | What it does |
| --- | --- |
| `GET /api/stays?checkInDate&checkOutDate&guests&location&page` | Stays you can sell; with dates, only those free then |
| `GET /api/stays/:id` | One stay: photos, rooms, house rules |
| `POST /api/quotes` `{ listingID, checkInDate, checkOutDate, guests }` | Prices a stay: total, breakdown, cancellation terms, and a `quoteId`. The quote token stays here |
| `POST /api/bookings` `{ quoteId, guest }` | Books it: answers the `paymentURL` to send the guest to. One order per quote: sending it again books the same order |
| `GET /api/bookings/:id` | Your order: `paying`, `confirming` (paid, being booked), `booked`, `not_booked` or `cancelled` |
| `DELETE /api/bookings/:id` | Not paid yet: abandons the checkout and frees the dates. Booked: cancels it |
| `POST /api/webhooks/onseason` | Where OnSeason's webhook goes: signature checked, each event handled once |

## How a booking goes

1. Your client asks for stays, then a quote.
2. `POST /api/bookings` creates your order, one per quote, and OnSeason's checkout, with your order ID as its `reference`. Sent again once the first answer is in, it gives the same checkout, never a second one. Two sent at the same moment can still race, so your client should wait for the answer before letting the guest send again. The guest pays on OnSeason's page and comes back to `SITE_URL/booking/<order id>`.
3. The stay is booked a few seconds after the payment. OnSeason's webhook (`channel.checkout.completed`) marks the order `booked`. `GET /api/bookings/:id` also asks OnSeason until then, so it's right before the webhook arrives. That includes running locally, where the webhook can't reach you without a tunnel.

## Where to look

| File | What it holds |
| --- | --- |
| `src/app.ts` | The routes, and SDK errors turned into plain answers |
| `src/onseason.ts` | The SDK client |
| `src/store.ts` | Quotes and orders, **in memory**: use your database here |
| `src/bookings.ts` | How checkout states and webhook events move an order along, never backwards |
| `src/index.ts` | Runs it on Node. For Bun, Deno or Cloudflare Workers, export `app.fetch` instead |
