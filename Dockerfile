FROM node:24.16.0-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY --chown=node:node . .
RUN --mount=type=tmpfs,target=/root/.npm --mount=type=secret,id=buildca if [ -f /run/secrets/buildca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/buildca; fi; npm ci --fetch-retries=1 --no-audit && npx prisma generate && npm run build
USER node
CMD ["npm","start"]
