# Clicks Integration template

A starting point for a Clicks Integration: a service Clicks merchants find on the Integrations page, switch on with one click, and open with single sign-on. Clicks sells your plans and calls your API to create, change, pause and delete a workspace per merchant; you push usage back.

This template implements the whole contract. You replace one file, `src/product.ts`, with your own product's calls. The catalogue in `src/catalog.ts` describes your plans.

## Run it

```bash
bun install          # needs a read token for @clickscloud in ~/.npmrc
bun run build
bun run conformance      # starts the integration and a fake Clicks, runs every check
```

`bun run conformance` uses `@clickscloud/integration-test-kit` (`clicks-integration-test --fake-clicks`): a local Clicks with its own test keys, a JWKS and a usage endpoint. Pass extra options through, for example `bun run conformance --json`. CI runs the same command.

## What is here

| File | What it does |
|---|---|
| `src/catalog.ts` | Your service, plans, parameter schemas and meters. Ids never change once published. |
| `src/product.ts` | **Yours.** `Product` interface and a `DemoProduct` stand-in (in-memory). |
| `src/osb.ts` | Provision, update, deprovision, fetch, last operation, suspend and resume, bind and unbind. |
| `src/launch.ts` | The launch page: verifies the launch token, shows a paused page while suspended, hands the member to your integration. |
| `src/usage.ts` | Signed usage push to Clicks, plus `POST /clicks/usage/push` to trigger one. |
| `src/store/` | Memory store, and Postgres store (set `DATABASE_URL`). |
| `src/server.ts` | Routes, request identity echo, signature check on every call. |
| `Dockerfile` | A production image. |

Signing and verifying come from `@clickscloud/integration-sdk` (signature v2, the Clicks JWKS, launch tokens, schemas, test vectors).

## Make it yours

1. Replace `DemoProduct` in `src/product.ts`; every method must be safe to repeat. Refuse a plan change with `RefusedChange`, a bad request with `RefusedRequest`.
2. Edit `src/catalog.ts`: your service name (a lowercase slug), plans, schemas and meters. Generate new uuids for the service and plan ids.
3. Run `bun run conformance` until it is green, then register your dev URL and public key with Clicks.

## Configuration

See `.env.example`. `CLICKS_ENVIRONMENT` and your public host go into every signature and are never read from a request. Without `DATABASE_URL` state is kept in memory (local runs only). Use a different key and `kid` for dev and production.

Technical reference: the wire format is Open Service Broker API 2.17 plus the Clicks profile.
