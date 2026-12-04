# Next.js site example

A booking site on the Distribution API: search, a stay and its price, the payment page, and the page the guest comes back to. A partner can copy it as a starting point.

- **Rendered on the server with the SDK,** so stay pages are in the HTML search engines read. The search form is a plain form that works without JavaScript.
- **The API key never reaches the browser:** `lib/onseason.ts` is server-only, and the booking steps are server actions. The quote token stays on the server; the browser books with a quote ID.
- **Guests pay on OnSeason's payment page** (payment method `LINK`, which most partners have): "Book and pay" goes straight there, and the guest comes back to their booking. With `EXTERNAL`, you book with `onseason.reservations.create()` instead: see [Book with a reservation](https://developers.onseason.ai/docs/guides/book-with-a-reservation).
- **Stays with several rooms (multi-unit)** ask the guest to pick a room before the price.

**Before you ship it, add your own sign-in.** As it stands, anyone who has an order ID can open `/booking/<id>`, see the guest's booking and cancel it (`cancelBooking` in `app/booking/[id]/actions.ts`).

## Run it

```sh
# from the repository root
pnpm install
pnpm build                       # the SDK

cd examples/nextjs-site
cp .env.example .env.local       # add your partner API key
pnpm dev                         # http://localhost:3000
```

Set up your webhook once (point it at `/api/webhooks/onseason`) with the SDK's guided setup:

```sh
npx @onseason/distribution-api-sdk setup
```

In staging, the payment page takes test cards, such as `4242 4242 4242 4242` with any future date and any CVC. Locally, OnSeason's webhook can't reach you without a tunnel; the booking page doesn't need it, because it asks OnSeason itself while a paid booking is being confirmed.

## The pages

| Path | What it shows |
| --- | --- |
| `/` | Search by place, dates and guests. With dates, only the stays free then, with their total |
| `/stays/[id]` | The stay: photos, rooms and beds, times, what's there. The panel: dates, a room for a multi-unit stay, the price with its cancellation terms, the guest's details, "Book and pay" |
| `/booking/[id]` | Where the guest lands after paying. A stay is booked a few seconds after the payment, so the page waits up to 30 seconds for it, showing the booking's progress, and usually opens confirmed with the booking code; if not yet, it shows the code once it's in. Then: the booking, its terms, and cancelling it. A guest who left the payment page goes back to the stay, and the dates are released |
| `/api/webhooks/onseason` | OnSeason's webhook: the signature checked against the raw body, each event handled once |

## Make it yours

- **Look:** all colours, fonts and radii are tokens at the top of `app/globals.css`. The fonts are picked in `app/layout.tsx`.
- **Data:** `lib/store.ts` keeps quotes and orders **in memory**. Put your database there.
- **Flow:** `app/stays/[id]/actions.ts` holds the booking steps (rooms, price, book), one order per quote. `lib/bookings.ts` holds how checkout states and webhook events move a booking along, never backwards.
