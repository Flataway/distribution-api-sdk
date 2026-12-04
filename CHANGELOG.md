# @onseason/distribution-api-sdk

## 0.2.0

### Minor Changes

- 6644f1e: From a review of the SDK:
  
  - `verifyWebhook` takes several secrets: after you rotate yours, pass `[newSecret, oldSecret]` for a day, because retries of earlier deliveries keep the old signature. The body can also be an `ArrayBuffer`.
  - `setup` exits with 2 when the go-live check fails, as `check` does.
  - On PRODUCTION, `setup` in a terminal asks once before it changes anything. With `--no-input` it still applies the flags without asking.
  - `setup` keeps a new webhook secret safe: it's saved at once with `--dotenv`, or shown at once, before anything else can fail. If setup stops midway, it says what it had already done.
  - `--commission` refuses an empty or non-numeric value instead of setting 0%, and an unknown flag gets a one-line error.
  - `listings.iterate()` goes by name unless you pass `sort`, so a listing updated while you go through them isn't skipped or seen twice.
  - Cancelling a call with its `signal` also ends its wait for a retry.
  - The browser guard no longer throws under jsdom, and now throws in a web worker and React Native.
  - The README and the agent skill book by payment method, and the examples book one order per quote, never move an order backwards on a late event, and say where your sign-in goes.

### Patch Changes

- 7155ce9: The latest API spec:
  
  - `checkouts.create()` sent again while the first call is still running now waits for it and answers the same checkout. If the first is still running after 30 seconds, the repeat throws `ConflictError` (409); send it again a few seconds later.
  - The descriptions of a quote's `deposit`, a search result's `totalPrice`, and replacing your webhook secret are clearer.

## 0.1.3

### Patch Changes

- 0a272c2: Security fix: IDs are now encoded in the request path. Before, an ID such as `../reservation` reached another route with your API key, so a server that passes a visitor's input as an ID (for example `/stays/:id`) let anyone read your bookings. An ID that is empty, `.` or `..` now throws `RequestValidationError`, and nothing is sent. Update now.

## 0.1.2

### Patch Changes

- afade58: From a first partner's trial run:
  
  - The agent skill no longer tells agents to ignore the `EXTERNAL` payment method: it reads `paymentMethod` first, and books with `checkouts.create` for `LINK` and `reservations.create` for `EXTERNAL`.
  - Code examples start on `STAGING`.
  - The README and the skill link to the docs at developers.onseason.ai, and the README's links to the examples and the skill work outside GitHub.
  - `errorCode` is there only when the API sends one, and a mistake in `new OnSeason()`'s options throws a `TypeError` before any call.
  - `check` and `setup` no longer say "Ready to go live." on staging, where a pass means only that your settings are complete: they point to testing and certification instead.

## 0.1.1

### Patch Changes

- cc89012: Published from GitHub Actions through npm trusted publishing, with a provenance statement that ties the package to this repository's release workflow. No code changes from 0.1.0.

## 0.1.0

### Minor Changes

- e796458: The first release of the OnSeason Distribution API SDK: every route of the Distribution API with typed requests and answers, paging, retries for calls that are safe to repeat, typed errors, `verifyWebhook()`, zod schemas, a guided setup (`npx @onseason/distribution-api-sdk setup`), and an agent skill for coding agents.
