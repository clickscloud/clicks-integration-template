# Clicks integration template

A starting point for a Clicks integration: a service merchants find on the Clicks Integrations page, switch on with one click and open with single sign-on. Clicks sells your plans and calls your API to create, change, pause and delete a workspace per merchant; you push usage back.

Built on NestJS and Bun with `@clickscloud/integration-sdk`. The SDK handles the protocol: signature checks, the Open Service Broker routes, launch tokens and signed usage reports. You write your product's calls.

## Run it

```bash
bun install            # needs an npm.dev.clickscloud.tech read token in ~/.npmrc
bun run build
bun run conformance    # starts the integration and a fake Clicks, runs every check
```

`bun run conformance` runs `clicks-integration-test --fake-clicks` from `@clickscloud/integration-test-kit`. That is a local Clicks with its own test keys, a JWKS and a usage endpoint. Extra flags pass through, e.g. `bun run conformance --json`. CI runs the same command.

`bun run dev` starts the integration from source, reading `.env` (copy `.env.example`).

## Layout

| Path                | What it does                                                                                                                                        |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/product/`      | **Yours.** The `Product` class to implement, and `DemoProduct`, an in-memory stand-in. Swap the provider in `product.module.ts`.                    |
| `src/catalog/`      | Your service, plans, parameter schemas and meters. Ids never change once published.                                                                 |
| `src/osb/`          | `OsbService`: provision, update, deprovision, suspend and resume, bind and unbind against the store and your product. The SDK serves it at `/v2/*`. |
| `src/launch/`       | `POST /clicks/launch`: verifies the launch token, shows a paused page while suspended, then hands the member to your app.                           |
| `src/welcome/`      | The demo page a launch ends on. Remove it with `DemoProduct`.                                                                                       |
| `src/usage/`        | Collects your totals and reports them to Clicks on a schedule. `POST /clicks/usage/push` (signed) triggers a push.                                  |
| `src/store/`        | Postgres store (set `DATABASE_URL`), or a memory store for local runs.                                                                              |
| `src/health/`       | `GET /health` (terminus).                                                                                                                           |
| `src/config/`       | Environment, validated with zod at boot.                                                                                                            |
| `src/app.module.ts` | Wires it together with `ClicksIntegrationModule.forRootAsync`.                                                                                      |

The app logs JSON with pino and never logs signatures, tokens or bodies. It shuts down cleanly on SIGTERM.

## Make it yours

1. Implement `Product` in `src/product/`, then register your class in `product.module.ts`. Every method must be safe to repeat. Throw `RefusedChangeError` to refuse a plan change and `RefusedRequestError` to refuse a bad request.
2. Edit `src/catalog/catalog.ts`: your service name (a lowercase slug), plans, schemas and meters. Generate new uuids for the service and plan ids.
3. Run `bun run conformance` until it is green. Then register your dev URL and public key with Clicks.

## Configuration

See `.env.example`. `PUBLIC_URL`'s host and `CLICKS_ENVIRONMENT` go into every signature, and are never read from a request. Without `DATABASE_URL`, state is kept in memory, so use that for local runs only. Use a different key and key id for dev and production.

## Checks

`bun run check` runs Prettier, ESLint, type-checking, knip, the tests with coverage, the build and conformance, the same steps as CI.

The wire format is Open Service Broker API 2.17 plus the Clicks profile.
