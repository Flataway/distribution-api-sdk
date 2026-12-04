# Working on this repository

The TypeScript SDK for the OnSeason Distribution API, published as `@onseason/distribution-api-sdk`. Distribution partners use it to sell stays listed on OnSeason. This file is for anyone changing the SDK, people and coding agents alike. Partners building with it get the skill in `skills/onseason-distribution-api` instead.

## Layout

| Path | What it holds |
| --- | --- |
| `spec/openapi.json` | The Distribution API's OpenAPI spec. Everything starts here |
| `src/generated/` | Types, route functions and zod schemas made from the spec by orval. **Never edit by hand** |
| `src/resources.ts` | The SDK's methods, one class per area. The only code that calls `src/generated` |
| `src/client.ts` | `new OnSeason()`: options, environments, the browser guard |
| `src/core/` | Calls, retries, paging, errors, the version |
| `src/types.ts`, `src/schemas.ts` | The public type and schema names, renamed from the generated ones |
| `src/webhooks.ts` | `verifyWebhook()` |
| `src/cli.ts`, `src/cli/` | `npx @onseason/distribution-api-sdk setup` and `check` |
| `test/` | Vitest, no network |
| `examples/` | `headless` (a Hono backend) and `nextjs-site`, on the built SDK |
| `skills/` | The agent skill shipped to partners in the package |

## Commands

```sh
pnpm install
pnpm generate        # src/generated from spec/openapi.json
pnpm type-check
pnpm test            # unit tests, no network
pnpm build           # dist/, ESM and CommonJS
pnpm check:package   # exports and types as published
pnpm smoke           # real calls with a partner key from .env (STAGING by default)
```

CI runs `check:generated` (the generated code matches the spec), `type-check`, `test`, `build` and `check:package`. Run them before you push.

## When the spec changes

The Update spec workflow pulls the partner spec from Zepl's main branch every day (with the `ZEPL_SPEC_TOKEN` secret) and opens a pull request. Release a change once production has it. For a new or changed route:

1. Run `pnpm generate`. Never patch `src/generated`.
2. Add or change the method in `src/resources.ts`:
   - Name it for what the partner does (`checkouts.abandon`, not `postCheckoutIdAbandon`).
   - Its comment says what it does and ends with the route.
   - Pass `true` to `core.options()` only when repeating the call can't do anything twice: reads, and writes the API answers the same way when they're repeated. Otherwise pass `false`.
   - Check every request body with `core.check(<GeneratedZodBody>, body, '<what it is>')`.
   - Lists get `iterate()` through `paginate()`.
3. Give any new type or schema partners need a name in `src/types.ts` or `src/schemas.ts`. Never re-export from `src/generated` directly.
4. Update the README and the skill (`skills/onseason-distribution-api/SKILL.md` and its `references/`) if partners would do anything differently. The code in `references/patterns.md` must still type-check against the built SDK.
5. Add a changeset.

## Rules

- **Wording.** Partners are "distribution partners", or just "you", never "channels". The API's wire names stay as they are: `/channels` paths, `channel.*` event types, the `x-calry-api-key` and `x-zepl-signature-webhook` headers.
- **Payment.** A partner has one payment method, set by OnSeason, and `partner.get()` answers it as `paymentMethod`. With `LINK`, the guest pays on OnSeason's payment page: quote, then `checkouts.create`, then payment. With `EXTERNAL`, the partner takes the payment and books with `reservations.create`. Each one answers 403 to the other's booking call. The examples book with `LINK`, the way most partners do. The skill and the README say to read `paymentMethod` first. Never present the method as a choice the partner makes.
- **The SDK runs on the server.** Keep the browser guard. Never add anything that puts a key into a browser.
- **Zod is a peer dependency** (`^4`), so the SDK uses the partner's copy and its schemas work with theirs. Use full zod, never `zod/mini`, and never move it to `dependencies`.
- **No new runtime dependencies** without a good reason. The package has none today.
- **Secrets.** `.env` is ignored by git. Never commit a key or a webhook secret, never print one, and never put one in a test.
- **Tests** go in `test/` and run without a network: pass a fake `fetch` (see `test/helpers.ts`).

## Changesets and releases

- Every change partners can notice gets a changeset: run `pnpm changeset`, pick patch or minor (0.x: minor for anything that breaks), and describe the change for partners.
- Never edit `CHANGELOG.md`, the version in `package.json` or `src/core/version.ts` by hand. The Release workflow does all three in its release pull request ("Release @onseason/distribution-api-sdk <version>"), and merging that pull request publishes to npm.
