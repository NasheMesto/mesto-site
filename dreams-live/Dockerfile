FROM node:22-alpine
WORKDIR /app
COPY --chown=node:node package.json package-lock.json server.mjs areas.mjs field.mjs notes.mjs image-notes.mjs image-worker.mjs note-translation.mjs ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY --chown=node:node public ./public
RUN mkdir -p /app/data && chown node:node /app/data
USER node
ENV HOST=0.0.0.0 PORT=4317 DREAMS_TEST_MODE=0
EXPOSE 4317
HEALTHCHECK --interval=30s --timeout=5s --start-period=5s CMD node -e "fetch('http://127.0.0.1:4317/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server.mjs"]
