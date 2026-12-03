"""
Seed the shop catalogue from .env / Pterodactyl settings.

Panel environment variables take priority over .env.
Run before main.py:
    python -u gg.py
"""
import os
import sqlite3
from pathlib import Path
from datetime import datetime, timezone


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

DATABASE = os.getenv("SHOP_DATABASE", "kane_shop.sqlite3")
GUILD_ID = int(os.getenv("GUILD_ID", "782345721621119007"))

# Product descriptions retain the supplied details. Account eligibility,
# availability, and access can change; no-ban or Nitro-claim outcome is guaranteed.
PRODUCTS = [
    (
        "2023 Aged Account [Full Access]",
        "Email access [FirstMails]. No 2FA is listed. Clean registration history. "
        "Nitro redemption eligibility for 1-month or 3-month offers depends on "
        "Discord's current eligibility rules. Account/token validity and continued "
        "access can change. No-ban guarantees are not provided. Instant delivery. "
        "By purchasing, you acknowledge that you have read and agreed to the seller's terms.",
        0.35,
    ),
    (
        "2022 Aged Account [Full Access]",
        "Email access [FirstMails]. No 2FA is listed. Clean registration history. "
        "Nitro redemption eligibility for 1-month or 3-month offers depends on "
        "Discord's current eligibility rules. Account/token validity and continued "
        "access can change. No-ban guarantees are not provided. Instant delivery. "
        "By purchasing, you acknowledge that you have read and agreed to the seller's terms.",
        0.44,
    ),
    (
        "2021 Aged Account [Full Access]",
        "Email access [FirstMails]. No 2FA is listed. Clean registration history. "
        "Nitro redemption eligibility for 1-month or 3-month offers depends on "
        "Discord's current eligibility rules. Account/token validity and continued "
        "access can change. No-ban guarantees are not provided. Instant delivery. "
        "By purchasing, you acknowledge that you have read and agreed to the seller's terms.",
        0.52,
    ),
    (
        "2019 Aged Account [Full Access]",
        "Email access [FirstMails]. No 2FA is listed. Clean registration history. "
        "Nitro redemption eligibility for 1-month or 3-month offers depends on "
        "Discord's current eligibility rules. Account/token validity and continued "
        "access can change. No-ban guarantees are not provided. Instant delivery. "
        "By purchasing, you acknowledge that you have read and agreed to the seller's terms.",
        0.77,
    ),
    (
        "2018 Aged Account [Full Access]",
        "Email access [FirstMails]. No 2FA is listed. Clean registration history. "
        "Nitro redemption eligibility for 1-month or 3-month offers depends on "
        "Discord's current eligibility rules. Account/token validity and continued "
        "access can change. No-ban guarantees are not provided. Instant delivery. "
        "By purchasing, you acknowledge that you have read and agreed to the seller's terms.",
        1.00,
    ),
]

OLD_PRODUCT_NAMES = ("Discord 2020 Aged Account",)


def main():
    if GUILD_ID == 0:
        raise SystemExit("Set GUILD_ID to your Discord server ID.")

    db = sqlite3.connect(DATABASE)
    try:
        # Hide the old listing rather than deleting it, preserving order history.
        for old_name in OLD_PRODUCT_NAMES:
            db.execute(
                "UPDATE products SET active=0 WHERE guild_id=? AND name=?",
                (GUILD_ID, old_name),
            )

        created_at = datetime.now(timezone.utc).isoformat()
        for name, description, price in PRODUCTS:
            existing = db.execute(
                "SELECT id FROM products WHERE guild_id=? AND name=?",
                (GUILD_ID, name),
            ).fetchone()

            if existing:
                db.execute(
                    "UPDATE products SET description=?, price=?, active=1 WHERE id=?",
                    (description, float(price), existing[0]),
                )
            else:
                db.execute(
                    """INSERT INTO products
                       (guild_id,name,description,price,image_url,active,created_at)
                       VALUES(?,?,?,?, '',1,?)""",
                    (GUILD_ID, name, description, float(price), created_at),
                )

        db.commit()
        active_count = db.execute(
            "SELECT COUNT(*) FROM products WHERE guild_id=? AND active=1",
            (GUILD_ID,),
        ).fetchone()[0]
        print(
            f"Updated catalogue in {DATABASE}: added/updated {len(PRODUCTS)} "
            f"aged-account products; old 2020 listing hidden. "
            f"Total active products: {active_count} (guild {GUILD_ID})."
        )
    finally:
        db.close()


if __name__ == "__main__":
    main()
