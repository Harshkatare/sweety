FROM node:22-slim AS builder

ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"

RUN npm install -g pnpm@10.17.0

WORKDIR /workspace

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY backend/package.json ./backend/package.json
COPY frontend/package.json ./frontend/package.json

RUN pnpm install --frozen-lockfile --filter @sweety/backend...

COPY backend ./backend

RUN pnpm --filter @sweety/backend build \
  && pnpm --filter @sweety/backend --prod deploy --legacy /prod/backend

FROM builder AS migrator
WORKDIR /workspace

FROM node:22-slim AS runner

WORKDIR /app

COPY --from=builder --chown=node:node /prod/backend /app

USER node
EXPOSE 4000

CMD ["node", "dist/server.js"]
