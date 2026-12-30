FROM apify/actor-node:20

USER myuser

COPY --chown=myuser:myuser package*.json ./
RUN npm install --include=dev

COPY --chown=myuser:myuser . ./
RUN npm run build

CMD ["npm", "start"]
