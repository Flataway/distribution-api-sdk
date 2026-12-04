# OnSeason Distribution API SDK

TypeScript SDK for the **OnSeason Distribution API**: list the stays you can sell, price them, check guests out and manage your bookings, as an OnSeason distribution partner.

- Every route, with types made from the API's OpenAPI spec.
- Paging, retries for calls that are safe to repeat, and typed errors.
- `verifyWebhook()` to check that a delivery is OnSeason's.
- Zod schemas for checking your own forms and stored events.

Runs on your server: Node 22+, Bun, Deno, or edge runtimes with `fetch`.

The API's guides and reference: [developers.onseason.ai](https://developers.onseason.ai).

> Status: pre-release (0.x). The API may still change before 1.0.

## Install

```sh
npm install @onseason/distribution-api-sdk zod
```

```sh
pnpm add @onseason/distribution-api-sdk zod
```

```sh
yarn add @onseason/distribution-api-sdk zod
```

Node 22 or later. [Zod](https://zod.dev) 4 is a peer dependency: the SDK uses your copy, so its schemas work with yours.

## Quick start

```ts
import { OnSeason } from '@onseason/distribution-api-sdk';

const onseason = new OnSeason({
    apiKey: process.env.ONSEASON_API_KEY!,
    environment: 'STAGING', // the default; 'PRODUCTION' once you go live, with a production key
});

const { data: listings } = await onseason.listings.list({ limit: 20 });

const quote = await onseason.quotes.create({
    listingID: listings[0]!.id,
    checkInDate: '2027-04-01',
    checkOutDate: '2027-04-04',
    guests: 2,
});
console.log(quote.totalPrice, quote.currency);
```

Keep the key on your server. It can book stays and manage your keys, so the SDK refuses to run in a browser, a web worker or a React Native app.

## Setting up

Before going live: your webhook and the events it receives, its secret, your commission, and a test delivery. The SDK comes with a guided setup:

```sh
npx @onseason/distribution-api-sdk setup              # asks about each step; Enter keeps what you have
npx @onseason/distribution-api-sdk check              # the go-live check: key, webhook, listings
```

With pnpm or yarn: `pnpm dlx @onseason/distribution-api-sdk setup`, `yarn dlx @onseason/distribution-api-sdk setup`.

- **Your key** comes from `ONSEASON_API_KEY`, then your env file, or the setup asks for it (hidden). It calls STAGING unless you pass `--environment PRODUCTION`.
- **Your env file** (`.env.local` if you have one, else `.env`): the setup offers to save your key, the environment and a new webhook secret there, and warns if git doesn't ignore the file. A new secret is shown once, as soon as it's made, so it can't be lost; with `--dotenv` it's saved at once instead, and not shown.
- **Run it again any time.** Each step shows what is set now, and Enter keeps it: nothing changes unless you change it. Your webhook secret is replaced only if you say so.
- **On PRODUCTION**, the setup asks once, before it changes anything. If it stops midway, it says what it had already done.
- **In CI**, pass what to change as flags: `setup --webhook-url https://… --events all --commission 10 --dotenv .env --test --no-input`. It asks nothing then, on PRODUCTION too. Both `setup` and `check` exit with 2 when you're not ready yet, and 1 when they stop.

The same calls are in the SDK: `onseason.webhooks.create()`, `onseason.webhooks.update()`, `onseason.partner.update()`, `onseason.webhooks.sendTest()`, `onseason.partner.setup()`.

## Booking a stay

How you book depends on your payment method, which OnSeason sets: read `paymentMethod` from `onseason.partner.get()`.

- **`LINK`**, which most partners use: the guest pays on OnSeason's payment page. Book with `onseason.checkouts.create()`, below.
- **`EXTERNAL`**: you take the payment yourself, then book with `onseason.reservations.create()`, sending the quote's `quoteToken` with the stay and the guest. See [Book with a reservation](https://developers.onseason.ai/docs/guides/book-with-a-reservation).

Each method answers 403 to the other's booking call.

With `LINK`, start a checkout and send the guest to its payment page. The stay is booked a few seconds after the guest has paid:

```ts
const checkout = await onseason.checkouts.create({
    quoteToken: quote.quoteToken,
    guest: { firstName: 'Ada', lastName: 'Lovelace', email: 'ada@example.com' },
    reference: 'your-order-123', // sent again, even while the first is running, returns the same checkout
    returnURL: 'https://your-site.example/booking',
});

if (checkout.payment.url) redirect(checkout.payment.url); // absent once the checkout has ended
```

The guest comes back to `returnURL` with `?checkout=<id>`, and `&paid=1` if they paid. Read the result with `onseason.checkouts.get(id)`, or wait for the `channel.checkout.completed` webhook. A guest who comes back without paying left the payment page: release the dates with `onseason.checkouts.abandon(id)`.

## Webhooks

Verify every delivery against the **raw** request body before you trust it:

```ts
import {
    verifyWebhook,
    WEBHOOK_SIGNATURE_HEADER,
    type WebhookEvent,
    WebhookVerificationError,
} from '@onseason/distribution-api-sdk';

export async function POST(request: Request) {
    let event: WebhookEvent;
    try {
        event = await verifyWebhook({
            body: await request.text(),
            signature: request.headers.get(WEBHOOK_SIGNATURE_HEADER),
            secret: process.env.ONSEASON_WEBHOOK_SECRET!,
        });
    } catch (error) {
        if (error instanceof WebhookVerificationError) return new Response(null, { status: 400 });
        throw error;
    }

    switch (event.type) {
        case 'channel.checkout.completed':
            // event.data is typed for this event
            console.log('booked', event.data.reservations);
            break;
        case 'channel.booking.cancelled':
            console.log('cancelled', event.data.reservationID);
            break;
    }
    return new Response(null, { status: 204 });
}
```

`verifyWebhook` throws `WebhookVerificationError` for a missing, wrong or old signature: answer such a request with 400. A delivery can arrive more than once, so handle each event `id` once.

The body can be a string, an `ArrayBuffer` or a `Uint8Array` (a Node `Buffer` is one), as long as it is the raw body.

**After you rotate the secret**, pass both for a day: `secret: [newSecret, oldSecret]`. New deliveries are signed with the new secret at once, but OnSeason retries a delivery for up to about 17 hours with its first signature, so a retry of an earlier one still carries the old one.

## Paging

`list()` returns one page. `iterate()` goes through every page for you:

```ts
for await (const reservation of onseason.reservations.iterate({ status: 'CONFIRMED' })) {
    console.log(reservation.id);
}
```

`listings.iterate()` goes by name unless you pass `sort`, so a listing updated while you go through them isn't skipped or seen twice.

## Errors

Every error from a call extends `OnSeasonError`, with the HTTP `status`, validation `details`, and the API's `errorCode` when it sends one (most refusals have none: branch on the class):

| Error | When |
| --- | --- |
| `BadRequestError` | 400: the API refused the request; see `details` |
| `AuthenticationError` | 401: the key is missing, wrong or expired |
| `PermissionError` | 403: the key may not do this |
| `NotFoundError` | 404 |
| `ConflictError` | 409 |
| `RateLimitError` | 429 |
| `ServerError` | 5xx |
| `ConnectionError` | no answer, or the timeout passed |
| `RequestValidationError` | the SDK refused a request that doesn't match the spec; nothing was sent |

A mistake in the client's own options, such as a missing `apiKey`, throws a `TypeError` from `new OnSeason()`, before any call.

Calls that are safe to repeat (reads, cancelling a reservation, creating a checkout) are retried after a network failure, a timeout, or a 408, 429, 500, 502, 503 or 504, twice by default (`maxRetries`). The timeout (`timeoutMs`) covers reading the answer too.

## Options

| Option | Default | |
| --- | --- | --- |
| `apiKey` | required | Your API key. Each environment has its own keys |
| `environment` | `'STAGING'` | `'STAGING'` or `'PRODUCTION'`, exactly |
| `baseUrl` | | Another API address instead of an environment's, with or without `/api/v1`. Pass this or `environment`, not both |
| `timeoutMs` | `60000` | Per attempt |
| `maxRetries` | `2` | For calls that are safe to repeat |
| `validateRequests` | `true` | Check request bodies against the spec before sending |
| `fetch` | global `fetch` | A fetch to use instead |

Each method also takes `{ signal, timeoutMs }` as its last argument.

## Zod schemas

```ts
import { QuoteRequestSchema, WebhookEventSchema } from '@onseason/distribution-api-sdk/schemas';

const result = QuoteRequestSchema.safeParse(formValues);
```

They are [Zod](https://zod.dev) 4 schemas, with zod's English messages: use `.parse()` and `.safeParse()`, build on them with `.extend()`, `.pick()` and the rest, and get their types with `z.infer`. Your bundler keeps only the ones you import.

## Examples

- [`examples/headless`](https://github.com/Flataway/distribution-api-sdk/tree/main/examples/headless): your booking backend in Hono, for a site, an app, a booking bot or an AI agent: search, quote, book with a payment link, cancel, webhooks, with your own orders kept in step.
- [`examples/nextjs-site`](https://github.com/Flataway/distribution-api-sdk/tree/main/examples/nextjs-site): a booking site in Next.js, rendered on the server so search engines read it: search, a stay and its price, the payment page, the booking page the guest comes back to.

Each runs on its own key: copy its `.env.example` to `.env` (the site: `.env.local`). Run both with `pnpm examples` (the backend on :8787, the site on :3000).

## Coding agents

The SDK comes with an [agent skill](https://github.com/Flataway/distribution-api-sdk/blob/main/skills/onseason-distribution-api/SKILL.md): the booking flow and the rules agents most often get wrong, such as where the key may live, when a stay is really booked, money in cents and webhook signatures. Add it to your agent:

```sh
npx skills add Flataway/distribution-api-sdk
```

It's also inside the package, at `node_modules/@onseason/distribution-api-sdk/skills/onseason-distribution-api`: copy that folder into your agent's skills folder, such as `.claude/skills/` for Claude Code.

Agents also read the SDK's types: every method, type and field in `dist/index.d.ts` has a comment.

## Development

The types and route functions in `src/generated` are made from `spec/openapi.json` by [orval](https://orval.dev). Don't edit them by hand.

```sh
pnpm install
pnpm spec:pull <url-or-path>   # fetch the Distribution API spec (or set ONSEASON_SPEC_URL)
pnpm generate      # regenerate src/generated
pnpm type-check
pnpm test          # unit tests, no network
pnpm build
pnpm check:package  # the package as published: exports and types for ESM and CommonJS
pnpm smoke         # real calls with a partner key (see .env.example)
```

## Releasing

Versions come from [Changesets](https://changesets.dev):

1. With a change partners should know about, run `pnpm changeset`: pick patch or minor, and describe the change for SDK users.
2. On `main`, the Release workflow gathers the changesets into a release pull request, "Release @onseason/distribution-api-sdk <version>": the new version, CHANGELOG.md, and `VERSION` in the code.
3. Merging that pull request publishes to npm, with provenance, through npm trusted publishing (no npm token stored).

The first release is 0.1.0.

## License

MIT
