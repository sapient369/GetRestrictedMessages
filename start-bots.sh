#!/bin/bash
set -u
umask 077
app_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)

export BOT_READY_DIRECTORY=/tmp/telegram-bot-status
mkdir -p "$BOT_READY_DIRECTORY" /tmp/khoji || exit 1
rm -f "$BOT_READY_DIRECTORY/restricted" "$BOT_READY_DIRECTORY/khoji"

run_restricted() (
    unset KHOJI_BOT_TOKEN KHOJI_ADMIN_ID KHOJI_RAPIDAPI_KEY KHOJI_RAPIDAPI_FALLBACK_KEY
    unset KHOJI_YOINKU_API_KEY KHOJI_SUPABASE_URL KHOJI_SUPABASE_KEY
    unset KHOJI_DURABLE_DATABASE_URL KHOJI_DURABLE_DATABASE_TOKEN
    unset KHOJI_POSTGRES_URL KHOJI_POSTGRES_DATABASE_URL
    exec python -u "$app_dir/main.py"
)

run_khoji() (
    unset API_ID API_HASH SESSION AUTHS
    cd /tmp/khoji || exit 1
    while true; do
        rm -f "$BOT_READY_DIRECTORY/khoji"
        python -u "$app_dir/khoji_runner.py" &
        child=$!
        trap 'kill -TERM "$child" 2>/dev/null; wait "$child"; exit 0' TERM INT
        wait "$child"
        rm -f "$BOT_READY_DIRECTORY/khoji"
        printf '%s\n' 'Khoji exited. Retrying in 30 seconds.' >&2
        sleep 30 &
        child=$!
        wait "$child"
    done
)

run_restricted &
restricted_pid=$!
khoji_pid=
if [[ -n ${KHOJI_BOT_TOKEN:-} ]]; then
    run_khoji &
    khoji_pid=$!
fi

stop_bots() {
    kill -TERM "$restricted_pid" ${khoji_pid:+"$khoji_pid"} 2>/dev/null || true
    wait "$restricted_pid" ${khoji_pid:+"$khoji_pid"} 2>/dev/null || true
}

trap 'stop_bots; exit 0' TERM INT
wait "$restricted_pid"
result=$?
stop_bots
exit "$result"
