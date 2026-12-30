# Stopover's web app and server in one image.
#   docker compose up                           → dev server with hot reload, reachable on your LAN at :5173
#   docker compose --profile preview up preview → production build at :4173 (also how to self-host it)
FROM node:26-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

FROM deps AS dev
COPY . .
EXPOSE 5173
CMD ["npm", "run", "dev:lan"]

FROM deps AS build
COPY . .
RUN npm run build && npm prune --omit=dev --no-audit --no-fund

FROM build AS preview
ENV PORT=4173
EXPOSE 4173
USER node
CMD ["node", "server/index.js"]
