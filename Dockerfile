# syntax=docker/dockerfile:1
FROM node:22-bookworm-slim AS node
FROM python:3.13-slim-bookworm

RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg tini \
    && rm -rf /var/lib/apt/lists/*
COPY --from=node /usr/local/bin/node /usr/local/bin/node

WORKDIR /app
COPY requirements.txt .
ADD https://github.com/sapient369/unbox-bot.git#d29a7ebee0c454ef12bd08d74d9ef060a4250840 /app/khoji
RUN pip install --no-cache-dir -r requirements.txt -r /app/khoji/requirements.txt cryptg==0.6.1 "psycopg[binary]==3.3.4"
COPY main.py start-bots.sh khoji_runner.py lixev_runner.py khoji_migration.py ./
USER 10001
RUN python -u /app/lixev_runner.py --check-image
EXPOSE 10000
ENTRYPOINT ["/usr/bin/tini", "-g", "--", "python", "-u", "/app/lixev_runner.py"]
