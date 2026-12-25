# Build from the repository root:  docker build -f apps/backend/Dockerfile .
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/backend/package.json apps/backend/
COPY apps/frontend/package.json apps/frontend/
RUN npm ci --workspace=apps/backend
COPY apps/backend apps/backend
RUN npm run build -w apps/backend

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
COPY apps/backend/package.json apps/backend/
COPY apps/frontend/package.json apps/frontend/
RUN npm ci --workspace=apps/backend --omit=dev && npm cache clean --force
COPY --from=build /app/apps/backend/dist apps/backend/dist
USER node
EXPOSE 5000
CMD ["node", "apps/backend/dist/index.js"]
