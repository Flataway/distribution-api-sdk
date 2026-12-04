---
name: onseason-distribution-api
description: Build on the OnSeason Distribution API with the TypeScript SDK @onseason/distribution-api-sdk, as an OnSeason distribution partner. Use when writing or changing code that searches or prices stays, books them through checkout and the payment page, handles the guest coming back, receives OnSeason webhooks, cancels bookings, or sets up and goes live.
---

# OnSeason Distribution API

You are building a distribution partner's integration: it sells stays listed on OnSeason. The TypeScript SDK is `@onseason/distribution-api-sdk`.

This skill holds the booking flow and the rules that are easy to get wrong. Two reference files go with it:
- [references/patterns.md](references/patterns.md): the code for booking, the guest's return and the webhook.
- [references/methods.md](references/methods.md): every method and its route.

For exact fields, read the SDK's types. Every method, type and field has a comment:
- `node_modules/@onseason/distribution-api-sdk/dist/index.d.ts`: the client, the types and the errors;
- `dist/schemas.d.ts`: the zod schemas.

The partner docs are at https://developers.onseason.ai. Every page in one file, for agents: https://developers.onseason.ai/llms-full.txt.

## Set up

```sh
npm install @onseason/distribution-api-sdk zod   # zod 4 is a peer dependency
```

One client, in a server-only module (in Next.js, start it with `import 'server-only'`):

```ts
import { OnSeason } from '@onseason/distribution-api-sdk';

export const onseason = new OnSeason({
    apiKey: process.env.ONSEASON_API_KEY!,
    environment: process.env.ONSEASON_ENVIRONMENT === 'PRODUCTION' ? 'PRODUCTION' : 'STAGING',
});
```

- **Environments:** `environment` is `'STAGING'` (the default) or `'PRODUCTION'`, exactly. Each environment has its own keys.
- **The guided setup.** It sets the webhook URL, its events (choose all), its secret and the commission, and sends a test delivery. It saves the key, the environment and the secret to `.env.local` if there is one, else `.env`, and warns if git doesn't ignore that file. Suggest the commands rather than writing setup code; the person runs them, because the setup asks questions:

  ```sh
  npx @onseason/distribution-api-sdk setup
  npx @onseason/distribution-api-sdk check   # the go-live check
  ```

## How a booking goes

1. **Find stays.**
   - `onseason.search.query({ checkInDate, checkOutDate, guests })` gives one page of stays free on those dates.
   - `onseason.listings.iterate()` goes through the whole catalogue.
2. **Price one.**
   - `onseason.quotes.create({ listingID, checkInDate, checkOutDate, guests })`.
   - Show the guest `totalPrice`, the `cancellationPolicy` and any `payAtProperty` charges.
   - For a listing with several units, also pass `unitID` (from `onseason.availability.units()`) or `roomType`.
3. **Book it.**
   - `onseason.checkouts.create({ quoteToken, guest, reference, returnURL })`, then send the guest to `checkout.payment.url`.
   - Store the checkout's `id`, `code`, `totalCents` and `currency` on your order **now**: `checkouts.get()` doesn't answer amounts.
4. **The guest pays.** OnSeason's payment page shows the stay, the total and the cancellation terms, and holds the card. The guest comes back to `returnURL` with `?checkout=<id>`, plus `&paid=1` if the card was held.
5. **The stay is booked** a few seconds later. The checkout's status becomes `completed`, the card is charged, and the `channel.checkout.completed` webhook arrives.

## Rules

### The key stays on the server

The key can book stays and manage keys. Never put it in:
- browser code, or a `NEXT_PUBLIC_` or `VITE_` variable;
- a mobile app;
- a log.

The SDK throws in a browser, a web worker and React Native; don't pass `dangerouslyAllowBrowser` to get around it. The browser calls your own backend instead.

### Book the way your payment method says

Read `paymentMethod` from `onseason.partner.get()` before you build booking. It decides how you book, and the other way answers 403:

- **`LINK`**, most partners: the guest pays OnSeason on its payment page. Book with `checkouts.create`, as in "How a booking goes" above.
- **`EXTERNAL`**: you take the guest's payment yourself, then book with `onseason.reservations.create()`, sending the quote's `quoteToken` with the stay and the guest. No checkout and no payment page. See https://developers.onseason.ai/docs/guides/book-with-a-reservation.

The rest of this skill is about `LINK`. Search, quotes and cancelling work the same for both.

### The quote token

- It books once, and expires 30 minutes after the quote (`quoteTokenExpiresAt`). After that, get a new quote.
- Keep it on your server, with your order or under your own quote ID. Never send it to the browser.

### One checkout per order

- **Always pass `reference`**, your own order ID, created before you call `checkouts.create`. While that checkout is open or booked, sending the same reference again answers it instead of making a second one. That covers a retry after a lost answer and a second click while the first call is still running: the repeat waits for the first and answers its checkout. If the first is still running after 30 seconds, the repeat throws `ConflictError`: send it again a few seconds later.
- **A changed stay needs a new order.** The same reference answers the open checkout with its old dates and price. If the guest changes the stay, start a new order with a new reference, or `abandon` the open checkout first.
- **After a checkout fails or expires,** the same reference starts a new one. Keep the latest checkout `id` on the order, and match events by `checkoutID`.
- **`returnURL`** is your page, and every checkout needs one. It must be https; http works only on localhost. It may already have a query string.
- **The dates are held** until `checkout.expiresAt`, 30 minutes.

### When the guest comes back

- **`paid=1` means the card is held, not that the stay is booked.** Read `onseason.checkouts.get(id)` on the server, and go by its `status`.
- **While it is `authorized` or `processing`, the stay is being booked.** Wait on the server for up to about 30 seconds, asking every second. Most bookings finish within seconds. If it's still going after that, show "confirming your booking" and refresh the page; don't expose the key to poll from the browser.
- **Without `paid=1`, the guest left the payment page.** While `canCancel` is true, either send them back to `payment.url` to finish, or call `onseason.checkouts.abandon(id)` so the dates are free again.

| Checkout status | Means |
| --- | --- |
| `pending` | Waiting for the guest to pay |
| `authorized`, `processing` | The card is held; the stay is being booked |
| `completed` | Booked, and the card charged. `reservations` has each booking's `id` and `code` |
| `failed` | Not booked; the hold is released and the guest isn't charged. `failureReason` says why |
| `expired` | The guest didn't pay in time |
| `cancelled` | Abandoned before paying |

These values are the type `CheckoutStatus`; the whole answer of `checkouts.get()` is `CheckoutDetails`. Don't depend on the webhook alone: reading the checkout also works locally, where webhooks can't reach you.

### Booking codes

- The checkout's `code` (for example `OS-CH-7KQ2XD`) is the booking code from the start.
- Once the stay is booked, the reservation carries the same code.
- Show it to the guest; it's what OnSeason's support asks for.

### Money and dates

- **`Cents` fields are exact.** They are whole numbers in the currency's minor units: store, compare and reconcile with those (`totalCents`, `refundedCents`, `commissionCents`).
- **To show a `Cents` amount,** divide by 10 to the power of the currency's decimal places. Get those from `new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits`; don't keep your own table.
- **`totalPrice` and the other prices are decimals for display.** Never charge, sum or compare money with them.
- **`payAtProperty` charges** are not part of the total and aren't charged at booking. Show them before booking.
- **Dates are `YYYY-MM-DD` strings.** Check-in can't be before today, and check-out must be after check-in. Don't send `Date` objects or times.

### Webhooks

- **Check the signature against the raw body** with `verifyWebhook()`. In Next.js route handlers and Hono, `await request.text()` is the raw body. In Express, use `express.raw({ type: 'application/json' })` on this route. Answer 400 to a `WebhookVerificationError`.
- **After rotating the secret, accept both for a day:** `secret: [newSecret, oldSecret]`. New deliveries are signed with the new secret at once, but retries of earlier ones keep the old signature for up to about 17 hours.
- **Leave `verifyWebhook`'s `validate` option off.** Its default is off, and with it on, an event type newer than your SDK version is refused.
- **Handle each event `id` once.** A delivery can arrive more than once.
- **Never move an order backwards.** Deliveries can arrive late or out of order. Ignore an event for a checkout that isn't the order's latest, and an event that would undo a later state.
- **Record, then answer.** Write the change to your database, then answer 2xx. Send emails and do other slow work after answering. Any other answer gets the delivery retried.
- **Unknown event types:** answer 2xx and ignore them, because new types can be added. Switch on `event.type`; `event.data` is typed for each.
- **Empty fields are `null`** in events, as in the checkout and booking answers: `reference`, `failureReason`, a reservation's `code` and `unitID`. The types say which fields can be `null`.

| Event | When | Use |
| --- | --- | --- |
| `channel.checkout.completed` | The guest paid and the stay is booked | `reservations`, `commissionCents` |
| `channel.checkout.failed` | Not booked; the guest isn't charged | `failureReason` |
| `channel.checkout.expired` | The guest didn't pay in time | |
| `channel.checkout.cancelled` | Abandoned before paying | |
| `channel.booking.cancelled` | A booking was cancelled, by anyone | `reservationID` |
| `channel.payment.refunded` | A refund reached the guest | Store `refundedCents`, the running total, so a repeat or late delivery can't count twice |
| `channel.test` | A test delivery from the setup | |

### Cancelling

- **`onseason.reservations.cancel(id)` cancels a booking.** The terms it was booked under decide the refund.
- **Cancelling again answers the same result,** so it is safe to repeat.
- **The money arrives later,** as `channel.payment.refunded`.

### Errors and retries

- **Catch by class.** Every error from a call extends `OnSeasonError`, with `status` and `details`, and `errorCode` when the API sends one (most refusals have none). The classes are:
  - `BadRequestError` (400)
  - `AuthenticationError` (401)
  - `PermissionError` (403)
  - `NotFoundError` (404)
  - `ConflictError` (409)
  - `RateLimitError` (429)
  - `ServerError` (5xx)
  - `ConnectionError` (no answer)
- **The SDK checks every request body before sending it.** A `RequestValidationError` means your code built a request the API would refuse, and nothing was sent. To check what a person typed, parse it first with the SDK's zod schemas from `@onseason/distribution-api-sdk/schemas` (`QuoteRequestSchema`, `CheckoutRequestSchema`, `WebhookEventSchema` and others), and show their messages.
- **Don't add your own retry loops.** The SDK already retries what is safe to repeat (reads, `checkouts.create` and `reservations.cancel`) after a network failure, a timeout, or a 408, 429, 500, 502, 503 or 504.
- **Guests see your own messages,** not OnSeason's raw error text.

### Names you will see

- **Types and errors:** import them from the package root (`Quote`, `CancellationTerms`, `PayAtPropertyCharge`, `Checkout`, `CheckoutDetails`, `CheckoutStatus`, `Listing`, `WebhookEvent`, ...). Never import from `dist/` or `generated` paths.
- **"Channel" is the API's wire name** for a distribution partner:
  - `channelID` is your partner ID;
  - the `/channels` routes are your settings;
  - event types start with `channel.`.

  Keep these names as they are. The SDK sends the key header itself. Read the signature header by its constant, `WEBHOOK_SIGNATURE_HEADER`.

## Going live

1. Use a production key, and `environment: 'PRODUCTION'`.
2. Run `npx @onseason/distribution-api-sdk setup --environment PRODUCTION` for the production webhook, events and secret. Staging's don't carry over. On PRODUCTION it asks once before changing anything.
3. Put `returnURL` and the webhook URL on https.
4. Run `npx @onseason/distribution-api-sdk check --environment PRODUCTION`. It exits 2 while something is missing, as `setup` does.
