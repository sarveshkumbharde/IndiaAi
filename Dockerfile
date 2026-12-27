FROM node:22-bookworm-slim AS base
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
FROM base AS ui
WORKDIR /ui
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build
FROM base
WORKDIR /app
COPY backend/package*.json ./
COPY backend/prisma ./prisma
RUN npm ci
COPY backend/ ./
RUN npm run build
COPY --from=ui /ui/dist /web
ENV WEB_DIST=/web PORT=4000 API_HOST=0.0.0.0 NODE_ENV=production
USER node
EXPOSE 4000
CMD ["./node_modules/.bin/concurrently","-k","--success","first","npm:api","npm:worker"]
