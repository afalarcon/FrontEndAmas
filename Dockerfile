FROM node:26.15.1-alpine AS build
WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY . .
RUN npm run build -- --no-progress

FROM nginx:1.30.9-alpine

ENV AMAS_API_BASE_URL=https://apinet.amaslohaceposible.com/api/v1
ENV AMAS_WHATSAPP_NUMBER=573233550913

COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist/landing-amas/browser /usr/share/nginx/html

RUN printf '%s\n' \
  '#!/bin/sh' \
  'set -eu' \
  'cat > /usr/share/nginx/html/runtime-config.js <<EOF' \
  'window.__AMAS_API_BASE_URL__="${AMAS_API_BASE_URL}";' \
  'window.__AMAS_WHATSAPP_NUMBER__="${AMAS_WHATSAPP_NUMBER}";' \
  'EOF' \
  > /docker-entrypoint.d/99-amas-runtime-config.sh \
  && chmod +x /docker-entrypoint.d/99-amas-runtime-config.sh
