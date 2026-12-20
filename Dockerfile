# Build stage: compiles the React app and bundles the server.
FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

# Runtime stage: the server is bundled with its dependencies, so no node_modules are needed.
FROM node:22-bookworm-slim
ENV NODE_ENV=production \
    TZ=Asia/Tehran \
    PORT=3000 \
    UPLOAD_DIR=/data/uploads \
    PRIVATE_DIR=/data/private
WORKDIR /app
# tesseract-ocr + its Persian pack and poppler-utils (pdftoppm) read scanned minutes offline (server/ocr.ts).
RUN apt-get update && apt-get install -y --no-install-recommends tzdata tesseract-ocr tesseract-ocr-fas tesseract-ocr-eng poppler-utils \
    && rm -rf /var/lib/apt/lists/* \
    && mkdir -p /data/uploads /data/private && chmod 700 /data/private && chown -R node:node /data
COPY --from=build --chown=node:node /app/dist ./dist
COPY --from=build --chown=node:node /app/server-dist ./server-dist
COPY --from=build --chown=node:node /app/drizzle ./drizzle
COPY --from=build --chown=node:node /app/package.json ./package.json
USER node
VOLUME ["/data/uploads", "/data/private"]
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD node -e "fetch('http://127.0.0.1:3000/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server-dist/index.cjs"]
