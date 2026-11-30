# syntax=docker/dockerfile:1
FROM node:20-alpine

WORKDIR /app

COPY . .

EXPOSE 3000

CMD ["npm", "run", "dev", "--", "--host"]
