# ── Build stage ─────────────────────────────────────────────────────
FROM node:20-alpine AS builder

WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev

# ── Runtime stage ────────────────────────────────────────────────────
FROM node:20-alpine

LABEL org.opencontainers.image.title="NETPULSE"
LABEL org.opencontainers.image.description="Open-source self-hosted internet speed test"
LABEL org.opencontainers.image.licenses="MIT"

# Non-root user for security
RUN addgroup -S netpulse && adduser -S netpulse -G netpulse

WORKDIR /app
COPY --from=builder /app/node_modules ./node_modules
COPY package.json ./
COPY src/  ./src/
COPY public/ ./public/

# Drop privileges
USER netpulse

EXPOSE 3000
ENV NODE_ENV=production \
    PORT=3000 \
    HOST=0.0.0.0

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://localhost:3000/health || exit 1

CMD ["node", "src/server.js"]
