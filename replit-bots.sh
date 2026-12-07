#!/usr/bin/env bash
set -euo pipefail
umask 077

app_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
build_dir="$app_dir/.replit-build"
source_dir="$build_dir/khoji"
venv="$build_dir/venv"

if [[ ${1:-} == build ]]; then
    khoji_revision=6b680efb737020537b120bc2b11d51ac742946d2
    mkdir -p "$build_dir"
    git init -q "$source_dir"
    git -C "$source_dir" fetch --depth 1 https://github.com/sapient369/unbox-bot.git "$khoji_revision"
    git -C "$source_dir" checkout --quiet --detach FETCH_HEAD
    uv venv --allow-existing --python python3.13 "$venv"
    uv pip install --python "$venv/bin/python" -r "$app_dir/requirements.txt" \
        -r "$source_dir/requirements.txt" cryptg==0.6.1
    exit
fi

for key in API_ID API_HASH SESSION AUTHS KHOJI_BOT_TOKEN KHOJI_DURABLE_DATABASE_TOKEN; do
    if [[ -z ${!key:-} ]]; then
        printf 'Configure %s in Replit Publishing Secrets.\n' "$key" >&2
        exit 1
    fi
done
if [[ ${KHOJI_DURABLE_DATABASE_URL:-} != https://* ]]; then
    printf '%s\n' 'Set KHOJI_DURABLE_DATABASE_URL to the HTTPS Cloudflare database Worker.' >&2
    exit 1
fi

export KHOJI_SOURCE_DIR="$source_dir"
export PATH="$venv/bin:$PATH"

if [[ ${REPLIT_START_BOTS:-0} != 1 ]]; then
    DURABLE_DATABASE_URL="$KHOJI_DURABLE_DATABASE_URL" \
        DURABLE_DATABASE_TOKEN="$KHOJI_DURABLE_DATABASE_TOKEN" \
        PYTHONPATH="$source_dir" python -c '
from services.database import init_db, get_stats
init_db()
stats = get_stats()
print("Cloudflare database verified: {total_users} users, {total_downloads} downloads".format(**stats))
'
    ffmpeg -version > /dev/null
    ffprobe -version > /dev/null
    node --version
    printf '%s\n' 'Replit preflight complete. Telegram polling is paused.'
    exec sleep infinity
fi

exec bash "$app_dir/start-bots.sh"
