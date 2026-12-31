FROM apify/actor-node:20

COPY --chown=myuser:myuser package*.json ./

# Install dependencies as root to avoid EACCES when npm updates
# packages already present in the base image's node_modules.
USER root
RUN npm install --include=dev && chown -R myuser:myuser /usr/src/app/node_modules

USER myuser
COPY --chown=myuser:myuser . ./
RUN npm run build

CMD ["npm", "start"]
