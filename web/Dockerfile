# Built from the repo root: docker build -f web/Dockerfile .  (compose sets the context)
FROM node:24.23.0-alpine3.25@sha256:c20202e30389495313c0525dea9595a486ff2b09dda6bdf40bf95706e2498a54 AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY backend/package.json backend/
COPY frontend/package.json frontend/
COPY mock-pay/package.json mock-pay/
COPY shared/package.json shared/
RUN npm ci --ignore-scripts -w frontend -w shared
COPY tsconfig.base.json ./
COPY shared/src/ shared/src/
COPY frontend/index.html frontend/tsconfig.json frontend/vite.config.ts frontend/
COPY frontend/src/ frontend/src/
RUN npm run build -w frontend

FROM caddy:2.11.9-alpine@sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0
# Caddy writes its autosave and state under XDG_*; point them at directories the user owns.
ENV XDG_CONFIG_HOME=/home/web/.config XDG_DATA_HOME=/home/web/.local/share
RUN adduser -D -u 10001 web \
    && mkdir -p /home/web/.config /home/web/.local/share \
    && chown -R web:web /home/web
COPY web/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/frontend/dist /srv
USER web
EXPOSE 5173
