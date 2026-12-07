#!/usr/bin/env bash
set -euo pipefail
umask 077

app_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
build_dir="$app_dir/.replit-build"
source_dir="$build_dir/khoji"
venv="$build_dir/venv"

if [[ ${1:-} == build ]]; then
    khoji_revision=f4486fc1497f8727acfd4d444ddf9b68e368c5c2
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
exec bash "$app_dir/start-bots.sh"
