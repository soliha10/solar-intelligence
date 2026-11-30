# Build context: repository root (npm workspaces share packages/).
FROM node:22-alpine AS build
WORKDIR /repo
COPY package.json package-lock.json ./
COPY apps/dashboard/package.json apps/dashboard/
COPY apps/drone-sim/package.json apps/drone-sim/
COPY packages/contracts/package.json packages/contracts/
COPY packages/twin-core/package.json packages/twin-core/
RUN npm ci --no-audit --no-fund
COPY packages packages
COPY apps/drone-sim apps/drone-sim
ARG VITE_MAP_STYLE_URL=""
ENV VITE_MAP_STYLE_URL=$VITE_MAP_STYLE_URL
RUN npm run build -w apps/drone-sim

FROM nginx:1.27-alpine
COPY apps/dashboard/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /repo/apps/drone-sim/dist /usr/share/nginx/html
EXPOSE 80
