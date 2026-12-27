# The API as it runs in production. Build it from the repository root, where the lockfile is:
#   docker build -f api/Dockerfile -t staffhub-api .
FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY api/package.json api/
COPY web/package.json web/
RUN npm ci -w api
COPY api/tsconfig.json api/tsconfig.build.json api/
COPY api/src api/src
RUN npm run build -w api

FROM node:22-bookworm-slim
# The heap stays below a 512 MB host's limit, with room for buffers and password hashing.
ENV NODE_ENV=production NODE_OPTIONS=--max-old-space-size=384
WORKDIR /app
COPY package.json package-lock.json ./
COPY api/package.json api/
COPY web/package.json web/
RUN npm ci --omit=dev -w api && npm cache clean --force
COPY --from=build /app/api/dist api/dist
USER node
WORKDIR /app/api
CMD ["node", "dist/server.js"]
