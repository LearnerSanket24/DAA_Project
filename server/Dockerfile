# Multi-stage Linux Docker build for SmartVault Backend + C++17 Engine (Render)
FROM gcc:13-bookworm AS engine-builder
WORKDIR /build/engine
COPY engine/ ./
RUN mkdir -p bin && g++ -std=c++17 -O2 -Wall -Wextra -Wpedantic \
    src/main.cpp src/huffman.cpp src/lzw.cpp src/rle.cpp -o bin/smartvault-engine

FROM node:22-bookworm-slim AS server-builder
WORKDIR /app
COPY shared/ ./shared/
COPY server/package.json server/package-lock.json* ./server/
WORKDIR /app/server
RUN npm ci || npm install
COPY server/ ./
RUN npm run build

FROM node:22-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=4000
ENV ENGINE_PATH=/app/engine/bin/smartvault-engine

COPY --from=engine-builder /build/engine/bin/smartvault-engine /app/engine/bin/smartvault-engine
COPY --from=server-builder /app/server/package.json ./server/package.json
COPY --from=server-builder /app/server/node_modules ./server/node_modules
COPY --from=server-builder /app/server/dist ./server/dist

WORKDIR /app/server
EXPOSE 4000
CMD ["node", "dist/server/src/index.js"]
