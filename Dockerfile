# syntax=docker/dockerfile:1
# docker build --secret id=npmrc,src=$HOME/.npmrc -t my-clicks-integration .
# The npmrc secret (a GitHub Packages read token for @clickscloud) is mounted for the install only.
FROM oven/bun:1-alpine AS build
WORKDIR /app
COPY package.json bun.lock .npmrc ./
RUN --mount=type=secret,id=npmrc,target=/root/.npmrc bun install --frozen-lockfile
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN bun run build
RUN --mount=type=secret,id=npmrc,target=/root/.npmrc rm -rf node_modules && bun install --frozen-lockfile --production

FROM oven/bun:1-alpine AS runner
WORKDIR /app
RUN addgroup --system --gid 1001 nodejs && adduser --system --uid 1001 app
COPY --from=build --chown=app:nodejs /app/node_modules ./node_modules
COPY --from=build --chown=app:nodejs /app/dist ./dist
COPY --chown=app:nodejs package.json ./
USER app
ENV NODE_ENV=production PORT=8080
EXPOSE 8080
CMD ["bun", "dist/main.js"]
