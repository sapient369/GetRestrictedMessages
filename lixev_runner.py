import logging
import os
import subprocess
import sys
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from tempfile import TemporaryDirectory

APP = Path(__file__).resolve().parent
KHOJI = APP / "khoji"
READY = Path("/tmp/telegram-bot-status")


def test_khoji_database(*, seed=False):
    path = os.environ.get("KHOJI_DATABASE_PATH")
    if not path and not os.environ.get("KHOJI_POSTGRES_URL"):
        logging.info("Skipped persistent stats check: test database is not connected yet.")
        return

    if path:
        os.environ["DATABASE_PATH"] = path
    sys.path.insert(0, str(KHOJI))
    from services.database import add_user, get_stats, increment_download, init_db

    init_db()
    stats = get_stats()
    if seed and stats["total_users"] == 0:
        add_user(10001, "lixev_test")
        increment_download(10001)
        increment_download(10001)
        stats = get_stats()
    if seed and (stats["total_users"], stats["total_downloads"]) != (1, 2):
        raise RuntimeError("Persistent Khoji test stats must contain 1 user and 2 downloads.")
    logging.info("Persistent Khoji stats: %d user, %d downloads",
                 stats["total_users"], stats["total_downloads"])


def check_image():
    from main import parse_link

    for command in ("ffmpeg", "ffprobe", "node"):
        subprocess.run([command, "-version" if command != "node" else "--version"],
                       check=True, stdout=subprocess.DEVNULL, timeout=30)
    if parse_link("https://t.me/testchannel/10") != ("testchannel", 10):
        raise RuntimeError("GetRestrictedMessages link parser failed its smoke test.")
    logging.info("GetRestrictedMessages link parser and media binaries passed.")
    with TemporaryDirectory(prefix="khoji-smoke-") as directory:
        test_environment = {**os.environ, "PYTHONPATH": str(KHOJI)}
        subprocess.run(
            [sys.executable, "-m", "unittest", "discover", "-s", str(KHOJI / "tests")],
            cwd=directory, env=test_environment, check=True, timeout=180,
        )


def start_telegram():
    for name in ("API_ID", "API_HASH", "SESSION", "AUTHS", "KHOJI_BOT_TOKEN"):
        if not os.environ.get(name):
            raise RuntimeError(f"Set the separate test credential {name}.")
    if not (os.environ.get("KHOJI_DATABASE_PATH") or os.environ.get("KHOJI_POSTGRES_URL")):
        raise RuntimeError("Connect a persistent test database for Khoji.")
    return subprocess.Popen(["/bin/bash", str(APP / "start-bots.sh")])


def main():
    logging.basicConfig(level=logging.INFO)
    if sys.argv[1:] == ["--check-image"]:
        check_image()
        return

    postgres_url = os.environ.get("KHOJI_POSTGRES_DATABASE_URL")
    if postgres_url:
        os.environ.setdefault("KHOJI_POSTGRES_URL", postgres_url)

    mode = os.environ.get("LIXEV_MODE", "smoke")
    if sys.argv[1:] == ["--seed-test-stats"]:
        if mode != "smoke" or not os.environ.get("KHOJI_POSTGRES_URL"):
            raise RuntimeError("A connected PostgreSQL smoke-test deployment is required.")
        test_khoji_database(seed=True)
        return

    if mode == "smoke":
        test_khoji_database()
        bots = None
    elif mode == "telegram":
        bots = start_telegram()
    else:
        raise RuntimeError("LIXEV_MODE must be smoke or telegram.")

    class HealthHandler(BaseHTTPRequestHandler):
        def do_GET(self):
            if self.path not in ("/", "/health"):
                self.send_error(404)
                return
            ready = bots is None or all((READY / name).is_file() for name in ("restricted", "khoji"))
            self.send_response(200 if ready else 503)
            self.send_header("Content-Type", "text/plain")
            self.end_headers()
            self.wfile.write(b"ok\n" if ready else b"starting\n")

        def log_message(self, *args):
            pass

    try:
        with HTTPServer(("0.0.0.0", int(os.environ.get("PORT", "10000"))), HealthHandler) as server:
            server.timeout = 1
            logging.info("Lixev health check listening on port %d (mode=%s).", server.server_port, mode)
            while bots is None or bots.poll() is None:
                server.handle_request()
            raise RuntimeError("The shared Telegram supervisor stopped.")
    finally:
        if bots and bots.poll() is None:
            bots.terminate()
            bots.wait(timeout=15)


if __name__ == "__main__":
    main()
