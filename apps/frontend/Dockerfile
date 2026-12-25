# Build from the repository root:  docker build -f apps/frontend/Dockerfile .
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/backend/package.json apps/backend/
COPY apps/frontend/package.json apps/frontend/
RUN npm ci --workspace=apps/frontend
COPY apps/frontend apps/frontend
# Both values are fixed when the app is built.
ARG NEXT_PUBLIC_API_URL=http://localhost:5000
ARG API_PROXY_URL
RUN npm run build -w apps/frontend

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app ./
USER node
EXPOSE 3000
CMD ["npm", "start", "-w", "apps/frontend"]
