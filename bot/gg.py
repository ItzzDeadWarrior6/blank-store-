"""
Seed the shop catalogue into the shared SQLite database (blank_store.sqlite3).
Run before bot/main.py or server.ts if seeding manually:
    python -u gg.py
"""
import os
import sqlite3
from datetime import datetime, timezone
from pathlib import Path


def load_env_file(path=".env"):
    env_path = Path(path)
    if not env_path.is_file():
        return
    for raw_line in env_path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key, value = key.strip(), value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in ('"', "'"):
            value = value[1:-1]
        if key:
            os.environ.setdefault(key, value)


load_env_file()

DATABASE = os.getenv("SHOP_DATABASE", "blank_store.sqlite3")
GUILD_ID = os.getenv("GUILD_ID", "782345721621119007")

PRODUCTS = [
    (
        "2023 Aged Account [Full Access]",
        "Email access [FirstMails]. No 2FA is listed. Clean registration history. Instant delivery.",
        0.35,
    ),
    (
        "2022 Aged Account [Full Access]",
        "Email access [FirstMails]. No 2FA is listed. Clean registration history. Instant delivery.",
        0.44,
    ),
    (
        "2021 Aged Account [Full Access]",
        "Email access [FirstMails]. No 2FA is listed. Clean registration history. Instant delivery.",
        0.52,
    ),
    (
        "2019 Aged Account [Full Access]",
        "Email access [FirstMails]. No 2FA is listed. Clean registration history. Instant delivery.",
        0.77,
    ),
    (
        "2018 Aged Account [Full Access]",
        "Email access [FirstMails]. No 2FA is listed. Clean registration history. Instant delivery.",
        1.00,
    ),
]


def main():
    db = sqlite3.connect(DATABASE)
    try:
        created_at = datetime.now(timezone.utc).isoformat()
        for name, description, price in PRODUCTS:
            existing = db.execute(
                "SELECT id FROM products WHERE guild_id=? AND name=?",
                (str(GUILD_ID), name),
            ).fetchone()
            if existing:
                db.execute(
                    "UPDATE products SET description=?, price=?, active=1 WHERE id=?",
                    (description, float(price), existing[0]),
                )
            else:
                db.execute(
                    """INSERT INTO products
                       (guild_id, name, description, price, image_url, category, active, created_at)
                       VALUES(?,?,?,?, '', 'Aged Accounts', 1, ?)""",
                    (str(GUILD_ID), name, description, float(price), created_at),
                )
        db.commit()
        print(f"Seeded {len(PRODUCTS)} products into {DATABASE}.")
    finally:
        db.close()


if __name__ == "__main__":
    main()
