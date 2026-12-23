FROM node:22-alpine

# Place the three-tier web application inside /app as required by the exam
WORKDIR /app

# Install production dependencies first for optimal Docker layer caching
COPY app/package.json app/package-lock.json ./
RUN npm ci --omit=dev

# Copy application source code into /app
COPY app/ .

ENV PORT=3000
EXPOSE 3000

CMD ["node", "app.js"]
