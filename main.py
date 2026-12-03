"""Unified launcher for the BLANK STORE website and Discord bot."""

import os
import secrets
import signal
import sqlite3
import subprocess
import sys
import time
from pathlib import Path
from typing import Optional

ROOT_DIR = Path(__file__).resolve().parent
ENV_PATH = ROOT_DIR / ".env"
BOT_SCRIPT = ROOT_DIR / "bot" / "main.py"


def load_env_into_process() -> dict[str, str]:
    env_map = dict(os.environ)
    if ENV_PATH.is_file():
        for raw_line in ENV_PATH.read_text(encoding="utf-8").splitlines():
            line = raw_line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, value = line.split("=", 1)
            key = key.strip()
            value = value.strip()
            if len(value) >= 2 and value[0] == value[-1] and value[0] in ('"', "'"):
                value = value[1:-1].replace('\\"', '"')
            if key:
                env_map[key] = value
                os.environ.setdefault(key, value)
    return env_map


def get_server_port(env_map: dict[str, str]) -> int:
    raw = (env_map.get("PORT") or env_map.get("SERVER_PORT") or "3000").strip()
    try:
        port = int(raw)
        if 1 <= port <= 65535:
            return port
    except ValueError:
        pass
    return 3000


def ensure_session_secret_in_env() -> None:
    env_map = load_env_into_process()
    current = (env_map.get("SESSION_SECRET") or "").strip()
    if len(current) >= 32:
        return

    new_secret = secrets.token_hex(32)
    lines = ENV_PATH.read_text(encoding="utf-8").splitlines() if ENV_PATH.is_file() else []
    updated = []
    found = False
    for line in lines:
        if line.strip().startswith("SESSION_SECRET="):
            updated.append(f'SESSION_SECRET="{new_secret}"')
            found = True
        else:
            updated.append(line)
    if not found:
        updated.append(f'SESSION_SECRET="{new_secret}"')

    ENV_PATH.write_text("\n".join(updated).rstrip() + "\n", encoding="utf-8")
    try:
        os.chmod(ENV_PATH, 0o600)
    except OSError:
        pass
    os.environ["SESSION_SECRET"] = new_secret


def read_runtime_bot_state(db_path: Path) -> tuple[str, str]:
    """Return (effective_discord_token, bot_restart_requested_at)."""
    env_map = load_env_into_process()
    token = (env_map.get("DISCORD_TOKEN") or "").strip()
    restart_ts = ""

    if db_path.is_file():
        try:
            with sqlite3.connect(str(db_path), timeout=2.0) as conn:
                rows = conn.execute(
                    "SELECT key, value FROM shop_settings WHERE key IN ('discord_token', 'bot_restart_requested_at')"
                ).fetchall()
                row_map = {k: v for k, v in rows}
                if (row_map.get("discord_token") or "").strip():
                    token = row_map["discord_token"].strip()
                restart_ts = (row_map.get("bot_restart_requested_at") or "").strip()
        except sqlite3.Error:
            pass

    if token == "PASTE_BOT_TOKEN_HERE":
        token = ""
    return token, restart_ts


WEB_SCRIPT = ROOT_DIR / "web_server.py"


def start_web_server() -> subprocess.Popen:
    env = load_env_into_process()
    port = get_server_port(env)
    env["PORT"] = str(port)
    print(f"[launcher] Starting BLANK STORE Python HTML/CSS/JS web server on port {port}...")
    return subprocess.Popen([sys.executable, str(WEB_SCRIPT)], cwd=str(ROOT_DIR), env=env)


def start_discord_bot(token: str) -> subprocess.Popen:
    env = load_env_into_process()
    env["DISCORD_TOKEN"] = token
    print("[launcher] Starting Discord bot (bot/main.py)...")
    return subprocess.Popen([sys.executable, str(BOT_SCRIPT)], cwd=str(ROOT_DIR), env=env)


def terminate_process(proc: Optional[subprocess.Popen], label: str) -> None:
    if proc is None or proc.poll() is not None:
        return
    print(f"[launcher] Stopping {label}...")
    proc.terminate()
    try:
        proc.wait(timeout=8)
    except subprocess.TimeoutExpired:
        proc.kill()
        proc.wait(timeout=4)


def main() -> None:
    ensure_session_secret_in_env()
    env_map = load_env_into_process()
    port = get_server_port(env_map)
    db_name = Path(env_map.get("SHOP_DATABASE", "blank_store.sqlite3")).name
    db_path = ROOT_DIR / db_name

    stopping = False

    def handle_signal(_signum, _frame):
        nonlocal stopping
        stopping = True

    signal.signal(signal.SIGINT, handle_signal)
    signal.signal(signal.SIGTERM, handle_signal)

    web_proc: Optional[subprocess.Popen] = start_web_server()
    bot_proc: Optional[subprocess.Popen] = None
    active_token = ""
    last_restart_ts = ""
    bot_notice_printed = False

    try:
        while not stopping:
            if web_proc is None or web_proc.poll() is not None:
                print("[launcher] Web server exited; restarting in 3s...")
                time.sleep(3)
                if stopping:
                    break
                web_proc = start_web_server()

            desired_token, restart_ts = read_runtime_bot_state(db_path)

            if desired_token:
                needs_start = bot_proc is None or bot_proc.poll() is not None
                needs_reload = (
                    bot_proc is not None
                    and bot_proc.poll() is None
                    and (
                        desired_token != active_token
                        or (restart_ts and restart_ts != last_restart_ts)
                    )
                )

                if needs_reload:
                    terminate_process(bot_proc, "Discord bot")
                    bot_proc = None
                    needs_start = True

                if needs_start:
                    active_token = desired_token
                    last_restart_ts = restart_ts
                    bot_proc = start_discord_bot(desired_token)
                    bot_notice_printed = False
            else:
                if bot_proc is not None and bot_proc.poll() is None:
                    terminate_process(bot_proc, "Discord bot")
                    bot_proc = None
                active_token = ""
                if not bot_notice_printed:
                    print(
                        f"[launcher] Web portal is live on port {port}. "
                        "Configure DISCORD_TOKEN in Admin Console -> Bot & Env Config (or .env) to launch the Discord bot."
                    )
                    bot_notice_printed = True

            time.sleep(4)
    finally:
        terminate_process(bot_proc, "Discord bot")
        terminate_process(web_proc, "Web server")
        print("[launcher] Shutdown complete.")


if __name__ == "__main__":
    main()
