import asyncio
import logging
import os
import sys
from contextlib import suppress
from pathlib import Path
from time import monotonic


async def main():
    for name in (
        "BOT_TOKEN", "ADMIN_ID", "RAPIDAPI_KEY", "RAPIDAPI_FALLBACK_KEY",
        "YOINKU_API_KEY", "SUPABASE_URL", "SUPABASE_KEY",
        "DURABLE_DATABASE_URL", "DURABLE_DATABASE_TOKEN", "DATABASE_PATH",
    ):
        value = os.environ.pop(f"KHOJI_{name}", None)
        if value:
            os.environ[name] = value

    source = os.environ.get("KHOJI_SOURCE_DIR", Path(__file__).with_name("khoji"))
    sys.path.insert(0, str(source))
    from bot import bot, dp, init_db
    from handlers import media
    from services.database import get_stats, init_media_cache

    ready = Path(os.environ["BOT_READY_DIRECTORY"]) / "khoji"
    api_status = ready.with_name("khoji-api")
    api_status.unlink(missing_ok=True)
    media_slot = asyncio.Semaphore(1)

    def record_api_status(status):
        with suppress(OSError):
            api_status.write_text(status, encoding="ascii")

    @media.router.message.middleware()
    async def limit_media_jobs(handler, message, data):
        async with media_slot:
            return await handler(message, data)

    @bot.session.middleware()
    async def monitor_telegram_request(make_request, bot, method):
        name = type(method).__name__
        if name not in {"GetChatMember", "SendMessage", "SendChatAction", "SendVideo", "SendPhoto"}:
            return await make_request(bot, method)

        started = monotonic()
        record_api_status(f"{name} pending")
        outcome = "OK"
        try:
            if name in {"GetChatMember", "SendMessage", "SendChatAction"}:
                async with asyncio.timeout(12):
                    return await make_request(bot, method)
            return await make_request(bot, method)
        except (Exception, asyncio.CancelledError) as error:
            outcome = type(error).__name__
            raise
        finally:
            record_api_status(f"{name} {outcome} {monotonic() - started:.2f}s")

    init_db()
    init_media_cache()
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
            await dp.start_polling(bot, tasks_concurrency_limit=4, tasks_shutdown_timeout=8,
                                   close_bot_session=False)
        finally:
            ready.unlink(missing_ok=True)


if __name__ == "__main__":
    asyncio.run(main())
