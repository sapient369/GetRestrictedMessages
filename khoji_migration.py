import csv
import json
import os
import sys
from datetime import date
from pathlib import Path


def read_cloudflare_rows(stream):
    reader = csv.DictReader(stream)
    if reader.fieldnames != ["khoji_user"]:
        raise ValueError("Expected a Cloudflare export with one khoji_user column.")
    users = {}
    for record in reader:
        raw_id, username, joined_at, downloads = json.loads(record["khoji_user"])
        user_id = int(raw_id)
        if not user_id or user_id in users:
            raise ValueError("Invalid or duplicate Telegram user ID.")
        if username is not None and not isinstance(username, str):
            raise ValueError("Invalid username.")
        if downloads is not None and (type(downloads) is not int or downloads < 0):
            raise ValueError("Invalid download count.")
        users[user_id] = (username, date.fromisoformat(joined_at) if joined_at else None, downloads)
    return users


def totals(users):
    return len(users), sum(downloads or 0 for _, _, downloads in users.values())


def import_users(users):
    if os.environ.get("LIXEV_MODE", "smoke") != "smoke":
        raise RuntimeError("Import Khoji data before enabling Telegram polling.")
    if not os.environ.get("KHOJI_POSTGRES_URL"):
        raise RuntimeError("Khoji PostgreSQL is not configured.")

    sys.path.insert(0, str(Path(__file__).with_name("khoji")))
    from services.database import get_connection, init_db

    init_db()
    with get_connection() as connection:
        connection.execute("LOCK TABLE users IN SHARE ROW EXCLUSIVE MODE")
        existing = {
            user_id: (username, joined_at, downloads)
            for user_id, username, joined_at, downloads in connection.execute(
                "SELECT user_id, username, joined_at, downloads_count FROM users"
            )
        }
        if existing == users:
            return
        if existing:
            raise RuntimeError("Khoji PostgreSQL already contains different rows.")
        with connection.cursor() as cursor:
            cursor.executemany(
                """INSERT INTO users (user_id, username, joined_at, downloads_count)
                   VALUES (%s, %s, %s, %s)""",
                [(user_id, *fields) for user_id, fields in users.items()],
            )
        count, downloads = connection.execute(
            "SELECT COUNT(*), COALESCE(SUM(downloads_count), 0) FROM users"
        ).fetchone()
        if (count, downloads) != totals(users):
            raise RuntimeError("Imported Khoji totals do not match the export.")


if __name__ == "__main__":
    rows = read_cloudflare_rows(sys.stdin)
    if sys.argv[1:] != ["--check"]:
        import_users(rows)
    count, downloads = totals(rows)
    print(f"Khoji records verified: {count} users, {downloads} downloads.")
