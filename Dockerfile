# One image for the API, the worker and the migrate command (ADR-0014, docs/architecture.md section 13).
# Which process runs is chosen by the container command:
#   node apps/api/dist/server.js     the API and the web app
#   node apps/api/dist/worker.js     the background worker
#   node apps/api/dist/migrate.js    the deploy-time migration step

FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/contracts/package.json packages/contracts/
RUN npm ci --ignore-scripts
COPY tsconfig.base.json ./
COPY packages packages
COPY apps apps
RUN npm run build

FROM node:24-alpine AS runtime
ENV NODE_ENV=production
# The API serves the built web app from this directory, on its own origin (T-PLAT-16).
ENV WEB_ROOT=/app/apps/web/dist
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
COPY apps/api/package.json apps/api/
COPY packages/contracts/package.json packages/contracts/
RUN npm ci --omit=dev --ignore-scripts -w @ta/api && npm cache clean --force
# Nothing runs npm at runtime (the command is node). The npm that ships in the base image bundles its
# own copies of packages that a scan flags (RV-PLAT-11), so it is removed rather than carried.
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
    /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /root/.npm
COPY --from=build /app/apps/api/dist apps/api/dist
COPY --from=build /app/apps/web/dist apps/web/dist
# The node user is not root: the process cannot change the image or bind a privileged port.
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "apps/api/dist/server.js"]
