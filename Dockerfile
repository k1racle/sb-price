FROM node:24-alpine

ENV NODE_ENV=production
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY . .

# Корневые сертификаты Минцифры РФ (нужны для API MAX — platform-api2.max.ru)
ENV NODE_EXTRA_CA_CERTS=/app/certs/russian-trusted-ca.pem

EXPOSE 3000
CMD ["node", "server.js"]
