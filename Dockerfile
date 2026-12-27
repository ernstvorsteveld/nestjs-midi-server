# Stage 1: Build environment
FROM node:23-slim AS builder

WORKDIR /usr/src/app

# Install native build dependencies for the 'midi' package
RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 \
    make \
    g++ \
    libasound2-dev \
    && rm -rf /var/lib/apt/lists/*

COPY package*.json ./
COPY tsconfig*.json ./
COPY nest-cli.json ./

RUN npm ci

COPY src ./src
COPY scripts ./scripts
COPY .device_info ./.device_info

RUN npm run openapi:generate && npm run build && npm prune --omit=dev

# Stage 2: Production runtime environment
FROM node:23-slim

WORKDIR /usr/src/app

RUN apt-get update && apt-get install -y --no-install-recommends \
    libasound2 \
    && rm -rf /var/lib/apt/lists/* \
    && usermod -aG audio node \
    && chown node:node /usr/src/app

COPY --from=builder --chown=node:node /usr/src/app/dist ./dist
COPY --from=builder --chown=node:node /usr/src/app/node_modules ./node_modules
COPY --from=builder --chown=node:node /usr/src/app/package*.json ./
COPY --from=builder --chown=node:node /usr/src/app/.device_info ./.device_info

USER node

EXPOSE 3000

ENTRYPOINT ["node", "dist/main.js"]
