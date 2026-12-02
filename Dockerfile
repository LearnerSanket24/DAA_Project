# Unified Single-Service Multi-Stage Docker Build for SmartVault (Render)
# Builds: C++17 Compression Engine + React/Vite Frontend + TypeScript Express API

# Stage 1: Compile C++17 compression engine for Linux
FROM gcc:13-bookworm AS engine-builder
WORKDIR /build/engine
COPY engine/ ./
RUN mkdir -p bin && g++ -std=c++17 -O2 -Wall -Wextra -Wpedantic \
    src/main.cpp src/huffman.cpp src/lzw.cpp src/rle.cpp -o bin/smartvault-engine \
    && strip bin/smartvault-engine

# Stage 2: Build React + Vite production frontend (same-origin /api requests)
# Only public Supabase client values are accepted as build arguments; never SUPABASE_SERVICE_ROLE_KEY.
FROM node:22-bookworm-slim AS client-builder
WORKDIR /app
COPY shared/ ./shared/
COPY client/package.json client/package-lock.json ./client/
WORKDIR /app/client
RUN npm ci
COPY client/ ./
ARG VITE_SUPABASE_URL=""
ARG VITE_SUPABASE_ANON_KEY=""
ARG VITE_API_BASE_URL=""
ENV VITE_SUPABASE_URL=${VITE_SUPABASE_URL}
ENV VITE_SUPABASE_ANON_KEY=${VITE_SUPABASE_ANON_KEY}
ENV VITE_API_BASE_URL=${VITE_API_BASE_URL}
RUN npm run build

# Stage 3: Build TypeScript Express backend & prune devDependencies
FROM node:22-bookworm-slim AS server-builder
WORKDIR /app
COPY shared/ ./shared/
COPY server/package.json server/package-lock.json ./server/
WORKDIR /app/server
RUN npm ci
COPY server/ ./
RUN npm run build && npm prune --omit=dev

# Stage 4: Slim production runtime
FROM node:22-bookworm-slim AS runtime
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=4000
ENV ENGINE_PATH=/app/engine/bin/smartvault-engine
ENV CLIENT_DIST_DIR=/app/client/dist
ENV NODE_OPTIONS=--max-old-space-size=384

COPY --from=engine-builder /build/engine/bin/smartvault-engine /app/engine/bin/smartvault-engine
COPY --from=client-builder /app/client/dist /app/client/dist
COPY --from=server-builder /app/server/package.json ./server/package.json
COPY --from=server-builder /app/server/node_modules ./server/node_modules
COPY --from=server-builder /app/server/dist ./server/dist

RUN chown -R node:node /app
USER node

WORKDIR /app/server
EXPOSE 4000
CMD ["node", "dist/server/src/index.js"]
