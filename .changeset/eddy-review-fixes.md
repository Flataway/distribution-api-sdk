---
'@onseason/distribution-api-sdk': minor
---

From a review of the SDK:

- `verifyWebhook` takes several secrets: after you rotate yours, pass `[newSecret, oldSecret]` for a day, because retries of earlier deliveries keep the old signature. The body can also be an `ArrayBuffer`.
- `setup` exits with 2 when the go-live check fails, as `check` does.
- On PRODUCTION, `setup` in a terminal asks once before it changes anything. With `--no-input` it still applies the flags without asking.
- `setup` keeps a new webhook secret safe: it's saved at once with `--dotenv`, or shown at once, before anything else can fail. If setup stops midway, it says what it had already done.
- `--commission` refuses an empty or non-numeric value instead of setting 0%, and an unknown flag gets a one-line error.
- `listings.iterate()` goes by name unless you pass `sort`, so a listing updated while you go through them isn't skipped or seen twice.
- Cancelling a call with its `signal` also ends its wait for a retry.
- The browser guard no longer throws under jsdom, and now throws in a web worker and React Native.
- The README and the agent skill book by payment method, and the examples book one order per quote, never move an order backwards on a late event, and say where your sign-in goes.
