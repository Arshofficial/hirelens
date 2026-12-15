# Hirelens AI Live Apply: Chromium (from the Playwright image) + a small Node service.
FROM mcr.microsoft.com/playwright:v1.66.0-noble
WORKDIR /app
COPY apps/live/package.json ./
RUN npm install --omit=dev --no-audit --no-fund && npm install --no-save --no-audit --no-fund typescript@5.9 @types/node@22 @types/ws@8
COPY apps/live/tsconfig.json ./
COPY apps/live/src ./src
RUN npx tsc -p tsconfig.json && npm prune --omit=dev
ENV NODE_ENV=production
EXPOSE 8790
CMD ["node", "dist/server.js"]
