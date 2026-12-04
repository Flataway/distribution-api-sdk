# @onseason/distribution-api-sdk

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
