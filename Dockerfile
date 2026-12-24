FROM node:22-alpine

# Place the three-tier web application inside /app as required by the exam
WORKDIR /app

# Install production dependencies first for optimal Docker layer caching
COPY --chown=node:node app/package.json app/package-lock.json ./
RUN npm ci --omit=dev && chown -R node:node /app

# Copy application source code into /app
COPY --chown=node:node app/ .

# Run as least-privilege non-root user in production mode
USER node

ENV NODE_ENV=production
ENV PORT=3000
EXPOSE 3000

CMD ["node", "app.js"]
