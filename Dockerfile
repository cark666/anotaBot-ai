FROM node:22-bookworm-slim

ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
ENV PORT=3000

RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates sqlite3 \
  && rm -rf /var/lib/apt/lists/*
RUN npm install -g pnpm@12.4.2

WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/api/prisma apps/api/prisma
COPY apps/web/package.json apps/web/package.json
COPY packages/shared/package.json packages/shared/package.json

RUN pnpm install --frozen-lockfile

COPY . .

RUN pnpm --filter @anotabot/web build \
  && pnpm --filter @anotabot/api exec prisma generate \
  && mkdir -p /data \
  && chown -R node:node /app /data

ENV NODE_ENV=production
ENV WEB_DIST_PATH=/app/apps/web/dist/web/browser

USER node

EXPOSE 3000

CMD ["sh", "apps/api/docker-entrypoint.sh"]
