---
'@onseason/distribution-api-sdk': patch
---

Docs only, from a first partner's trial run:

- The agent skill no longer tells agents to ignore the `EXTERNAL` payment method: it reads `paymentMethod` first, and books with `checkouts.create` for `LINK` and `reservations.create` for `EXTERNAL`.
- Code examples start on `STAGING`.
- The README and the skill link to the docs at developers.onseason.ai, and the README's links to the examples and the skill work outside GitHub.
- `errorCode` is there only when the API sends one, and a mistake in `new OnSeason()`'s options throws a `TypeError` before any call.
- `check` and `setup` no longer say "Ready to go live." on staging, where a pass means only that your settings are complete: they point to testing and certification instead.
