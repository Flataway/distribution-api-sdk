---
'@onseason/distribution-api-sdk': patch
---

The latest API spec:

- `checkouts.create()` sent again while the first call is still running now waits for it and answers the same checkout. If the first is still running after 30 seconds, the repeat throws `ConflictError` (409); send it again a few seconds later.
- The descriptions of a quote's `deposit`, a search result's `totalPrice`, and replacing your webhook secret are clearer.
