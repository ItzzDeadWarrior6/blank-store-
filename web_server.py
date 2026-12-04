"""Pure Python HTTP + API server for the BLANK STORE HTML/CSS/JS frontend.

Uses only the Python 3 standard library so the storefront, customer portal,
admin dashboard, receipt generation APIs, and SQLite database run cleanly in
any Python hosting environment without Node.js.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import mimetypes
import os
import re
import secrets
import sqlite3
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from datetime import datetime, timezone
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any, Optional

ROOT_DIR = Path(__file__).resolve().parent
WEB_DIR = ROOT_DIR / "web"
UPLOADS_DIR = ROOT_DIR / "uploads"
BACKUPS_DIR = ROOT_DIR / "backups"
ASSETS_DIR = ROOT_DIR / "src" / "assets"
ENV_FILE_PATH = ROOT_DIR / ".env"

ALL_PERMISSIONS = [
    "manage_products",
    "manage_stock",
    "manage_orders",
    "view_revenue",
    "manage_admins",
    "manage_users",
]

MAX_CART_QUANTITY = 25
MAX_JSON_BODY_BYTES = 8 * 1024 * 1024  # 8 MB
TOKEN_TTL_MS = 8 * 60 * 60 * 1000  # 8 hours
DISCORD_API_BASE = "https://discord.com/api/v10"
VALID_CRYPTO_METHODS = {"LTC", "BTC", "ETH", "SOL"}
VALID_CHECKOUT_METHODS = {"LTC", "BTC", "ETH", "SOL", "STRIPE"}
ZERO_DECIMAL_CURRENCIES = {
    "bif", "clp", "djf", "gnf", "jpy", "kmf", "krw", "mga",
    "pyg", "rwf", "ugx", "vnd", "vuv", "xaf", "xof", "xpf",
}
SNOWFLAKE_RE = re.compile(r"^\d{15,22}$")
VOUCHER_CODE_RE = re.compile(r"^[A-Z0-9-]{2,32}$")
BACKUP_FILENAME_RE = re.compile(
    r"^blank_store_backup_\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}(?:_[a-f0-9]{6})?\.(sqlite3|json)$"
)
UPLOAD_URL_RE = re.compile(r"^/uploads/[a-f0-9-]{8,64}\.(png|jpg|webp)$")
DATA_URL_RE = re.compile(r"^data:image/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=]+)$")

EPHEMERAL_FALLBACK_SECRET = secrets.token_hex(32)
DB_WRITE_LOCK = threading.RLock()
RATE_LOCK = threading.Lock()
FAILED_LOGINS: dict[str, dict[str, Any]] = {}
RATE_BUCKETS: dict[str, list[float]] = {}


def load_env_file() -> None:
    if not ENV_FILE_PATH.is_file():
        return
    try:
        content = ENV_FILE_PATH.read_text(encoding="utf-8")
    except OSError:
        return
    for raw_line in content.splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, val = line.split("=", 1)
        key = key.strip()
        val = val.strip()
        if len(val) >= 2 and val[0] == val[-1] and val[0] in ('"', "'"):
            val = val[1:-1].replace('\\"', '"')
        if key:
            os.environ.setdefault(key, val)


load_env_file()


def get_server_port() -> int:
    raw = (os.environ.get("PORT") or os.environ.get("SERVER_PORT") or "3000").strip()
    try:
        port = int(raw)
        if 1 <= port <= 65535:
            return port
    except ValueError:
        pass
    return 3000


DB_FILENAME = Path(os.environ.get("SHOP_DATABASE") or "blank_store.sqlite3").name
DB_PATH = ROOT_DIR / DB_FILENAME
GUILD_ID = os.environ.get("GUILD_ID") or "782345721621119007"
SHOP_NAME = os.environ.get("SHOP_NAME") or "BLANK STORE"
SHOP_CURRENCY = os.environ.get("SHOP_CURRENCY") or "$"


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def now_ms() -> int:
    return int(time.time() * 1000)


def get_conn() -> sqlite3.Connection:
    conn = sqlite3.connect(str(DB_PATH), timeout=15.0, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode = WAL")
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


def init_database() -> None:
    with DB_WRITE_LOCK, get_conn() as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS products(
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              guild_id TEXT NOT NULL,
              name TEXT NOT NULL,
              description TEXT DEFAULT '',
              price REAL NOT NULL,
              image_url TEXT DEFAULT '',
              category TEXT DEFAULT 'Aged Accounts',
              delivery_type TEXT NOT NULL DEFAULT 'automatic',
              manual_stock INTEGER NOT NULL DEFAULT 0,
              active INTEGER DEFAULT 1,
              created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS stock(
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              product_id INTEGER NOT NULL,
              item TEXT NOT NULL,
              order_id INTEGER,
              created_at TEXT NOT NULL,
              FOREIGN KEY(product_id) REFERENCES products(id)
            );

            CREATE TABLE IF NOT EXISTS web_users(
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              discord_user_id TEXT UNIQUE,
              username TEXT NOT NULL UNIQUE COLLATE NOCASE,
              password_hash TEXT NOT NULL,
              verified INTEGER DEFAULT 1,
              created_at TEXT NOT NULL,
              last_login_at TEXT DEFAULT ''
            );

            CREATE TABLE IF NOT EXISTS admins(
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              username TEXT NOT NULL UNIQUE COLLATE NOCASE,
              password_hash TEXT NOT NULL,
              is_super_admin INTEGER DEFAULT 0,
              permissions TEXT NOT NULL DEFAULT '[]',
              active INTEGER DEFAULT 1,
              created_by TEXT DEFAULT 'system',
              created_at TEXT NOT NULL,
              last_login_at TEXT DEFAULT ''
            );

            CREATE TABLE IF NOT EXISTS sessions(
              token_id TEXT PRIMARY KEY,
              subject_type TEXT NOT NULL,
              subject_id INTEGER NOT NULL,
              username TEXT NOT NULL,
              expires_at TEXT NOT NULL,
              revoked INTEGER DEFAULT 0,
              ip_address TEXT DEFAULT '',
              created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS carts(
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              user_id INTEGER NOT NULL,
              product_id INTEGER NOT NULL,
              quantity INTEGER NOT NULL,
              UNIQUE(user_id, product_id),
              FOREIGN KEY(user_id) REFERENCES web_users(id) ON DELETE CASCADE,
              FOREIGN KEY(product_id) REFERENCES products(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS discounts(
              code TEXT PRIMARY KEY,
              percent INTEGER NOT NULL,
              max_uses INTEGER DEFAULT 0,
              uses INTEGER DEFAULT 0,
              expires_at TEXT DEFAULT '',
              active INTEGER DEFAULT 1
            );

            CREATE TABLE IF NOT EXISTS orders(
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              guild_id TEXT NOT NULL,
              user_id INTEGER NOT NULL,
              web_user_id INTEGER,
              customer_username TEXT DEFAULT '',
              order_type TEXT DEFAULT 'auto_buy',
              total REAL NOT NULL,
              discount_code TEXT DEFAULT '',
              discount_amount REAL DEFAULT 0,
              status TEXT NOT NULL,
              payment_reference TEXT DEFAULT '',
              payment_method TEXT DEFAULT 'manual',
              channel_id TEXT DEFAULT '',
              notes TEXT DEFAULT '',
              stripe_session_id TEXT DEFAULT '',
              created_at TEXT NOT NULL,
              updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS order_items(
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              order_id INTEGER NOT NULL,
              product_id INTEGER NOT NULL,
              product_name TEXT NOT NULL,
              quantity INTEGER NOT NULL,
              unit_price REAL NOT NULL,
              FOREIGN KEY(order_id) REFERENCES orders(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS enquiries(
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              web_user_id INTEGER,
              discord_user_id TEXT DEFAULT '',
              customer_username TEXT NOT NULL,
              query_product TEXT NOT NULL,
              target_price REAL NOT NULL,
              notes TEXT DEFAULT '',
              matched_product_id INTEGER,
              status TEXT NOT NULL DEFAULT 'pending',
              staff_offer TEXT DEFAULT '',
              created_at TEXT NOT NULL,
              updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS reviews(
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              order_id INTEGER NOT NULL UNIQUE,
              guild_id TEXT NOT NULL,
              user_id INTEGER NOT NULL,
              rating INTEGER NOT NULL,
              comment TEXT DEFAULT '',
              created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS refunds(
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              order_id INTEGER NOT NULL,
              user_id INTEGER NOT NULL,
              reason TEXT NOT NULL,
              status TEXT NOT NULL,
              staff_id TEXT DEFAULT '0',
              created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS security_audit_logs(
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              actor TEXT NOT NULL,
              actor_type TEXT NOT NULL,
              action TEXT NOT NULL,
              details TEXT DEFAULT '',
              ip_address TEXT DEFAULT '',
              created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS shop_settings(
              key TEXT PRIMARY KEY,
              value TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS cart_discounts(
              user_id INTEGER PRIMARY KEY,
              discount_code TEXT NOT NULL,
              FOREIGN KEY(user_id) REFERENCES web_users(id) ON DELETE CASCADE
            );
            """
        )

        for alter_sql in (
            "ALTER TABLE products ADD COLUMN delivery_type TEXT NOT NULL DEFAULT 'automatic'",
            "ALTER TABLE products ADD COLUMN manual_stock INTEGER NOT NULL DEFAULT 0",
            "ALTER TABLE orders ADD COLUMN receipt_posted INTEGER DEFAULT 0",
        ):
            try:
                conn.execute(alter_sql)
            except sqlite3.OperationalError:
                pass

        defaults = [
            ("shop_name", SHOP_NAME),
            ("logo_url", "/src/assets/images/product_digital_key_1796314950779.jpg"),
            ("currency", SHOP_CURRENCY),
            (
                "payment_instructions",
                os.environ.get("PAYMENT_INSTRUCTIONS")
                or "Contact staff for payment instructions, then submit your payment reference.",
            ),
            ("owner_discord_id", (os.environ.get("OWNER_DISCORD_ID") or "").strip()),
            ("ltc_address", (os.environ.get("LTC_ADDRESS") or "").strip()),
            ("btc_address", (os.environ.get("BTC_ADDRESS") or "").strip()),
            ("eth_address", (os.environ.get("ETH_ADDRESS") or "").strip()),
            ("sol_address", (os.environ.get("SOL_ADDRESS") or "").strip()),
            ("stripe_secret_key", (os.environ.get("STRIPE_SECRET_KEY") or "").strip()),
            ("stripe_publishable_key", (os.environ.get("STRIPE_PUBLISHABLE_KEY") or "").strip()),
            ("stripe_webhook_secret", (os.environ.get("STRIPE_WEBHOOK_SECRET") or "").strip()),
            (
                "stripe_currency",
                (os.environ.get("STRIPE_CURRENCY") or "usd").strip().lower() or "usd",
            ),
            ("discord_guild_id", (os.environ.get("GUILD_ID") or "").strip()),
            ("discord_staff_role_id", (os.environ.get("STAFF_ROLE_ID") or "").strip()),
            ("discord_verified_role_id", (os.environ.get("VERIFIED_ROLE_ID") or "").strip()),
            ("discord_unverified_role_id", (os.environ.get("UNVERIFIED_ROLE_ID") or "").strip()),
            ("discord_verify_channel_id", (os.environ.get("VERIFY_CHANNEL_ID") or "").strip()),
            ("discord_order_category_id", (os.environ.get("ORDER_CATEGORY_ID") or "").strip()),
            ("discord_log_channel_id", (os.environ.get("LOG_CHANNEL_ID") or "").strip()),
            ("bot_restart_requested_at", ""),
        ]
        conn.executemany(
            "INSERT OR IGNORE INTO shop_settings (key, value) VALUES (?, ?)", defaults
        )

        cnt = conn.execute("SELECT COUNT(*) as cnt FROM products").fetchone()["cnt"]
        if cnt == 0:
            created = now_iso()
            seed_products = [
                (
                    "CapCut Pro Lifetime",
                    "CapCut Pro access with premium editing tools, AI features and watermark-free exports. Non-Full Access account; do not change the login details.",
                    0.55,
                    "Streaming & Apps",
                    "automatic",
                    0,
                    "/src/assets/images/product_digital_key_1796314950779.jpg",
                ),
                (
                    "Netflix Premium 4K Key",
                    "Subscription redemption key with instant delivery. Includes support and replacement for eligible activation issues. Confirm the subscription duration shown at redemption.",
                    0.4,
                    "Streaming & Apps",
                    "automatic",
                    0,
                    "/src/assets/images/product_digital_key_1796314950779.jpg",
                ),
                (
                    "Spotify Premium Autopay",
                    "Premium account with full access and autopay. Includes a 7-day warranty and support for eligible issues.",
                    2.01,
                    "Streaming & Apps",
                    "automatic",
                    0,
                    "/src/assets/images/product_digital_key_1796314950779.jpg",
                ),
                (
                    "Discord 2020 Aged Account",
                    "Aged Discord account listing. Account access and promotional eligibility may vary. No-ban guarantees cannot be assured.",
                    0.68,
                    "Aged Accounts",
                    "automatic",
                    0,
                    "/src/assets/images/product_digital_key_1796314950779.jpg",
                ),
                (
                    "Discord OWO Subscription - 1 Month",
                    "OWO subscription for 1 month. Listed stock: 12 months.",
                    0.24,
                    "Subscriptions & Currency",
                    "manual",
                    0,
                    "/src/assets/images/product_digital_key_1796314950779.jpg",
                ),
                (
                    "Discord Server Boosts - 14x / 1 Month",
                    "Package includes 14 server boosts for 1 month. Listed stock: 320 boosts.",
                    2.0,
                    "Server Boosts",
                    "manual",
                    0,
                    "/src/assets/images/product_digital_key_1796314950779.jpg",
                ),
                (
                    "2023 Aged Account [Full Access]",
                    "Email access [FirstMails]. No 2FA is listed. Clean registration history. Nitro redemption eligibility for 1-month or 3-month offers depends on Discord current eligibility rules. Instant delivery.",
                    0.35,
                    "Aged Accounts",
                    "automatic",
                    0,
                    "/src/assets/images/product_digital_key_1796314950779.jpg",
                ),
                (
                    "2022 Aged Account [Full Access]",
                    "Email access [FirstMails]. No 2FA is listed. Clean registration history. Nitro redemption eligibility for 1-month or 3-month offers depends on Discord current eligibility rules. Instant delivery.",
                    0.44,
                    "Aged Accounts",
                    "automatic",
                    0,
                    "/src/assets/images/product_digital_key_1796314950779.jpg",
                ),
                (
                    "2021 Aged Account [Full Access]",
                    "Email access [FirstMails]. No 2FA is listed. Clean registration history. Nitro redemption eligibility for 1-month or 3-month offers depends on Discord current eligibility rules. Instant delivery.",
                    0.52,
                    "Aged Accounts",
                    "automatic",
                    0,
                    "/src/assets/images/product_digital_key_1796314950779.jpg",
                ),
                (
                    "2019 Aged Account [Full Access]",
                    "Email access [FirstMails]. No 2FA is listed. Clean registration history. Nitro redemption eligibility for 1-month or 3-month offers depends on Discord current eligibility rules. Instant delivery.",
                    0.77,
                    "Aged Accounts",
                    "automatic",
                    0,
                    "/src/assets/images/product_digital_key_1796314950779.jpg",
                ),
                (
                    "2018 Aged Account [Full Access]",
                    "Email access [FirstMails]. No 2FA is listed. Clean registration history. Nitro redemption eligibility for 1-month or 3-month offers depends on Discord current eligibility rules. Instant delivery.",
                    1.0,
                    "Aged Accounts",
                    "automatic",
                    0,
                    "/src/assets/images/product_digital_key_1796314950779.jpg",
                ),
            ]
            for name, desc, price, cat, dtype, mstock, img in seed_products:
                conn.execute(
                    """
                    INSERT INTO products (
                        guild_id, name, description, price, image_url, category,
                        delivery_type, manual_stock, active, created_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
                    """,
                    (GUILD_ID, name, desc, price, img, cat, dtype, mstock, created),
                )
        conn.commit()


def normalize_stripe_currency(raw: Optional[str]) -> str:
    cleaned = (raw or "").strip().lower()
    return cleaned if re.fullmatch(r"[a-z]{3}", cleaned) else "usd"


def get_stripe_secrets(conn: sqlite3.Connection) -> dict[str, str]:
    rows = conn.execute("SELECT key, value FROM shop_settings").fetchall()
    m = {r["key"]: r["value"] for r in rows}
    raw_secret = (m.get("stripe_secret_key") or os.environ.get("STRIPE_SECRET_KEY") or "").strip()
    secret_key = raw_secret if (raw_secret and raw_secret != "PASTE_STRIPE_SECRET_KEY_HERE") else ""
    pub_key = (m.get("stripe_publishable_key") or os.environ.get("STRIPE_PUBLISHABLE_KEY") or "").strip()
    raw_wh = (m.get("stripe_webhook_secret") or os.environ.get("STRIPE_WEBHOOK_SECRET") or "").strip()
    webhook_secret = raw_wh if (raw_wh and raw_wh != "PASTE_STRIPE_WEBHOOK_SECRET_HERE") else ""
    currency = normalize_stripe_currency(m.get("stripe_currency") or os.environ.get("STRIPE_CURRENCY"))
    return {
        "secretKey": secret_key,
        "publishableKey": pub_key,
        "webhookSecret": webhook_secret,
        "currency": currency,
    }


def get_shop_settings(conn: sqlite3.Connection) -> dict[str, Any]:
    rows = conn.execute("SELECT key, value FROM shop_settings").fetchall()
    m = {r["key"]: r["value"] for r in rows}
    stripe = get_stripe_secrets(conn)
    return {
        "shopName": m.get("shop_name") or SHOP_NAME,
        "logoUrl": m.get("logo_url") or "",
        "currency": m.get("currency") or SHOP_CURRENCY,
        "paymentInstructions": m.get("payment_instructions")
        or "Contact staff for payment instructions, then submit your payment reference.",
        "ownerDiscordId": m.get("owner_discord_id")
        or (os.environ.get("OWNER_DISCORD_ID") or "").strip(),
        "cryptoAddresses": {
            "LTC": (m.get("ltc_address") or os.environ.get("LTC_ADDRESS") or "").strip(),
            "BTC": (m.get("btc_address") or os.environ.get("BTC_ADDRESS") or "").strip(),
            "ETH": (m.get("eth_address") or os.environ.get("ETH_ADDRESS") or "").strip(),
            "SOL": (m.get("sol_address") or os.environ.get("SOL_ADDRESS") or "").strip(),
        },
        "stripeEnabled": bool(stripe["secretKey"]),
        "stripePublishableKey": stripe["publishableKey"],
        "stripeCurrency": stripe["currency"],
    }


def get_runtime_bot_config(conn: sqlite3.Connection) -> dict[str, Any]:
    rows = conn.execute("SELECT key, value FROM shop_settings").fetchall()
    m = {r["key"]: r["value"] for r in rows}
    raw_token = (m.get("discord_token") or os.environ.get("DISCORD_TOKEN") or "").strip()
    token_ok = bool(raw_token and raw_token != "PASTE_BOT_TOKEN_HERE")
    token_hint = f"Configured (ends in ...{raw_token[-4:]})" if token_ok else "Not configured"
    stripe = get_stripe_secrets(conn)
    sk_ok = bool(stripe["secretKey"])
    sk_hint = f"Configured (ends in ...{stripe['secretKey'][-4:]})" if sk_ok else "Not configured"
    wh_ok = bool(stripe["webhookSecret"])
    wh_hint = f"Configured (ends in ...{stripe['webhookSecret'][-4:]})" if wh_ok else "Optional · Not configured"
    return {
        "shopName": m.get("shop_name") or os.environ.get("SHOP_NAME") or SHOP_NAME,
        "currency": m.get("currency") or os.environ.get("SHOP_CURRENCY") or SHOP_CURRENCY,
        "paymentInstructions": m.get("payment_instructions")
        or os.environ.get("PAYMENT_INSTRUCTIONS")
        or "Contact staff for payment instructions, then submit your payment reference.",
        "ownerDiscordId": (m.get("owner_discord_id") or os.environ.get("OWNER_DISCORD_ID") or "").strip(),
        "ltcAddress": (m.get("ltc_address") or os.environ.get("LTC_ADDRESS") or "").strip(),
        "btcAddress": (m.get("btc_address") or os.environ.get("BTC_ADDRESS") or "").strip(),
        "ethAddress": (m.get("eth_address") or os.environ.get("ETH_ADDRESS") or "").strip(),
        "solAddress": (m.get("sol_address") or os.environ.get("SOL_ADDRESS") or "").strip(),
        "stripePublishableKey": stripe["publishableKey"],
        "stripeCurrency": stripe["currency"],
        "stripeSecretConfigured": sk_ok,
        "stripeSecretHint": sk_hint,
        "stripeWebhookConfigured": wh_ok,
        "stripeWebhookHint": wh_hint,
        "guildId": (m.get("discord_guild_id") or os.environ.get("GUILD_ID") or "").strip(),
        "staffRoleId": (m.get("discord_staff_role_id") or os.environ.get("STAFF_ROLE_ID") or "").strip(),
        "verifiedRoleId": (m.get("discord_verified_role_id") or os.environ.get("VERIFIED_ROLE_ID") or "").strip(),
        "unverifiedRoleId": (m.get("discord_unverified_role_id") or os.environ.get("UNVERIFIED_ROLE_ID") or "").strip(),
        "verifyChannelId": (m.get("discord_verify_channel_id") or os.environ.get("VERIFY_CHANNEL_ID") or "").strip(),
        "orderCategoryId": (m.get("discord_order_category_id") or os.environ.get("ORDER_CATEGORY_ID") or "").strip(),
        "logChannelId": (m.get("discord_log_channel_id") or os.environ.get("LOG_CHANNEL_ID") or "").strip(),
        "botToken": raw_token if token_ok else "",
        "botTokenConfigured": token_ok,
        "botTokenHint": token_hint,
        "botRestartRequestedAt": m.get("bot_restart_requested_at") or "",
    }


def log_security_event(
    conn: sqlite3.Connection,
    actor: str,
    actor_type: str,
    action: str,
    details: str,
    ip_address: str = "",
) -> None:
    try:
        conn.execute(
            """
            INSERT INTO security_audit_logs (actor, actor_type, action, details, ip_address, created_at)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (
                (actor or "")[:120],
                actor_type,
                (action or "")[:120],
                (details or "")[:500],
                (ip_address or "")[:80],
                now_iso(),
            ),
        )
        conn.commit()
    except sqlite3.Error:
        pass


# ---------------- Password & Session Security ----------------


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    derived = hashlib.scrypt(password.encode("utf-8"), salt=salt, n=16384, r=8, p=1, dklen=64)
    return f"scrypt${salt.hex()}${derived.hex()}"


def verify_password(password: str, stored_hash: str) -> bool:
    parts = (stored_hash or "").split("$")
    if len(parts) != 3 or parts[0] != "scrypt":
        return False
    _, salt_hex, hash_hex = parts
    try:
        salt = bytes.fromhex(salt_hex)
        expected = bytes.fromhex(hash_hex)
    except ValueError:
        return False
    actual = hashlib.scrypt(
        password.encode("utf-8"), salt=salt, n=16384, r=8, p=1, dklen=len(expected)
    )
    return hmac.compare_digest(actual, expected)


def get_signing_secret(conn: sqlite3.Connection) -> str:
    try:
        row = conn.execute(
            "SELECT value FROM shop_settings WHERE key = 'session_secret'"
        ).fetchone()
        if row and len((row["value"] or "").strip()) >= 32:
            return row["value"].strip()
    except sqlite3.Error:
        pass
    env_sec = (os.environ.get("SESSION_SECRET") or "").strip()
    return env_sec if len(env_sec) >= 32 else EPHEMERAL_FALLBACK_SECRET


def b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def b64url_decode(data: str) -> bytes:
    pad = "=" * ((4 - len(data) % 4) % 4)
    return base64.urlsafe_b64decode(data + pad)


def sign_payload(encoded_payload: str, secret: str) -> str:
    digest = hmac.new(secret.encode("utf-8"), encoded_payload.encode("ascii"), hashlib.sha256).digest()
    return b64url_encode(digest)


def issue_session_token(
    conn: sqlite3.Connection,
    subject_type: str,
    subject_id: int,
    username: str,
    ip_address: str,
) -> str:
    jti = secrets.token_hex(16)
    iat = now_ms()
    exp = iat + TOKEN_TTL_MS
    payload = {
        "jti": jti,
        "sub": subject_id,
        "type": subject_type,
        "username": username,
        "iat": iat,
        "exp": exp,
    }
    encoded_payload = b64url_encode(json.dumps(payload, separators=(",", ":")).encode("utf-8"))
    sig = sign_payload(encoded_payload, get_signing_secret(conn))
    expires_iso = (
        datetime.fromtimestamp(exp / 1000, tz=timezone.utc)
        .isoformat(timespec="milliseconds")
        .replace("+00:00", "Z")
    )
    conn.execute(
        """
        INSERT INTO sessions (token_id, subject_type, subject_id, username, expires_at, revoked, ip_address, created_at)
        VALUES (?, ?, ?, ?, ?, 0, ?, ?)
        """,
        (jti, subject_type, subject_id, username, expires_iso, ip_address, now_iso()),
    )
    conn.commit()
    return f"{encoded_payload}.{sig}"


def parse_iso_ms(val: str) -> int:
    try:
        clean = val.replace("Z", "+00:00")
        return int(datetime.fromisoformat(clean).timestamp() * 1000)
    except Exception:
        return 0


def verify_session_token(conn: sqlite3.Connection, token: str) -> Optional[dict[str, Any]]:
    if "." not in token:
        return None
    encoded_payload, provided_sig = token.split(".", 1)
    if not encoded_payload or not provided_sig:
        return None
    expected_sig = sign_payload(encoded_payload, get_signing_secret(conn))
    if not hmac.compare_digest(provided_sig, expected_sig):
        return None
    try:
        parsed = json.loads(b64url_decode(encoded_payload).decode("utf-8"))
    except Exception:
        return None
    if not isinstance(parsed, dict) or not parsed.get("jti") or not parsed.get("exp"):
        return None
    if int(parsed["exp"]) < now_ms():
        return None
    row = conn.execute(
        "SELECT revoked, expires_at FROM sessions WHERE token_id = ?", (parsed["jti"],)
    ).fetchone()
    if not row or row["revoked"] != 0 or parse_iso_ms(row["expires_at"]) < now_ms():
        return None
    return parsed


def revoke_session_token(conn: sqlite3.Connection, token: str) -> None:
    parsed = verify_session_token(conn, token)
    if parsed:
        conn.execute("UPDATE sessions SET revoked = 1 WHERE token_id = ?", (parsed["jti"],))
        conn.commit()


def check_login_lockout(key: str) -> tuple[bool, int]:
    with RATE_LOCK:
        entry = FAILED_LOGINS.get(key)
        if not entry:
            return False, 0
        until = entry.get("lockedUntil", 0.0)
        now = time.time()
        if until > now:
            return True, int(max(1, round(until - now)))
        if until > 0 and until <= now:
            FAILED_LOGINS.pop(key, None)
        return False, 0


def record_failed_login(conn: sqlite3.Connection, key: str, username: str, ip: str) -> None:
    lock_triggered = False
    count = 0
    with RATE_LOCK:
        entry = FAILED_LOGINS.setdefault(key, {"count": 0, "lockedUntil": 0.0})
        entry["count"] += 1
        count = entry["count"]
        if count >= 5:
            entry["lockedUntil"] = time.time() + 300.0
            lock_triggered = True
    if lock_triggered:
        log_security_event(
            conn,
            username or "unknown",
            "system",
            "LOGIN_LOCKOUT",
            f"Account temporarily locked after {count} failed attempts",
            ip,
        )


def clear_failed_login(key: str) -> None:
    with RATE_LOCK:
        FAILED_LOGINS.pop(key, None)


def check_rate_limit(bucket_key: str, window_sec: float, max_hits: int) -> bool:
    now = time.time()
    with RATE_LOCK:
        hits = [t for t in RATE_BUCKETS.get(bucket_key, []) if now - t < window_sec]
        if len(hits) >= max_hits:
            RATE_BUCKETS[bucket_key] = hits
            return False
        hits.append(now)
        RATE_BUCKETS[bucket_key] = hits
        return True


def sanitize_image_url(url: str) -> str:
    trimmed = (url or "").strip()
    if not trimmed:
        return ""
    if trimmed.startswith("/src/assets/"):
        return trimmed[:500]
    if UPLOAD_URL_RE.match(trimmed):
        return trimmed
    try:
        parsed = urllib.parse.urlparse(trimmed)
        if parsed.scheme in ("http", "https") and parsed.netloc:
            return trimmed[:500]
    except Exception:
        return ""
    return ""


def save_validated_image_upload(data_url: str) -> str:
    match = DATA_URL_RE.match((data_url or "").strip())
    if not match:
        raise ValueError("Only PNG, JPEG, or WEBP image uploads are allowed.")
    try:
        raw = base64.b64decode(match.group(2), validate=True)
    except Exception as exc:
        raise ValueError("Invalid base64 image payload.") from exc

    if len(raw) == 0 or len(raw) > 2 * 1024 * 1024:
        raise ValueError("Image file must be under 2 MB.")

    ext: Optional[str] = None
    if len(raw) >= 8 and raw[:4] == b"\x89PNG":
        ext = "png"
    elif len(raw) >= 3 and raw[:3] == b"\xff\xd8\xff":
        ext = "jpg"
    elif len(raw) >= 12 and raw[:4] == b"RIFF" and raw[8:12] == b"WEBP":
        ext = "webp"
    if not ext:
        raise ValueError("Invalid image file signature.")

    UPLOADS_DIR.mkdir(parents=True, exist_ok=True)
    filename = f"{uuid.uuid4()}.{ext}"
    target = (UPLOADS_DIR / filename).resolve()
    if not str(target).startswith(str(UPLOADS_DIR.resolve()) + os.sep):
        raise ValueError("Invalid upload destination path.")
    target.write_bytes(raw)
    return f"/uploads/{filename}"


# ---------------- Discord REST Helpers ----------------


def is_snowflake(val: Optional[str]) -> bool:
    return bool(val and SNOWFLAKE_RE.match(val.strip()))


def discord_request(
    method: str, path: str, token: str, payload: Optional[dict[str, Any]] = None
) -> tuple[int, Any]:
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    req = urllib.request.Request(
        f"{DISCORD_API_BASE}{path}",
        data=data,
        method=method,
        headers={
            "Authorization": f"Bot {token}",
            "Content-Type": "application/json",
            "User-Agent": "BlankStoreBot/1.0",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=8.0) as resp:
            raw = resp.read().decode("utf-8", errors="replace")
            return resp.status, (json.loads(raw) if raw else {})
    except urllib.error.HTTPError as err:
        return err.code, {}
    except Exception:
        return 0, {}


def post_log_embed(conn: sqlite3.Connection, embed: dict[str, Any]) -> bool:
    cfg = get_runtime_bot_config(conn)
    if not cfg["botTokenConfigured"] or not is_snowflake(cfg["logChannelId"]):
        return False
    body = {
        "embeds": [
            {
                **embed,
                "footer": embed.get("footer") or {"text": cfg["shopName"]},
                "timestamp": embed.get("timestamp") or now_iso(),
            }
        ]
    }
    status, _ = discord_request(
        "POST", f"/channels/{cfg['logChannelId']}/messages", cfg["botToken"], body
    )
    return 200 <= status < 300


def send_discord_dm(conn: sqlite3.Connection, discord_user_id: Optional[str], embed: dict[str, Any]) -> bool:
    cfg = get_runtime_bot_config(conn)
    if not cfg["botTokenConfigured"] or not is_snowflake(discord_user_id):
        return False
    status, dm_ch = discord_request(
        "POST",
        "/users/@me/channels",
        cfg["botToken"],
        {"recipient_id": str(discord_user_id).strip()},
    )
    if not (200 <= status < 300) or not isinstance(dm_ch, dict) or not dm_ch.get("id"):
        return False
    msg_status, _ = discord_request(
        "POST",
        f"/channels/{dm_ch['id']}/messages",
        cfg["botToken"],
        {
            "embeds": [
                {
                    **embed,
                    "footer": embed.get("footer") or {"text": cfg["shopName"]},
                    "timestamp": embed.get("timestamp") or now_iso(),
                }
            ]
        },
    )
    return 200 <= msg_status < 300


def create_manual_ticket_channel(
    conn: sqlite3.Connection,
    order_id: int,
    customer_username: str,
    discord_user_id: Optional[str],
    items_summary: str,
    total: float,
    notes: str = "",
) -> tuple[Optional[str], bool]:
    cfg = get_runtime_bot_config(conn)
    if not cfg["botTokenConfigured"] or not is_snowflake(cfg["guildId"]):
        return None, False

    overwrites: list[dict[str, Any]] = [
        {"id": cfg["guildId"], "type": 0, "deny": "1024"}
    ]
    if is_snowflake(cfg["staffRoleId"]):
        overwrites.append({"id": cfg["staffRoleId"], "type": 0, "allow": "3072"})
    if is_snowflake(discord_user_id):
        overwrites.append({"id": str(discord_user_id).strip(), "type": 1, "allow": "68608"})

    payload: dict[str, Any] = {
        "name": f"manual-{order_id}",
        "type": 0,
        "topic": f"Manual Order #{order_id} | Customer: {customer_username}",
        "permission_overwrites": overwrites,
    }
    if is_snowflake(cfg["orderCategoryId"]):
        payload["parent_id"] = cfg["orderCategoryId"]

    status, ch_data = discord_request(
        "POST", f"/guilds/{cfg['guildId']}/channels", cfg["botToken"], payload
    )
    if not (200 <= status < 300) or not isinstance(ch_data, dict):
        return None, False

    channel_id = ch_data.get("id")
    if channel_id:
        buyer_mention = f"<@{discord_user_id}>" if is_snowflake(discord_user_id) else f"**{customer_username}**"
        fields = [
            {"name": "Buyer", "value": buyer_mention, "inline": True},
            {"name": "Estimated Total", "value": f"{cfg['currency']}{total:.2f}", "inline": True},
            {"name": "Items Requested", "value": items_summary[:1000]},
        ]
        if notes:
            fields.append({"name": "Customer Notes", "value": notes[:500]})
        discord_request(
            "POST",
            f"/channels/{channel_id}/messages",
            cfg["botToken"],
            {
                "embeds": [
                    {
                        "title": f"Manual Purchase Ticket #{order_id}",
                        "description": f"Created from the {cfg['shopName']} web portal.",
                        "color": 0x3B82F6,
                        "fields": fields,
                        "footer": {"text": f"{cfg['shopName']} · Persistent Audit Ticket"},
                        "timestamp": now_iso(),
                    }
                ]
            },
        )

    post_log_embed(
        conn,
        {
            "title": f"New Manual Ticket #{order_id}",
            "color": 0x3B82F6,
            "fields": [
                {"name": "Customer", "value": customer_username, "inline": True},
                {"name": "Total", "value": f"{cfg['currency']}{total:.2f}", "inline": True},
                {
                    "name": "Channel",
                    "value": f"<#{channel_id}>" if channel_id else "Web Portal Only",
                    "inline": True,
                },
            ],
        },
    )
    return channel_id, True


def apply_unverified_role_lockdown(conn: sqlite3.Connection) -> dict[str, Any]:
    cfg = get_runtime_bot_config(conn)
    if not cfg["botTokenConfigured"]:
        return {"ok": False, "updatedChannels": 0, "error": "Discord bot token is not configured."}
    if not is_snowflake(cfg["guildId"]):
        return {"ok": False, "updatedChannels": 0, "error": "Guild ID is not configured."}
    if not is_snowflake(cfg["unverifiedRoleId"]):
        return {"ok": False, "updatedChannels": 0, "error": "Unverified Role ID is not configured."}

    status, channels = discord_request(
        "GET", f"/guilds/{cfg['guildId']}/channels", cfg["botToken"]
    )
    if not (200 <= status < 300) or not isinstance(channels, list):
        return {
            "ok": False,
            "updatedChannels": 0,
            "error": f"Discord API returned {status} while listing guild channels.",
        }

    updated = 0
    for ch in channels:
        ch_id = str(ch.get("id") or "")
        if not ch_id:
            continue
        is_verify = bool(cfg["verifyChannelId"] and ch_id == cfg["verifyChannelId"])
        if is_verify:
            st, _ = discord_request(
                "PUT",
                f"/channels/{ch_id}/permissions/{cfg['unverifiedRoleId']}",
                cfg["botToken"],
                {"type": 0, "allow": "66560", "deny": "2048"},
            )
            if 200 <= st < 300:
                updated += 1
        else:
            st, _ = discord_request(
                "PUT",
                f"/channels/{ch_id}/permissions/{cfg['unverifiedRoleId']}",
                cfg["botToken"],
                {"type": 0, "allow": "0", "deny": "1024"},
            )
            if 200 <= st < 300:
                updated += 1
            if is_snowflake(cfg["verifiedRoleId"]):
                discord_request(
                    "PUT",
                    f"/channels/{ch_id}/permissions/{cfg['verifiedRoleId']}",
                    cfg["botToken"],
                    {"type": 0, "allow": "1024", "deny": "0"},
                )

    return {"ok": True, "updatedChannels": updated}


def sanitize_env_val(value: str) -> str:
    return re.sub(r"[\r\n]", "", value or "").strip()


def upsert_env_file(updates: dict[str, Optional[str]]) -> None:
    lines = ENV_FILE_PATH.read_text(encoding="utf-8").splitlines() if ENV_FILE_PATH.is_file() else []
    handled: set[str] = set()
    next_lines: list[str] = []

    for line in lines:
        trimmed = line.strip()
        if not trimmed or trimmed.startswith("#") or "=" not in line:
            if line != "" or next_lines:
                next_lines.append(line)
            continue
        key, _ = line.split("=", 1)
        key = key.strip()
        if key in updates:
            handled.add(key)
            val = updates[key]
            if val is None:
                continue
            safe = sanitize_env_val(val).replace('"', '\\"')
            next_lines.append(f'{key}="{safe}"')
        else:
            next_lines.append(line)

    for key, val in updates.items():
        if key not in handled and val is not None:
            safe = sanitize_env_val(val).replace('"', '\\"')
            next_lines.append(f'{key}="{safe}"')

    ENV_FILE_PATH.write_text("\n".join(next_lines).rstrip() + "\n", encoding="utf-8")
    try:
        os.chmod(ENV_FILE_PATH, 0o600)
    except OSError:
        pass


def list_backup_files() -> list[dict[str, Any]]:
    BACKUPS_DIR.mkdir(parents=True, exist_ok=True)
    results: list[dict[str, Any]] = []
    base = BACKUPS_DIR.resolve()
    for entry in BACKUPS_DIR.iterdir():
        if not entry.is_file() or not BACKUP_FILENAME_RE.match(entry.name):
            continue
        resolved = entry.resolve()
        if not str(resolved).startswith(str(base) + os.sep):
            continue
        st = resolved.stat()
        results.append(
            {
                "filename": entry.name,
                "format": "sqlite3" if entry.name.endswith(".sqlite3") else "json",
                "sizeBytes": st.st_size,
                "createdAt": datetime.fromtimestamp(st.st_mtime, tz=timezone.utc)
                .isoformat(timespec="milliseconds")
                .replace("+00:00", "Z"),
            }
        )
    results.sort(key=lambda r: r["createdAt"], reverse=True)
    return results


def build_manual_delivery_note(owner_discord_id: str) -> str:
    owner_label = f"Owner ID ({owner_discord_id})" if owner_discord_id else "the Shop Owner"
    return (
        f"Download your invoice (PNG receipt) from Orders & Invoices and DM {owner_label} "
        "with the invoice so we can deliver your product directly to your account."
    )


def normalize_delivery_type(raw: Any) -> str:
    return "manual" if isinstance(raw, str) and raw.strip().lower() == "manual" else "automatic"


def parse_json_list(raw: str) -> list[str]:
    try:
        parsed = json.loads(raw)
        if isinstance(parsed, list):
            return [p for p in parsed if isinstance(p, str) and p in ALL_PERMISSIONS]
    except Exception:
        pass
    return []


# ---------------- Stripe REST & Order Fulfillment Helpers ----------------


def verify_stripe_webhook_signature(raw_body: bytes, sig_header: str, secret: str) -> bool:
    if not sig_header or not secret or not raw_body:
        return False
    timestamp = ""
    signatures: list[str] = []
    for part in sig_header.split(","):
        part = part.strip()
        if "=" not in part:
            continue
        k, v = part.split("=", 1)
        k = k.strip()
        v = v.strip()
        if k == "t":
            timestamp = v
        elif k == "v1" and v:
            signatures.append(v)
    if not timestamp.isdigit() or not signatures:
        return False
    if abs(int(time.time()) - int(timestamp)) > 300:
        return False
    signed_payload = f"{timestamp}.".encode("utf-8") + raw_body
    expected_hex = hmac.new(secret.encode("utf-8"), signed_payload, hashlib.sha256).hexdigest()
    for sig in signatures:
        if re.fullmatch(r"[a-fA-F0-9]{64}", sig) and hmac.compare_digest(expected_hex, sig.lower()):
            return True
    return False


def create_stripe_checkout_session(
    secret_key: str,
    currency: str,
    origin: str,
    order_id: int,
    shop_name: str,
    customer_username: str,
    total: float,
    items_summary: str,
) -> tuple[str, str]:
    curr = normalize_stripe_currency(currency)
    mult = 1 if curr in ZERO_DECIMAL_CURRENCIES else 100
    unit_amount = int(round(float(total) * mult))
    if unit_amount <= 0:
        raise ValueError("Stripe Checkout requires an order total greater than 0.")

    params = {
        "mode": "payment",
        "payment_method_types[0]": "card",
        "success_url": f"{origin}/?stripe_success=1&order_id={order_id}&session_id={{CHECKOUT_SESSION_ID}}",
        "cancel_url": f"{origin}/?stripe_cancel=1&order_id={order_id}",
        "client_reference_id": str(order_id),
        "metadata[order_id]": str(order_id),
        "metadata[customer_username]": customer_username[:100],
        "line_items[0][quantity]": "1",
        "line_items[0][price_data][currency]": curr,
        "line_items[0][price_data][unit_amount]": str(unit_amount),
        "line_items[0][price_data][product_data][name]": f"{shop_name} · Order #{order_id}"[:120],
    }
    if items_summary:
        params["line_items[0][price_data][product_data][description]"] = re.sub(
            r"\s+", " ", items_summary
        ).strip()[:220]

    body_bytes = urllib.parse.urlencode(params).encode("utf-8")
    req = urllib.request.Request(
        "https://api.stripe.com/v1/checkout/sessions",
        data=body_bytes,
        method="POST",
        headers={
            "Authorization": f"Bearer {secret_key}",
            "Content-Type": "application/x-www-form-urlencoded",
            "User-Agent": "BlankStoreStripe/1.0",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=12.0) as resp:
            payload = json.loads(resp.read().decode("utf-8", errors="replace"))
    except urllib.error.HTTPError as err:
        raw_err = err.read().decode("utf-8", errors="replace")
        try:
            err_json = json.loads(raw_err)
            msg = err_json.get("error", {}).get("message") or f"Stripe error ({err.code})."
        except Exception:
            msg = f"Stripe rejected Checkout Session ({err.code})."
        raise ValueError(msg)
    except Exception as exc:
        raise ValueError(f"Unable to reach Stripe API: {exc}")

    sid = str(payload.get("id") or "")
    url = str(payload.get("url") or "")
    if not sid or not url:
        raise ValueError("Stripe did not return a valid Checkout Session URL.")
    return sid, url


def retrieve_stripe_checkout_session(secret_key: str, session_id: str) -> dict[str, Any]:
    req = urllib.request.Request(
        f"https://api.stripe.com/v1/checkout/sessions/{urllib.parse.quote(session_id, safe='')}",
        method="GET",
        headers={
            "Authorization": f"Bearer {secret_key}",
            "User-Agent": "BlankStoreStripe/1.0",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=12.0) as resp:
            return json.loads(resp.read().decode("utf-8", errors="replace"))
    except urllib.error.HTTPError as err:
        raw_err = err.read().decode("utf-8", errors="replace")
        try:
            err_json = json.loads(raw_err)
            msg = err_json.get("error", {}).get("message") or f"Stripe verify error ({err.code})."
        except Exception:
            msg = f"Stripe session lookup failed ({err.code})."
        raise ValueError(msg)
    except Exception as exc:
        raise ValueError(f"Unable to reach Stripe API: {exc}")


def fulfill_order_by_id(
    conn: sqlite3.Connection,
    order_id: int,
    actor_label: str,
    actor_type: str,
    payment_ref_override: str = "",
    ip_address: str = "",
) -> dict[str, Any]:
    order = conn.execute(
        "SELECT id, status, user_id, web_user_id, customer_username, order_type, total FROM orders WHERE id = ?",
        (order_id,),
    ).fetchone()
    if not order:
        return {"ok": False, "statusCode": 404, "error": "Order not found."}
    if order["status"] == "completed":
        return {"ok": True, "alreadyCompleted": True, "deliveredCount": 0}
    if order["status"] not in ("awaiting_payment", "payment_submitted", "ticket_open"):
        return {
            "ok": False,
            "statusCode": 400,
            "error": f"Order cannot be approved from status: {order['status']}",
        }

    target_did: Optional[str] = None
    if order["web_user_id"]:
        wu = conn.execute(
            "SELECT discord_user_id FROM web_users WHERE id = ?", (order["web_user_id"],)
        ).fetchone()
        if wu:
            target_did = wu["discord_user_id"]
    elif len(str(order["user_id"])) >= 15:
        target_did = str(order["user_id"])

    items = conn.execute(
        """
        SELECT oi.product_id, oi.product_name, oi.quantity,
               COALESCE(p.delivery_type, 'automatic') as delivery_type
        FROM order_items oi
        LEFT JOIN products p ON p.id = oi.product_id
        WHERE oi.order_id = ?
        """,
        (order_id,),
    ).fetchall()
    has_manual = order["order_type"] == "manual_ticket" or any(
        it["delivery_type"] == "manual" for it in items
    )

    selected_stock: list[tuple[int, str]] = []
    manual_deductions: list[tuple[int, str, int]] = []
    for it in items:
        if it["product_id"] <= 0:
            continue
        if it["delivery_type"] == "manual":
            prow = conn.execute(
                "SELECT COALESCE(manual_stock, 0) as cnt FROM products WHERE id = ?",
                (it["product_id"],),
            ).fetchone()
            avail = int(prow["cnt"]) if prow else 0
            if avail < it["quantity"]:
                return {
                    "ok": False,
                    "statusCode": 400,
                    "error": f"Insufficient manual stock for {it['product_name']} (need {it['quantity']}, have {avail}).",
                }
            manual_deductions.append((it["product_id"], it["product_name"], it["quantity"]))
            continue

        srows = conn.execute(
            "SELECT id, item FROM stock WHERE product_id = ? AND order_id IS NULL ORDER BY id ASC LIMIT ?",
            (it["product_id"], it["quantity"]),
        ).fetchall()
        if len(srows) < it["quantity"]:
            return {
                "ok": False,
                "statusCode": 400,
                "error": f"Insufficient stock for {it['product_name']}. Add stock first.",
            }
        for sr in srows:
            selected_stock.append((sr["id"], sr["item"]))

    delivered_items: list[str] = []
    delivered_count = 0
    for sid, sval in selected_stock:
        conn.execute("UPDATE stock SET order_id = ? WHERE id = ? AND order_id IS NULL", (order_id, sid))
        delivered_items.append(sval)
        delivered_count += 1
    for pid, _pname, qty in manual_deductions:
        conn.execute(
            "UPDATE products SET manual_stock = manual_stock - ? WHERE id = ? AND COALESCE(manual_stock, 0) >= ?",
            (qty, pid, qty),
        )
        delivered_count += qty

    if payment_ref_override:
        conn.execute(
            "UPDATE orders SET status = 'completed', payment_method = 'STRIPE', payment_reference = ?, updated_at = ? WHERE id = ?",
            (payment_ref_override[:200], now_iso(), order_id),
        )
    else:
        conn.execute(
            "UPDATE orders SET status = 'completed', updated_at = ? WHERE id = ?",
            (now_iso(), order_id),
        )
    conn.commit()

    log_security_event(
        conn,
        actor_label,
        actor_type,
        "STRIPE_PAYMENT_VERIFIED" if payment_ref_override else "ORDER_APPROVE",
        f"Approved order #{order_id} ({delivered_count} units)",
        ip_address,
    )
    s = get_shop_settings(conn)
    dm_parts = []
    if delivered_items:
        dm_parts.append("**Delivered Items:**\n" + "\n".join(f"`{x}`" for x in delivered_items))
    if has_manual:
        dm_parts.append(
            f"**Manual Delivery Instructions:**\n{build_manual_delivery_note(s['ownerDiscordId'])}"
        )
    if not dm_parts:
        dm_parts.append("Your order is marked **PAID** and completed.")
    send_discord_dm(
        conn,
        target_did,
        {
            "title": f"{s['shopName']} · Order #{order_id} PAID & Completed",
            "description": "\n\n".join(dm_parts)[:3800],
            "color": 0x10B981,
            "fields": [
                {"name": "Invoice", "value": f"INV-{str(order_id).zfill(5)}", "inline": True},
                {"name": "Stamp", "value": "PAID", "inline": True},
                {"name": "Total", "value": f"{s['currency']}{float(order['total']):.2f}", "inline": True},
            ],
        },
    )
    post_log_embed(
        conn,
        {
            "title": (
                f"Stripe Payment Verified · Order #{order_id}"
                if payment_ref_override
                else f"Order #{order_id} Approved & Delivered"
            ),
            "color": 0x10B981,
            "fields": [
                {"name": "Customer", "value": order["customer_username"] or "Member", "inline": True},
                {"name": "Verified By", "value": actor_label, "inline": True},
                {"name": "Units Delivered", "value": str(delivered_count), "inline": True},
            ],
        },
    )
    return {"ok": True, "deliveredCount": delivered_count}


# ---------------- HTTP Request Handler ----------------


class StoreHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, format: str, *args: Any) -> None:
        # Suppress noisy per-asset access logs unless errors occur
        return

    def client_ip(self) -> str:
        fwd = self.headers.get("X-Forwarded-For", "").split(",")[0].strip()
        addr = fwd or (self.client_address[0] if self.client_address else "unknown")
        return addr[:80]

    def send_security_headers(self) -> None:
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
        self.send_header(
            "Content-Security-Policy",
            "default-src 'self'; "
            "script-src 'self'; "
            "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; "
            "font-src 'self' https://fonts.gstatic.com data:; "
            "img-src 'self' data: https:; "
            "connect-src 'self'; "
            "frame-ancestors 'self' https://aistudio.google.com https://*.google.com",
        )

    def send_json(self, status: int, payload: Any) -> None:
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_security_headers()
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def send_file_safe(self, root: Path, rel_path: str) -> None:
        clean = urllib.parse.unquote(rel_path).lstrip("/")
        if not clean or ".." in Path(clean).parts:
            self.send_json(404, {"error": "Not found."})
            return
        base = root.resolve()
        target = (base / clean).resolve()
        if not str(target).startswith(str(base) + os.sep) or not target.is_file():
            self.send_json(404, {"error": "Not found."})
            return
        ctype, _ = mimetypes.guess_type(str(target))
        if target.suffix == ".js":
            ctype = "application/javascript; charset=utf-8"
        elif target.suffix == ".css":
            ctype = "text/css; charset=utf-8"
        elif target.suffix == ".html":
            ctype = "text/html; charset=utf-8"
        data = target.read_bytes()
        self.send_response(HTTPStatus.OK)
        self.send_security_headers()
        self.send_header("Content-Type", ctype or "application/octet-stream")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(data)

    def get_public_origin(self) -> str:
        raw_proto = (self.headers.get("X-Forwarded-Proto") or "http").split(",")[0].strip().lower()
        proto = "https" if raw_proto == "https" else "http"
        raw_host = (
            self.headers.get("X-Forwarded-Host")
            or self.headers.get("Host")
            or f"localhost:{PORT}"
        ).split(",")[0].strip()
        safe_host = raw_host if re.fullmatch(r"[a-zA-Z0-9._:-]+", raw_host) else f"localhost:{PORT}"
        return f"{proto}://{safe_host}"

    def read_raw_body(self) -> Optional[bytes]:
        raw_len = self.headers.get("Content-Length")
        if not raw_len:
            return b""
        try:
            length = int(raw_len)
        except ValueError:
            self.send_json(400, {"error": "Invalid Content-Length header."})
            return None
        if length < 0 or length > MAX_JSON_BODY_BYTES:
            self.send_json(413, {"error": "Request body too large."})
            return None
        return self.rfile.read(length) if length > 0 else b""

    def read_json_body(self) -> Optional[dict[str, Any]]:
        raw = self.read_raw_body()
        if raw is None:
            return None
        if not raw:
            return {}
        try:
            parsed = json.loads(raw.decode("utf-8"))
            return parsed if isinstance(parsed, dict) else {}
        except Exception:
            self.send_json(400, {"error": "Malformed JSON body."})
            return None

    def extract_bearer(self) -> Optional[str]:
        hdr = self.headers.get("Authorization", "")
        if hdr.startswith("Bearer "):
            return hdr[7:].strip()
        return None

    def require_customer(self, conn: sqlite3.Connection) -> Optional[dict[str, Any]]:
        token = self.extract_bearer()
        if not token:
            self.send_json(401, {"error": "Authentication required."})
            return None
        payload = verify_session_token(conn, token)
        if not payload or payload.get("type") != "customer":
            self.send_json(401, {"error": "Invalid or expired customer session."})
            return None
        user = conn.execute(
            "SELECT id, username, discord_user_id, verified FROM web_users WHERE id = ?",
            (payload["sub"],),
        ).fetchone()
        if not user or user["verified"] != 1:
            self.send_json(403, {"error": "Account is not verified or has been suspended."})
            return None
        return {
            "id": user["id"],
            "username": user["username"],
            "discordUserId": user["discord_user_id"],
            "jti": payload["jti"],
            "token": token,
        }

    def require_admin(
        self, conn: sqlite3.Connection, permission: Optional[str] = None, super_only: bool = False
    ) -> Optional[dict[str, Any]]:
        token = self.extract_bearer()
        if not token:
            self.send_json(401, {"error": "Admin authentication required."})
            return None
        payload = verify_session_token(conn, token)
        if not payload or payload.get("type") != "admin":
            self.send_json(401, {"error": "Invalid or expired admin session."})
            return None

        if int(payload["sub"]) == 0:
            env_user = (os.environ.get("ADMIN_USERNAME") or "").strip()
            env_pass = os.environ.get("ADMIN_PASSWORD") or ""
            if not env_user or not env_pass or not hmac.compare_digest(
                str(payload.get("username", "")).lower(), env_user.lower()
            ):
                self.send_json(401, {"error": "Admin session is no longer valid."})
                return None
            return {
                "id": 0,
                "username": env_user,
                "isSuperAdmin": True,
                "permissions": list(ALL_PERMISSIONS),
                "jti": payload["jti"],
                "token": token,
            }

        row = conn.execute(
            "SELECT id, username, is_super_admin, permissions, active FROM admins WHERE id = ?",
            (payload["sub"],),
        ).fetchone()
        if not row or row["active"] != 1:
            self.send_json(403, {"error": "Admin account disabled or not found."})
            return None

        is_super = row["is_super_admin"] == 1
        perms = list(ALL_PERMISSIONS) if is_super else parse_json_list(row["permissions"])

        if super_only and not is_super:
            self.send_json(
                403,
                {"error": "Only the Main Admin can manage bot environment settings or backups."},
            )
            return None
        if permission and not is_super and permission not in perms:
            self.send_json(403, {"error": f"Missing required permission: {permission}"})
            return None

        return {
            "id": row["id"],
            "username": row["username"],
            "isSuperAdmin": is_super,
            "permissions": perms,
            "jti": payload["jti"],
            "token": token,
        }

    # ---------------- Method Dispatch ----------------

    def do_HEAD(self) -> None:
        self.do_GET()

    def do_GET(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        query = urllib.parse.parse_qs(parsed.query)

        if path.startswith("/api/"):
            if not check_rate_limit(f"api:{self.client_ip()}", 300.0, 400):
                self.send_json(429, {"error": "Rate limit exceeded. Please slow down."})
                return
            self.handle_api_get(path, query)
            return

        if path.startswith("/uploads/"):
            self.send_file_safe(UPLOADS_DIR, path[len("/uploads/"):])
            return

        if path.startswith("/src/assets/"):
            self.send_file_safe(ASSETS_DIR, path[len("/src/assets/"):])
            return

        if path in ("/styles.css", "/app.js", "/index.html"):
            self.send_file_safe(WEB_DIR, path.lstrip("/"))
            return

        if path.startswith("/web/"):
            self.send_file_safe(WEB_DIR, path[len("/web/"):])
            return

        # Serve SPA HTML entry point for root or client paths
        self.send_file_safe(WEB_DIR, "index.html")

    def do_POST(self) -> None:
        self.dispatch_mutation("POST")

    def do_PATCH(self) -> None:
        self.dispatch_mutation("PATCH")

    def do_DELETE(self) -> None:
        self.dispatch_mutation("DELETE")

    def dispatch_mutation(self, method: str) -> None:
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        ip = self.client_ip()

        if path.startswith("/api/auth"):
            if not check_rate_limit(f"auth:{ip}", 600.0, 30):
                self.send_json(
                    429, {"error": "Too many authentication attempts. Please wait a few minutes."}
                )
                return
        elif path.startswith("/api/"):
            if not check_rate_limit(f"api:{ip}", 300.0, 400):
                self.send_json(429, {"error": "Rate limit exceeded. Please slow down."})
                return
        else:
            self.send_json(404, {"error": "Not found."})
            return

        if method == "POST" and path == "/api/webhooks/stripe":
            raw_body = self.read_raw_body()
            if raw_body is None:
                return
            self.handle_stripe_webhook(raw_body, ip)
            return

        body = self.read_json_body()
        if body is None:
            return
        self.handle_api_mutation(method, path, body)

    def handle_stripe_webhook(self, raw_body: bytes, ip: str) -> None:
        with DB_WRITE_LOCK, get_conn() as conn:
            stripe_sec = get_stripe_secrets(conn)
            wh_secret = stripe_sec["webhookSecret"]
            if not wh_secret:
                self.send_json(400, {"error": "Stripe webhook secret is not configured."})
                return
            sig_hdr = self.headers.get("Stripe-Signature", "")
            if not verify_stripe_webhook_signature(raw_body, sig_hdr, wh_secret):
                self.send_json(400, {"error": "Invalid Stripe webhook signature."})
                return
            try:
                event = json.loads(raw_body.decode("utf-8"))
            except Exception:
                self.send_json(400, {"error": "Malformed webhook JSON payload."})
                return

            etype = str(event.get("type") or "")
            if etype in ("checkout.session.completed", "checkout.session.async_payment_succeeded"):
                sess = (event.get("data") or {}).get("object") or {}
                if str(sess.get("payment_status") or "").lower() == "paid":
                    meta = sess.get("metadata") or {}
                    sid = str(sess.get("id") or "").strip()
                    oid_raw = meta.get("order_id") or sess.get("client_reference_id") or 0
                    try:
                        oid = int(oid_raw)
                    except (TypeError, ValueError):
                        oid = 0
                    if oid <= 0 and sid:
                        found = conn.execute(
                            "SELECT id FROM orders WHERE stripe_session_id = ?", (sid,)
                        ).fetchone()
                        if found:
                            oid = int(found["id"])
                    if oid > 0:
                        pay_ref = str(sess.get("payment_intent") or sid or "STRIPE_PAID")[:180]
                        res = fulfill_order_by_id(conn, oid, "Stripe Webhook", "system", pay_ref, ip)
                        if not res.get("ok") and not res.get("alreadyCompleted"):
                            log_security_event(
                                conn,
                                "Stripe Webhook",
                                "system",
                                "STRIPE_FULFILL_WARN",
                                f"Webhook paid order #{oid} failed delivery: {res.get('error')}",
                                ip,
                            )
            self.send_json(200, {"received": True})

    # ---------------- GET Handlers ----------------

    def handle_api_get(self, path: str, query: dict[str, list[str]]) -> None:
        with get_conn() as conn:
            if path == "/api/health":
                self.send_json(200, {"ok": True})
                return

            if path == "/api/shop/info":
                cfg = get_runtime_bot_config(conn)
                discord_ok = bool(cfg["botTokenConfigured"] and is_snowflake(cfg["logChannelId"]))
                s = get_shop_settings(conn)
                self.send_json(
                    200,
                    {
                        "shopName": s["shopName"],
                        "logoUrl": s["logoUrl"],
                        "currency": s["currency"],
                        "paymentInstructions": s["paymentInstructions"],
                        "ownerDiscordId": s["ownerDiscordId"],
                        "cryptoAddresses": s["cryptoAddresses"],
                        "stripeEnabled": s["stripeEnabled"],
                        "stripePublishableKey": s["stripePublishableKey"],
                        "stripeCurrency": s["stripeCurrency"],
                        "discordConnected": discord_ok,
                    },
                )
                return

            if path == "/api/products":
                q = (query.get("q", [""])[0] or "").strip().lower()
                max_price_raw = (query.get("maxPrice", [""])[0] or "").strip()
                max_price: Optional[float] = None
                try:
                    if max_price_raw:
                        mp = float(max_price_raw)
                        if mp > 0:
                            max_price = mp
                except ValueError:
                    pass

                rows = conn.execute(
                    """
                    SELECT p.id, p.name, p.description, p.price, p.image_url, p.category,
                           COALESCE(p.delivery_type, 'automatic') as delivery_type,
                           CASE
                             WHEN COALESCE(p.delivery_type, 'automatic') = 'manual'
                             THEN COALESCE(p.manual_stock, 0)
                             ELSE (SELECT COUNT(*) FROM stock s WHERE s.product_id = p.id AND s.order_id IS NULL)
                           END as stock_count
                    FROM products p
                    WHERE p.active = 1
                    ORDER BY p.id DESC
                    """
                ).fetchall()

                filtered = []
                for r in rows:
                    d = dict(r)
                    match_q = (
                        not q
                        or q in (d["name"] or "").lower()
                        or q in (d["description"] or "").lower()
                        or q in (d["category"] or "").lower()
                    )
                    match_p = max_price is None or float(d["price"]) <= max_price
                    if match_q and match_p:
                        filtered.append(d)
                self.send_json(200, {"products": filtered})
                return

            if path == "/api/auth/admin/bootstrap-status":
                env_ok = bool(
                    (os.environ.get("ADMIN_USERNAME") or "").strip()
                    and (os.environ.get("ADMIN_PASSWORD") or "")
                )
                cnt = conn.execute("SELECT COUNT(*) as cnt FROM admins").fetchone()["cnt"]
                self.send_json(200, {"needsSetup": (not env_ok) and cnt == 0, "envManaged": env_ok})
                return

            if path == "/api/customer/cart":
                cust = self.require_customer(conn)
                if not cust:
                    return
                rows = conn.execute(
                    """
                    SELECT c.product_id, c.quantity, p.name, p.price, p.image_url,
                           COALESCE(p.delivery_type, 'automatic') as delivery_type,
                           CASE
                             WHEN COALESCE(p.delivery_type, 'automatic') = 'manual'
                             THEN COALESCE(p.manual_stock, 0)
                             ELSE (SELECT COUNT(*) FROM stock s WHERE s.product_id = p.id AND s.order_id IS NULL)
                           END as stock_count
                    FROM carts c
                    JOIN products p ON p.id = c.product_id
                    WHERE c.user_id = ? AND p.active = 1
                    """,
                    (cust["id"],),
                ).fetchall()
                items = [dict(r) for r in rows]
                subtotal = round(sum(float(i["price"]) * int(i["quantity"]) for i in items), 2)
                self.send_json(200, {"items": items, "subtotal": subtotal})
                return

            if path == "/api/customer/orders":
                cust = self.require_customer(conn)
                if not cust:
                    return
                orders = conn.execute(
                    """
                    SELECT id, order_type, total, discount_code, discount_amount, status,
                           payment_reference, payment_method, stripe_session_id, channel_id, notes, created_at, updated_at
                    FROM orders
                    WHERE web_user_id = ?
                    ORDER BY id DESC
                    """,
                    (cust["id"],),
                ).fetchall()
                enriched = []
                for o in orders:
                    od = dict(o)
                    items = [
                        dict(it)
                        for it in conn.execute(
                            """
                            SELECT oi.product_id, oi.product_name, oi.quantity, oi.unit_price,
                                   COALESCE(p.delivery_type, 'automatic') as delivery_type
                            FROM order_items oi
                            LEFT JOIN products p ON p.id = oi.product_id
                            WHERE oi.order_id = ?
                            """,
                            (od["id"],),
                        ).fetchall()
                    ]
                    has_manual = od["order_type"] == "manual_ticket" or any(
                        it["delivery_type"] == "manual" for it in items
                    )
                    od["has_manual_delivery"] = has_manual
                    od["items"] = items
                    enriched.append(od)
                self.send_json(200, {"orders": enriched})
                return

            m_bill = re.fullmatch(r"/api/customer/orders/(\d+)/bill", path)
            if m_bill:
                cust = self.require_customer(conn)
                if not cust:
                    return
                oid = int(m_bill.group(1))
                order = conn.execute(
                    """
                    SELECT id, customer_username, order_type, total, discount_code, discount_amount,
                           status, payment_reference, payment_method, stripe_session_id, notes, created_at, updated_at
                    FROM orders WHERE id = ? AND web_user_id = ?
                    """,
                    (oid, cust["id"]),
                ).fetchone()
                if not order:
                    self.send_json(404, {"error": "Bill not found."})
                    return
                items = [
                    dict(it)
                    for it in conn.execute(
                        """
                        SELECT oi.product_id, oi.product_name, oi.quantity, oi.unit_price,
                               COALESCE(p.delivery_type, 'automatic') as delivery_type
                        FROM order_items oi
                        LEFT JOIN products p ON p.id = oi.product_id
                        WHERE oi.order_id = ?
                        """,
                        (oid,),
                    ).fetchall()
                ]
                delivered_stock = (
                    [
                        r["item"]
                        for r in conn.execute(
                            "SELECT item FROM stock WHERE order_id = ? ORDER BY id ASC", (oid,)
                        ).fetchall()
                    ]
                    if order["status"] == "completed"
                    else []
                )
                s = get_shop_settings(conn)
                has_manual = order["order_type"] == "manual_ticket" or any(
                    it["delivery_type"] == "manual" for it in items
                )
                bill = {
                    "invoiceNumber": f"INV-{str(order['id']).zfill(5)}",
                    "shopName": s["shopName"],
                    "currency": s["currency"],
                    "ownerDiscordId": s["ownerDiscordId"],
                    "hasManualDelivery": has_manual,
                    "manualDeliveryNote": build_manual_delivery_note(s["ownerDiscordId"])
                    if has_manual
                    else "",
                    **dict(order),
                    "items": items,
                    "deliveredItems": delivered_stock,
                }
                self.send_json(200, {"bill": bill})
                return

            if path == "/api/customer/enquiries":
                cust = self.require_customer(conn)
                if not cust:
                    return
                rows = [
                    dict(r)
                    for r in conn.execute(
                        """
                        SELECT e.id, e.query_product, e.target_price, e.notes, e.matched_product_id,
                               e.status, e.staff_offer, e.created_at,
                               p.name as matched_product_name, p.price as matched_product_price
                        FROM enquiries e
                        LEFT JOIN products p ON p.id = e.matched_product_id
                        WHERE e.web_user_id = ?
                        ORDER BY e.id DESC
                        """,
                        (cust["id"],),
                    ).fetchall()
                ]
                self.send_json(200, {"enquiries": rows})
                return

            if path == "/api/admin/overview":
                adm = self.require_admin(conn)
                if not adm:
                    return
                can_rev = adm["isSuperAdmin"] or "view_revenue" in adm["permissions"]
                product_count = conn.execute(
                    "SELECT COUNT(*) as cnt FROM products WHERE active = 1"
                ).fetchone()["cnt"]
                auto_stock = conn.execute(
                    """
                    SELECT COUNT(*) as cnt FROM stock s
                    JOIN products p ON p.id = s.product_id
                    WHERE p.active = 1 AND COALESCE(p.delivery_type, 'automatic') != 'manual' AND s.order_id IS NULL
                    """
                ).fetchone()["cnt"]
                manual_stock = conn.execute(
                    """
                    SELECT COALESCE(SUM(COALESCE(manual_stock, 0)), 0) as cnt
                    FROM products WHERE active = 1 AND COALESCE(delivery_type, 'automatic') = 'manual'
                    """
                ).fetchone()["cnt"]
                pending_orders = conn.execute(
                    "SELECT COUNT(*) as cnt FROM orders WHERE status IN ('awaiting_payment', 'payment_submitted', 'ticket_open')"
                ).fetchone()["cnt"]
                pending_enquiries = conn.execute(
                    "SELECT COUNT(*) as cnt FROM enquiries WHERE status IN ('pending', 'matched')"
                ).fetchone()["cnt"]
                verified_users = conn.execute(
                    "SELECT COUNT(*) as cnt FROM web_users WHERE verified = 1"
                ).fetchone()["cnt"]

                revenue = None
                if can_rev:
                    rev = conn.execute(
                        "SELECT COUNT(*) as cnt, COALESCE(SUM(total), 0) as sum_total FROM orders WHERE status = 'completed'"
                    ).fetchone()
                    top_products = [
                        dict(r)
                        for r in conn.execute(
                            """
                            SELECT oi.product_name, SUM(oi.quantity) as units_sold,
                                   SUM(oi.quantity * oi.unit_price) as revenue
                            FROM order_items oi
                            JOIN orders o ON o.id = oi.order_id
                            WHERE o.status = 'completed'
                            GROUP BY oi.product_id, oi.product_name
                            ORDER BY units_sold DESC LIMIT 8
                            """
                        ).fetchall()
                    ]
                    cnt = int(rev["cnt"])
                    sum_total = float(rev["sum_total"])
                    revenue = {
                        "totalRevenue": round(sum_total, 2),
                        "completedOrders": cnt,
                        "avgOrderValue": round(sum_total / cnt, 2) if cnt > 0 else 0,
                        "topProducts": top_products,
                    }

                self.send_json(
                    200,
                    {
                        "admin": {
                            "id": adm["id"],
                            "username": adm["username"],
                            "isSuperAdmin": adm["isSuperAdmin"],
                            "permissions": adm["permissions"],
                        },
                        "counts": {
                            "productCount": product_count,
                            "stockCount": auto_stock + manual_stock,
                            "pendingOrders": pending_orders,
                            "pendingEnquiries": pending_enquiries,
                            "verifiedUsers": verified_users,
                        },
                        "revenue": revenue,
                    },
                )
                return

            if path == "/api/admin/products":
                adm = self.require_admin(conn)
                if not adm:
                    return
                rows = [
                    dict(r)
                    for r in conn.execute(
                        """
                        SELECT p.id, p.name, p.description, p.price, p.image_url, p.category,
                               COALESCE(p.delivery_type, 'automatic') as delivery_type,
                               COALESCE(p.manual_stock, 0) as manual_stock,
                               p.active, p.created_at,
                               CASE
                                 WHEN COALESCE(p.delivery_type, 'automatic') = 'manual'
                                 THEN COALESCE(p.manual_stock, 0)
                                 ELSE (SELECT COUNT(*) FROM stock s WHERE s.product_id = p.id AND s.order_id IS NULL)
                               END as stock_count
                        FROM products p ORDER BY p.id DESC
                        """
                    ).fetchall()
                ]
                self.send_json(200, {"products": rows})
                return

            m_stock = re.fullmatch(r"/api/admin/products/(\d+)/stock", path)
            if m_stock:
                adm = self.require_admin(conn, "manage_stock")
                if not adm:
                    return
                pid = int(m_stock.group(1))
                rows = [
                    dict(r)
                    for r in conn.execute(
                        "SELECT id, item, created_at FROM stock WHERE product_id = ? AND order_id IS NULL ORDER BY id ASC LIMIT 500",
                        (pid,),
                    ).fetchall()
                ]
                self.send_json(200, {"stock": rows})
                return

            if path == "/api/admin/orders":
                adm = self.require_admin(conn, "manage_orders")
                if not adm:
                    return
                orders = [
                    dict(r)
                    for r in conn.execute(
                        """
                        SELECT id, customer_username, order_type, total, discount_code, discount_amount,
                               status, payment_reference, payment_method, channel_id, notes, created_at, updated_at
                        FROM orders ORDER BY id DESC LIMIT 200
                        """
                    ).fetchall()
                ]
                for o in orders:
                    o["items"] = [
                        dict(it)
                        for it in conn.execute(
                            "SELECT product_id, product_name, quantity, unit_price FROM order_items WHERE order_id = ?",
                            (o["id"],),
                        ).fetchall()
                    ]
                self.send_json(200, {"orders": orders})
                return

            if path == "/api/admin/enquiries":
                adm = self.require_admin(conn, "manage_orders")
                if not adm:
                    return
                rows = [
                    dict(r)
                    for r in conn.execute(
                        """
                        SELECT e.*, p.name as matched_product_name, p.price as matched_product_price
                        FROM enquiries e
                        LEFT JOIN products p ON p.id = e.matched_product_id
                        ORDER BY e.id DESC LIMIT 200
                        """
                    ).fetchall()
                ]
                self.send_json(200, {"enquiries": rows})
                return

            if path == "/api/admin/discounts":
                adm = self.require_admin(conn, "manage_products")
                if not adm:
                    return
                rows = [dict(r) for r in conn.execute("SELECT * FROM discounts ORDER BY code ASC").fetchall()]
                self.send_json(200, {"discounts": rows})
                return

            if path == "/api/admin/users":
                adm = self.require_admin(conn, "manage_users")
                if not adm:
                    return
                rows = [
                    dict(r)
                    for r in conn.execute(
                        "SELECT id, discord_user_id, username, verified, created_at, last_login_at FROM web_users ORDER BY id DESC LIMIT 200"
                    ).fetchall()
                ]
                self.send_json(200, {"users": rows})
                return

            if path == "/api/admin/admins":
                adm = self.require_admin(conn, "manage_admins")
                if not adm:
                    return
                rows = conn.execute(
                    "SELECT id, username, is_super_admin, permissions, active, created_by, created_at, last_login_at FROM admins ORDER BY id ASC"
                ).fetchall()
                admins = []
                for r in rows:
                    d = dict(r)
                    d["isSuperAdmin"] = d["is_super_admin"] == 1
                    d["permissions"] = parse_json_list(d["permissions"])
                    admins.append(d)
                self.send_json(200, {"admins": admins, "availablePermissions": ALL_PERMISSIONS})
                return

            if path == "/api/admin/audit-logs":
                adm = self.require_admin(conn, "manage_admins")
                if not adm:
                    return
                logs = [
                    dict(r)
                    for r in conn.execute(
                        "SELECT * FROM security_audit_logs ORDER BY id DESC LIMIT 100"
                    ).fetchall()
                ]
                self.send_json(200, {"logs": logs})
                return

            if path == "/api/admin/env-config":
                adm = self.require_admin(conn, super_only=True)
                if not adm:
                    return
                cfg = get_runtime_bot_config(conn)
                sec_row = conn.execute(
                    "SELECT value FROM shop_settings WHERE key = 'session_secret'"
                ).fetchone()
                sec_ok = bool(
                    (sec_row and len((sec_row["value"] or "").strip()) >= 32)
                    or len((os.environ.get("SESSION_SECRET") or "").strip()) >= 32
                )
                admin_env = bool(
                    (os.environ.get("ADMIN_USERNAME") or "").strip()
                    and (os.environ.get("ADMIN_PASSWORD") or "")
                )
                self.send_json(
                    200,
                    {
                        "config": {
                            "shopName": cfg["shopName"],
                            "currency": cfg["currency"],
                            "paymentInstructions": cfg["paymentInstructions"],
                            "ownerDiscordId": cfg["ownerDiscordId"],
                            "ltcAddress": cfg["ltcAddress"],
                            "btcAddress": cfg["btcAddress"],
                            "ethAddress": cfg["ethAddress"],
                            "solAddress": cfg["solAddress"],
                            "stripePublishableKey": cfg["stripePublishableKey"],
                            "stripeCurrency": cfg["stripeCurrency"],
                            "stripeSecretConfigured": cfg["stripeSecretConfigured"],
                            "stripeSecretHint": cfg["stripeSecretHint"],
                            "stripeWebhookConfigured": cfg["stripeWebhookConfigured"],
                            "stripeWebhookHint": cfg["stripeWebhookHint"],
                            "guildId": cfg["guildId"],
                            "staffRoleId": cfg["staffRoleId"],
                            "verifiedRoleId": cfg["verifiedRoleId"],
                            "unverifiedRoleId": cfg["unverifiedRoleId"],
                            "verifyChannelId": cfg["verifyChannelId"],
                            "orderCategoryId": cfg["orderCategoryId"],
                            "logChannelId": cfg["logChannelId"],
                            "botTokenConfigured": cfg["botTokenConfigured"],
                            "botTokenHint": cfg["botTokenHint"],
                            "botRestartRequestedAt": cfg["botRestartRequestedAt"],
                            "sessionSecretConfigured": sec_ok,
                            "adminEnvManaged": admin_env,
                        }
                    },
                )
                return

            if path == "/api/admin/backups":
                adm = self.require_admin(conn, super_only=True)
                if not adm:
                    return
                self.send_json(200, {"backups": list_backup_files()})
                return

            m_dl = re.fullmatch(r"/api/admin/backups/([^/]+)/download", path)
            if m_dl:
                adm = self.require_admin(conn, super_only=True)
                if not adm:
                    return
                filename = urllib.parse.unquote(m_dl.group(1))
                if not BACKUP_FILENAME_RE.match(filename):
                    self.send_json(400, {"error": "Invalid backup filename."})
                    return
                resolved = (BACKUPS_DIR / filename).resolve()
                if not str(resolved).startswith(str(BACKUPS_DIR.resolve()) + os.sep) or not resolved.is_file():
                    self.send_json(404, {"error": "Backup file not found."})
                    return
                log_security_event(
                    conn,
                    adm["username"],
                    "admin",
                    "BACKUP_DOWNLOADED",
                    f"Downloaded backup {filename}",
                    self.client_ip(),
                )
                data = resolved.read_bytes()
                self.send_response(HTTPStatus.OK)
                self.send_security_headers()
                self.send_header("Content-Type", "application/octet-stream")
                self.send_header("Content-Disposition", f'attachment; filename="{filename}"')
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                if self.command != "HEAD":
                    self.wfile.write(data)
                return

            self.send_json(404, {"error": "API endpoint not found."})

    # ---------------- POST / PATCH / DELETE Handlers ----------------

    def handle_api_mutation(self, method: str, path: str, body: dict[str, Any]) -> None:
        ip = self.client_ip()
        with DB_WRITE_LOCK, get_conn() as conn:
            # --- AUTH ---
            if method == "POST" and path == "/api/auth/login":
                username = str(body.get("username") or "").strip()
                password = str(body.get("password") or "")
                if not username or not password or len(username) > 64 or len(password) > 200:
                    self.send_json(400, {"error": "Discord username and password are required."})
                    return
                lock_key = f"cust:{username.lower()}:{ip}"
                locked, retry = check_login_lockout(lock_key)
                if locked:
                    self.send_json(
                        429, {"error": f"Account locked temporarily. Try again in {retry}s."}
                    )
                    return
                user = conn.execute(
                    "SELECT id, username, discord_user_id, password_hash, verified FROM web_users WHERE username = ? COLLATE NOCASE",
                    (username,),
                ).fetchone()
                if not user or not verify_password(password, user["password_hash"]):
                    record_failed_login(conn, lock_key, username, ip)
                    log_security_event(conn, username, "customer", "LOGIN_FAILED", "Invalid credentials", ip)
                    self.send_json(401, {"error": "Invalid Discord username or password."})
                    return
                if user["verified"] != 1:
                    self.send_json(
                        403,
                        {
                            "error": "Your Discord account is not verified yet. Complete registration in #verify."
                        },
                    )
                    return
                clear_failed_login(lock_key)
                conn.execute("UPDATE web_users SET last_login_at = ? WHERE id = ?", (now_iso(), user["id"]))
                token = issue_session_token(conn, "customer", user["id"], user["username"], ip)
                log_security_event(conn, user["username"], "customer", "LOGIN_SUCCESS", "Customer logged in", ip)
                self.send_json(
                    200,
                    {
                        "token": token,
                        "user": {
                            "id": user["id"],
                            "username": user["username"],
                            "discordUserId": user["discord_user_id"],
                            "role": "customer",
                        },
                    },
                )
                return

            if method == "POST" and path == "/api/auth/admin/bootstrap":
                env_ok = bool(
                    (os.environ.get("ADMIN_USERNAME") or "").strip()
                    and (os.environ.get("ADMIN_PASSWORD") or "")
                )
                if env_ok:
                    self.send_json(403, {"error": "Admin account is managed via environment Secrets."})
                    return
                username = str(body.get("username") or "").strip()
                password = str(body.get("password") or "")
                if len(username) < 3 or len(username) > 64:
                    self.send_json(400, {"error": "Admin username must be 3–64 characters."})
                    return
                if len(password) < 8 or len(password) > 200:
                    self.send_json(400, {"error": "Admin password must be at least 8 characters."})
                    return
                cnt = conn.execute("SELECT COUNT(*) as cnt FROM admins").fetchone()["cnt"]
                if cnt > 0:
                    self.send_json(403, {"error": "Main Admin account has already been claimed."})
                    return
                ts = now_iso()
                cur = conn.execute(
                    """
                    INSERT INTO admins (username, password_hash, is_super_admin, permissions, active, created_by, created_at, last_login_at)
                    VALUES (?, ?, 1, ?, 1, 'first_run_setup', ?, ?)
                    """,
                    (username, hash_password(password), json.dumps(ALL_PERMISSIONS), ts, ts),
                )
                created_id = int(cur.lastrowid)
                token = issue_session_token(conn, "admin", created_id, username, ip)
                log_security_event(conn, username, "admin", "ADMIN_BOOTSTRAP", "Main Admin account claimed", ip)
                self.send_json(
                    201,
                    {
                        "token": token,
                        "admin": {
                            "id": created_id,
                            "username": username,
                            "isSuperAdmin": True,
                            "permissions": list(ALL_PERMISSIONS),
                            "role": "admin",
                        },
                    },
                )
                return

            if method == "POST" and path == "/api/auth/admin/login":
                username = str(body.get("username") or "").strip()
                password = str(body.get("password") or "")
                if not username or not password or len(username) > 64 or len(password) > 200:
                    self.send_json(400, {"error": "Admin username and password are required."})
                    return
                lock_key = f"admin:{username.lower()}:{ip}"
                locked, retry = check_login_lockout(lock_key)
                if locked:
                    self.send_json(
                        429, {"error": f"Admin login temporarily locked. Try again in {retry}s."}
                    )
                    return
                env_user = (os.environ.get("ADMIN_USERNAME") or "").strip()
                env_pass = os.environ.get("ADMIN_PASSWORD") or ""
                if (
                    env_user
                    and env_pass
                    and hmac.compare_digest(username.lower(), env_user.lower())
                    and hmac.compare_digest(password, env_pass)
                ):
                    clear_failed_login(lock_key)
                    token = issue_session_token(conn, "admin", 0, env_user, ip)
                    log_security_event(
                        conn, env_user, "admin", "ADMIN_LOGIN_ENV", "Super admin logged in via env secret", ip
                    )
                    self.send_json(
                        200,
                        {
                            "token": token,
                            "admin": {
                                "id": 0,
                                "username": env_user,
                                "isSuperAdmin": True,
                                "permissions": list(ALL_PERMISSIONS),
                                "role": "admin",
                            },
                        },
                    )
                    return

                row = conn.execute(
                    "SELECT id, username, password_hash, is_super_admin, permissions, active FROM admins WHERE username = ? COLLATE NOCASE",
                    (username,),
                ).fetchone()
                if not row or not verify_password(password, row["password_hash"]):
                    record_failed_login(conn, lock_key, username, ip)
                    log_security_event(conn, username, "admin", "ADMIN_LOGIN_FAILED", "Invalid admin credentials", ip)
                    self.send_json(401, {"error": "Invalid admin credentials."})
                    return
                if row["active"] != 1:
                    self.send_json(403, {"error": "This admin account is disabled."})
                    return
                clear_failed_login(lock_key)
                conn.execute("UPDATE admins SET last_login_at = ? WHERE id = ?", (now_iso(), row["id"]))
                is_super = row["is_super_admin"] == 1
                perms = list(ALL_PERMISSIONS) if is_super else parse_json_list(row["permissions"])
                token = issue_session_token(conn, "admin", row["id"], row["username"], ip)
                log_security_event(conn, row["username"], "admin", "ADMIN_LOGIN", "Admin logged in", ip)
                self.send_json(
                    200,
                    {
                        "token": token,
                        "admin": {
                            "id": row["id"],
                            "username": row["username"],
                            "isSuperAdmin": is_super,
                            "permissions": perms,
                            "role": "admin",
                        },
                    },
                )
                return

            if method == "POST" and path == "/api/auth/logout":
                tok = self.extract_bearer()
                if tok:
                    revoke_session_token(conn, tok)
                self.send_json(200, {"ok": True})
                return

            # --- CUSTOMER PORTAL ---
            if method == "POST" and path == "/api/customer/cart":
                cust = self.require_customer(conn)
                if not cust:
                    return
                try:
                    pid = int(body.get("productId"))
                    qty = int(body.get("quantity", 1))
                except (TypeError, ValueError):
                    self.send_json(400, {"error": "Invalid product ID or quantity."})
                    return
                if pid <= 0:
                    self.send_json(400, {"error": "Invalid product ID."})
                    return
                if qty < 1 or qty > MAX_CART_QUANTITY:
                    self.send_json(400, {"error": f"Quantity must be 1–{MAX_CART_QUANTITY}."})
                    return
                prod = conn.execute(
                    "SELECT id, COALESCE(delivery_type, 'automatic') as delivery_type, COALESCE(manual_stock, 0) as manual_stock FROM products WHERE id = ? AND active = 1",
                    (pid,),
                ).fetchone()
                if not prod:
                    self.send_json(404, {"error": "Product unavailable."})
                    return
                avail = (
                    int(prod["manual_stock"])
                    if prod["delivery_type"] == "manual"
                    else int(
                        conn.execute(
                            "SELECT COUNT(*) as cnt FROM stock WHERE product_id = ? AND order_id IS NULL",
                            (pid,),
                        ).fetchone()["cnt"]
                    )
                )
                if avail < qty:
                    self.send_json(400, {"error": f"Only {avail} unit(s) available in stock."})
                    return
                conn.execute(
                    """
                    INSERT INTO carts (user_id, product_id, quantity) VALUES (?, ?, ?)
                    ON CONFLICT(user_id, product_id) DO UPDATE SET quantity = MIN(excluded.quantity, ?)
                    """,
                    (cust["id"], pid, qty, MAX_CART_QUANTITY),
                )
                conn.commit()
                self.send_json(200, {"ok": True})
                return

            m_cart_del = re.fullmatch(r"/api/customer/cart/(\d+)", path)
            if method == "DELETE" and m_cart_del:
                cust = self.require_customer(conn)
                if not cust:
                    return
                pid = int(m_cart_del.group(1))
                conn.execute("DELETE FROM carts WHERE user_id = ? AND product_id = ?", (cust["id"], pid))
                conn.commit()
                self.send_json(200, {"ok": True})
                return

            if method == "DELETE" and path == "/api/customer/cart":
                cust = self.require_customer(conn)
                if not cust:
                    return
                conn.execute("DELETE FROM carts WHERE user_id = ?", (cust["id"],))
                conn.commit()
                self.send_json(200, {"ok": True})
                return

            if method == "POST" and path == "/api/customer/discount/check":
                cust = self.require_customer(conn)
                if not cust:
                    return
                code = str(body.get("code") or "").strip().upper()
                if not code:
                    self.send_json(400, {"error": "Enter a discount code."})
                    return
                d = conn.execute(
                    "SELECT code, percent, max_uses, uses, expires_at, active FROM discounts WHERE code = ?",
                    (code,),
                ).fetchone()
                if not d or d["active"] != 1:
                    self.send_json(404, {"error": "Invalid discount code."})
                    return
                if d["max_uses"] > 0 and d["uses"] >= d["max_uses"]:
                    self.send_json(400, {"error": "Discount code usage limit reached."})
                    return
                if d["expires_at"] and d["expires_at"] < now_iso():
                    self.send_json(400, {"error": "Discount code has expired."})
                    return
                self.send_json(200, {"code": d["code"], "percent": d["percent"]})
                return

            if method == "POST" and path == "/api/customer/checkout":
                cust = self.require_customer(conn)
                if not cust:
                    return
                mode = "manual_ticket" if body.get("mode") == "manual_ticket" else "auto_buy"
                disc_code = str(body.get("discountCode") or "").strip().upper()
                raw_method = str(body.get("paymentMethod") or "").strip().upper()
                pay_ref = str(body.get("paymentReference") or "").strip()[:200]
                notes = str(body.get("notes") or "").strip()[:500]

                if mode == "auto_buy" and raw_method not in VALID_CHECKOUT_METHODS:
                    self.send_json(
                        400,
                        {
                            "error": "Please select a payment method (LTC, BTC, ETH, SOL, or Stripe Card) before checking out."
                        },
                    )
                    return

                resolved_method = (
                    raw_method
                    if raw_method in VALID_CHECKOUT_METHODS
                    else ("MANUAL_TICKET" if mode == "manual_ticket" else "")
                )

                s_snap = get_shop_settings(conn)
                stripe_sec = get_stripe_secrets(conn)
                if resolved_method == "STRIPE" and not stripe_sec["secretKey"]:
                    self.send_json(
                        400,
                        {
                            "error": "Stripe is not configured yet. Add STRIPE_SECRET_KEY in .env or Admin → Bot & Env Config."
                        },
                    )
                    return
                if resolved_method in VALID_CRYPTO_METHODS:
                    addrs = s_snap["cryptoAddresses"]
                    if not addrs.get(resolved_method) and any(addrs.values()):
                        self.send_json(
                            400,
                            {
                                "error": f"{resolved_method} wallet address is not configured yet. Select a configured coin or contact staff."
                            },
                        )
                        return

                cart_items = [
                    dict(r)
                    for r in conn.execute(
                        """
                        SELECT c.product_id, c.quantity, p.name, p.price,
                               COALESCE(p.delivery_type, 'automatic') as delivery_type
                        FROM carts c JOIN products p ON p.id = c.product_id
                        WHERE c.user_id = ? AND p.active = 1
                        """,
                        (cust["id"],),
                    ).fetchall()
                ]
                if not cart_items:
                    self.send_json(400, {"error": "Your cart is empty."})
                    return

                for item in cart_items:
                    if item["delivery_type"] == "manual":
                        cnt = conn.execute(
                            "SELECT COALESCE(manual_stock, 0) as cnt FROM products WHERE id = ?",
                            (item["product_id"],),
                        ).fetchone()["cnt"]
                        if cnt < item["quantity"]:
                            self.send_json(
                                400,
                                {"error": f"Insufficient stock for {item['name']}. Available: {cnt}."},
                            )
                            return
                    elif mode == "auto_buy":
                        cnt = conn.execute(
                            "SELECT COUNT(*) as cnt FROM stock WHERE product_id = ? AND order_id IS NULL",
                            (item["product_id"],),
                        ).fetchone()["cnt"]
                        if cnt < item["quantity"]:
                            self.send_json(
                                400,
                                {"error": f"Insufficient stock for {item['name']}. Available: {cnt}."},
                            )
                            return

                subtotal = sum(float(i["price"]) * int(i["quantity"]) for i in cart_items)
                discount_amount = 0.0
                valid_code = ""
                if disc_code:
                    d = conn.execute(
                        "SELECT percent, max_uses, uses, expires_at, active FROM discounts WHERE code = ?",
                        (disc_code,),
                    ).fetchone()
                    if (
                        not d
                        or d["active"] != 1
                        or (d["max_uses"] > 0 and d["uses"] >= d["max_uses"])
                        or (d["expires_at"] and d["expires_at"] < now_iso())
                    ):
                        self.send_json(400, {"error": "Discount code is invalid or expired."})
                        return
                    discount_amount = round((subtotal * d["percent"]) / 100.0, 2)
                    valid_code = disc_code
                    conn.execute("UPDATE discounts SET uses = uses + 1 WHERE code = ?", (valid_code,))

                total = round(max(0.0, subtotal - discount_amount), 2)
                status = (
                    "ticket_open"
                    if mode == "manual_ticket"
                    else ("payment_submitted" if pay_ref else "awaiting_payment")
                )
                ts = now_iso()
                did = cust["discordUserId"]
                numeric_uid = int(did) if did and did.isdigit() else cust["id"]

                cur = conn.execute(
                    """
                    INSERT INTO orders (
                        guild_id, user_id, web_user_id, customer_username, order_type,
                        total, discount_code, discount_amount, status, payment_reference,
                        payment_method, notes, created_at, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        GUILD_ID,
                        numeric_uid,
                        cust["id"],
                        cust["username"],
                        mode,
                        total,
                        valid_code,
                        discount_amount,
                        status,
                        pay_ref,
                        resolved_method,
                        notes,
                        ts,
                        ts,
                    ),
                )
                order_id = int(cur.lastrowid)
                for item in cart_items:
                    conn.execute(
                        "INSERT INTO order_items (order_id, product_id, product_name, quantity, unit_price) VALUES (?, ?, ?, ?, ?)",
                        (order_id, item["product_id"], item["name"], item["quantity"], item["price"]),
                    )
                conn.execute("DELETE FROM carts WHERE user_id = ?", (cust["id"],))
                conn.commit()

                s = get_shop_settings(conn)
                has_manual = mode == "manual_ticket" or any(
                    it["delivery_type"] == "manual" for it in cart_items
                )
                manual_note = build_manual_delivery_note(s["ownerDiscordId"]) if has_manual else ""
                items_summary = "\n".join(
                    f"• {i['name']} × {i['quantity']} ({s['currency']}{(float(i['price']) * int(i['quantity'])):.2f}) "
                    f"[{'Manual Delivery' if i['delivery_type'] == 'manual' else 'Auto Stock'}]"
                    for i in cart_items
                )

                checkout_url = ""
                stripe_session_id = ""
                if resolved_method == "STRIPE":
                    try:
                        stripe_session_id, checkout_url = create_stripe_checkout_session(
                            stripe_sec["secretKey"],
                            stripe_sec["currency"],
                            self.get_public_origin(),
                            order_id,
                            s["shopName"],
                            cust["username"],
                            total,
                            items_summary,
                        )
                        conn.execute(
                            "UPDATE orders SET stripe_session_id = ?, updated_at = ? WHERE id = ?",
                            (stripe_session_id, now_iso(), order_id),
                        )
                        conn.commit()
                    except ValueError as exc:
                        for item in cart_items:
                            conn.execute(
                                "INSERT OR REPLACE INTO carts (user_id, product_id, quantity) VALUES (?, ?, ?)",
                                (cust["id"], item["product_id"], item["quantity"]),
                            )
                        if valid_code:
                            conn.execute(
                                "UPDATE discounts SET uses = MAX(0, uses - 1) WHERE code = ?",
                                (valid_code,),
                            )
                        conn.execute("DELETE FROM order_items WHERE order_id = ?", (order_id,))
                        conn.execute("DELETE FROM orders WHERE id = ?", (order_id,))
                        conn.commit()
                        self.send_json(400, {"error": str(exc)})
                        return

                channel_id = None
                dispatched = False
                if mode == "manual_ticket":
                    channel_id, dispatched = create_manual_ticket_channel(
                        conn, order_id, cust["username"], did, items_summary, total, notes
                    )
                    if channel_id:
                        conn.execute("UPDATE orders SET channel_id = ? WHERE id = ?", (channel_id, order_id))
                        conn.commit()
                else:
                    dispatched = post_log_embed(
                        conn,
                        {
                            "title": f"New Auto-Buy Order #{order_id}",
                            "color": 0x10B981,
                            "fields": [
                                {"name": "Customer", "value": cust["username"], "inline": True},
                                {"name": "Payment Method", "value": resolved_method, "inline": True},
                                {"name": "Total", "value": f"{s['currency']}{total:.2f}", "inline": True},
                                {
                                    "name": "Payment Ref",
                                    "value": (
                                        f"Stripe Session {stripe_session_id}"
                                        if resolved_method == "STRIPE"
                                        else (pay_ref or "Awaiting reference")
                                    ),
                                    "inline": True,
                                },
                                {"name": "Items", "value": items_summary[:1000]},
                            ],
                        },
                    )

                inv_num = f"INV-{str(order_id).zfill(5)}"
                send_discord_dm(
                    conn,
                    did,
                    {
                        "title": f"{s['shopName']} · Purchase Details #{order_id}",
                        "description": (
                            f"Thank you for your order!\n\n**Manual Delivery Instructions:**\n{manual_note}"
                            if has_manual
                            else "Thank you for your order! Your purchase details are listed below."
                        ),
                        "color": 0x3B82F6,
                        "fields": [
                            {"name": "Invoice", "value": inv_num, "inline": True},
                            {"name": "Payment Method", "value": resolved_method, "inline": True},
                            {"name": "Status Stamp", "value": "UNPAID (Pending Verification)", "inline": True},
                            {"name": "Total", "value": f"{s['currency']}{total:.2f}", "inline": True},
                            {"name": "Items", "value": items_summary[:1000]},
                            {"name": "Payment Instructions", "value": s["paymentInstructions"][:500]},
                        ],
                    },
                )

                self.send_json(
                    201,
                    {
                        "orderId": order_id,
                        "mode": mode,
                        "paymentMethod": resolved_method,
                        "total": total,
                        "channelId": channel_id,
                        "discordDispatched": dispatched,
                        "hasManualDelivery": has_manual,
                        "manualDeliveryNote": manual_note,
                        "checkoutUrl": checkout_url,
                        "stripeSessionId": stripe_session_id,
                    },
                )
                return

            m_stripe_sess = re.fullmatch(r"/api/customer/orders/(\d+)/stripe-session", path)
            if method == "POST" and m_stripe_sess:
                cust = self.require_customer(conn)
                if not cust:
                    return
                oid = int(m_stripe_sess.group(1))
                order = conn.execute(
                    "SELECT id, web_user_id, status, total FROM orders WHERE id = ?", (oid,)
                ).fetchone()
                if not order or order["web_user_id"] != cust["id"]:
                    self.send_json(404, {"error": "Order not found."})
                    return
                if order["status"] not in ("awaiting_payment", "ticket_open"):
                    self.send_json(400, {"error": "This order is no longer awaiting payment."})
                    return
                stripe_sec = get_stripe_secrets(conn)
                if not stripe_sec["secretKey"]:
                    self.send_json(
                        400,
                        {
                            "error": "Stripe is not configured yet. Add STRIPE_SECRET_KEY in .env or Admin → Bot & Env Config."
                        },
                    )
                    return
                items = conn.execute(
                    "SELECT product_name, quantity FROM order_items WHERE order_id = ?", (oid,)
                ).fetchall()
                items_summary = ", ".join(f"{it['product_name']} × {it['quantity']}" for it in items)
                s = get_shop_settings(conn)
                try:
                    sid, url = create_stripe_checkout_session(
                        stripe_sec["secretKey"],
                        stripe_sec["currency"],
                        self.get_public_origin(),
                        oid,
                        s["shopName"],
                        cust["username"],
                        float(order["total"]),
                        items_summary,
                    )
                    conn.execute(
                        "UPDATE orders SET payment_method = 'STRIPE', stripe_session_id = ?, updated_at = ? WHERE id = ?",
                        (sid, now_iso(), oid),
                    )
                    conn.commit()
                    self.send_json(200, {"checkoutUrl": url, "sessionId": sid, "paymentMethod": "STRIPE"})
                except ValueError as exc:
                    self.send_json(400, {"error": str(exc)})
                return

            m_stripe_verify = re.fullmatch(r"/api/customer/orders/(\d+)/verify-stripe", path)
            if method == "POST" and m_stripe_verify:
                cust = self.require_customer(conn)
                if not cust:
                    return
                oid = int(m_stripe_verify.group(1))
                order = conn.execute(
                    "SELECT id, web_user_id, status, stripe_session_id FROM orders WHERE id = ?",
                    (oid,),
                ).fetchone()
                if not order or order["web_user_id"] != cust["id"]:
                    self.send_json(404, {"error": "Order not found."})
                    return
                if order["status"] == "completed":
                    self.send_json(200, {"ok": True, "status": "completed", "alreadyCompleted": True, "deliveredCount": 0})
                    return
                if order["status"] not in ("awaiting_payment", "payment_submitted", "ticket_open"):
                    self.send_json(400, {"error": f"Order status is {order['status']}."})
                    return
                req_sid = str(body.get("sessionId") or "").strip()
                saved_sid = str(order["stripe_session_id"] or "").strip()
                sid = saved_sid or req_sid
                if not sid or (saved_sid and req_sid and req_sid != saved_sid):
                    self.send_json(400, {"error": "No matching Stripe checkout session found for this order."})
                    return
                stripe_sec = get_stripe_secrets(conn)
                if not stripe_sec["secretKey"]:
                    self.send_json(
                        400,
                        {
                            "error": "Stripe is not configured yet. Add STRIPE_SECRET_KEY in .env or Admin → Bot & Env Config."
                        },
                    )
                    return
                try:
                    sess = retrieve_stripe_checkout_session(stripe_sec["secretKey"], sid)
                    meta_oid = str((sess.get("metadata") or {}).get("order_id") or sess.get("client_reference_id") or "")
                    if meta_oid and meta_oid != str(oid):
                        self.send_json(400, {"error": "Stripe session does not match this order."})
                        return
                    pay_status = str(sess.get("payment_status") or "").lower()
                    if pay_status != "paid":
                        self.send_json(
                            400,
                            {
                                "error": f'Stripe reports payment status "{pay_status}". Complete payment on the Stripe page first.'
                            },
                        )
                        return
                    pay_ref = str(sess.get("payment_intent") or sess.get("id") or sid)[:180]
                    res = fulfill_order_by_id(conn, oid, cust["username"], "customer", pay_ref, ip)
                    if not res.get("ok"):
                        self.send_json(int(res.get("statusCode") or 400), {"error": res.get("error") or "Delivery failed."})
                        return
                    self.send_json(200, {"ok": True, "status": "completed", "deliveredCount": res["deliveredCount"]})
                except ValueError as exc:
                    self.send_json(400, {"error": str(exc)})
                return

            m_payref = re.fullmatch(r"/api/customer/orders/(\d+)/payment-ref", path)
            if method == "POST" and m_payref:
                cust = self.require_customer(conn)
                if not cust:
                    return
                oid = int(m_payref.group(1))
                ref = str(body.get("reference") or "").strip()[:200]
                raw_method = str(body.get("paymentMethod") or "").strip().upper()
                if len(ref) < 3:
                    self.send_json(
                        400, {"error": "Valid order ID and payment reference (min 3 chars) required."}
                    )
                    return
                order = conn.execute(
                    "SELECT id, web_user_id, status, payment_method FROM orders WHERE id = ?", (oid,)
                ).fetchone()
                if not order or order["web_user_id"] != cust["id"]:
                    self.send_json(404, {"error": "Order not found."})
                    return
                if order["status"] not in ("awaiting_payment", "ticket_open"):
                    self.send_json(400, {"error": "This order is not awaiting payment."})
                    return
                existing_m = str(order["payment_method"] or "").upper()
                chosen_method = (
                    raw_method
                    if raw_method in VALID_CRYPTO_METHODS
                    else (existing_m if existing_m in VALID_CRYPTO_METHODS else "")
                )
                if not chosen_method:
                    self.send_json(
                        400,
                        {
                            "error": "Please select a cryptocurrency payment method (LTC, BTC, ETH, or SOL) before submitting TXID."
                        },
                    )
                    return
                conn.execute(
                    "UPDATE orders SET payment_reference = ?, payment_method = ?, status = 'payment_submitted', updated_at = ? WHERE id = ?",
                    (ref, chosen_method, now_iso(), oid),
                )
                conn.commit()
                post_log_embed(
                    conn,
                    {
                        "title": f"Payment Reference Submitted · Order #{oid}",
                        "color": 0xF59E0B,
                        "fields": [
                            {"name": "Customer", "value": cust["username"], "inline": True},
                            {"name": "Payment Method", "value": chosen_method, "inline": True},
                            {"name": "Reference", "value": f"`{ref}`", "inline": True},
                        ],
                    },
                )
                self.send_json(200, {"ok": True, "paymentMethod": chosen_method})
                return

            if method == "POST" and path == "/api/customer/enquiries":
                cust = self.require_customer(conn)
                if not cust:
                    return
                qprod = str(body.get("queryProduct") or "").strip()[:120]
                try:
                    tprice = float(body.get("targetPrice"))
                except (TypeError, ValueError):
                    tprice = -1.0
                notes = str(body.get("notes") or "").strip()[:500]
                if len(qprod) < 2:
                    self.send_json(400, {"error": "Describe the product you are searching for."})
                    return
                if tprice <= 0 or tprice > 100000:
                    self.send_json(400, {"error": "Enter a valid target price."})
                    return

                cand = conn.execute(
                    """
                    SELECT id, name, price,
                           CASE
                             WHEN COALESCE(delivery_type, 'automatic') = 'manual'
                             THEN COALESCE(manual_stock, 0)
                             ELSE (SELECT COUNT(*) FROM stock s WHERE s.product_id = products.id AND s.order_id IS NULL)
                           END as stock_count
                    FROM products
                    WHERE active = 1 AND LOWER(name) LIKE ? AND price <= ?
                    ORDER BY price DESC LIMIT 1
                    """,
                    (f"%{qprod.lower()}%", tprice),
                ).fetchone()
                matched = dict(cand) if cand else None
                status = "matched" if (matched and matched["stock_count"] > 0) else "pending"
                ts = now_iso()
                cur = conn.execute(
                    """
                    INSERT INTO enquiries (
                        web_user_id, discord_user_id, customer_username, query_product, target_price,
                        notes, matched_product_id, status, created_at, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        cust["id"],
                        cust["discordUserId"] or "",
                        cust["username"],
                        qprod,
                        round(tprice, 2),
                        notes,
                        matched["id"] if matched else None,
                        status,
                        ts,
                        ts,
                    ),
                )
                enq_id = int(cur.lastrowid)
                conn.commit()
                fields = [
                    {"name": "Discord Username", "value": cust["username"], "inline": True},
                    {"name": "Requested Product", "value": qprod, "inline": True},
                    {"name": "Target Price", "value": f"{SHOP_CURRENCY}{tprice:.2f}", "inline": True},
                    {
                        "name": "Catalogue Match",
                        "value": (
                            f"{matched['name']} ({SHOP_CURRENCY}{float(matched['price']):.2f}, stock: {matched['stock_count']})"
                            if matched
                            else "No exact match under budget — manual sourcing needed"
                        ),
                    },
                ]
                if notes:
                    fields.append({"name": "Notes", "value": notes})
                dispatched = post_log_embed(
                    conn,
                    {
                        "title": f"Product Search Enquiry #{enq_id}",
                        "description": "A customer submitted a search enquiry from the web portal.",
                        "color": 0x10B981 if matched else 0x6366F1,
                        "fields": fields,
                    },
                )
                self.send_json(
                    201,
                    {
                        "enquiryId": enq_id,
                        "status": status,
                        "matched": matched,
                        "discordDispatched": dispatched,
                    },
                )
                return

            # --- ADMIN PRODUCTS & STOCK ---
            if method == "POST" and path == "/api/admin/products":
                adm = self.require_admin(conn, "manage_products")
                if not adm:
                    return
                name = str(body.get("name") or "").strip()[:120]
                desc = str(body.get("description") or "").strip()[:1000]
                cat = (str(body.get("category") or "").strip() or "Aged Accounts")[:60]
                dtype = normalize_delivery_type(body.get("deliveryType"))
                try:
                    mstock_raw = int(float(body.get("manualStock") or 0))
                except (TypeError, ValueError):
                    mstock_raw = 0
                mstock = max(0, min(1000000, mstock_raw)) if dtype == "manual" else 0
                try:
                    price = float(body.get("price"))
                except (TypeError, ValueError):
                    price = -1.0
                img_url = sanitize_image_url(str(body.get("imageUrl") or ""))
                if len(name) < 2:
                    self.send_json(400, {"error": "Product name must be at least 2 characters."})
                    return
                if price <= 0 or price > 100000:
                    self.send_json(400, {"error": "Price must be between 0.01 and 100,000."})
                    return
                cur = conn.execute(
                    """
                    INSERT INTO products (guild_id, name, description, price, image_url, category, delivery_type, manual_stock, active, created_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
                    """,
                    (GUILD_ID, name, desc, round(price, 2), img_url, cat, dtype, mstock, now_iso()),
                )
                pid = int(cur.lastrowid)
                conn.commit()
                log_security_event(
                    conn,
                    adm["username"],
                    "admin",
                    "PRODUCT_ADD",
                    f"Added product #{pid}: {name} ({dtype})",
                    ip,
                )
                self.send_json(201, {"id": pid})
                return

            if method == "POST" and path == "/api/admin/products/mass":
                adm = self.require_admin(conn, "manage_products")
                if not adm:
                    return
                items = body.get("products")
                if not isinstance(items, list) or len(items) == 0 or len(items) > 100:
                    self.send_json(400, {"error": "Provide between 1 and 100 products to import."})
                    return
                created_count = 0
                stock_added = 0
                ts = now_iso()
                for raw in items:
                    if not isinstance(raw, dict):
                        continue
                    name = str(raw.get("name") or "").strip()[:120]
                    try:
                        price = float(raw.get("price"))
                    except (TypeError, ValueError):
                        continue
                    if len(name) < 2 or price <= 0 or price > 100000:
                        continue
                    desc = str(raw.get("description") or "").strip()[:1000]
                    cat = (str(raw.get("category") or "").strip() or "Aged Accounts")[:60]
                    dtype = normalize_delivery_type(raw.get("deliveryType"))
                    img_url = sanitize_image_url(str(raw.get("imageUrl") or ""))
                    mstock = 0
                    s_list = raw.get("stockItems") if isinstance(raw.get("stockItems"), list) else []
                    if dtype == "manual":
                        try:
                            mstock = max(0, min(1000000, int(float(raw.get("manualStock")))))
                        except (TypeError, ValueError):
                            if len(s_list) == 1 and str(s_list[0]).strip().isdigit():
                                mstock = min(1000000, int(str(s_list[0]).strip()))
                            else:
                                mstock = len(s_list)
                    cur = conn.execute(
                        """
                        INSERT INTO products (guild_id, name, description, price, image_url, category, delivery_type, manual_stock, active, created_at)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
                        """,
                        (GUILD_ID, name, desc, round(price, 2), img_url, cat, dtype, mstock, ts),
                    )
                    pid = int(cur.lastrowid)
                    created_count += 1
                    if dtype == "manual":
                        stock_added += mstock
                    else:
                        for s_item in s_list[:200]:
                            if isinstance(s_item, str) and s_item.strip():
                                conn.execute(
                                    "INSERT INTO stock (product_id, item, created_at) VALUES (?, ?, ?)",
                                    (pid, s_item.strip()[:1000], ts),
                                )
                                stock_added += 1
                conn.commit()
                log_security_event(
                    conn,
                    adm["username"],
                    "admin",
                    "PRODUCT_MASS_IMPORT",
                    f"Imported {created_count} products and {stock_added} stock items",
                    ip,
                )
                self.send_json(201, {"createdCount": created_count, "stockAdded": stock_added})
                return

            m_prod = re.fullmatch(r"/api/admin/products/(\d+)", path)
            if m_prod and method == "PATCH":
                adm = self.require_admin(conn, "manage_products")
                if not adm:
                    return
                pid = int(m_prod.group(1))
                ex = conn.execute(
                    "SELECT id, name, description, price, category, image_url, COALESCE(delivery_type, 'automatic') as delivery_type, COALESCE(manual_stock, 0) as manual_stock, active FROM products WHERE id = ?",
                    (pid,),
                ).fetchone()
                if not ex:
                    self.send_json(404, {"error": "Product not found."})
                    return
                name = str(body["name"]).strip()[:120] if isinstance(body.get("name"), str) else ex["name"]
                desc = str(body["description"]).strip()[:1000] if isinstance(body.get("description"), str) else ex["description"]
                cat = str(body["category"]).strip()[:60] if isinstance(body.get("category"), str) else ex["category"]
                dtype = normalize_delivery_type(body["deliveryType"]) if "deliveryType" in body else ex["delivery_type"]
                mstock = ex["manual_stock"]
                if "manualStock" in body:
                    try:
                        mstock = max(0, min(1000000, int(float(body["manualStock"]))))
                    except (TypeError, ValueError):
                        pass
                price = ex["price"]
                if "price" in body:
                    try:
                        price = float(body["price"])
                    except (TypeError, ValueError):
                        price = -1.0
                if price <= 0:
                    self.send_json(400, {"error": "Invalid price."})
                    return
                active = (1 if body["active"] else 0) if "active" in body else ex["active"]
                img_url = sanitize_image_url(str(body["imageUrl"])) if "imageUrl" in body else ex["image_url"]
                conn.execute(
                    "UPDATE products SET name = ?, description = ?, price = ?, category = ?, image_url = ?, delivery_type = ?, manual_stock = ?, active = ? WHERE id = ?",
                    (name, desc, round(price, 2), cat, img_url, dtype, mstock, active, pid),
                )
                conn.commit()
                self.send_json(200, {"ok": True})
                return

            if m_prod and method == "DELETE":
                adm = self.require_admin(conn, "manage_products")
                if not adm:
                    return
                pid = int(m_prod.group(1))
                conn.execute("UPDATE products SET active = 0 WHERE id = ?", (pid,))
                conn.commit()
                log_security_event(conn, adm["username"], "admin", "PRODUCT_REMOVE", f"Hidden product #{pid}", ip)
                self.send_json(200, {"ok": True})
                return

            m_pstock = re.fullmatch(r"/api/admin/products/(\d+)/stock", path)
            if m_pstock and method == "POST":
                adm = self.require_admin(conn, "manage_stock")
                if not adm:
                    return
                pid = int(m_pstock.group(1))
                prod = conn.execute(
                    "SELECT id, name, COALESCE(delivery_type, 'automatic') as delivery_type, COALESCE(manual_stock, 0) as manual_stock FROM products WHERE id = ?",
                    (pid,),
                ).fetchone()
                if not prod:
                    self.send_json(404, {"error": "Product not found."})
                    return
                raw_items = str(body.get("items") or "")
                if prod["delivery_type"] == "manual" or "quantity" in body:
                    try:
                        qty_in = int(body["quantity"]) if "quantity" in body else int(raw_items.strip())
                    except (TypeError, ValueError):
                        self.send_json(400, {"error": "Enter a whole stock number between 0 and 1,000,000."})
                        return
                    if qty_in < 0 or qty_in > 1000000:
                        self.send_json(400, {"error": "Enter a whole stock number between 0 and 1,000,000."})
                        return
                    mode = "add" if body.get("mode") == "add" else "set"
                    next_stock = min(1000000, prod["manual_stock"] + qty_in) if mode == "add" else qty_in
                    conn.execute("UPDATE products SET manual_stock = ? WHERE id = ?", (next_stock, pid))
                    conn.commit()
                    log_security_event(
                        conn,
                        adm["username"],
                        "admin",
                        "MANUAL_STOCK_UPDATE",
                        f"{mode} manual stock for {prod['name']} (#{pid}) -> {next_stock}",
                        ip,
                    )
                    self.send_json(200, {"added": qty_in, "manualStock": next_stock, "mode": mode})
                    return

                lines = [ln.strip() for ln in raw_items.splitlines() if ln.strip()]
                if not lines or len(lines) > 500:
                    self.send_json(400, {"error": "Provide 1–500 non-empty stock lines."})
                    return
                ts = now_iso()
                for ln in lines:
                    conn.execute(
                        "INSERT INTO stock (product_id, item, created_at) VALUES (?, ?, ?)",
                        (pid, ln[:1000], ts),
                    )
                conn.commit()
                log_security_event(
                    conn, adm["username"], "admin", "STOCK_ADD", f"Added {len(lines)} unit(s) to {prod['name']} (#{pid})", ip
                )
                self.send_json(201, {"added": len(lines)})
                return

            if m_pstock and method == "DELETE":
                adm = self.require_admin(conn, "manage_stock")
                if not adm:
                    return
                pid = int(m_pstock.group(1))
                prod = conn.execute(
                    "SELECT COALESCE(delivery_type, 'automatic') as delivery_type, COALESCE(manual_stock, 0) as manual_stock FROM products WHERE id = ?",
                    (pid,),
                ).fetchone()
                if prod and prod["delivery_type"] == "manual":
                    conn.execute("UPDATE products SET manual_stock = 0 WHERE id = ?", (pid,))
                    conn.commit()
                    log_security_event(
                        conn, adm["username"], "admin", "MANUAL_STOCK_CLEAR", f"Cleared manual stock for #{pid}", ip
                    )
                    self.send_json(200, {"removed": prod["manual_stock"]})
                    return
                cur = conn.execute("DELETE FROM stock WHERE product_id = ? AND order_id IS NULL", (pid,))
                conn.commit()
                log_security_event(
                    conn, adm["username"], "admin", "STOCK_CLEAR", f"Cleared {cur.rowcount} unit(s) for #{pid}", ip
                )
                self.send_json(200, {"removed": cur.rowcount})
                return

            m_sunit = re.fullmatch(r"/api/admin/stock/(\d+)", path)
            if m_sunit and method == "DELETE":
                adm = self.require_admin(conn, "manage_stock")
                if not adm:
                    return
                sid = int(m_sunit.group(1))
                cur = conn.execute("DELETE FROM stock WHERE id = ? AND order_id IS NULL", (sid,))
                if cur.rowcount == 0:
                    self.send_json(404, {"error": "Available stock item not found."})
                    return
                conn.commit()
                log_security_event(conn, adm["username"], "admin", "STOCK_REMOVE", f"Removed stock unit #{sid}", ip)
                self.send_json(200, {"ok": True})
                return

            # --- ORDERS & ENQUIRIES ---
            m_approve = re.fullmatch(r"/api/admin/orders/(\d+)/approve", path)
            if m_approve and method == "POST":
                adm = self.require_admin(conn, "manage_orders")
                if not adm:
                    return
                oid = int(m_approve.group(1))
                res = fulfill_order_by_id(conn, oid, adm["username"], "admin", "", ip)
                if not res.get("ok"):
                    self.send_json(
                        int(res.get("statusCode") or 400),
                        {"error": res.get("error") or "Failed to approve order."},
                    )
                    return
                self.send_json(200, {"ok": True, "deliveredCount": res["deliveredCount"]})
                return

            m_reject = re.fullmatch(r"/api/admin/orders/(\d+)/reject", path)
            if m_reject and method == "POST":
                adm = self.require_admin(conn, "manage_orders")
                if not adm:
                    return
                oid = int(m_reject.group(1))
                order = conn.execute("SELECT status FROM orders WHERE id = ?", (oid,)).fetchone()
                if not order:
                    self.send_json(404, {"error": "Order not found."})
                    return
                if order["status"] in ("completed", "rejected", "cancelled"):
                    self.send_json(400, {"error": "Order is already closed."})
                    return
                conn.execute(
                    "UPDATE orders SET status = 'rejected', updated_at = ? WHERE id = ?",
                    (now_iso(), oid),
                )
                conn.commit()
                log_security_event(conn, adm["username"], "admin", "ORDER_REJECT", f"Rejected order #{oid}", ip)
                self.send_json(200, {"ok": True})
                return

            m_enq = re.fullmatch(r"/api/admin/enquiries/(\d+)/respond", path)
            if m_enq and method == "POST":
                adm = self.require_admin(conn, "manage_orders")
                if not adm:
                    return
                eid = int(m_enq.group(1))
                offer = str(body.get("staffOffer") or "").strip()[:500]
                status = "closed" if body.get("status") == "closed" else "offer_sent"
                if not offer:
                    self.send_json(400, {"error": "Valid enquiry ID and offer response are required."})
                    return
                enq = conn.execute(
                    "SELECT id, customer_username, query_product FROM enquiries WHERE id = ?", (eid,)
                ).fetchone()
                if not enq:
                    self.send_json(404, {"error": "Enquiry not found."})
                    return
                conn.execute(
                    "UPDATE enquiries SET staff_offer = ?, status = ?, updated_at = ? WHERE id = ?",
                    (offer, status, now_iso(), eid),
                )
                conn.commit()
                post_log_embed(
                    conn,
                    {
                        "title": f"Enquiry #{eid} Offer Prepared",
                        "color": 0x3B82F6,
                        "fields": [
                            {"name": "Customer", "value": enq["customer_username"], "inline": True},
                            {"name": "Product", "value": enq["query_product"], "inline": True},
                            {"name": "Offer", "value": offer},
                            {"name": "Handled By", "value": adm["username"], "inline": True},
                        ],
                    },
                )
                self.send_json(200, {"ok": True})
                return

            # --- DISCOUNTS ---
            if method == "POST" and path == "/api/admin/discounts":
                adm = self.require_admin(conn, "manage_products")
                if not adm:
                    return
                code = str(body.get("code") or "").strip().upper()
                try:
                    percent = int(body.get("percent"))
                    max_uses = int(body.get("maxUses") or 0)
                except (TypeError, ValueError):
                    self.send_json(400, {"error": "Invalid discount numbers."})
                    return
                if not VOUCHER_CODE_RE.match(code):
                    self.send_json(
                        400, {"error": "Discount code must be 2–32 letters, numbers, or hyphens."}
                    )
                    return
                if percent < 1 or percent > 90:
                    self.send_json(400, {"error": "Discount percent must be 1–90."})
                    return
                if max_uses < 0:
                    self.send_json(400, {"error": "Invalid max uses."})
                    return
                conn.execute(
                    """
                    INSERT INTO discounts (code, percent, max_uses, uses, active)
                    VALUES (?, ?, ?, 0, 1)
                    ON CONFLICT(code) DO UPDATE SET percent = excluded.percent, max_uses = excluded.max_uses, active = 1
                    """,
                    (code, percent, max_uses),
                )
                conn.commit()
                log_security_event(
                    conn, adm["username"], "admin", "DISCOUNT_CREATE", f"{code} ({percent}%)", ip
                )
                self.send_json(201, {"ok": True})
                return

            m_disc = re.fullmatch(r"/api/admin/discounts/([^/]+)", path)
            if m_disc and method == "PATCH":
                adm = self.require_admin(conn, "manage_products")
                if not adm:
                    return
                old_code = urllib.parse.unquote(m_disc.group(1)).strip().upper()
                ex = conn.execute(
                    "SELECT code, percent, max_uses, uses, active FROM discounts WHERE code = ?",
                    (old_code,),
                ).fetchone()
                if not ex:
                    self.send_json(404, {"error": "Voucher code not found."})
                    return
                new_code = (
                    str(body["newCode"]).strip().upper()
                    if isinstance(body.get("newCode"), str) and body["newCode"].strip()
                    else ex["code"]
                )
                try:
                    percent = int(body["percent"]) if "percent" in body else ex["percent"]
                    max_uses = int(body["maxUses"]) if "maxUses" in body else ex["max_uses"]
                except (TypeError, ValueError):
                    self.send_json(400, {"error": "Invalid discount numbers."})
                    return
                active = (1 if body["active"] else 0) if "active" in body else ex["active"]
                reset_uses = bool(body.get("resetUses"))
                if not VOUCHER_CODE_RE.match(new_code):
                    self.send_json(
                        400, {"error": "Voucher code must be 2–32 letters, numbers, or hyphens."}
                    )
                    return
                if percent < 1 or percent > 90:
                    self.send_json(400, {"error": "Discount percent must be 1–90."})
                    return
                if max_uses < 0:
                    self.send_json(400, {"error": "Invalid max uses."})
                    return
                if new_code != old_code and conn.execute(
                    "SELECT code FROM discounts WHERE code = ?", (new_code,)
                ).fetchone():
                    self.send_json(409, {"error": "Another voucher already uses that code."})
                    return
                next_uses = 0 if reset_uses else ex["uses"]
                conn.execute(
                    "UPDATE discounts SET code = ?, percent = ?, max_uses = ?, uses = ?, active = ? WHERE code = ?",
                    (new_code, percent, max_uses, next_uses, active, old_code),
                )
                if new_code != old_code:
                    try:
                        conn.execute(
                            "UPDATE discord_cart_coupons SET code = ? WHERE code = ?", (new_code, old_code)
                        )
                    except sqlite3.Error:
                        pass
                conn.commit()
                log_security_event(
                    conn,
                    adm["username"],
                    "admin",
                    "DISCOUNT_EDIT",
                    f"{old_code} -> {new_code} ({percent}%, active={active})",
                    ip,
                )
                self.send_json(200, {"ok": True})
                return

            if m_disc and method == "DELETE":
                adm = self.require_admin(conn, "manage_products")
                if not adm:
                    return
                code = urllib.parse.unquote(m_disc.group(1)).strip().upper()
                cur = conn.execute("DELETE FROM discounts WHERE code = ?", (code,))
                if cur.rowcount == 0:
                    self.send_json(404, {"error": "Voucher code not found."})
                    return
                try:
                    conn.execute("DELETE FROM discord_cart_coupons WHERE code = ?", (code,))
                except sqlite3.Error:
                    pass
                conn.commit()
                log_security_event(conn, adm["username"], "admin", "DISCOUNT_DELETE", code, ip)
                self.send_json(200, {"ok": True})
                return

            # --- VERIFIED MEMBERS & SUB-ADMINS ---
            if method == "POST" and path == "/api/admin/users":
                adm = self.require_admin(conn, "manage_users")
                if not adm:
                    return
                username = str(body.get("username") or "").strip()
                password = str(body.get("password") or "")
                did = str(body.get("discordUserId") or "").strip() or None
                if len(username) < 2 or len(username) > 64:
                    self.send_json(400, {"error": "Discord username must be 2–64 characters."})
                    return
                if len(password) < 6 or len(password) > 200:
                    self.send_json(400, {"error": "Password must be at least 6 characters."})
                    return
                if did and not is_snowflake(did):
                    self.send_json(400, {"error": "Discord User ID must be a valid numeric snowflake."})
                    return
                if conn.execute(
                    "SELECT id FROM web_users WHERE username = ? COLLATE NOCASE", (username,)
                ).fetchone():
                    self.send_json(409, {"error": "That Discord username is already registered."})
                    return
                cur = conn.execute(
                    "INSERT INTO web_users (discord_user_id, username, password_hash, verified, created_at) VALUES (?, ?, ?, 1, ?)",
                    (did, username, hash_password(password), now_iso()),
                )
                uid = int(cur.lastrowid)
                conn.commit()
                log_security_event(
                    conn, adm["username"], "admin", "USER_PROVISIONED", f"Verified member created: {username}", ip
                )
                self.send_json(201, {"id": uid})
                return

            m_user = re.fullmatch(r"/api/admin/users/(\d+)", path)
            if m_user and method == "PATCH":
                adm = self.require_admin(conn, "manage_users")
                if not adm:
                    return
                uid = int(m_user.group(1))
                verified = 1 if body.get("verified") else 0
                conn.execute("UPDATE web_users SET verified = ? WHERE id = ?", (verified, uid))
                conn.commit()
                log_security_event(
                    conn, adm["username"], "admin", "USER_TOGGLE", f"User #{uid} verified={verified}", ip
                )
                self.send_json(200, {"ok": True})
                return

            if method == "POST" and path == "/api/admin/admins":
                adm = self.require_admin(conn, "manage_admins")
                if not adm:
                    return
                username = str(body.get("username") or "").strip()
                password = str(body.get("password") or "")
                raw_perms = body.get("permissions") if isinstance(body.get("permissions"), list) else []
                if len(username) < 3 or len(username) > 64:
                    self.send_json(400, {"error": "Admin username must be 3–64 characters."})
                    return
                if len(password) < 8 or len(password) > 200:
                    self.send_json(400, {"error": "Admin password must be at least 8 characters."})
                    return
                filtered_perms = [
                    p
                    for p in raw_perms
                    if isinstance(p, str)
                    and p in ALL_PERMISSIONS
                    and (adm["isSuperAdmin"] or p != "manage_admins")
                ]
                if conn.execute(
                    "SELECT id FROM admins WHERE username = ? COLLATE NOCASE", (username,)
                ).fetchone():
                    self.send_json(409, {"error": "An admin with that username already exists."})
                    return
                cur = conn.execute(
                    """
                    INSERT INTO admins (username, password_hash, is_super_admin, permissions, active, created_by, created_at)
                    VALUES (?, ?, 0, ?, 1, ?, ?)
                    """,
                    (username, hash_password(password), json.dumps(filtered_perms), adm["username"], now_iso()),
                )
                aid = int(cur.lastrowid)
                conn.commit()
                log_security_event(
                    conn, adm["username"], "admin", "ADMIN_CREATED", f"Created sub-admin {username}", ip
                )
                self.send_json(201, {"id": aid})
                return

            m_adm = re.fullmatch(r"/api/admin/admins/(\d+)", path)
            if m_adm and method == "PATCH":
                adm = self.require_admin(conn, "manage_admins")
                if not adm:
                    return
                aid = int(m_adm.group(1))
                target = conn.execute(
                    "SELECT id, username, is_super_admin FROM admins WHERE id = ?", (aid,)
                ).fetchone()
                if not target:
                    self.send_json(404, {"error": "Admin not found."})
                    return
                if target["is_super_admin"] == 1:
                    self.send_json(403, {"error": "Main Admin permissions cannot be downgraded."})
                    return
                if isinstance(body.get("permissions"), list):
                    filtered = [
                        p
                        for p in body["permissions"]
                        if isinstance(p, str)
                        and p in ALL_PERMISSIONS
                        and (adm["isSuperAdmin"] or p != "manage_admins")
                    ]
                    conn.execute("UPDATE admins SET permissions = ? WHERE id = ?", (json.dumps(filtered), aid))
                if "active" in body:
                    active = 1 if body["active"] else 0
                    conn.execute("UPDATE admins SET active = ? WHERE id = ?", (active, aid))
                    if active == 0:
                        conn.execute(
                            "UPDATE sessions SET revoked = 1 WHERE subject_type = 'admin' AND subject_id = ?",
                            (aid,),
                        )
                conn.commit()
                log_security_event(conn, adm["username"], "admin", "ADMIN_UPDATED", f"Updated admin #{aid}", ip)
                self.send_json(200, {"ok": True})
                return

            if m_adm and method == "DELETE":
                adm = self.require_admin(conn, "manage_admins")
                if not adm:
                    return
                aid = int(m_adm.group(1))
                target = conn.execute(
                    "SELECT is_super_admin, username FROM admins WHERE id = ?", (aid,)
                ).fetchone()
                if not target:
                    self.send_json(404, {"error": "Admin not found."})
                    return
                if target["is_super_admin"] == 1:
                    self.send_json(403, {"error": "Main Admin cannot be deleted."})
                    return
                conn.execute(
                    "UPDATE sessions SET revoked = 1 WHERE subject_type = 'admin' AND subject_id = ?", (aid,)
                )
                conn.execute("DELETE FROM admins WHERE id = ?", (aid,))
                conn.commit()
                log_security_event(
                    conn, adm["username"], "admin", "ADMIN_DELETED", f"Deleted admin {target['username']}", ip
                )
                self.send_json(200, {"ok": True})
                return

            # --- IMAGES & SHOP BRANDING ---
            if method == "POST" and path == "/api/admin/upload-image":
                adm = self.require_admin(conn, "manage_products")
                if not adm:
                    return
                try:
                    url = save_validated_image_upload(str(body.get("dataUrl") or ""))
                except ValueError as err:
                    self.send_json(400, {"error": str(err)})
                    return
                log_security_event(
                    conn, adm["username"], "admin", "IMAGE_UPLOADED", f"Uploaded image {url}", ip
                )
                self.send_json(201, {"url": url})
                return

            if method == "PATCH" and path == "/api/admin/shop-settings":
                adm = self.require_admin(conn, "manage_products")
                if not adm:
                    return
                updates = []
                env_updates: dict[str, Optional[str]] = {}
                if isinstance(body.get("shopName"), str) and body["shopName"].strip():
                    updates.append(("shop_name", body["shopName"].strip()[:60]))
                if isinstance(body.get("logoUrl"), str):
                    updates.append(("logo_url", sanitize_image_url(body["logoUrl"])))
                if isinstance(body.get("currency"), str) and body["currency"].strip():
                    updates.append(("currency", body["currency"].strip()[:6]))
                if isinstance(body.get("paymentInstructions"), str) and body["paymentInstructions"].strip():
                    updates.append(("payment_instructions", body["paymentInstructions"].strip()[:500]))
                if isinstance(body.get("ownerDiscordId"), str):
                    updates.append(("owner_discord_id", body["ownerDiscordId"].strip()[:64]))
                for bkey, dkey, ekey in (
                    ("ltcAddress", "ltc_address", "LTC_ADDRESS"),
                    ("btcAddress", "btc_address", "BTC_ADDRESS"),
                    ("ethAddress", "eth_address", "ETH_ADDRESS"),
                    ("solAddress", "sol_address", "SOL_ADDRESS"),
                ):
                    if isinstance(body.get(bkey), str):
                        cleaned = sanitize_env_val(body[bkey])[:160]
                        updates.append((dkey, cleaned))
                        os.environ[ekey] = cleaned
                        env_updates[ekey] = cleaned
                for k, v in updates:
                    conn.execute(
                        "INSERT INTO shop_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                        (k, v),
                    )
                conn.commit()
                if env_updates:
                    try:
                        upsert_env_file(env_updates)
                    except OSError:
                        pass
                log_security_event(
                    conn, adm["username"], "admin", "SHOP_SETTINGS_UPDATED", "Updated shop branding / wallets", ip
                )
                self.send_json(200, {"settings": get_shop_settings(conn)})
                return

            # --- SUPER ADMIN ENV, BOT, PASSWORD, BACKUPS ---
            if method == "PATCH" and path == "/api/admin/env-config":
                adm = self.require_admin(conn, super_only=True)
                if not adm:
                    return
                snowflake_fields = [
                    ("guildId", "discord_guild_id", "GUILD_ID"),
                    ("staffRoleId", "discord_staff_role_id", "STAFF_ROLE_ID"),
                    ("verifiedRoleId", "discord_verified_role_id", "VERIFIED_ROLE_ID"),
                    ("unverifiedRoleId", "discord_unverified_role_id", "UNVERIFIED_ROLE_ID"),
                    ("verifyChannelId", "discord_verify_channel_id", "VERIFY_CHANNEL_ID"),
                    ("orderCategoryId", "discord_order_category_id", "ORDER_CATEGORY_ID"),
                    ("logChannelId", "discord_log_channel_id", "LOG_CHANNEL_ID"),
                    ("ownerDiscordId", "owner_discord_id", "OWNER_DISCORD_ID"),
                ]
                for bkey, _dkey, _ekey in snowflake_fields:
                    if bkey in body:
                        val = body[bkey]
                        if not isinstance(val, str) or (val.strip() != "" and not is_snowflake(val)):
                            self.send_json(
                                400,
                                {"error": f"{bkey} must be empty or a valid 15–22 digit Discord ID."},
                            )
                            return

                env_updates = {}
                for bkey, dkey, ekey in snowflake_fields:
                    if isinstance(body.get(bkey), str):
                        cleaned = sanitize_env_val(body[bkey])
                        conn.execute(
                            "INSERT INTO shop_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                            (dkey, cleaned),
                        )
                        os.environ[ekey] = cleaned
                        env_updates[ekey] = cleaned

                for bkey, dkey, ekey in (
                    ("ltcAddress", "ltc_address", "LTC_ADDRESS"),
                    ("btcAddress", "btc_address", "BTC_ADDRESS"),
                    ("ethAddress", "eth_address", "ETH_ADDRESS"),
                    ("solAddress", "sol_address", "SOL_ADDRESS"),
                ):
                    if isinstance(body.get(bkey), str):
                        cleaned = sanitize_env_val(body[bkey])[:160]
                        conn.execute(
                            "INSERT INTO shop_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                            (dkey, cleaned),
                        )
                        os.environ[ekey] = cleaned
                        env_updates[ekey] = cleaned

                if isinstance(body.get("stripePublishableKey"), str):
                    pk = sanitize_env_val(body["stripePublishableKey"])[:240]
                    if pk and (not pk.startswith("pk_") or re.search(r"\s", pk)):
                        self.send_json(400, {"error": "STRIPE_PUBLISHABLE_KEY must start with pk_ or be empty."})
                        return
                    conn.execute(
                        "INSERT INTO shop_settings (key, value) VALUES ('stripe_publishable_key', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                        (pk,),
                    )
                    os.environ["STRIPE_PUBLISHABLE_KEY"] = pk
                    env_updates["STRIPE_PUBLISHABLE_KEY"] = pk

                if isinstance(body.get("stripeCurrency"), str):
                    sc = sanitize_env_val(body["stripeCurrency"]).lower() or "usd"
                    if not re.fullmatch(r"[a-z]{3}", sc):
                        self.send_json(
                            400,
                            {"error": "STRIPE_CURRENCY must be a 3-letter ISO code (e.g. usd, eur, gbp)."},
                        )
                        return
                    conn.execute(
                        "INSERT INTO shop_settings (key, value) VALUES ('stripe_currency', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                        (sc,),
                    )
                    os.environ["STRIPE_CURRENCY"] = sc
                    env_updates["STRIPE_CURRENCY"] = sc

                if body.get("clearStripeSecretKey") is True:
                    conn.execute("DELETE FROM shop_settings WHERE key = 'stripe_secret_key'")
                    os.environ.pop("STRIPE_SECRET_KEY", None)
                    env_updates["STRIPE_SECRET_KEY"] = ""
                elif isinstance(body.get("stripeSecretKey"), str) and body["stripeSecretKey"].strip():
                    sk = sanitize_env_val(body["stripeSecretKey"])
                    if (
                        re.search(r"[\s\r\n]", sk)
                        or not (sk.startswith("sk_") or sk.startswith("rk_"))
                        or len(sk) < 20
                        or len(sk) > 240
                    ):
                        self.send_json(400, {"error": "STRIPE_SECRET_KEY must start with sk_ or rk_."})
                        return
                    conn.execute(
                        "INSERT INTO shop_settings (key, value) VALUES ('stripe_secret_key', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                        (sk,),
                    )
                    os.environ["STRIPE_SECRET_KEY"] = sk
                    env_updates["STRIPE_SECRET_KEY"] = sk

                if body.get("clearStripeWebhookSecret") is True:
                    conn.execute("DELETE FROM shop_settings WHERE key = 'stripe_webhook_secret'")
                    os.environ.pop("STRIPE_WEBHOOK_SECRET", None)
                    env_updates["STRIPE_WEBHOOK_SECRET"] = ""
                elif isinstance(body.get("stripeWebhookSecret"), str) and body["stripeWebhookSecret"].strip():
                    wh = sanitize_env_val(body["stripeWebhookSecret"])
                    if re.search(r"[\s\r\n]", wh) or not wh.startswith("whsec_") or len(wh) < 20 or len(wh) > 240:
                        self.send_json(400, {"error": "STRIPE_WEBHOOK_SECRET must start with whsec_."})
                        return
                    conn.execute(
                        "INSERT INTO shop_settings (key, value) VALUES ('stripe_webhook_secret', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                        (wh,),
                    )
                    os.environ["STRIPE_WEBHOOK_SECRET"] = wh
                    env_updates["STRIPE_WEBHOOK_SECRET"] = wh

                if isinstance(body.get("shopName"), str) and body["shopName"].strip():
                    cleaned = sanitize_env_val(body["shopName"])[:60]
                    conn.execute(
                        "INSERT INTO shop_settings (key, value) VALUES ('shop_name', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                        (cleaned,),
                    )
                    os.environ["SHOP_NAME"] = cleaned
                    env_updates["SHOP_NAME"] = cleaned

                if isinstance(body.get("currency"), str) and body["currency"].strip():
                    cleaned = sanitize_env_val(body["currency"])[:6]
                    conn.execute(
                        "INSERT INTO shop_settings (key, value) VALUES ('currency', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                        (cleaned,),
                    )
                    os.environ["SHOP_CURRENCY"] = cleaned
                    env_updates["SHOP_CURRENCY"] = cleaned

                if isinstance(body.get("paymentInstructions"), str) and body["paymentInstructions"].strip():
                    cleaned = sanitize_env_val(body["paymentInstructions"])[:500]
                    conn.execute(
                        "INSERT INTO shop_settings (key, value) VALUES ('payment_instructions', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                        (cleaned,),
                    )
                    os.environ["PAYMENT_INSTRUCTIONS"] = cleaned
                    env_updates["PAYMENT_INSTRUCTIONS"] = cleaned

                token_changed = False
                if body.get("clearDiscordToken") is True:
                    conn.execute("DELETE FROM shop_settings WHERE key = 'discord_token'")
                    os.environ.pop("DISCORD_TOKEN", None)
                    env_updates["DISCORD_TOKEN"] = ""
                    token_changed = True
                elif isinstance(body.get("discordToken"), str) and body["discordToken"].strip():
                    tok = body["discordToken"].strip()
                    if re.search(r"[\s\r\n]", tok) or len(tok) < 20 or len(tok) > 200:
                        self.send_json(400, {"error": "Discord bot token format looks invalid."})
                        return
                    conn.execute(
                        "INSERT INTO shop_settings (key, value) VALUES ('discord_token', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                        (tok,),
                    )
                    os.environ["DISCORD_TOKEN"] = tok
                    env_updates["DISCORD_TOKEN"] = tok
                    token_changed = True

                if token_changed:
                    conn.execute(
                        "INSERT INTO shop_settings (key, value) VALUES ('bot_restart_requested_at', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                        (now_iso(),),
                    )
                conn.commit()
                if env_updates:
                    try:
                        upsert_env_file(env_updates)
                    except OSError:
                        pass

                updated = get_runtime_bot_config(conn)
                lockdown_count = 0
                if updated["botTokenConfigured"] and updated["guildId"] and updated["unverifiedRoleId"]:
                    res = apply_unverified_role_lockdown(conn)
                    if res.get("ok"):
                        lockdown_count = int(res.get("updatedChannels", 0))

                log_security_event(
                    conn,
                    adm["username"],
                    "admin",
                    "ENV_CONFIG_UPDATED",
                    "Updated Discord/Stripe config and token" if token_changed else "Updated Discord/Stripe env settings",
                    ip,
                )
                self.send_json(
                    200,
                    {
                        "lockdownUpdatedChannels": lockdown_count,
                        "config": {
                            "shopName": updated["shopName"],
                            "currency": updated["currency"],
                            "paymentInstructions": updated["paymentInstructions"],
                            "ownerDiscordId": updated["ownerDiscordId"],
                            "ltcAddress": updated["ltcAddress"],
                            "btcAddress": updated["btcAddress"],
                            "ethAddress": updated["ethAddress"],
                            "solAddress": updated["solAddress"],
                            "stripePublishableKey": updated["stripePublishableKey"],
                            "stripeCurrency": updated["stripeCurrency"],
                            "stripeSecretConfigured": updated["stripeSecretConfigured"],
                            "stripeSecretHint": updated["stripeSecretHint"],
                            "stripeWebhookConfigured": updated["stripeWebhookConfigured"],
                            "stripeWebhookHint": updated["stripeWebhookHint"],
                            "guildId": updated["guildId"],
                            "staffRoleId": updated["staffRoleId"],
                            "verifiedRoleId": updated["verifiedRoleId"],
                            "unverifiedRoleId": updated["unverifiedRoleId"],
                            "verifyChannelId": updated["verifyChannelId"],
                            "orderCategoryId": updated["orderCategoryId"],
                            "logChannelId": updated["logChannelId"],
                            "botTokenConfigured": updated["botTokenConfigured"],
                            "botTokenHint": updated["botTokenHint"],
                            "botRestartRequestedAt": updated["botRestartRequestedAt"],
                        },
                    },
                )
                return

            if method == "POST" and path == "/api/admin/discord/lock-unverified":
                adm = self.require_admin(conn, super_only=True)
                if not adm:
                    return
                res = apply_unverified_role_lockdown(conn)
                if not res.get("ok"):
                    self.send_json(400, {"error": res.get("error") or "Failed to apply channel lockdown."})
                    return
                log_security_event(
                    conn,
                    adm["username"],
                    "admin",
                    "UNVERIFIED_LOCKDOWN_APPLIED",
                    f"Hidden all non-verify channels on Unverified Role across {res['updatedChannels']} channel(s)",
                    ip,
                )
                self.send_json(200, {"ok": True, "updatedChannels": res["updatedChannels"]})
                return

            if method == "POST" and path == "/api/admin/bot/restart":
                adm = self.require_admin(conn, super_only=True)
                if not adm:
                    return
                ts = now_iso()
                conn.execute(
                    "INSERT INTO shop_settings (key, value) VALUES ('bot_restart_requested_at', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                    (ts,),
                )
                conn.commit()
                log_security_event(conn, adm["username"], "admin", "BOT_RESTART_REQUESTED", "Queued Discord bot restart", ip)
                self.send_json(200, {"ok": True, "botRestartRequestedAt": ts})
                return

            if method == "POST" and path == "/api/admin/change-password":
                adm = self.require_admin(conn)
                if not adm:
                    return
                if adm["id"] == 0:
                    self.send_json(
                        400,
                        {"error": "Admin credentials are currently overridden by ADMIN_USERNAME / ADMIN_PASSWORD."},
                    )
                    return
                curr = str(body.get("currentPassword") or "")
                nxt = str(body.get("newPassword") or "")
                if len(nxt) < 8 or len(nxt) > 200:
                    self.send_json(400, {"error": "New password must be 8–200 characters."})
                    return
                row = conn.execute(
                    "SELECT id, password_hash FROM admins WHERE id = ?", (adm["id"],)
                ).fetchone()
                if not row or not verify_password(curr, row["password_hash"]):
                    self.send_json(401, {"error": "Current password is incorrect."})
                    return
                conn.execute("UPDATE admins SET password_hash = ? WHERE id = ?", (hash_password(nxt), row["id"]))
                conn.execute(
                    "UPDATE sessions SET revoked = 1 WHERE subject_type = 'admin' AND subject_id = ? AND token_id != ?",
                    (row["id"], adm["jti"]),
                )
                conn.commit()
                log_security_event(conn, adm["username"], "admin", "ADMIN_PASSWORD_CHANGED", "Admin password updated", ip)
                self.send_json(200, {"ok": True})
                return

            if method == "POST" and path == "/api/admin/rotate-session-secret":
                adm = self.require_admin(conn, super_only=True)
                if not adm:
                    return
                nxt_secret = secrets.token_hex(32)
                conn.execute(
                    "INSERT INTO shop_settings (key, value) VALUES ('session_secret', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                    (nxt_secret,),
                )
                os.environ["SESSION_SECRET"] = nxt_secret
                try:
                    upsert_env_file({"SESSION_SECRET": nxt_secret})
                except OSError:
                    pass
                conn.execute("UPDATE sessions SET revoked = 1")
                new_token = issue_session_token(conn, "admin", adm["id"], adm["username"], ip)
                log_security_event(
                    conn,
                    adm["username"],
                    "admin",
                    "SESSION_SECRET_ROTATED",
                    "Rotated HMAC session signing key and invalidated all prior sessions",
                    ip,
                )
                self.send_json(200, {"ok": True, "newToken": new_token})
                return

            if method == "POST" and path == "/api/admin/backups":
                adm = self.require_admin(conn, super_only=True)
                if not adm:
                    return
                BACKUPS_DIR.mkdir(parents=True, exist_ok=True)
                stamp = datetime.now(timezone.utc).strftime("%Y-%m-%d_%H-%M-%S")
                suffix = secrets.token_hex(3)
                sqlite_name = f"blank_store_backup_{stamp}_{suffix}.sqlite3"
                json_name = f"blank_store_backup_{stamp}_{suffix}.json"
                sqlite_path = (BACKUPS_DIR / sqlite_name).resolve()
                json_path = (BACKUPS_DIR / json_name).resolve()
                base = str(BACKUPS_DIR.resolve()) + os.sep
                if not str(sqlite_path).startswith(base) or not str(json_path).startswith(base):
                    self.send_json(400, {"error": "Invalid backup destination path."})
                    return

                with sqlite3.connect(str(sqlite_path)) as dst:
                    conn.backup(dst)

                safe_settings = [
                    dict(r)
                    for r in conn.execute("SELECT key, value FROM shop_settings").fetchall()
                    if r["key"]
                    not in (
                        "discord_token",
                        "session_secret",
                        "stripe_secret_key",
                        "stripe_webhook_secret",
                    )
                ]
                snapshot = {
                    "exportedAt": now_iso(),
                    "shopName": get_shop_settings(conn)["shopName"],
                    "products": [dict(r) for r in conn.execute("SELECT * FROM products ORDER BY id ASC").fetchall()],
                    "stock": [dict(r) for r in conn.execute("SELECT * FROM stock ORDER BY id ASC").fetchall()],
                    "discounts": [dict(r) for r in conn.execute("SELECT * FROM discounts ORDER BY code ASC").fetchall()],
                    "orders": [dict(r) for r in conn.execute("SELECT * FROM orders ORDER BY id ASC").fetchall()],
                    "order_items": [dict(r) for r in conn.execute("SELECT * FROM order_items ORDER BY id ASC").fetchall()],
                    "enquiries": [dict(r) for r in conn.execute("SELECT * FROM enquiries ORDER BY id ASC").fetchall()],
                    "web_users": [
                        dict(r)
                        for r in conn.execute(
                            "SELECT id, discord_user_id, username, verified, created_at, last_login_at FROM web_users ORDER BY id ASC"
                        ).fetchall()
                    ],
                    "shop_settings": safe_settings,
                    "security_audit_logs": [
                        dict(r)
                        for r in conn.execute("SELECT * FROM security_audit_logs ORDER BY id DESC LIMIT 500").fetchall()
                    ],
                }
                json_path.write_text(json.dumps(snapshot, indent=2), encoding="utf-8")
                try:
                    os.chmod(sqlite_path, 0o600)
                    os.chmod(json_path, 0o600)
                except OSError:
                    pass
                log_security_event(
                    conn,
                    adm["username"],
                    "admin",
                    "BACKUP_CREATED",
                    f"Created backups {sqlite_name} & {json_name}",
                    ip,
                )
                self.send_json(201, {"backups": list_backup_files()})
                return

            m_bdel = re.fullmatch(r"/api/admin/backups/([^/]+)", path)
            if method == "DELETE" and m_bdel:
                adm = self.require_admin(conn, super_only=True)
                if not adm:
                    return
                filename = urllib.parse.unquote(m_bdel.group(1))
                if not BACKUP_FILENAME_RE.match(filename):
                    self.send_json(400, {"error": "Invalid backup filename."})
                    return
                resolved = (BACKUPS_DIR / filename).resolve()
                if not str(resolved).startswith(str(BACKUPS_DIR.resolve()) + os.sep) or not resolved.is_file():
                    self.send_json(404, {"error": "Backup file not found."})
                    return
                resolved.unlink()
                log_security_event(
                    conn, adm["username"], "admin", "BACKUP_DELETED", f"Deleted backup {filename}", ip
                )
                self.send_json(200, {"ok": True, "backups": list_backup_files()})
                return

            if method == "POST" and path == "/api/admin/backups/restore":
                adm = self.require_admin(conn, super_only=True)
                if not adm:
                    return
                snapshot = body.get("snapshot")
                if not isinstance(snapshot, dict) or not isinstance(snapshot.get("products"), list):
                    self.send_json(
                        400, {"error": "Invalid JSON backup snapshot payload (expected products array)."}
                    )
                    return
                try:
                    existing_hashes = {
                        r["id"]: r["password_hash"]
                        for r in conn.execute("SELECT id, password_hash FROM web_users").fetchall()
                    }
                    conn.execute("PRAGMA foreign_keys = OFF")
                    for tbl in (
                        "order_items",
                        "stock",
                        "orders",
                        "enquiries",
                        "discounts",
                        "carts",
                        "cart_discounts",
                        "products",
                        "web_users",
                    ):
                        conn.execute(f"DELETE FROM {tbl}")

                    for p in snapshot["products"]:
                        conn.execute(
                            """INSERT INTO products (id, guild_id, name, description, price, image_url, category, delivery_type, manual_stock, active, created_at)
                               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                            (
                                int(p["id"]),
                                str(p.get("guild_id") or GUILD_ID),
                                str(p.get("name") or "Product"),
                                str(p.get("description") or ""),
                                float(p.get("price") or 0),
                                str(p.get("image_url") or ""),
                                str(p.get("category") or "Aged Accounts"),
                                "manual" if p.get("delivery_type") == "manual" else "automatic",
                                int(p.get("manual_stock") or 0),
                                0 if p.get("active") == 0 else 1,
                                str(p.get("created_at") or now_iso()),
                            ),
                        )

                    for s in snapshot.get("stock") or []:
                        conn.execute(
                            "INSERT INTO stock (id, product_id, item, order_id, created_at) VALUES (?, ?, ?, ?, ?)",
                            (
                                int(s["id"]),
                                int(s["product_id"]),
                                str(s.get("item") or ""),
                                None if s.get("order_id") is None else int(s["order_id"]),
                                str(s.get("created_at") or now_iso()),
                            ),
                        )

                    for d in snapshot.get("discounts") or []:
                        conn.execute(
                            "INSERT INTO discounts (code, percent, max_uses, uses, expires_at, active) VALUES (?, ?, ?, ?, ?, ?)",
                            (
                                str(d.get("code") or "").upper(),
                                int(d.get("percent") or 0),
                                int(d.get("max_uses") or 0),
                                int(d.get("uses") or 0),
                                str(d.get("expires_at") or ""),
                                0 if d.get("active") == 0 else 1,
                            ),
                        )

                    for u in snapshot.get("web_users") or []:
                        uid = int(u["id"])
                        ph = existing_hashes.get(uid) or hash_password(secrets.token_hex(24))
                        conn.execute(
                            "INSERT INTO web_users (id, discord_user_id, username, password_hash, verified, created_at, last_login_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
                            (
                                uid,
                                str(u["discord_user_id"]) if u.get("discord_user_id") else None,
                                str(u.get("username") or f"user_{uid}"),
                                ph,
                                0 if u.get("verified") == 0 else 1,
                                str(u.get("created_at") or now_iso()),
                                str(u.get("last_login_at") or ""),
                            ),
                        )

                    for o in snapshot.get("orders") or []:
                        conn.execute(
                            """INSERT INTO orders (id, guild_id, user_id, web_user_id, customer_username, order_type, total, discount_code, discount_amount, status, payment_reference, payment_method, channel_id, notes, stripe_session_id, created_at, updated_at, receipt_posted)
                               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                            (
                                int(o["id"]),
                                str(o.get("guild_id") or GUILD_ID),
                                int(o.get("user_id") or 0),
                                None if o.get("web_user_id") is None else int(o["web_user_id"]),
                                str(o.get("customer_username") or ""),
                                str(o.get("order_type") or "auto_buy"),
                                float(o.get("total") or 0),
                                str(o.get("discount_code") or ""),
                                float(o.get("discount_amount") or 0),
                                str(o.get("status") or "awaiting_payment"),
                                str(o.get("payment_reference") or ""),
                                str(o.get("payment_method") or "manual"),
                                str(o.get("channel_id") or ""),
                                str(o.get("notes") or ""),
                                str(o.get("stripe_session_id") or ""),
                                str(o.get("created_at") or now_iso()),
                                str(o.get("updated_at") or now_iso()),
                                int(o.get("receipt_posted") if o.get("receipt_posted") is not None else 1),
                            ),
                        )

                    for oi in snapshot.get("order_items") or []:
                        conn.execute(
                            "INSERT INTO order_items (id, order_id, product_id, product_name, quantity, unit_price) VALUES (?, ?, ?, ?, ?, ?)",
                            (
                                int(oi["id"]),
                                int(oi["order_id"]),
                                int(oi["product_id"]),
                                str(oi.get("product_name") or ""),
                                int(oi.get("quantity") or 1),
                                float(oi.get("unit_price") or 0),
                            ),
                        )

                    for e in snapshot.get("enquiries") or []:
                        conn.execute(
                            """INSERT INTO enquiries (id, web_user_id, discord_user_id, customer_username, query_product, target_price, notes, matched_product_id, status, staff_offer, created_at, updated_at)
                               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                            (
                                int(e["id"]),
                                None if e.get("web_user_id") is None else int(e["web_user_id"]),
                                str(e.get("discord_user_id") or ""),
                                str(e.get("customer_username") or ""),
                                str(e.get("query_product") or ""),
                                float(e.get("target_price") or 0),
                                str(e.get("notes") or ""),
                                None if e.get("matched_product_id") is None else int(e["matched_product_id"]),
                                str(e.get("status") or "pending"),
                                str(e.get("staff_offer") or ""),
                                str(e.get("created_at") or now_iso()),
                                str(e.get("updated_at") or now_iso()),
                            ),
                        )

                    for st in snapshot.get("shop_settings") or []:
                        k = str(st.get("key") or "")
                        if k and k not in (
                            "discord_token",
                            "session_secret",
                            "stripe_secret_key",
                            "stripe_webhook_secret",
                        ):
                            conn.execute(
                                "INSERT INTO shop_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                                (k, str(st.get("value") or "")),
                            )

                    conn.execute("PRAGMA foreign_keys = ON")
                    conn.commit()
                    log_security_event(
                        conn,
                        adm["username"],
                        "admin",
                        "BACKUP_RESTORED",
                        f"Restored JSON backup ({len(snapshot['products'])} product(s))",
                        ip,
                    )
                    self.send_json(200, {"ok": True, "restoredProducts": len(snapshot["products"])})
                    return
                except Exception as exc:
                    conn.execute("PRAGMA foreign_keys = ON")
                    conn.rollback()
                    self.send_json(500, {"error": f"Failed to restore JSON backup: {exc}"})
                    return

            self.send_json(404, {"error": "API endpoint not found."})


def main() -> None:
    init_database()
    port = get_server_port()
    server = ThreadingHTTPServer(("0.0.0.0", port), StoreHandler)
    print(f"[web] {SHOP_NAME} HTML/CSS/JS server running on http://0.0.0.0:{port}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
