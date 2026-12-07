FROM node:20-alpine

WORKDIR /app
ENV NODE_ENV=production

COPY backend/package.json backend/package-lock.json ./
RUN npm ci --omit=dev
COPY backend/server.js backend/ner-pilot.js backend/ner-trusted.js ./
COPY backend/tools/ner-pilot-fixtures.json ./tools/
COPY backend/public ./public

USER node
CMD ["node", "server.js"]
