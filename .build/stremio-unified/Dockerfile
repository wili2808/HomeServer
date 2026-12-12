# ============================================================================
# HomeServer Unified Addon - imagen de producción
# ============================================================================
# Node 22 (LTS), usuario no-root, healthcheck y sin dependencias de build.
# El lockfile se versiona para que `npm ci` sea reproducible.

FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

FROM node:22-alpine AS prod
WORKDIR /app
ENV NODE_ENV=production \
    PORT=3334
COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY src ./src
COPY public ./public
COPY scripts ./scripts

# El runtime no necesita npm/corepack: se eliminan para reducir superficie de
# ataque (arrastran decenas de CVEs HIGH/CRITICAL en tar, pacote, cross-spawn).
RUN rm -rf /usr/local/lib/node_modules/npm \
           /usr/local/lib/node_modules/corepack \
           /usr/local/bin/npm \
           /usr/local/bin/npx \
           /usr/local/bin/corepack

USER node
EXPOSE 3334
STOPSIGNAL SIGTERM
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3334/health/live || exit 1
CMD ["node", "src/index.js"]
