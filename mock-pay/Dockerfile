# Built from the repo root: docker build -f mock-pay/Dockerfile .  (compose sets the context)
FROM node:24.23.0-alpine3.25@sha256:c20202e30389495313c0525dea9595a486ff2b09dda6bdf40bf95706e2498a54 AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY backend/package.json backend/
COPY frontend/package.json frontend/
COPY mock-pay/package.json mock-pay/
COPY shared/package.json shared/
RUN npm ci --ignore-scripts --omit=dev -w mock-pay -w shared

FROM node:24.23.0-alpine3.25@sha256:c20202e30389495313c0525dea9595a486ff2b09dda6bdf40bf95706e2498a54 AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY --from=deps /app/node_modules node_modules
COPY package.json ./
COPY mock-pay/package.json mock-pay/
COPY shared/package.json shared/
COPY shared/src/ shared/src/
COPY mock-pay/src/ mock-pay/src/
USER node
EXPOSE 8081
CMD ["node", "--import", "tsx", "mock-pay/src/server.ts"]
