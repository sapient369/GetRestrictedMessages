# syntax=docker/dockerfile:1
FROM node:22-bookworm-slim AS node
FROM python:3.13-slim-bookworm

RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg tini \
    && rm -rf /var/lib/apt/lists/*
COPY --from=node /usr/local/bin/node /usr/local/bin/node

WORKDIR /app
COPY requirements.txt .
ADD https://github.com/sapient369/unbox-bot.git#8b74f7480ac6bd7c6ff6c8add1719a0ce0e74f6a /app/khoji
RUN pip install --no-cache-dir -r requirements.txt -r /app/khoji/requirements.txt cryptg==0.6.1
COPY main.py start-bots.sh khoji_runner.py ./
USER 10001
ENTRYPOINT ["/usr/bin/tini", "-g", "--", "/bin/bash", "/app/start-bots.sh"]
