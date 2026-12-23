FROM node:24-bookworm-slim
WORKDIR /app
COPY package.json menu.json server.js main.html script.js styles.css ./
COPY images ./images
COPY rsvpinfo ./rsvpinfo
RUN mkdir -p /app/data && chown node:node /app/data
USER node
ENV NODE_ENV=production PORT=3000 DB_PATH=/app/data/rsvps.sqlite
EXPOSE 3000
CMD ["node", "server.js"]
