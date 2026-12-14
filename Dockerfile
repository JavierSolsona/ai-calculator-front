# Development image: runs the Vite dev server with HMR. Not a production image.
# The compose file bind-mounts the source over /app, so edits on the host reload the app.
FROM node:22.23.1-alpine

# HUSKY=0: the `prepare` script (husky) has no .git to hook into inside the container.
ENV HUSKY=0 \
    COREPACK_ENABLE_DOWNLOAD_PROMPT=0

# pnpm version comes from package.json (`packageManager`) through corepack.
RUN corepack enable

WORKDIR /app
RUN chown node:node /app
USER node

# Dependencies first for layer caching. Vite is a dev dependency, so install everything.
COPY --chown=node:node package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile

# The image also works without the bind mount.
COPY --chown=node:node . .

EXPOSE 5173

# --host overrides server.host ('127.0.0.1' in vite.config.ts) so the published port is
# reachable from outside the container. Port 5173 and strictPort stay as configured.
# Vite is started directly, not through `pnpm dev`: pnpm's pre-run dependency check could
# try to run `pnpm install` at start-up. Dependencies were installed above from the frozen
# lockfile, so there is nothing to check.
CMD ["node_modules/.bin/vite", "--host", "0.0.0.0"]
