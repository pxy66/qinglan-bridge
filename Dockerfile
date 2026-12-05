# 通用镜像：可跑在 Fly.io / Koyeb / Railway / 任意云服务器
FROM node:22-alpine

WORKDIR /app

# 项目零第三方依赖，只拷源码即可
COPY package.json server.js ./
COPY lib ./lib
COPY public ./public

ENV NODE_ENV=production \
    PORT=8080 \
    DATA_DIR=/data

RUN mkdir -p /data
VOLUME ["/data"]
EXPOSE 8080

CMD ["node", "server.js"]
