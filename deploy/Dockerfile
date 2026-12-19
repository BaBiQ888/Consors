FROM node:22.22.0-bookworm-slim AS dependencies
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund

FROM node:22.22.0-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production
COPY --from=dependencies /app/node_modules ./node_modules
COPY package.json ./
COPY backend ./backend
COPY server/start.mjs ./server/start.mjs
COPY shared ./shared
COPY deploy/start-station.sh deploy/health.mjs ./deploy/
COPY Consors.html ./
USER node
CMD ["sh", "deploy/start-station.sh"]
