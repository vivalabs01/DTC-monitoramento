FROM mcr.microsoft.com/playwright:v1.61.1-jammy

WORKDIR /app

# Install the exact dependency versions recorded in the lockfile.
COPY package.json package-lock.json ./
RUN npm ci

# Copy application source.
COPY index.js ./src/index.js
COPY scrape-orchestration.js ./src/scrape-orchestration.js
COPY monitoring-input.js ./src/monitoring-input.js
COPY viral-posts.js ./src/viral-posts.js
COPY viral-web.js ./src/viral-web.js

# Expose port
EXPOSE 3000

# Start
CMD ["node", "src/index.js"]
