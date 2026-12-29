# Contributing

## Development setup

- Bun 1.3 or newer and Node 22 or newer (CI uses 24).
- No registry token: the `@clickscloud/integration-*` packages install from the Clicks npm registry (`.npmrc`) anonymously.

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

## Code style

ESLint enforces it (`bun run lint`) through `eslint/clicks-style.mjs`, built on [`eslint-config-airbnb-extended`](https://github.com/NishargShah/eslint-config-airbnb-extended), with no baseline of suppressed problems:

- Airbnb JavaScript style guide. No clever one-liners, nested ternaries or ternaries that pick property names.
- Each feature folder exposes its API through `index.ts`; other folders import that barrel, and there are no import cycles.
- Components and types are `PascalCase`, hooks `useX`, `UPPER_SNAKE` only for true constants, one exported component per file.
- Files and folders are kebab-case.
- Comments are JSDoc only. Each `eslint-disable` states why.

## Testing

- `bun run check` runs what CI runs. Add tests with the change.
