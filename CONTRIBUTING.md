# Contributing

## Development setup

- Bun 1.3 or newer and Node 22 or newer (CI uses 24).
- A read token for the Clicks npm registry in your user `~/.npmrc`, as `//npm.dev.clickscloud.tech/:_authToken=...`. Never commit it.

```bash
bun install
cp .env.example .env
bun run dev
```

## Branches

There is one long-lived branch, `main`.

- Branch off `main` (for example `feat/...`, `fix/...`, `docs/...`) and open the pull request against `main`.
- Never push directly to `main`.
- A merge to `main` publishes and deploys nothing; copies made from the template start from `main`.

## Commits

- Conventional titles, `type(scope): summary`, 60 characters or fewer, no body, no co-author lines.
- Signed commits (GitHub must show "Verified").
- Small, one concern per commit.
- Never amend, rebase or force-push a pushed branch; add a follow-up commit. Resolve conflicts with a merge commit.

## Pull requests

- Description of one or two lines.
- Every check green, with the latest `main` merged in.
- Pull requests are squash merged; the branch is deleted automatically.

## Code

- JSDoc only; no other comments. Descriptive names.
- NestJS: use the official `@nestjs/*` packages before writing your own.
- Protocol handling belongs in `@clickscloud/integration-sdk`, not in the template.
- Developer docs: https://developers.dev.clickscloud.tech (sign-in required)

## Testing

- `bun run check` runs what CI runs. Add tests with the change.
