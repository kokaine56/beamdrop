# ─── Stage 1: Build ─────────────────────────────────────────────────────────
FROM node:20-alpine AS builder

WORKDIR /app

# Copy package manifests
COPY package.json package-lock.json* ./
COPY packages/protocol/package.json ./packages/protocol/
COPY apps/signaling/package.json ./apps/signaling/
COPY apps/web/package.json ./apps/web/

# Install all dependencies (including devDependencies for build)
RUN npm install

# Copy source code and config files
COPY tsconfig.base.json ./
COPY packages/protocol/ ./packages/protocol/
COPY apps/signaling/ ./apps/signaling/
COPY apps/web/ ./apps/web/

# Build all packages & apps
RUN npm run build

# ─── Stage 2: Production Runtime ───────────────────────────────────────────
FROM node:20-alpine AS runner

# Install nginx
RUN apk add --no-cache nginx

WORKDIR /app

# Set production environment
ENV NODE_ENV=production
ENV PORT=3001
ENV HOST=127.0.0.1

# Copy root package for workspaces resolution
COPY package.json ./
COPY packages/protocol/package.json ./packages/protocol/
COPY apps/signaling/package.json ./apps/signaling/

# Install only production dependencies
RUN npm install --omit=dev

# Copy built artifacts
COPY --from=builder /app/packages/protocol/dist ./packages/protocol/dist
COPY --from=builder /app/apps/signaling/dist ./apps/signaling/dist
COPY --from=builder /app/apps/web/dist /usr/share/nginx/html

# Configure Nginx
COPY nginx.conf /etc/nginx/http.d/default.conf
RUN mkdir -p /run/nginx

# Copy and setup entrypoint
COPY docker-entrypoint.sh /app/docker-entrypoint.sh
RUN chmod +x /app/docker-entrypoint.sh

# Expose HTTP port
EXPOSE 80

# Healthcheck
HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD wget --no-verbose --tries=1 --spider http://127.0.0.1/api/v1/health || exit 1

ENTRYPOINT ["/app/docker-entrypoint.sh"]
