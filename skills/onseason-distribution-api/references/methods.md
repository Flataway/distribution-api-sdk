# Methods and routes

Every SDK method calls exactly one route. Arguments are typed: hover a method, or read its comment in `dist/index.d.ts`, for the fields.

"Retried" means the SDK repeats the call after a network failure, a timeout, or a 408, 429, 500, 502, 503 or 504 (`maxRetries`, 2 by default). Every method also takes `{ signal, timeoutMs }` as its last argument.

## Stays

| Method | Route | Retried | Notes |
| --- | --- | --- | --- |
| `listings.list(params?)` | `GET /listing` | yes | One page of the listings you can sell |
| `listings.iterate(params?)` | | yes | Every listing, by name unless you pass `sort` |
| `listings.get(id, params?)` | `GET /listing/{id}` | yes | Photos, rooms, house rules |
| `listings.units(id, params?)` | `GET /listing/{id}/units` | yes | A multi-unit listing's units |
| `listings.locations(params?)` | `GET /listing/locations` | yes | The places your listings are in |
| `availability.get(listingID, params?)` | `GET /availability/{listingID}` | yes | One page of the day-by-day calendar |
| `availability.iterate(listingID, params?)` | | yes | The whole calendar |
| `availability.units(listingID, params)` | `GET /availability/{listingID}/available-units` | yes | Units free for a stay |
| `search.query(params?)` | `GET /search` | yes | One page of results; with dates, only stays free then |
| `search.iterate(params?)` | | yes | Every result |
| `search.byIds(body)` | `POST /search/ids` | yes | Search within listings you name |
| `reviews.list(listingId, params?)` | `GET /reviews/listing/{listingId}` | yes | |
| `reviews.iterate(listingId, params?)` | | yes | |

## Booking

| Method | Route | Retried | Notes |
| --- | --- | --- | --- |
| `quotes.create(body, params?)` | `POST /quote` | no | The price, the terms, and the `quoteToken` that books it |
| `checkouts.create(body)` | `POST /checkout` | yes | With `reference`, a repeat answers the same checkout |
| `checkouts.get(id)` | `GET /checkout/{id}` | yes | Status, and the bookings once `completed` |
| `checkouts.abandon(id, body?)` | `POST /checkout/{id}/abandon` | no | Frees the dates of a checkout not paid yet |
| `reservations.list(params?)` | `GET /reservation` | yes | Newest first |
| `reservations.iterate(params?)` | | yes | |
| `reservations.get(id, params?)` | `GET /reservation/{id}` | yes | |
| `reservations.cancel(id, params?)` | `DELETE /reservation/{id}` | yes | A repeat answers the same cancellation |
| `reservations.create(body)` | `POST /reservation` | no | For payment method `EXTERNAL`. With `LINK` it answers 403: book with `checkouts.create` |

## Your account

| Method | Route | Retried | Notes |
| --- | --- | --- | --- |
| `partner.get()` | `GET /channels` | yes | Your commission and the most you may set |
| `partner.update(body)` | `PUT /channels` | yes | Sets your commission |
| `partner.setup()` | `GET /channels/setup` | yes | What's left before going live |
| `partner.ledger(params?)` | `GET /channels/ledger` | yes | Your commission ledger |
| `webhooks.get()` | `GET /outgoing-webhooks` | yes | |
| `webhooks.create(body)` | `POST /outgoing-webhooks` | no | Shows the signing secret once |
| `webhooks.update(body)` | `PATCH /outgoing-webhooks` | yes | URL or events |
| `webhooks.delete()` | `DELETE /outgoing-webhooks` | no | Events not delivered yet are dropped |
| `webhooks.rotateSecret()` | `POST /outgoing-webhooks/secret` | no | New deliveries are signed with the new secret at once. Retries of earlier ones keep the old signature for up to a day: verify with both secrets until then |
| `webhooks.sendTest()` | `POST /outgoing-webhooks/test` | no | A signed `channel.test` event |
| `apiKeys.list()` | `GET /api-key` | yes | Without secrets |
| `apiKeys.create(body)` | `POST /api-key` | no | Shows the secret once |
| `apiKeys.delete(id)` | `DELETE /api-key/{id}` | no | A key can't delete itself |

Routes are under `/api/v1`. The `/channels` paths are the API's names for your partner settings.
