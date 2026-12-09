# Built from the repo root: docker build -f backend/Dockerfile .  (compose sets the context)
# Stages: deps -> build -> migrate -> test, and runtime-src + runtime-deps -> runtime (the last stage, the default target).
FROM node:24.23.0-alpine3.25@sha256:c20202e30389495313c0525dea9595a486ff2b09dda6bdf40bf95706e2498a54 AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY backend/package.json backend/
COPY frontend/package.json frontend/
COPY mock-pay/package.json mock-pay/
COPY shared/package.json shared/
# Scripts are off, so the Prisma engines are fetched here at build time (as root), never at run time.
RUN npm ci --ignore-scripts && npm rebuild prisma @prisma/engines

FROM deps AS build
COPY tsconfig.base.json ./
COPY shared/ shared/
COPY backend/ backend/
# No compile step (D49); the generated client lands in backend/src/generated/ (kept out of the context).
RUN cd backend && npx prisma generate

# Dev dependencies, the prisma CLI, the engines and the generated client are all present.
FROM build AS migrate
ENV NODE_ENV=production
WORKDIR /app/backend
USER node
CMD ["sh", "-c", "npm run db:migrate && npm run db:seed"]

# The proof tests (D25): `npm run test:proof` from the repo root, against the running stack.
FROM build AS test
COPY vitest.config.ts ./
# Vite writes its transient config bundle next to vitest.config.ts and its cache under node_modules/.vite.
RUN mkdir -p node_modules/.vite && chown node /app node_modules/.vite
WORKDIR /app
USER node
CMD ["npm", "run", "test:proof"]

# Runtime sources: the build stage's src without colocated tests.
FROM build AS runtime-src
RUN find backend/src \( -name '*.test.ts' -o -type d \( -name integration -o -name unit \) \) -prune -exec rm -rf {} +

FROM node:24.23.0-alpine3.25@sha256:c20202e30389495313c0525dea9595a486ff2b09dda6bdf40bf95706e2498a54 AS runtime-deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY backend/package.json backend/
COPY frontend/package.json frontend/
COPY mock-pay/package.json mock-pay/
COPY shared/package.json shared/
RUN npm ci --omit=dev --ignore-scripts -w backend -w shared

FROM node:24.23.0-alpine3.25@sha256:c20202e30389495313c0525dea9595a486ff2b09dda6bdf40bf95706e2498a54 AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY --from=runtime-deps /app/node_modules node_modules
COPY package.json tsconfig.base.json ./
COPY backend/package.json backend/tsconfig.json backend/
COPY shared/package.json shared/
COPY shared/src/ shared/src/
COPY --from=runtime-src /app/backend/src backend/src
USER node
EXPOSE 8080
CMD ["node", "--import", "tsx", "backend/src/server.ts"]
