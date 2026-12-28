FROM node:22-slim
WORKDIR /app
COPY package*.json ./
RUN npm ci --no-audit --no-fund
RUN chown node:node /app
USER node
COPY --chown=node:node . .
# Next rewrites read API_URL during build, so use the internal service hostname.
ENV API_URL=http://backend:8000
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build
EXPOSE 3000
CMD ["npm", "start", "--", "--hostname", "0.0.0.0"]
