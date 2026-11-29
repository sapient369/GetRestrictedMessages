import asyncio
import logging
import os
import sys
from pathlib import Path


async def main():
    for name in (
        "BOT_TOKEN", "ADMIN_ID", "RAPIDAPI_KEY", "RAPIDAPI_FALLBACK_KEY",
        "YOINKU_API_KEY", "SUPABASE_URL", "SUPABASE_KEY",
        "DURABLE_DATABASE_URL", "DURABLE_DATABASE_TOKEN",
    ):
        value = os.environ.pop(f"KHOJI_{name}", None)
        if value:
            os.environ[name] = value

    sys.path.insert(0, str(Path(__file__).with_name("khoji")))
    from bot import bot, dp, init_db
    from services.database import get_stats

    ready = Path(os.environ["BOT_READY_DIRECTORY"]) / "khoji"
    init_db()
    if os.environ.get("DURABLE_DATABASE_URL"):
        stats = get_stats()
        logging.info("Khoji durable stats at startup: %s users, %s downloads",
                     stats["total_users"], stats["total_downloads"])
    async with bot.session:
        await bot.delete_webhook(drop_pending_updates=False)
        await bot.get_updates(limit=1, timeout=1)
        ready.touch()
        logging.info("Khoji connected to Telegram and can poll for updates.")
        try:
            await dp.start_polling(bot, handle_as_tasks=False, close_bot_session=False)
        finally:
            ready.unlink(missing_ok=True)


if __name__ == "__main__":
    asyncio.run(main())
