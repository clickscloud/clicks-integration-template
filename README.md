# Clicks integration template

A starting point for a Clicks integration: a service merchants find on the Clicks Integrations page, switch on with one click and open with single sign-on. Clicks sells your plans and calls your API to create, change, pause and delete a workspace per merchant; you push usage back.

Built on NestJS and Bun with [`@clickscloud/integration-sdk`](https://developers.dev.clickscloud.tech/docs/sdk). The SDK handles the protocol: signature checks, the Open Service Broker routes, launch tokens and signed usage reports. You write your product's calls. The wire format is Open Service Broker API 2.17 plus the Clicks profile.

Developer docs: https://developers.dev.clickscloud.tech (sign-in required)

## Quick start

Needs Bun 1.3 or newer and Node 22 or newer. The `@clickscloud/integration-*` packages install from the Clicks npm registry (`.npmrc`) with no token.

```bash
bun install
bun run build
bun run conformance    # starts the integration and a fake Clicks, runs every check
```

`bun run conformance` runs `clicks-integration-test --fake-clicks` from `@clickscloud/integration-test-kit`: a local Clicks with its own test keys, a JWKS and a usage endpoint. Extra flags pass through, for example `bun run conformance --json`. CI runs the same command. It uses ports 31800 (integration, `APP_PORT` to change) and 31900 (fake Clicks, `FAKE_PORT` to change).

`bun run dev` starts the integration from source, reading `.env` (copy `.env.example`). It listens on `PORT` (31800 in the example).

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
2. Edit `src/catalog/catalog.ts`: plans, schemas and meters. The service is named after APP_SLUG, so it is unique across Clicks. Generate new uuids for the service and plan ids.
3. Run `bun run conformance` until it is green. Then register your dev URL and public key with Clicks.

## Scripts

| Command                                             | Does                                                                                                    |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `bun run dev`                                       | Run from source with reload, reading `.env`                                                             |
| `bun run build`                                     | Compile to `dist/`                                                                                      |
| `bun run start`                                     | Run the build                                                                                           |
| `bun run test` / `bun run coverage`                 | Vitest, without or with coverage                                                                        |
| `bun run typecheck`, `bun run lint`, `bun run knip` | Static checks                                                                                           |
| `bun run format` / `bun run format:check`           | Prettier write or check                                                                                 |
| `bun run conformance`                               | Conformance run against a fake Clicks                                                                   |
| `bun run check`                                     | Prettier, ESLint, type-checking, knip, tests with coverage, build and conformance, the same steps as CI |

## Environment variables

Validated at boot by `src/config/env.schema.ts`; `.env.example` has a local set.

Required: `PUBLIC_URL`, `APP_URL`, `CLICKS_ENVIRONMENT`, `CLICKS_API_URL`, `APP_KEY_ID`, `APP_SIGNING_KEY`, `DATA_KEY`.

Optional: `PORT`, `APP_SLUG`, `CLICKS_ISSUER`, `CLICKS_CALLBACK_HOST`, `DATABASE_URL`, `USAGE_PUSH_INTERVAL_MINUTES`, `ALLOW_INSECURE`, `LOG_LEVEL`.

`PUBLIC_URL`'s host and `CLICKS_ENVIRONMENT` go into every signature, and are never read from a request. Without `DATABASE_URL`, state is kept in memory, so use that for local runs only. Use a different key and key id for dev and production.

## Deploy

This repository publishes and deploys nothing. CI checks every pull request and push to `main`; a copy of the template is deployed by its owner from the `Dockerfile`:

```bash
docker build --secret id=npmrc,src=$HOME/.npmrc -t my-clicks-integration .
```

The image listens on port 8080 and has a health check on `GET /health`.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).
