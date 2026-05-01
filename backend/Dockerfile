# Stage 1: Build stage
FROM node:22-alpine AS builder

WORKDIR /usr/src/app

# Install dependencies
COPY package*.json ./
RUN npm install

# Generate Prisma client
COPY prisma ./prisma/
COPY prisma.config.js ./
RUN npx prisma generate

# Copy source and build
COPY . .
RUN rm -rf dist && npm run build

# Stage 2: Runtime stage
FROM node:22-alpine AS runner

WORKDIR /usr/src/app

# Copy only necessary files from builder
COPY --from=builder /usr/src/app/package*.json ./
COPY --from=builder /usr/src/app/node_modules ./node_modules
COPY --from=builder /usr/src/app/dist ./dist
COPY --from=builder /usr/src/app/prisma ./prisma
COPY --from=builder /usr/src/app/prisma.config.js ./

# Environment variables
ENV NODE_ENV=production

# The actual command will be overridden in docker-compose for the worker
CMD ["npm", "run", "start"]
