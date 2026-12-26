# syntax=docker/dockerfile:1
# Multi-stage build: compile the web bundle, then run the TypeScript server
# with production dependencies only. Cloud Run injects PORT (8080).
FROM node:22-slim AS build
WORKDIR /app
COPY package*.json ./
RUN if [ -f package-lock.json ]; then npm ci --legacy-peer-deps --no-audit --no-fund; else npm install --legacy-peer-deps --no-audit --no-fund; fi
COPY . .
RUN npm run build && test -s dist/index.html

FROM node:22-slim AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY package*.json ./
RUN if [ -f package-lock.json ]; then npm ci --omit=dev --legacy-peer-deps --no-audit --no-fund; else npm install --omit=dev --legacy-peer-deps --no-audit --no-fund; fi && npm cache clean --force
COPY --from=build /app/dist ./dist
COPY server.ts tsconfig.json firebase-applet-config.json ./
# Drop unit tests: they are not imported by the server at runtime.
COPY server ./server
RUN find ./server -name '*.test.ts' -delete
COPY src ./src
# NOTE: `public/` is intentionally NOT copied into the runtime image — its
# contents are baked into dist/ by Vite during the build stage.
COPY python_app ./python_app
RUN mkdir -p server-data backups .data && chown node:node server-data backups .data
USER node
EXPOSE 8080
CMD ["./node_modules/.bin/tsx", "server.ts"]
