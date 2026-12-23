# syntax=docker/dockerfile:1
# docker build --secret id=npmrc,src=$HOME/.npmrc -t my-clicks-integration .
# The npmrc secret (a Clicks npm registry read token for @clickscloud) is mounted for the install only.
ARG BUN_IMAGE=oven/bun:1.4.5-alpine@sha256:da816670775f4c2b4e990b6b1847cf5540dcdc721a42033dd331ce7a88ba6a3b

FROM ${BUN_IMAGE} AS build
WORKDIR /app
COPY package.json bun.lock .npmrc ./
RUN --mount=type=secret,id=npmrc,target=/root/.npmrc bun install --frozen-lockfile
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN bun run build
RUN --mount=type=secret,id=npmrc,target=/root/.npmrc rm -rf node_modules && bun install --frozen-lockfile --production

FROM ${BUN_IMAGE} AS runner
WORKDIR /app
RUN addgroup --system --gid 1001 app && adduser --system --uid 1001 --ingroup app app
COPY --from=build --chown=app:app /app/node_modules ./node_modules
COPY --from=build --chown=app:app /app/dist ./dist
COPY --chown=app:app package.json ./
USER app
ENV NODE_ENV=production PORT=8080
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s CMD wget -qO- "http://127.0.0.1:${PORT}/health" >/dev/null || exit 1
STOPSIGNAL SIGTERM
CMD ["bun", "dist/main.js"]
