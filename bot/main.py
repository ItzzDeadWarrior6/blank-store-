import asyncio
import hashlib
import io
import json
import os
import secrets
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from typing import Literal, Optional

import aiosqlite
import discord
from discord import app_commands
from discord.ext import commands, tasks
from PIL import Image, ImageDraw, ImageFont


def load_env_file(path=".env"):
    env_path = Path(path)
    if not env_path.is_file():
        return
    for raw_line in env_path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        value = value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in ('"', "'"):
            value = value[1:-1]
        if key:
            os.environ.setdefault(key, value)


load_env_file()

# ----------------------------- CONFIG -----------------------------
TOKEN = os.getenv("DISCORD_TOKEN", "PASTE_BOT_TOKEN_HERE")
SHOP_NAME = os.getenv("SHOP_NAME", "BLANK STORE")
CURRENCY = os.getenv("SHOP_CURRENCY", "$")
STAFF_ROLE_ID = int(os.getenv("STAFF_ROLE_ID", "0"))
VERIFIED_ROLE_ID = int(os.getenv("VERIFIED_ROLE_ID", "0"))
UNVERIFIED_ROLE_ID = int(os.getenv("UNVERIFIED_ROLE_ID", "0"))
VERIFY_CHANNEL_ID = int(os.getenv("VERIFY_CHANNEL_ID", "0"))
ORDER_CATEGORY_ID = int(os.getenv("ORDER_CATEGORY_ID", "0"))
LOG_CHANNEL_ID = int(os.getenv("LOG_CHANNEL_ID", "0"))
GUILD_ID = int(os.getenv("GUILD_ID", "0"))
PAYMENT_INSTRUCTIONS = os.getenv(
    "PAYMENT_INSTRUCTIONS",
    "Contact staff for payment instructions, then submit your payment reference.",
)
OWNER_DISCORD_ID = os.getenv("OWNER_DISCORD_ID", "").strip()
LTC_ADDRESS = os.getenv("LTC_ADDRESS", "").strip()
BTC_ADDRESS = os.getenv("BTC_ADDRESS", "").strip()
ETH_ADDRESS = os.getenv("ETH_ADDRESS", "").strip()
SOL_ADDRESS = os.getenv("SOL_ADDRESS", "").strip()
STRIPE_SECRET_KEY = os.getenv("STRIPE_SECRET_KEY", "").strip()
STRIPE_PUBLISHABLE_KEY = os.getenv("STRIPE_PUBLISHABLE_KEY", "").strip()
STRIPE_WEBHOOK_SECRET = os.getenv("STRIPE_WEBHOOK_SECRET", "").strip()
STRIPE_CURRENCY = (os.getenv("STRIPE_CURRENCY", "usd").strip().lower() or "usd")
DATABASE = os.getenv("SHOP_DATABASE", "blank_store.sqlite3")
MAX_CART_QUANTITY = 25
VALID_CRYPTO_METHODS = ("LTC", "BTC", "ETH", "SOL")
CRYPTO_NAMES = {
    "LTC": "Litecoin (LTC)",
    "BTC": "Bitcoin (BTC)",
    "ETH": "Ethereum (ETH)",
    "SOL": "Solana (SOL)",
    "STRIPE": "Stripe Card (STRIPE)",
}
EMBED_COLOR = 0xD97706
SUCCESS_COLOR = 0x10B981
WARN_COLOR = 0xF59E0B
ERROR_COLOR = 0xEF4444
# ------------------------------------------------------------------


def get_crypto_addresses() -> dict[str, str]:
    return {
        "LTC": LTC_ADDRESS,
        "BTC": BTC_ADDRESS,
        "ETH": ETH_ADDRESS,
        "SOL": SOL_ADDRESS,
    }


def format_payment_method_label(method: str) -> str:
    code = (method or "").strip().upper()
    if code in CRYPTO_NAMES:
        return CRYPTO_NAMES[code]
    if code == "MANUAL_TICKET":
        return "Manual Ticket"
    return method or "Manual"

intents = discord.Intents.default()
intents.guilds = True
intents.members = True
bot = commands.Bot(command_prefix="!", intents=intents)
db: Optional[aiosqlite.Connection] = None


def now():
    return datetime.now(timezone.utc).isoformat()


def cash(amount):
    return f"{CURRENCY}{amount:,.2f}"


def hash_password_scrypt(password: str) -> str:
    salt = secrets.token_bytes(16)
    derived = hashlib.scrypt(
        password.encode("utf-8"), salt=salt, n=16384, r=8, p=1, dklen=64
    )
    return f"scrypt${salt.hex()}${derived.hex()}"


def make_embed(
    title: str,
    description: str = "",
    color: int = EMBED_COLOR,
    footer: Optional[str] = None,
) -> discord.Embed:
    embed = discord.Embed(
        title=title,
        description=description,
        color=color,
        timestamp=datetime.now(timezone.utc),
    )
    embed.set_footer(text=footer or SHOP_NAME)
    return embed


def staff_check(member: discord.Member):
    return member.guild_permissions.administrator or (
        STAFF_ROLE_ID != 0 and any(role.id == STAFF_ROLE_ID for role in member.roles)
    )


async def one(sql, args=()):
    async with db.execute(sql, args) as cur:
        return await cur.fetchone()


async def many(sql, args=()):
    async with db.execute(sql, args) as cur:
        return await cur.fetchall()


async def execute(sql, args=()):
    await db.execute(sql, args)
    await db.commit()


# -------------------------- RECEIPT IMAGE GENERATOR --------------------------

def _load_font(size: int, bold: bool = False):
    candidates = (
        [
            "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
            "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
        ]
        if bold
        else [
            "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
            "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
        ]
    )
    for path in candidates:
        if os.path.exists(path):
            try:
                return ImageFont.truetype(path, size)
            except Exception:
                pass
    return ImageFont.load_default()


def generate_receipt_image(
    invoice_number: str,
    customer: str,
    order_type: str,
    items: list[tuple[str, int, float]],
    subtotal: float,
    discount_code: str,
    discount_amount: float,
    total: float,
    status: str,
    payment_ref: str = "",
    payment_method: str = "",
    created_at: str = "",
    notes: str = "",
    paid_mark: Optional[str] = None,
) -> io.BytesIO:
    width = 760
    line_count = max(1, len(items))
    height = 496 + (line_count * 38) + (44 if notes else 0)
    img = Image.new("RGB", (width, height), color=(9, 9, 11))
    draw = ImageDraw.Draw(img)

    font_title = _load_font(28, bold=True)
    font_h2 = _load_font(18, bold=True)
    font_body = _load_font(15, bold=False)
    font_small = _load_font(13, bold=False)
    font_stamp = _load_font(28, bold=True)
    font_stamp_sub = _load_font(11, bold=True)

    # Outer receipt card
    draw.rounded_rectangle(
        [(24, 24), (width - 24, height - 24)],
        radius=6,
        fill=(17, 17, 20),
        outline=(45, 45, 52),
        width=2,
    )

    # Header bar
    draw.text((48, 48), SHOP_NAME, fill=(250, 250, 250), font=font_title)
    draw.text((width - 220, 54), invoice_number, fill=(245, 158, 11), font=font_h2)
    draw.text(
        (48, 86),
        f"Official Store Receipt · {(created_at or now())[:10]}",
        fill=(161, 161, 170),
        font=font_small,
    )

    draw.line([(48, 118), (width - 48, 118)], fill=(39, 39, 46), width=1)

    is_paid = (
        paid_mark.upper() == "PAID"
        if paid_mark
        else status.lower() in ("completed", "paid")
    )
    stamp_label = "PAID" if is_paid else "UNPAID"
    stamp_sub = "PAYMENT VERIFIED" if is_paid else "PAYMENT DUE"
    stamp_color = (16, 185, 129) if is_paid else (239, 68, 68)
    method_label = format_payment_method_label(payment_method)

    # Metadata block
    draw.text((48, 136), f"Customer: {customer}", fill=(250, 250, 250), font=font_body)
    draw.text((48, 162), f"Payment Method: {method_label}", fill=(245, 158, 11), font=font_body)
    draw.text((48, 188), f"Order Mode: {order_type}", fill=(161, 161, 170), font=font_small)
    draw.text((420, 136), f"Status: {status.upper()}", fill=(52, 211, 153) if is_paid else (251, 191, 36), font=font_body)
    draw.text((420, 162), f"TXID / Ref: {payment_ref or 'Pending'}", fill=(161, 161, 170), font=font_body)

    draw.line([(48, 222), (width - 48, 222)], fill=(39, 39, 46), width=1)

    # Table headers
    y = 240
    draw.text((48, y), "ITEM", fill=(161, 161, 170), font=font_small)
    draw.text((470, y), "QTY", fill=(161, 161, 170), font=font_small)
    draw.text((590, y), "AMOUNT", fill=(161, 161, 170), font=font_small)
    y += 28

    for name, qty, unit_price in items:
        line_total = qty * unit_price
        draw.text((48, y), str(name)[:44], fill=(250, 250, 250), font=font_body)
        draw.text((476, y), str(qty), fill=(212, 212, 216), font=font_body)
        draw.text((590, y), cash(line_total), fill=(250, 250, 250), font=font_body)
        y += 34

    y += 8
    draw.line([(48, y), (width - 48, y)], fill=(39, 39, 46), width=1)
    y += 18

    draw.text((420, y), "Subtotal:", fill=(161, 161, 170), font=font_body)
    draw.text((590, y), cash(subtotal), fill=(250, 250, 250), font=font_body)
    y += 26

    if discount_amount > 0:
        label = f"Discount ({discount_code}):" if discount_code else "Discount:"
        draw.text((420, y), label, fill=(52, 211, 153), font=font_body)
        draw.text((590, y), f"-{cash(discount_amount)}", fill=(52, 211, 153), font=font_body)
        y += 26

    draw.text((420, y + 4), "Total:", fill=(250, 250, 250), font=font_h2)
    draw.text((590, y + 4), cash(total), fill=(245, 158, 11), font=font_h2)

    if notes:
        draw.text((48, y + 42), f"Notes: {notes[:78]}", fill=(161, 161, 170), font=font_small)

    draw.text(
        (48, height - 54),
        f"{SHOP_NAME} · Verified Digital Receipt · Non-Deletable Audit Record",
        fill=(113, 113, 122),
        font=font_small,
    )

    # Rotated PAID / UNPAID ink stamp
    stamp_rgba = Image.new("RGBA", (210, 88), (0, 0, 0, 0))
    s_draw = ImageDraw.Draw(stamp_rgba)
    s_col_outer = (*stamp_color, 215)
    s_col_fill = (*stamp_color, 22)
    s_draw.rounded_rectangle([(4, 4), (205, 83)], radius=8, fill=s_col_fill, outline=s_col_outer, width=4)
    s_draw.rounded_rectangle([(10, 10), (199, 77)], radius=5, outline=(*stamp_color, 150), width=1)
    s_draw.text((105, 36), stamp_label, fill=s_col_outer, font=font_stamp, anchor="mm")
    s_draw.text((105, 62), stamp_sub, fill=s_col_outer, font=font_stamp_sub, anchor="mm")
    rotated = stamp_rgba.rotate(12, expand=True, resample=Image.BICUBIC)
    img.paste(rotated, (58, max(280, height - 185)), rotated)

    buf = io.BytesIO()
    img.save(buf, format="PNG")
    buf.seek(0)
    return buf


async def build_order_receipt_file(order_id: int) -> Optional[discord.File]:
    row = await one(
        """SELECT id, customer_username, user_id, order_type, total, discount_code,
                  discount_amount, status, payment_reference, payment_method, notes, created_at
           FROM orders WHERE id=?""",
        (order_id,),
    )
    if not row:
        return None
    items = await many(
        "SELECT product_name, quantity, unit_price FROM order_items WHERE order_id=?",
        (order_id,),
    )
    subtotal = sum(q * p for _, q, p in items) or float(row[4]) + float(row[6])
    buf = generate_receipt_image(
        invoice_number=f"INV-{row[0]:05d}",
        customer=row[1] or f"User-{row[2]}",
        order_type=row[3] or "auto_buy",
        items=[(n, int(q), float(p)) for n, q, p in items],
        subtotal=subtotal,
        discount_code=row[5] or "",
        discount_amount=float(row[6] or 0),
        total=float(row[4]),
        status=row[7],
        payment_ref=row[8] or "",
        payment_method=row[9] or "",
        created_at=row[11] or "",
        notes=row[10] or "",
    )
    return discord.File(buf, filename=f"receipt_{order_id}.png")


async def init_db():
    global db
    db = await aiosqlite.connect(DATABASE)
    await db.execute("PRAGMA journal_mode=WAL")
    await db.execute("PRAGMA foreign_keys=ON")
    await db.executescript("""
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
    CREATE TABLE IF NOT EXISTS discord_carts(
      guild_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      product_id INTEGER NOT NULL,
      quantity INTEGER NOT NULL,
      PRIMARY KEY(guild_id, user_id, product_id)
    );
    CREATE TABLE IF NOT EXISTS discord_cart_coupons(
      guild_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      code TEXT NOT NULL,
      PRIMARY KEY(guild_id, user_id)
    );
    CREATE TABLE IF NOT EXISTS discord_cart_payments(
      guild_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      payment_method TEXT NOT NULL,
      PRIMARY KEY(guild_id, user_id)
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
      receipt_posted INTEGER DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS order_items(
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL,
      product_id INTEGER NOT NULL,
      product_name TEXT NOT NULL,
      quantity INTEGER NOT NULL,
      unit_price REAL NOT NULL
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
    CREATE TABLE IF NOT EXISTS shop_settings(
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
    """)
    try:
        await db.execute("ALTER TABLE orders ADD COLUMN receipt_posted INTEGER DEFAULT 0")
    except Exception:
        pass
    try:
        await db.execute("ALTER TABLE products ADD COLUMN delivery_type TEXT NOT NULL DEFAULT 'automatic'")
    except Exception:
        pass
    try:
        await db.execute("ALTER TABLE products ADD COLUMN manual_stock INTEGER NOT NULL DEFAULT 0")
    except Exception:
        pass
    await db.commit()


async def send_log_embed(guild: discord.Guild, embed: discord.Embed, file: Optional[discord.File] = None):
    if LOG_CHANNEL_ID:
        channel = guild.get_channel(LOG_CHANNEL_ID)
        if channel:
            try:
                if file:
                    await channel.send(embed=embed, file=file)
                else:
                    await channel.send(embed=embed)
            except discord.HTTPException:
                pass


async def stock_count(product_id: int) -> int:
    prod = await one(
        "SELECT COALESCE(delivery_type, 'automatic'), COALESCE(manual_stock, 0) FROM products WHERE id=?",
        (product_id,),
    )
    if prod and prod[0] == "manual":
        return int(prod[1] or 0)
    row = await one(
        "SELECT COUNT(*) FROM stock WHERE product_id=? AND order_id IS NULL",
        (product_id,),
    )
    return row[0] if row else 0


async def get_owner_discord_id() -> str:
    row = await one("SELECT value FROM shop_settings WHERE key='owner_discord_id'")
    val = (row[0] if row and row[0] else OWNER_DISCORD_ID).strip()
    return val


async def sync_runtime_config():
    global TOKEN, SHOP_NAME, CURRENCY, STAFF_ROLE_ID, VERIFIED_ROLE_ID, UNVERIFIED_ROLE_ID
    global VERIFY_CHANNEL_ID, ORDER_CATEGORY_ID, LOG_CHANNEL_ID, GUILD_ID
    global PAYMENT_INSTRUCTIONS, OWNER_DISCORD_ID, LTC_ADDRESS, BTC_ADDRESS, ETH_ADDRESS, SOL_ADDRESS

    rows = await many("SELECT key, value FROM shop_settings")
    cfg = {k: v for k, v in rows if v is not None}

    if cfg.get("discord_token"):
        TOKEN = cfg["discord_token"].strip()
    elif os.getenv("DISCORD_TOKEN"):
        TOKEN = os.getenv("DISCORD_TOKEN", "PASTE_BOT_TOKEN_HERE").strip()

    if cfg.get("shop_name"):
        SHOP_NAME = cfg["shop_name"].strip()
    if cfg.get("currency"):
        CURRENCY = cfg["currency"].strip()
    if cfg.get("payment_instructions"):
        PAYMENT_INSTRUCTIONS = cfg["payment_instructions"].strip()
    if "owner_discord_id" in cfg:
        OWNER_DISCORD_ID = cfg["owner_discord_id"].strip()

    LTC_ADDRESS = (cfg.get("ltc_address") or os.getenv("LTC_ADDRESS", "")).strip()
    BTC_ADDRESS = (cfg.get("btc_address") or os.getenv("BTC_ADDRESS", "")).strip()
    ETH_ADDRESS = (cfg.get("eth_address") or os.getenv("ETH_ADDRESS", "")).strip()
    SOL_ADDRESS = (cfg.get("sol_address") or os.getenv("SOL_ADDRESS", "")).strip()

    def _int_val(db_key: str, current: int) -> int:
        raw = cfg.get(db_key, "").strip()
        return int(raw) if raw.isdigit() else current

    GUILD_ID = _int_val("discord_guild_id", GUILD_ID)
    STAFF_ROLE_ID = _int_val("discord_staff_role_id", STAFF_ROLE_ID)
    VERIFIED_ROLE_ID = _int_val("discord_verified_role_id", VERIFIED_ROLE_ID)
    UNVERIFIED_ROLE_ID = _int_val("discord_unverified_role_id", UNVERIFIED_ROLE_ID)
    VERIFY_CHANNEL_ID = _int_val("discord_verify_channel_id", VERIFY_CHANNEL_ID)
    ORDER_CATEGORY_ID = _int_val("discord_order_category_id", ORDER_CATEGORY_ID)
    LOG_CHANNEL_ID = _int_val("discord_log_channel_id", LOG_CHANNEL_ID)


async def apply_unverified_channel_lock(
    guild: discord.Guild,
    verify_channel: Optional[discord.abc.GuildChannel],
    unverified_role: Optional[discord.Role],
    verified_role: Optional[discord.Role],
    lock_everyone: bool = True,
) -> int:
    updated = 0
    for ch in guild.channels:
        try:
            is_verify = verify_channel is not None and ch.id == verify_channel.id
            if is_verify:
                if lock_everyone:
                    await ch.set_permissions(
                        guild.default_role,
                        view_channel=True,
                        read_message_history=True,
                        send_messages=False,
                    )
                if unverified_role:
                    await ch.set_permissions(
                        unverified_role,
                        view_channel=True,
                        read_message_history=True,
                        send_messages=False,
                    )
                updated += 1
            else:
                if lock_everyone:
                    await ch.set_permissions(guild.default_role, view_channel=False)
                if unverified_role:
                    await ch.set_permissions(unverified_role, view_channel=False)
                if verified_role:
                    await ch.set_permissions(verified_role, view_channel=True)
                updated += 1
        except discord.HTTPException:
            pass
    return updated


def build_manual_delivery_note(owner_id: str) -> str:
    owner_mention = f"<@{owner_id}> (`{owner_id}`)" if owner_id.isdigit() else (f"`{owner_id}`" if owner_id else "the Shop Owner")
    return (
        f"Download the attached invoice PNG and DM {owner_mention} with your invoice "
        "so we can deliver your products directly to your account."
    )


async def try_dm_user(user: discord.abc.User, embed: discord.Embed, receipt_file: Optional[discord.File] = None) -> bool:
    try:
        if receipt_file:
            await user.send(embed=embed, file=receipt_file)
        else:
            await user.send(embed=embed)
        return True
    except discord.HTTPException:
        return False


async def get_product(product_id: int, guild_id: int):
    return await one(
        """SELECT id, name, description, price, image_url, COALESCE(delivery_type, 'automatic') FROM products
           WHERE id=? AND (guild_id=? OR guild_id=?) AND active=1""",
        (product_id, str(guild_id), guild_id),
    )


async def catalogue(guild_id: int):
    return await many(
        """SELECT id, name, description, price, image_url, COALESCE(delivery_type, 'automatic') FROM products
           WHERE (guild_id=? OR guild_id=?) AND active=1 ORDER BY id DESC""",
        (str(guild_id), guild_id),
    )


async def ensure_web_user(member: discord.abc.User) -> Optional[int]:
    row = await one("SELECT id FROM web_users WHERE discord_user_id=?", (str(member.id),))
    return row[0] if row else None


# -------------------------- VERIFY / REGISTER GATE --------------------------

class VerifyPasswordModal(discord.ui.Modal, title="Verify & Register Website Access"):
    password = discord.ui.TextInput(
        label="Choose your website password (min 6 chars)",
        min_length=6,
        max_length=100,
        placeholder="Your username is automatically your Discord username",
    )
    confirm_password = discord.ui.TextInput(
        label="Confirm your password",
        min_length=6,
        max_length=100,
    )

    async def on_submit(self, interaction: discord.Interaction):
        if self.password.value != self.confirm_password.value:
            return await interaction.response.send_message(
                embed=make_embed("Verification Failed", "Passwords did not match.", ERROR_COLOR),
                ephemeral=True,
            )

        pw_hash = hash_password_scrypt(self.password.value)
        discord_uid = str(interaction.user.id)
        username = interaction.user.name

        existing = await one("SELECT id FROM web_users WHERE discord_user_id=?", (discord_uid,))
        if existing:
            await execute(
                "UPDATE web_users SET username=?, password_hash=?, verified=1 WHERE id=?",
                (username, pw_hash, existing[0]),
            )
        else:
            name_taken = await one("SELECT id FROM web_users WHERE username=? COLLATE NOCASE", (username,))
            if name_taken:
                await execute(
                    "UPDATE web_users SET discord_user_id=?, password_hash=?, verified=1 WHERE id=?",
                    (discord_uid, pw_hash, name_taken[0]),
                )
            else:
                await execute(
                    "INSERT INTO web_users(discord_user_id, username, password_hash, verified, created_at) VALUES(?,?,?,1,?)",
                    (discord_uid, username, pw_hash, now()),
                )

        if isinstance(interaction.user, discord.Member):
            if VERIFIED_ROLE_ID:
                v_role = interaction.guild.get_role(VERIFIED_ROLE_ID)
                if v_role:
                    try:
                        await interaction.user.add_roles(v_role, reason="Verified & registered for shop")
                    except discord.HTTPException:
                        pass
            if UNVERIFIED_ROLE_ID:
                u_role = interaction.guild.get_role(UNVERIFIED_ROLE_ID)
                if u_role and u_role in interaction.user.roles:
                    try:
                        await interaction.user.remove_roles(u_role, reason="Completed verification")
                    except discord.HTTPException:
                        pass

        embed = make_embed(
            "Verification Complete",
            f"Welcome **{username}**!\n\n"
            "• All server channels are now unlocked.\n"
            f"• Log into **{SHOP_NAME}** web portal using Discord username `{username}` and your chosen password.",
            SUCCESS_COLOR,
        )
        await interaction.response.send_message(embed=embed, ephemeral=True)
        await send_log_embed(
            interaction.guild,
            make_embed(
                "Member Verified & Registered",
                f"**User:** {interaction.user.mention} (`{username}`)\n**ID:** `{discord_uid}`",
                SUCCESS_COLOR,
            ),
        )


class VerifyPanelView(discord.ui.View):
    def __init__(self):
        super().__init__(timeout=None)

    @discord.ui.button(
        label="Verify & Set Website Password",
        style=discord.ButtonStyle.success,
        custom_id="blankstore:verify:register",
    )
    async def verify_btn(self, interaction: discord.Interaction, _button: discord.ui.Button):
        await interaction.response.send_modal(VerifyPasswordModal())


# -------------------------- SHOP: 3 MODES + QUANTITY MODAL --------------------------

class QuantityModal(discord.ui.Modal):
    qty = discord.ui.TextInput(
        label="Enter Quantity",
        min_length=1,
        max_length=3,
        placeholder="e.g. 1, 2, 5...",
        default="1",
    )

    def __init__(
        self,
        product_id: int,
        product_name: str,
        avail_stock: int,
        delivery_type: str,
        buy_now: bool,
    ):
        title = (
            f"Quantity · Available: {avail_stock} (Manual)"
            if delivery_type == "manual"
            else f"Quantity · Available: {avail_stock}"
        )
        super().__init__(title=title[:45])
        self.product_id = product_id
        self.product_name = product_name
        self.avail_stock = avail_stock
        self.delivery_type = delivery_type
        self.buy_now = buy_now

    async def on_submit(self, interaction: discord.Interaction):
        try:
            quantity = int(self.qty.value.strip())
            if quantity < 1 or quantity > MAX_CART_QUANTITY:
                raise ValueError
        except ValueError:
            return await interaction.response.send_message(
                embed=make_embed("Invalid Quantity", f"Enter a whole number between 1 and {MAX_CART_QUANTITY}.", ERROR_COLOR),
                ephemeral=True,
            )

        stock = await stock_count(self.product_id)
        if stock < quantity:
            return await interaction.response.send_message(
                embed=make_embed("Insufficient Stock", f"Only **{stock}** unit(s) available for **{self.product_name}**.", WARN_COLOR),
                ephemeral=True,
            )

        if self.buy_now:
            await db.execute(
                "DELETE FROM discord_carts WHERE guild_id=? AND user_id=?",
                (interaction.guild_id, interaction.user.id),
            )
            await db.execute(
                "INSERT INTO discord_carts(guild_id, user_id, product_id, quantity) VALUES(?,?,?,?)",
                (interaction.guild_id, interaction.user.id, self.product_id, quantity),
            )
            await db.commit()
            embed, view = await build_cart_embed_and_view(interaction.guild_id, interaction.user.id)
            return await interaction.response.send_message(embed=embed, view=view, ephemeral=True)

        await db.execute(
            """INSERT INTO discord_carts(guild_id, user_id, product_id, quantity) VALUES(?,?,?,?)
               ON CONFLICT(guild_id, user_id, product_id)
               DO UPDATE SET quantity=MIN(quantity + excluded.quantity, ?)""",
            (interaction.guild_id, interaction.user.id, self.product_id, quantity, MAX_CART_QUANTITY),
        )
        await db.commit()
        await interaction.response.send_message(
            embed=make_embed("Added to Cart", f"Added **{self.product_name}** × `{quantity}` to your cart.", SUCCESS_COLOR),
            ephemeral=True,
        )


class ProductPicker(discord.ui.Select):
    def __init__(self, products):
        opts = [
            discord.SelectOption(
                label=p[1][:100],
                description=(
                    f"{cash(p[3])} | {'Manual Delivery' if p[5] == 'manual' else 'Auto Stock'}"
                    + (f" | {p[2][:40]}" if p[2] else "")
                )[:100],
                value=str(p[0]),
            )
            for p in products[:25]
        ]
        super().__init__(
            placeholder="Browse products for Auto-Buy...",
            min_values=1,
            max_values=1,
            options=opts,
            custom_id="blankstore:catalogue:select",
        )

    async def callback(self, interaction: discord.Interaction):
        product = await get_product(int(self.values[0]), interaction.guild_id)
        if not product:
            return await interaction.response.send_message(
                embed=make_embed("Unavailable", "Product unavailable.", ERROR_COLOR), ephemeral=True
            )
        delivery_type = product[5] or "automatic"
        stock = await stock_count(product[0])
        embed = make_embed(product[1], product[2] or "No description provided.", EMBED_COLOR)
        embed.add_field(name="Price", value=cash(product[3]), inline=True)
        embed.add_field(
            name="Delivery Type",
            value=(
                f"Manual Delivery ({stock} in stock · DM Owner w/ Invoice)"
                if delivery_type == "manual"
                else f"Automatic Stock ({stock} ready)"
            ),
            inline=True,
        )
        if product[4] and product[4].startswith(("http://", "https://")):
            embed.set_image(url=product[4])
        await interaction.response.send_message(
            embed=embed, view=ProductCardView(product[0], product[1], stock, delivery_type), ephemeral=True
        )


class ProductCardView(discord.ui.View):
    def __init__(self, product_id: int, product_name: str, stock: int, delivery_type: str = "automatic"):
        super().__init__(timeout=180)
        self.product_id = product_id
        self.product_name = product_name
        self.stock = stock
        self.delivery_type = delivery_type

    @discord.ui.button(label="Add to Cart (Choose Qty)", style=discord.ButtonStyle.primary)
    async def add_cart(self, interaction: discord.Interaction, _button: discord.ui.Button):
        await interaction.response.send_modal(
            QuantityModal(self.product_id, self.product_name, self.stock, self.delivery_type, buy_now=False)
        )

    @discord.ui.button(label="Auto-Buy Now (Choose Qty)", style=discord.ButtonStyle.success)
    async def buy_now(self, interaction: discord.Interaction, _button: discord.ui.Button):
        await interaction.response.send_modal(
            QuantityModal(self.product_id, self.product_name, self.stock, self.delivery_type, buy_now=True)
        )


class ManualPurchaseModal(discord.ui.Modal, title="Manual Purchase Ticket"):
    product_wanted = discord.ui.TextInput(
        label="Product / Service Needed", max_length=120, placeholder="e.g. 2019 Aged Account"
    )
    quantity = discord.ui.TextInput(
        label="Quantity Needed", max_length=5, placeholder="e.g. 3", default="1"
    )
    budget = discord.ui.TextInput(
        label="Expected Total / Budget ($)", max_length=20, placeholder="e.g. 2.50"
    )
    notes = discord.ui.TextInput(
        label="Notes / Payment Preference",
        style=discord.TextStyle.paragraph,
        required=False,
        max_length=400,
    )

    async def on_submit(self, interaction: discord.Interaction):
        try:
            qty = max(1, int(self.quantity.value.strip()))
        except ValueError:
            qty = 1
        try:
            total = max(0.0, float(self.budget.value.strip().replace("$", "")))
        except ValueError:
            total = 0.0

        web_uid = await ensure_web_user(interaction.user)
        ts = now()
        await db.execute(
            """INSERT INTO orders(
                 guild_id, user_id, web_user_id, customer_username, order_type,
                 total, status, payment_method, notes, created_at, updated_at
               ) VALUES(?,?,?,?, 'manual_ticket', ?, 'ticket_open', 'manual', ?, ?, ?)""",
            (
                str(interaction.guild_id),
                interaction.user.id,
                web_uid,
                interaction.user.name,
                round(total, 2),
                self.notes.value.strip(),
                ts,
                ts,
            ),
        )
        order_id = (await one("SELECT last_insert_rowid()"))[0]
        unit_p = round(total / qty, 2) if qty > 0 else round(total, 2)
        await db.execute(
            "INSERT INTO order_items(order_id, product_id, product_name, quantity, unit_price) VALUES(?, 0, ?, ?, ?)",
            (order_id, self.product_wanted.value[:120], qty, unit_p),
        )
        await db.commit()

        channel = await create_order_channel(
            interaction.guild,
            interaction.user,
            order_id,
            "manual_ticket",
            f"**Requested:** {self.product_wanted.value} × `{qty}`\n**Notes:** {self.notes.value or 'None'}",
            total,
            0.0,
        )
        owner_id = await get_owner_discord_id()
        manual_note = build_manual_delivery_note(owner_id)
        dm_file = await build_order_receipt_file(order_id)
        dm_embed = make_embed(
            f"{SHOP_NAME} · Manual Order #{order_id} Details",
            f"**Requested:** {self.product_wanted.value} × `{qty}`\n**Total:** {cash(total)}\n**Ticket:** {channel.mention}\n\n**Manual Delivery Instructions:**\n{manual_note}",
            EMBED_COLOR,
        )
        if dm_file:
            dm_embed.set_image(url=f"attachment://receipt_{order_id}.png")
        await try_dm_user(interaction.user, dm_embed, dm_file)

        await interaction.response.send_message(
            embed=make_embed(
                "Manual Ticket Created",
                f"Your manual purchase ticket **#{order_id}** is open in {channel.mention}.\n\n{manual_note}",
                SUCCESS_COLOR,
            ),
            ephemeral=True,
        )


class SearchEnquiryModal(discord.ui.Modal, title="Search Enquiry (Price Match)"):
    query_product = discord.ui.TextInput(
        label="Product You Are Looking For", max_length=120, placeholder="e.g. 2018 Aged Account"
    )
    target_price = discord.ui.TextInput(
        label="Your Target Price ($)", max_length=20, placeholder="e.g. 0.90"
    )
    notes = discord.ui.TextInput(
        label="Quantity / Details (optional)",
        style=discord.TextStyle.paragraph,
        required=False,
        max_length=400,
    )

    async def on_submit(self, interaction: discord.Interaction):
        try:
            price = float(self.target_price.value.strip().replace("$", ""))
            if price <= 0:
                raise ValueError
        except ValueError:
            return await interaction.response.send_message(
                embed=make_embed("Invalid Price", "Enter a valid target price.", ERROR_COLOR),
                ephemeral=True,
            )

        query_txt = self.query_product.value.strip()
        matches = await many(
            """SELECT id, name, price FROM products
               WHERE (guild_id=? OR guild_id=?) AND active=1
                 AND LOWER(name) LIKE ? AND price <= ?
               ORDER BY price DESC LIMIT 5""",
            (str(interaction.guild_id), interaction.guild_id, f"%{query_txt.lower()}%", price),
        )
        matched_id = matches[0][0] if matches else None
        status = "matched" if matches else "pending"
        web_uid = await ensure_web_user(interaction.user)
        ts = now()

        await db.execute(
            """INSERT INTO enquiries(
                 web_user_id, discord_user_id, customer_username, query_product,
                 target_price, notes, matched_product_id, status, created_at, updated_at
               ) VALUES(?,?,?,?,?,?,?,?,?,?)""",
            (
                web_uid,
                str(interaction.user.id),
                interaction.user.name,
                query_txt,
                round(price, 2),
                self.notes.value.strip(),
                matched_id,
                status,
                ts,
                ts,
            ),
        )
        enquiry_id = (await one("SELECT last_insert_rowid()"))[0]
        await db.commit()

        match_lines = []
        for pid, pname, pprice in matches:
            sc = await stock_count(pid)
            match_lines.append(f"• **{pname}** — {cash(pprice)} (`{sc}` in stock)")

        reply_embed = make_embed(
            f"Search Enquiry #{enquiry_id} Received",
            "\n".join(match_lines)
            if match_lines
            else "No instant match under that price. Staff received your enquiry and will DM you an offer if available.",
            SUCCESS_COLOR if match_lines else EMBED_COLOR,
        )
        reply_embed.add_field(name="Requested Item", value=query_txt, inline=True)
        reply_embed.add_field(name="Target Price", value=cash(price), inline=True)
        await interaction.response.send_message(embed=reply_embed, ephemeral=True)

        log_embed = make_embed(
            f"New Search Enquiry #{enquiry_id}",
            "Staff: DM the customer with an offer & deal if we can supply this product.",
            EMBED_COLOR,
        )
        log_embed.add_field(name="Customer", value=f"{interaction.user.mention} (`{interaction.user.name}`)", inline=True)
        log_embed.add_field(name="Requested", value=query_txt, inline=True)
        log_embed.add_field(name="Target Price", value=cash(price), inline=True)
        log_embed.add_field(
            name="Catalogue Match",
            value="\n".join(match_lines) if match_lines else "No exact match under budget",
            inline=False,
        )
        if self.notes.value.strip():
            log_embed.add_field(name="Notes", value=self.notes.value.strip(), inline=False)
        await send_log_embed(interaction.guild, log_embed)


class ShopPanelView(discord.ui.View):
    def __init__(self, products):
        super().__init__(timeout=None)
        if products:
            self.add_item(ProductPicker(products))

    @discord.ui.button(label="Auto-Buy Cart", style=discord.ButtonStyle.success, custom_id="blankstore:shop:cart")
    async def open_cart(self, interaction: discord.Interaction, _button: discord.ui.Button):
        embed, view = await build_cart_embed_and_view(interaction.guild_id, interaction.user.id)
        await interaction.response.send_message(embed=embed, view=view, ephemeral=True)

    @discord.ui.button(label="Manual Purchase Ticket", style=discord.ButtonStyle.primary, custom_id="blankstore:shop:manual")
    async def open_manual(self, interaction: discord.Interaction, _button: discord.ui.Button):
        await interaction.response.send_modal(ManualPurchaseModal())

    @discord.ui.button(label="Search Enquiry", style=discord.ButtonStyle.secondary, custom_id="blankstore:shop:enquiry")
    async def open_enquiry(self, interaction: discord.Interaction, _button: discord.ui.Button):
        await interaction.response.send_modal(SearchEnquiryModal())

    @discord.ui.button(label="Order History", style=discord.ButtonStyle.secondary, custom_id="blankstore:shop:history")
    async def open_history(self, interaction: discord.Interaction, _button: discord.ui.Button):
        rows = await many(
            "SELECT id, order_type, total, status, created_at FROM orders WHERE user_id=? ORDER BY id DESC LIMIT 10",
            (interaction.user.id,),
        )
        desc = (
            "\n".join(f"`#{r[0]}` · {r[1]} · {cash(r[2])} · `{r[3]}` · {r[4][:10]}" for r in rows)
            or "You have no orders yet."
        )
        await interaction.response.send_message(
            embed=make_embed("Your Order History", desc, EMBED_COLOR), ephemeral=True
        )


# -------------------------- CART & SINGLE-STEP COUPON + ORDER PLACEMENT --------------------------

class DiscountModal(discord.ui.Modal, title="Apply Discount Voucher"):
    code = discord.ui.TextInput(label="Enter Voucher Code", placeholder="Enter code", max_length=40)

    async def on_submit(self, interaction: discord.Interaction):
        code = self.code.value.strip().upper()
        d = await one("SELECT percent, max_uses, uses, expires_at, active FROM discounts WHERE code=?", (code,))
        if not d or not d[4]:
            return await interaction.response.send_message(
                embed=make_embed("Invalid Coupon", "Discount code not found or disabled.", ERROR_COLOR),
                ephemeral=True,
            )
        if d[1] and d[2] >= d[1]:
            return await interaction.response.send_message(
                embed=make_embed("Limit Reached", "This coupon has reached its usage limit.", WARN_COLOR),
                ephemeral=True,
            )
        if d[3] and d[3] < now():
            return await interaction.response.send_message(
                embed=make_embed("Expired", "This coupon has expired.", WARN_COLOR),
                ephemeral=True,
            )

        await execute(
            """INSERT INTO discord_cart_coupons(guild_id, user_id, code) VALUES(?,?,?)
               ON CONFLICT(guild_id, user_id) DO UPDATE SET code=excluded.code""",
            (interaction.guild_id, interaction.user.id, code),
        )
        embed, view = await build_cart_embed_and_view(interaction.guild_id, interaction.user.id)
        await interaction.response.edit_message(embed=embed, view=view)


class CryptoCartSelect(discord.ui.Select):
    def __init__(self, current_method: str = ""):
        addrs = get_crypto_addresses()
        options = [
            discord.SelectOption(
                label="Litecoin (LTC)",
                value="LTC",
                description=(addrs["LTC"][:95] if addrs["LTC"] else "Ask staff for LTC address"),
                default=(current_method == "LTC"),
            ),
            discord.SelectOption(
                label="Bitcoin (BTC)",
                value="BTC",
                description=(addrs["BTC"][:95] if addrs["BTC"] else "Ask staff for BTC address"),
                default=(current_method == "BTC"),
            ),
            discord.SelectOption(
                label="Ethereum (ETH)",
                value="ETH",
                description=(addrs["ETH"][:95] if addrs["ETH"] else "Ask staff for ETH address"),
                default=(current_method == "ETH"),
            ),
            discord.SelectOption(
                label="Solana (SOL)",
                value="SOL",
                description=(addrs["SOL"][:95] if addrs["SOL"] else "Ask staff for SOL address"),
                default=(current_method == "SOL"),
            ),
        ]
        super().__init__(
            placeholder="Select Cryptocurrency (LTC / BTC / ETH / SOL)...",
            min_values=1,
            max_values=1,
            options=options,
        )

    async def callback(self, interaction: discord.Interaction):
        chosen = self.values[0]
        await execute(
            """INSERT INTO discord_cart_payments(guild_id, user_id, payment_method) VALUES(?,?,?)
               ON CONFLICT(guild_id, user_id) DO UPDATE SET payment_method=excluded.payment_method""",
            (interaction.guild_id, interaction.user.id, chosen),
        )
        embed, view = await build_cart_embed_and_view(interaction.guild_id, interaction.user.id)
        await interaction.response.edit_message(embed=embed, view=view)


class CartControlsView(discord.ui.View):
    def __init__(self, user_id: int, has_coupon: bool, selected_crypto: str = ""):
        super().__init__(timeout=180)
        self.user_id = user_id
        self.selected_crypto = selected_crypto

        self.add_item(CryptoCartSelect(selected_crypto))

        place_btn = discord.ui.Button(label="Place Order", style=discord.ButtonStyle.success)
        place_btn.callback = self.on_place_order
        self.add_item(place_btn)

        disc_btn = discord.ui.Button(label="Apply Coupon", style=discord.ButtonStyle.primary)
        disc_btn.callback = self.on_apply_coupon
        self.add_item(disc_btn)

        if has_coupon:
            rem_btn = discord.ui.Button(label="Remove Coupon", style=discord.ButtonStyle.secondary)
            rem_btn.callback = self.on_remove_coupon
            self.add_item(rem_btn)

        clr_btn = discord.ui.Button(label="Clear Cart", style=discord.ButtonStyle.danger)
        clr_btn.callback = self.on_clear
        self.add_item(clr_btn)

    async def interaction_check(self, interaction: discord.Interaction):
        if interaction.user.id != self.user_id:
            await interaction.response.send_message(
                embed=make_embed("Access Denied", "This cart belongs to someone else.", ERROR_COLOR),
                ephemeral=True,
            )
            return False
        return True

    async def on_apply_coupon(self, interaction: discord.Interaction):
        await interaction.response.send_modal(DiscountModal())

    async def on_remove_coupon(self, interaction: discord.Interaction):
        await execute(
            "DELETE FROM discord_cart_coupons WHERE guild_id=? AND user_id=?",
            (interaction.guild_id, interaction.user.id),
        )
        embed, view = await build_cart_embed_and_view(interaction.guild_id, interaction.user.id)
        await interaction.response.edit_message(embed=embed, view=view)

    async def on_place_order(self, interaction: discord.Interaction):
        pay_row = await one(
            "SELECT payment_method FROM discord_cart_payments WHERE guild_id=? AND user_id=?",
            (interaction.guild_id, interaction.user.id),
        )
        chosen_crypto = pay_row[0] if pay_row and pay_row[0] in VALID_CRYPTO_METHODS else ""
        if not chosen_crypto:
            return await interaction.response.send_message(
                embed=make_embed(
                    "Select Crypto First",
                    "Please choose **LTC**, **BTC**, **ETH**, or **SOL** in the dropdown above before placing your order.",
                    WARN_COLOR,
                ),
                ephemeral=True,
            )
        coupon_row = await one(
            "SELECT code FROM discord_cart_coupons WHERE guild_id=? AND user_id=?",
            (interaction.guild_id, interaction.user.id),
        )
        await create_autobuy_order(interaction, coupon_row[0] if coupon_row else "", chosen_crypto)

    async def on_clear(self, interaction: discord.Interaction):
        await execute(
            "DELETE FROM discord_carts WHERE guild_id=? AND user_id=?",
            (interaction.guild_id, interaction.user.id),
        )
        await execute(
            "DELETE FROM discord_cart_coupons WHERE guild_id=? AND user_id=?",
            (interaction.guild_id, interaction.user.id),
        )
        await execute(
            "DELETE FROM discord_cart_payments WHERE guild_id=? AND user_id=?",
            (interaction.guild_id, interaction.user.id),
        )
        embed, view = await build_cart_embed_and_view(interaction.guild_id, interaction.user.id)
        await interaction.response.edit_message(embed=embed, view=view)


async def build_cart_embed_and_view(guild_id: int, user_id: int):
    await sync_runtime_config()
    rows = await many(
        """SELECT c.product_id, c.quantity, p.name, p.price, COALESCE(p.delivery_type, 'automatic')
           FROM discord_carts c JOIN products p ON p.id=c.product_id
           WHERE c.guild_id=? AND c.user_id=? AND p.active=1""",
        (guild_id, user_id),
    )
    lines, subtotal = [], 0.0
    for pid, qty, name, price, dtype in rows:
        avail = await stock_count(pid)
        if dtype == "manual":
            lines.append(f"• **{name}** × `{qty}` — {cash(price * qty)} (Manual · stock: {avail})")
        else:
            lines.append(f"• **{name}** × `{qty}` — {cash(price * qty)} (stock: {avail})")
        subtotal += price * qty

    coupon_row = await one(
        "SELECT code FROM discord_cart_coupons WHERE guild_id=? AND user_id=?",
        (guild_id, user_id),
    )
    pay_row = await one(
        "SELECT payment_method FROM discord_cart_payments WHERE guild_id=? AND user_id=?",
        (guild_id, user_id),
    )
    selected_crypto = pay_row[0] if pay_row and pay_row[0] in VALID_CRYPTO_METHODS else ""

    applied_code = ""
    discount_amount = 0.0
    if coupon_row:
        d = await one(
            "SELECT percent, max_uses, uses, expires_at, active FROM discounts WHERE code=?",
            (coupon_row[0],),
        )
        if d and d[4] and (not d[1] or d[2] < d[1]) and (not d[3] or d[3] >= now()):
            applied_code = coupon_row[0]
            discount_amount = round(subtotal * d[0] / 100, 2)

    total = round(max(0.0, subtotal - discount_amount), 2)
    embed = make_embed(
        "Your Shopping Cart",
        "\n".join(lines) or "Your cart is currently empty.",
        EMBED_COLOR,
    )
    embed.add_field(name="Subtotal", value=cash(subtotal), inline=True)
    if applied_code:
        embed.add_field(name=f"Coupon ({applied_code})", value=f"-{cash(discount_amount)}", inline=True)
    embed.add_field(name="Total", value=cash(total), inline=True)
    if selected_crypto:
        wallet = get_crypto_addresses().get(selected_crypto, "")
        wallet_disp = f"`{wallet}`" if wallet else "_Ask staff for wallet address in ticket_"
        embed.add_field(
            name=f"Selected Crypto: {format_payment_method_label(selected_crypto)}",
            value=wallet_disp,
            inline=False,
        )
    else:
        embed.add_field(
            name="Payment Method Required",
            value="Choose LTC, BTC, ETH, or SOL below before placing order.",
            inline=False,
        )
    return embed, CartControlsView(user_id, bool(applied_code), selected_crypto)


async def create_autobuy_order(
    interaction: discord.Interaction, discount_code: str = "", payment_method: str = ""
):
    await sync_runtime_config()
    if payment_method not in VALID_CRYPTO_METHODS:
        return await interaction.response.send_message(
            embed=make_embed(
                "Crypto Selection Required",
                "Select LTC, BTC, ETH, or SOL before placing your order.",
                WARN_COLOR,
            ),
            ephemeral=True,
        )
    cart = await many(
        """SELECT c.product_id, c.quantity, p.name, p.price, COALESCE(p.delivery_type, 'automatic')
           FROM discord_carts c JOIN products p ON p.id=c.product_id
           WHERE c.guild_id=? AND c.user_id=? AND p.active=1""",
        (interaction.guild_id, interaction.user.id),
    )
    if not cart:
        return await interaction.response.send_message(
            embed=make_embed("Empty Cart", "Your cart is empty.", WARN_COLOR), ephemeral=True
        )
    for pid, qty, name, _, _dtype in cart:
        if await stock_count(pid) < qty:
            return await interaction.response.send_message(
                embed=make_embed("Insufficient Stock", f"Not enough stock for **{name}**.", ERROR_COLOR),
                ephemeral=True,
            )

    subtotal = sum(qty * price for _, qty, _, price, _ in cart)
    discount_amount, valid_code = 0.0, ""
    if discount_code:
        d = await one(
            "SELECT percent, max_uses, uses, expires_at, active FROM discounts WHERE code=?",
            (discount_code,),
        )
        if d and d[4] and (not d[1] or d[2] < d[1]) and (not d[3] or d[3] >= now()):
            discount_amount = round(subtotal * d[0] / 100, 2)
            valid_code = discount_code
        else:
            await execute(
                "DELETE FROM discord_cart_coupons WHERE guild_id=? AND user_id=?",
                (interaction.guild_id, interaction.user.id),
            )
            return await interaction.response.send_message(
                embed=make_embed("Invalid Coupon", "Applied coupon expired or became invalid. Removed from cart.", ERROR_COLOR),
                ephemeral=True,
            )

    total = round(max(0.0, subtotal - discount_amount), 2)
    web_uid = await ensure_web_user(interaction.user)
    ts = now()

    await db.execute(
        """INSERT INTO orders(
             guild_id, user_id, web_user_id, customer_username, order_type,
             total, discount_code, discount_amount, status, payment_method, receipt_posted, created_at, updated_at
           ) VALUES(?,?,?,?, 'auto_buy', ?,?,?, 'awaiting_payment', ?, 1, ?, ?)""",
        (
            str(interaction.guild_id),
            interaction.user.id,
            web_uid,
            interaction.user.name,
            total,
            valid_code,
            discount_amount,
            payment_method,
            ts,
            ts,
        ),
    )
    order_id = (await one("SELECT last_insert_rowid()"))[0]
    for pid, qty, name, price, _ in cart:
        await db.execute(
            "INSERT INTO order_items(order_id, product_id, product_name, quantity, unit_price) VALUES(?,?,?,?,?)",
            (order_id, pid, name, qty, price),
        )
    await db.execute(
        "DELETE FROM discord_carts WHERE guild_id=? AND user_id=?",
        (interaction.guild_id, interaction.user.id),
    )
    await db.execute(
        "DELETE FROM discord_cart_coupons WHERE guild_id=? AND user_id=?",
        (interaction.guild_id, interaction.user.id),
    )
    await db.execute(
        "DELETE FROM discord_cart_payments WHERE guild_id=? AND user_id=?",
        (interaction.guild_id, interaction.user.id),
    )
    if valid_code:
        await db.execute("UPDATE discounts SET uses=uses+1 WHERE code=?", (valid_code,))
    await db.commit()

    has_manual = any(dtype == "manual" for _, _, _, _, dtype in cart)
    owner_id = await get_owner_discord_id()
    manual_note = build_manual_delivery_note(owner_id) if has_manual else ""

    details = "\n".join(
        f"• **{name}** × `{qty}` — {cash(price * qty)} ({'Manual' if dtype == 'manual' else 'Auto'})"
        for _, qty, name, price, dtype in cart
    )
    if manual_note:
        details += f"\n\n**Manual Delivery Note:**\n{manual_note}"

    channel = await create_order_channel(
        interaction.guild,
        interaction.user,
        order_id,
        "auto_buy",
        details,
        total,
        discount_amount,
        payment_method,
    )

    wallet = get_crypto_addresses().get(payment_method, "")
    wallet_line = f"\n**Send {payment_method} To:** `{wallet}`" if wallet else ""

    dm_file = await build_order_receipt_file(order_id)
    dm_embed = make_embed(
        f"{SHOP_NAME} · Order #{order_id} Details",
        f"{details}{wallet_line}\n\n**Payment Method:** `{format_payment_method_label(payment_method)}`\n**Ticket:** {channel.mention}\n**Status Stamp:** `UNPAID`",
        EMBED_COLOR,
    )
    if dm_file:
        dm_embed.set_image(url=f"attachment://receipt_{order_id}.png")
    await try_dm_user(interaction.user, dm_embed, dm_file)

    reply_text = f"Proceed to {channel.mention} to pay via **{format_payment_method_label(payment_method)}** and submit your TXID."
    if manual_note:
        reply_text += f"\n\n**Manual Delivery:** {manual_note}"
    await interaction.response.send_message(
        embed=make_embed(f"Order #{order_id} Placed", reply_text, SUCCESS_COLOR),
        ephemeral=True,
    )


# -------------------------- TICKET SYSTEM (NO CLOSE / DELETE BUTTONS) --------------------------

class PaymentReferenceModal(discord.ui.Modal):
    reference = discord.ui.TextInput(label="Transaction ID / TXID", min_length=3, max_length=200)

    def __init__(self, order_id: int, payment_method: str):
        super().__init__(title=f"Submit {payment_method} TXID")
        self.order_id = order_id
        self.payment_method = payment_method

    async def on_submit(self, interaction: discord.Interaction):
        order = await one("SELECT user_id, status, payment_method FROM orders WHERE id=?", (self.order_id,))
        if not order or order[0] != interaction.user.id:
            return await interaction.response.send_message(
                embed=make_embed("Access Denied", "This is not your order.", ERROR_COLOR), ephemeral=True
            )
        if order[1] not in ("awaiting_payment", "ticket_open"):
            return await interaction.response.send_message(
                embed=make_embed("Invalid State", "This order is not awaiting payment.", WARN_COLOR),
                ephemeral=True,
            )
        chosen_method = (
            self.payment_method
            if self.payment_method in VALID_CRYPTO_METHODS
            else (order[2] if order[2] in VALID_CRYPTO_METHODS else "")
        )
        if chosen_method not in VALID_CRYPTO_METHODS:
            return await interaction.response.send_message(
                embed=make_embed("Crypto Required", "Please select LTC, BTC, ETH, or SOL first.", WARN_COLOR),
                ephemeral=True,
            )
        await execute(
            "UPDATE orders SET payment_reference=?, payment_method=?, status='payment_submitted', updated_at=? WHERE id=?",
            (self.reference.value, chosen_method, now(), self.order_id),
        )
        await interaction.response.send_message(
            embed=make_embed(
                "Payment Reference Submitted",
                f"Method: **{format_payment_method_label(chosen_method)}**\nTXID: `{self.reference.value}` recorded for Order **#{self.order_id}**.",
                SUCCESS_COLOR,
            )
        )
        await send_log_embed(
            interaction.guild,
            make_embed(
                f"Payment Reference · Order #{self.order_id}",
                f"**Buyer:** {interaction.user.mention}\n**Method:** `{chosen_method}`\n**Reference:** `{self.reference.value}`",
                WARN_COLOR,
            ),
        )


class SelectCryptoForOrderView(discord.ui.View):
    def __init__(self, order_id: int):
        super().__init__(timeout=180)
        self.order_id = order_id
        for code in VALID_CRYPTO_METHODS:
            btn = discord.ui.Button(label=code, style=discord.ButtonStyle.secondary)
            btn.callback = self._make_callback(code)
            self.add_item(btn)

    def _make_callback(self, code: str):
        async def cb(interaction: discord.Interaction):
            await sync_runtime_config()
            wallet = get_crypto_addresses().get(code, "")
            if wallet:
                await execute(
                    "UPDATE orders SET payment_method=?, updated_at=? WHERE id=?",
                    (code, now(), self.order_id),
                )
            await interaction.response.send_modal(PaymentReferenceModal(self.order_id, code))

        return cb


class OrderControlView(discord.ui.View):
    """Embedded ticket controls without Close or Delete buttons."""

    def __init__(self, order_id: int):
        super().__init__(timeout=None)
        self.order_id = order_id

        pay_btn = discord.ui.Button(
            label="Submit Payment TXID",
            style=discord.ButtonStyle.primary,
            custom_id=f"blankstore:payref:{order_id}",
        )
        pay_btn.callback = self.on_payref
        self.add_item(pay_btn)

        approve_btn = discord.ui.Button(
            label="Approve & Deliver",
            style=discord.ButtonStyle.success,
            custom_id=f"blankstore:approve:{order_id}",
        )
        approve_btn.callback = self.on_approve
        self.add_item(approve_btn)

        reject_btn = discord.ui.Button(
            label="Reject Order",
            style=discord.ButtonStyle.danger,
            custom_id=f"blankstore:reject:{order_id}",
        )
        reject_btn.callback = self.on_reject
        self.add_item(reject_btn)

    async def on_payref(self, interaction: discord.Interaction):
        await sync_runtime_config()
        row = await one("SELECT payment_method FROM orders WHERE id=?", (self.order_id,))
        existing = (row[0] if row else "") or ""
        if existing in VALID_CRYPTO_METHODS:
            await interaction.response.send_modal(PaymentReferenceModal(self.order_id, existing))
        else:
            addrs = get_crypto_addresses()
            addr_lines = "\n".join(
                f"• **{CRYPTO_NAMES[c]}**: `{addrs[c]}`" if addrs[c] else f"• **{CRYPTO_NAMES[c]}**: _Not set_"
                for c in VALID_CRYPTO_METHODS
            )
            await interaction.response.send_message(
                embed=make_embed(
                    f"Choose Crypto · Order #{self.order_id}",
                    f"Select your payment coin first:\n\n{addr_lines}",
                    EMBED_COLOR,
                ),
                view=SelectCryptoForOrderView(self.order_id),
                ephemeral=True,
            )

    async def on_approve(self, interaction: discord.Interaction):
        if not staff_check(interaction.user):
            return await interaction.response.send_message(
                embed=make_embed("Staff Only", "Only staff can approve orders.", ERROR_COLOR),
                ephemeral=True,
            )
        order = await one("SELECT user_id, status, order_type FROM orders WHERE id=?", (self.order_id,))
        if not order or order[1] not in ("payment_submitted", "awaiting_payment", "ticket_open"):
            return await interaction.response.send_message(
                embed=make_embed("Cannot Approve", "Order already finalized.", WARN_COLOR),
                ephemeral=True,
            )
        items = await many(
            """SELECT oi.product_id, oi.quantity, COALESCE(p.delivery_type, 'automatic')
               FROM order_items oi
               LEFT JOIN products p ON p.id = oi.product_id
               WHERE oi.order_id=?""",
            (self.order_id,),
        )
        has_manual_delivery = order[2] == "manual_ticket" or any(dtype == "manual" for _, _, dtype in items)
        selected = []
        manual_deductions = []
        for pid, qty, dtype in items:
            if pid == 0:
                continue
            if dtype == "manual":
                avail = await stock_count(pid)
                if avail < qty:
                    return await interaction.response.send_message(
                        embed=make_embed("Out of Stock", f"Not enough manual stock (need `{qty}`, available `{avail}`).", ERROR_COLOR),
                        ephemeral=True,
                    )
                manual_deductions.append((pid, qty))
                continue
            rows = await many(
                "SELECT id, item FROM stock WHERE product_id=? AND order_id IS NULL ORDER BY id LIMIT ?",
                (pid, qty),
            )
            if len(rows) < qty:
                return await interaction.response.send_message(
                    embed=make_embed("Out of Stock", "Not enough stock to fulfill this order.", ERROR_COLOR),
                    ephemeral=True,
                )
            selected.extend(rows)

        delivered = []
        for stock_id, item in selected:
            await db.execute(
                "UPDATE stock SET order_id=? WHERE id=? AND order_id IS NULL",
                (self.order_id, stock_id),
            )
            delivered.append(item)
        for pid, qty in manual_deductions:
            await db.execute(
                "UPDATE products SET manual_stock = MAX(0, COALESCE(manual_stock, 0) - ?) WHERE id=?",
                (qty, pid),
            )
        await db.execute(
            "UPDATE orders SET status='completed', receipt_posted=1, updated_at=? WHERE id=?",
            (now(), self.order_id),
        )
        await db.commit()

        parts = []
        if delivered:
            parts.append("**Delivered Items:**\n" + "\n".join(f"`{x}`" for x in delivered))
        if has_manual_delivery:
            owner_id = await get_owner_discord_id()
            parts.append("**Manual Delivery Instructions:**\n" + build_manual_delivery_note(owner_id))
        if not parts:
            parts.append("Order marked **PAID** and completed. Receipt attached below.")
        delivery_text = "\n\n".join(parts)

        # Generate official PAID receipt PNG and attempt DM; if DMs closed, post in ticket channel
        buyer_file = await build_order_receipt_file(self.order_id)
        dm_sent = False
        try:
            buyer = await bot.fetch_user(order[0])
            dm_embed = make_embed(f"Order #{self.order_id} PAID & Delivered", delivery_text, SUCCESS_COLOR)
            if buyer_file:
                dm_embed.set_image(url=f"attachment://receipt_{self.order_id}.png")
            dm_sent = await try_dm_user(buyer, dm_embed, buyer_file)
        except discord.HTTPException:
            dm_sent = False

        if not dm_sent:
            fallback_file = await build_order_receipt_file(self.order_id)
            fallback_embed = make_embed(
                f"Order #{self.order_id} PAID & Delivered (DMs Closed)", delivery_text, SUCCESS_COLOR
            )
            if fallback_file:
                fallback_embed.set_image(url=f"attachment://receipt_{self.order_id}.png")
                await interaction.channel.send(embed=fallback_embed, file=fallback_file)
            else:
                await interaction.channel.send(embed=fallback_embed)

        await interaction.response.send_message(
            embed=make_embed("Approved", f"Order **#{self.order_id}** marked PAID & delivered.", SUCCESS_COLOR)
        )
        log_file = await build_order_receipt_file(self.order_id)
        log_embed = make_embed(
            f"Order #{self.order_id} Completed · Official Receipt",
            f"Approved by {interaction.user.mention}.",
            SUCCESS_COLOR,
        )
        if log_file:
            log_embed.set_image(url=f"attachment://receipt_{self.order_id}.png")
        await send_log_embed(interaction.guild, log_embed, file=log_file)

    async def on_reject(self, interaction: discord.Interaction):
        if not staff_check(interaction.user):
            return await interaction.response.send_message(
                embed=make_embed("Staff Only", "Only staff can reject orders.", ERROR_COLOR),
                ephemeral=True,
            )
        order = await one("SELECT user_id, status FROM orders WHERE id=?", (self.order_id,))
        if not order or order[1] in ("completed", "rejected", "cancelled"):
            return await interaction.response.send_message(
                embed=make_embed("Already Closed", "This order cannot be rejected.", WARN_COLOR),
                ephemeral=True,
            )
        await execute(
            "UPDATE orders SET status='rejected', updated_at=? WHERE id=?",
            (now(), self.order_id),
        )
        await interaction.response.send_message(
            embed=make_embed("Order Rejected", f"Order **#{self.order_id}** rejected.", ERROR_COLOR)
        )


async def create_order_channel(
    guild: discord.Guild,
    buyer: discord.Member,
    order_id: int,
    order_type: str,
    details: str,
    total: float,
    discount_amount: float,
    payment_method: str = "",
) -> discord.TextChannel:
    overwrites = {
        guild.default_role: discord.PermissionOverwrite(view_channel=False),
        buyer: discord.PermissionOverwrite(view_channel=True, send_messages=True, read_message_history=True),
        guild.me: discord.PermissionOverwrite(
            view_channel=True, send_messages=True, read_message_history=True, manage_channels=True
        ),
    }
    if STAFF_ROLE_ID:
        staff_role = guild.get_role(STAFF_ROLE_ID)
        if staff_role:
            overwrites[staff_role] = discord.PermissionOverwrite(
                view_channel=True, send_messages=True, read_message_history=True
            )
    category = guild.get_channel(ORDER_CATEGORY_ID) if ORDER_CATEGORY_ID else None
    prefix = "manual" if order_type == "manual_ticket" else "order"
    channel = await guild.create_text_channel(
        f"{prefix}-{order_id}",
        overwrites=overwrites,
        category=category if isinstance(category, discord.CategoryChannel) else None,
        topic=f"Order #{order_id} | Type: {order_type} | Buyer: {buyer.id}",
    )
    await execute("UPDATE orders SET channel_id=?, receipt_posted=1 WHERE id=?", (str(channel.id), order_id))

    wallet = get_crypto_addresses().get(payment_method, "")
    wallet_line = (
        f"\n\n**Deposit Address ({format_payment_method_label(payment_method)}):**\n`{wallet}`"
        if wallet
        else ""
    )

    embed = make_embed(
        f"{'Manual Purchase' if order_type == 'manual_ticket' else 'Auto-Buy'} Ticket #{order_id}",
        f"{details}{wallet_line}\n\n**Payment Instructions:**\n{PAYMENT_INSTRUCTIONS}",
        EMBED_COLOR,
        footer=f"{SHOP_NAME} · Audit preserved (no close/delete)",
    )
    embed.add_field(name="Buyer", value=buyer.mention, inline=True)
    embed.add_field(name="Payment Method", value=format_payment_method_label(payment_method), inline=True)
    embed.add_field(name="Discount", value=cash(discount_amount), inline=True)
    embed.add_field(name="Total", value=cash(total), inline=True)

    receipt_file = await build_order_receipt_file(order_id)
    if receipt_file:
        embed.set_image(url=f"attachment://receipt_{order_id}.png")
        await channel.send(embed=embed, file=receipt_file, view=OrderControlView(order_id))
    else:
        await channel.send(embed=embed, view=OrderControlView(order_id))

    log_file = await build_order_receipt_file(order_id)
    log_embed = make_embed(
        f"Ticket #{order_id} Opened ({order_type})",
        f"**Buyer:** {buyer.mention}\n**Method:** `{format_payment_method_label(payment_method)}`\n**Total:** {cash(total)}\n**Channel:** {channel.mention}",
        EMBED_COLOR,
    )
    if log_file:
        log_embed.set_image(url=f"attachment://receipt_{order_id}.png")
    await send_log_embed(guild, log_embed, file=log_file)
    return channel


# -------------------------- AUTO RECEIPT WATCHER FOR WEB ORDERS --------------------------

@tasks.loop(seconds=15)
async def auto_receipt_watcher():
    if not db or not LOG_CHANNEL_ID:
        return
    rows = await many(
        "SELECT id, guild_id, user_id, customer_username, status FROM orders WHERE receipt_posted=0 ORDER BY id ASC LIMIT 5"
    )
    for oid, gid, uid, cname, status in rows:
        try:
            guild = bot.get_guild(int(gid)) if str(gid).isdigit() else (bot.guilds[0] if bot.guilds else None)
            if not guild:
                await execute("UPDATE orders SET receipt_posted=1 WHERE id=?", (oid,))
                continue
            rfile = await build_order_receipt_file(oid)
            emb = make_embed(
                f"Auto Receipt · Order #{oid}",
                f"**Customer:** {cname or uid}\n**Status:** `{status}`",
                SUCCESS_COLOR if status == "completed" else EMBED_COLOR,
            )
            if rfile:
                emb.set_image(url=f"attachment://receipt_{oid}.png")
            await send_log_embed(guild, emb, file=rfile)
            await execute("UPDATE orders SET receipt_posted=1 WHERE id=?", (oid,))
        except Exception as exc:
            print("auto_receipt_watcher error:", repr(exc))


# -------------------------- EVENTS & SLASH COMMANDS --------------------------

@tasks.loop(seconds=15)
async def config_sync_loop():
    if db:
        try:
            await sync_runtime_config()
        except Exception:
            pass


@bot.event
async def on_ready():
    await sync_runtime_config()
    bot.add_view(VerifyPanelView())
    if not auto_receipt_watcher.is_running():
        auto_receipt_watcher.start()
    if not config_sync_loop.is_running():
        config_sync_loop.start()
    try:
        if GUILD_ID:
            guild = discord.Object(id=GUILD_ID)
            bot.tree.copy_global_to(guild=guild)
            await bot.tree.sync(guild=guild)
        else:
            await bot.tree.sync()
    except Exception as exc:
        print("Slash command sync failed:", repr(exc))

    for row in await many(
        "SELECT id FROM orders WHERE channel_id != '' AND status IN ('awaiting_payment','payment_submitted','ticket_open')"
    ):
        bot.add_view(OrderControlView(row[0]))

    print(f"Ready as {bot.user}")


@bot.event
async def on_member_join(member: discord.Member):
    if member.bot or not db:
        return
    await sync_runtime_config()
    existing = await one("SELECT verified FROM web_users WHERE discord_user_id=?", (str(member.id),))
    if existing and existing[0] == 1 and VERIFIED_ROLE_ID:
        v_role = member.guild.get_role(VERIFIED_ROLE_ID)
        if v_role:
            try:
                await member.add_roles(v_role, reason="Previously verified shop member rejoined")
                return
            except discord.HTTPException:
                pass
    if UNVERIFIED_ROLE_ID:
        u_role = member.guild.get_role(UNVERIFIED_ROLE_ID)
        if u_role:
            try:
                await member.add_roles(u_role, reason="Auto-assigned unverified gate role")
            except discord.HTTPException:
                pass


@bot.tree.command(name="setup_verify", description="Post Verify panel, configure roles, and hide all other channels for Unverified role")
@app_commands.guild_only()
@app_commands.checks.has_permissions(administrator=True)
async def setup_verify(
    interaction: discord.Interaction,
    channel: Optional[discord.TextChannel] = None,
    unverified_role: Optional[discord.Role] = None,
    verified_role: Optional[discord.Role] = None,
    lock_server: bool = True,
):
    target_channel = channel or interaction.channel
    await interaction.response.defer(ephemeral=True)

    if isinstance(target_channel, discord.TextChannel):
        await execute(
            "INSERT INTO shop_settings(key, value) VALUES('discord_verify_channel_id', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
            (str(target_channel.id),),
        )
    if unverified_role:
        await execute(
            "INSERT INTO shop_settings(key, value) VALUES('discord_unverified_role_id', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
            (str(unverified_role.id),),
        )
    if verified_role:
        await execute(
            "INSERT INTO shop_settings(key, value) VALUES('discord_verified_role_id', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
            (str(verified_role.id),),
        )
    await sync_runtime_config()

    guild = interaction.guild
    eff_unverified = unverified_role or (guild.get_role(UNVERIFIED_ROLE_ID) if UNVERIFIED_ROLE_ID else None)
    eff_verified = verified_role or (guild.get_role(VERIFIED_ROLE_ID) if VERIFIED_ROLE_ID else None)
    locked_count = 0
    if lock_server or eff_unverified:
        locked_count = await apply_unverified_channel_lock(
            guild, target_channel, eff_unverified, eff_verified, lock_everyone=lock_server
        )

    embed = make_embed(
        f"Verify & Register · {SHOP_NAME}",
        "To unlock server channels and access our web storefront:\n\n"
        "1. Click **Verify & Set Website Password** below.\n"
        "2. Enter a password (your login username is automatically your Discord username).\n"
        "3. All shop channels unlock immediately once verified.",
        EMBED_COLOR,
    )
    await target_channel.send(embed=embed, view=VerifyPanelView())
    await interaction.followup.send(
        embed=make_embed(
            "Verify Panel Posted & Gate Locked",
            f"Posted verification panel in {target_channel.mention}.\n"
            f"• **Unverified Role:** {eff_unverified.mention if eff_unverified else 'Not set'}\n"
            f"• **Verified Role:** {eff_verified.mention if eff_verified else 'Not set'}\n"
            f"• **Channels Updated:** `{locked_count}` (hidden on unverified role except {target_channel.mention})",
            SUCCESS_COLOR,
        ),
        ephemeral=True,
    )


@bot.tree.command(name="lock_unverified", description="Hide all channels except the Verify channel for your Unverified role")
@app_commands.guild_only()
@app_commands.checks.has_permissions(administrator=True)
async def lock_unverified(
    interaction: discord.Interaction,
    unverified_role: Optional[discord.Role] = None,
    verify_channel: Optional[discord.TextChannel] = None,
    verified_role: Optional[discord.Role] = None,
):
    await interaction.response.defer(ephemeral=True)
    if unverified_role:
        await execute(
            "INSERT INTO shop_settings(key, value) VALUES('discord_unverified_role_id', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
            (str(unverified_role.id),),
        )
    if verify_channel:
        await execute(
            "INSERT INTO shop_settings(key, value) VALUES('discord_verify_channel_id', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
            (str(verify_channel.id),),
        )
    if verified_role:
        await execute(
            "INSERT INTO shop_settings(key, value) VALUES('discord_verified_role_id', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
            (str(verified_role.id),),
        )
    await sync_runtime_config()

    guild = interaction.guild
    eff_unverified = unverified_role or (guild.get_role(UNVERIFIED_ROLE_ID) if UNVERIFIED_ROLE_ID else None)
    eff_verified = verified_role or (guild.get_role(VERIFIED_ROLE_ID) if VERIFIED_ROLE_ID else None)
    eff_verify_ch = verify_channel or (guild.get_channel(VERIFY_CHANNEL_ID) if VERIFY_CHANNEL_ID else interaction.channel)

    if not eff_unverified:
        return await interaction.followup.send(
            embed=make_embed("Missing Unverified Role", "Select `unverified_role` or set `UNVERIFIED_ROLE_ID` in Admin Console / `/config_set`.", WARN_COLOR),
            ephemeral=True,
        )

    updated = await apply_unverified_channel_lock(guild, eff_verify_ch, eff_unverified, eff_verified, lock_everyone=False)
    await interaction.followup.send(
        embed=make_embed(
            "Unverified Role Channel Lockdown Applied",
            f"All channels hidden for {eff_unverified.mention} except {eff_verify_ch.mention if eff_verify_ch else 'Verify Channel'} (`{updated}` channel(s) updated).",
            SUCCESS_COLOR,
        ),
        ephemeral=True,
    )


@bot.tree.command(name="setup_shop", description="Post the embedded Shop Interface in a channel")
@app_commands.guild_only()
@app_commands.checks.has_permissions(administrator=True)
async def setup_shop(
    interaction: discord.Interaction,
    channel: Optional[discord.TextChannel] = None,
):
    target_channel = channel or interaction.channel
    products = await catalogue(interaction.guild_id)
    embed = make_embed(
        f"{SHOP_NAME} · Storefront",
        "Select a mode below:\n"
        "• **Auto-Buy**: Pick a product from the dropdown, enter quantity, apply any coupon, and place order.\n"
        "• **Manual Purchase Ticket**: Open a private staff ticket (no close/delete buttons).\n"
        "• **Search Enquiry**: Search by product & target price — staff will DM you with an offer.",
        EMBED_COLOR,
    )
    await target_channel.send(embed=embed, view=ShopPanelView(products))
    await interaction.response.send_message(
        embed=make_embed("Shop Panel Posted", f"Posted storefront in {target_channel.mention}.", SUCCESS_COLOR),
        ephemeral=True,
    )


@bot.tree.command(name="coupon", description="Check and pre-apply a discount coupon to your cart")
@app_commands.guild_only()
async def coupon(interaction: discord.Interaction, code: str):
    clean = code.strip().upper()
    d = await one("SELECT percent, max_uses, uses, expires_at, active FROM discounts WHERE code=?", (clean,))
    if not d or not d[4]:
        return await interaction.response.send_message(
            embed=make_embed("Invalid Coupon", f"`{clean}` is not an active discount coupon.", ERROR_COLOR),
            ephemeral=True,
        )
    if d[1] and d[2] >= d[1]:
        return await interaction.response.send_message(
            embed=make_embed("Coupon Exhausted", f"`{clean}` has reached its usage limit.", WARN_COLOR),
            ephemeral=True,
        )
    if d[3] and d[3] < now():
        return await interaction.response.send_message(
            embed=make_embed("Coupon Expired", f"`{clean}` has expired.", WARN_COLOR),
            ephemeral=True,
        )
    await execute(
        """INSERT INTO discord_cart_coupons(guild_id, user_id, code) VALUES(?,?,?)
           ON CONFLICT(guild_id, user_id) DO UPDATE SET code=excluded.code""",
        (interaction.guild_id, interaction.user.id, clean),
    )
    await interaction.response.send_message(
        embed=make_embed(
            "Coupon Applied",
            f"Coupon **`{clean}`** (**{d[0]}% off**) is now applied to your cart! Open your cart and click **Place Order**.",
            SUCCESS_COLOR,
        ),
        ephemeral=True,
    )


@bot.tree.command(name="discount_create", description="Create a percentage discount voucher")
@app_commands.guild_only()
@app_commands.checks.has_permissions(administrator=True)
async def discount_create(
    interaction: discord.Interaction,
    code: str,
    percent: app_commands.Range[int, 1, 90],
    max_uses: app_commands.Range[int, 0, 100000] = 0,
):
    clean = code.upper().strip()
    if not clean.replace("-", "").isalnum() or len(clean) < 2 or len(clean) > 32:
        return await interaction.response.send_message(
            embed=make_embed("Invalid Code", "Use 2–32 letters, numbers, and hyphens only.", ERROR_COLOR),
            ephemeral=True,
        )
    await execute(
        """INSERT INTO discounts(code, percent, max_uses, uses, active) VALUES(?,?,?,0,1)
           ON CONFLICT(code) DO UPDATE SET percent=excluded.percent, max_uses=excluded.max_uses, active=1""",
        (clean, percent, max_uses),
    )
    await interaction.response.send_message(
        embed=make_embed("Voucher Created", f"`{clean}` created for **{percent}% off** (max uses: {max_uses or 'Unlimited'}).", SUCCESS_COLOR),
        ephemeral=True,
    )


@bot.tree.command(name="discount_edit", description="Edit an existing discount voucher")
@app_commands.guild_only()
@app_commands.checks.has_permissions(administrator=True)
async def discount_edit(
    interaction: discord.Interaction,
    code: str,
    new_code: Optional[str] = None,
    percent: Optional[app_commands.Range[int, 1, 90]] = None,
    max_uses: Optional[app_commands.Range[int, 0, 100000]] = None,
    active: Optional[bool] = None,
    reset_uses: Optional[bool] = False,
):
    existing_code = code.upper().strip()
    row = await one(
        "SELECT code, percent, max_uses, uses, active FROM discounts WHERE code=?",
        (existing_code,),
    )
    if not row:
        return await interaction.response.send_message(
            embed=make_embed("Not Found", f"Voucher `{existing_code}` was not found.", ERROR_COLOR),
            ephemeral=True,
        )

    target_code = new_code.upper().strip() if new_code and new_code.strip() else row[0]
    if not target_code.replace("-", "").isalnum() or len(target_code) < 2 or len(target_code) > 32:
        return await interaction.response.send_message(
            embed=make_embed("Invalid Code", "Use 2–32 letters, numbers, and hyphens only.", ERROR_COLOR),
            ephemeral=True,
        )
    if target_code != existing_code:
        conflict = await one("SELECT code FROM discounts WHERE code=?", (target_code,))
        if conflict:
            return await interaction.response.send_message(
                embed=make_embed("Already Exists", f"Voucher `{target_code}` already exists.", ERROR_COLOR),
                ephemeral=True,
            )

    next_percent = percent if percent is not None else int(row[1])
    next_max_uses = max_uses if max_uses is not None else int(row[2])
    next_uses = 0 if reset_uses else int(row[3])
    next_active = (1 if active else 0) if active is not None else int(row[4])

    await execute(
        "UPDATE discounts SET code=?, percent=?, max_uses=?, uses=?, active=? WHERE code=?",
        (target_code, next_percent, next_max_uses, next_uses, next_active, existing_code),
    )
    if target_code != existing_code:
        await execute(
            "UPDATE discord_cart_coupons SET code=? WHERE code=?",
            (target_code, existing_code),
        )

    await interaction.response.send_message(
        embed=make_embed(
            "Voucher Updated",
            f"`{target_code}` — **{next_percent}% off** · uses `{next_uses}/{next_max_uses or 'Unlimited'}` · {'Active' if next_active else 'Paused'}.",
            SUCCESS_COLOR,
        ),
        ephemeral=True,
    )


@bot.tree.command(name="discount_list", description="List all discount vouchers")
@app_commands.guild_only()
@app_commands.checks.has_permissions(administrator=True)
async def discount_list(interaction: discord.Interaction):
    rows = await many("SELECT code, percent, uses, max_uses, active FROM discounts ORDER BY code LIMIT 25")
    desc = (
        "\n".join(
            f"`{r[0]}` — **{r[1]}%** — uses `{r[2]}/{r[3] or '∞'}` — {'Active' if r[4] else 'Paused'}"
            for r in rows
        )
        or "No discount vouchers created yet."
    )
    await interaction.response.send_message(embed=make_embed("Discount Vouchers", desc, EMBED_COLOR), ephemeral=True)


@bot.tree.command(name="discount_delete", description="Permanently delete a discount voucher")
@app_commands.guild_only()
@app_commands.checks.has_permissions(administrator=True)
async def discount_delete(interaction: discord.Interaction, code: str):
    clean = code.upper().strip()
    existing = await one("SELECT code FROM discounts WHERE code=?", (clean,))
    if not existing:
        return await interaction.response.send_message(
            embed=make_embed("Not Found", f"Voucher `{clean}` was not found.", ERROR_COLOR),
            ephemeral=True,
        )
    await execute("DELETE FROM discounts WHERE code=?", (clean,))
    await execute("DELETE FROM discord_cart_coupons WHERE code=?", (clean,))
    await interaction.response.send_message(
        embed=make_embed("Voucher Deleted", f"`{clean}` permanently deleted.", SUCCESS_COLOR),
        ephemeral=True,
    )


@bot.tree.command(name="discount_remove", description="Delete a discount voucher")
@app_commands.guild_only()
@app_commands.checks.has_permissions(administrator=True)
async def discount_remove(interaction: discord.Interaction, code: str):
    clean = code.upper().strip()
    existing = await one("SELECT code FROM discounts WHERE code=?", (clean,))
    if not existing:
        return await interaction.response.send_message(
            embed=make_embed("Not Found", f"Voucher `{clean}` was not found.", ERROR_COLOR),
            ephemeral=True,
        )
    await execute("DELETE FROM discounts WHERE code=?", (clean,))
    await execute("DELETE FROM discord_cart_coupons WHERE code=?", (clean,))
    await interaction.response.send_message(
        embed=make_embed("Voucher Deleted", f"`{clean}` permanently deleted.", SUCCESS_COLOR),
        ephemeral=True,
    )


@bot.tree.command(name="receipt_auto", description="Generate and post a PNG receipt image for an existing order ID")
@app_commands.guild_only()
@app_commands.checks.has_permissions(administrator=True)
async def receipt_auto(interaction: discord.Interaction, order_id: int):
    rfile = await build_order_receipt_file(order_id)
    if not rfile:
        return await interaction.response.send_message(
            embed=make_embed("Not Found", f"Order #{order_id} was not found.", ERROR_COLOR),
            ephemeral=True,
        )
    emb = make_embed(f"Receipt · Order #{order_id}", "Generated official PNG receipt.", EMBED_COLOR)
    emb.set_image(url=f"attachment://receipt_{order_id}.png")
    await interaction.response.send_message(embed=emb, file=rfile)


@bot.tree.command(name="receipt_manual", description="Manually create a custom PNG receipt image with PAID or UNPAID stamp")
@app_commands.guild_only()
@app_commands.checks.has_permissions(administrator=True)
async def receipt_manual(
    interaction: discord.Interaction,
    customer: str,
    items: str,
    total: float,
    mark: Literal["paid", "unpaid"] = "paid",
    discount_amount: float = 0.0,
    discount_code: str = "",
    payment_method: str = "Manual",
    notes: str = "",
):
    """
    items format example: 2021 Aged Account x2 = 1.04; OwO Cash x1 = 2.00
    """
    parsed_items: list[tuple[str, int, float]] = []
    for part in items.split(";"):
        chunk = part.strip()
        if not chunk:
            continue
        name = chunk
        qty = 1
        unit_price = total
        if "=" in chunk:
            left, right = chunk.rsplit("=", 1)
            name = left.strip()
            try:
                line_total = float(right.strip().replace("$", ""))
            except ValueError:
                line_total = total
            if " x" in name.lower():
                n_part, q_part = name.rsplit("x", 1)
                if q_part.strip().isdigit():
                    qty = max(1, int(q_part.strip()))
                    name = n_part.strip()
            unit_price = line_total / qty
        parsed_items.append((name, qty, unit_price))

    if not parsed_items:
        parsed_items = [(items[:40], 1, total)]

    subtotal = sum(q * p for _, q, p in parsed_items)
    inv_id = f"MAN-{int(datetime.now(timezone.utc).timestamp()) % 100000:05d}"
    status_val = "completed" if mark == "paid" else "awaiting_payment"
    buf = generate_receipt_image(
        invoice_number=inv_id,
        customer=customer,
        order_type="manual_receipt",
        items=parsed_items,
        subtotal=subtotal,
        discount_code=discount_code.upper(),
        discount_amount=discount_amount,
        total=total,
        status=status_val,
        payment_ref="Manual Entry",
        payment_method=payment_method,
        created_at=now(),
        notes=notes,
        paid_mark=mark.upper(),
    )
    rfile = discord.File(buf, filename="manual_receipt.png")
    emb = make_embed(
        f"Manual Receipt · {inv_id} [{mark.upper()}]",
        f"Issued to **{customer}** · Payment: **{format_payment_method_label(payment_method)}**",
        SUCCESS_COLOR if mark == "paid" else WARN_COLOR,
    )
    emb.set_image(url="attachment://manual_receipt.png")
    await interaction.response.send_message(embed=emb, file=rfile)


@bot.tree.command(name="set_owner_id", description="Configure Owner Discord ID shown on manual delivery invoices")
@app_commands.guild_only()
@app_commands.checks.has_permissions(administrator=True)
async def set_owner_id(interaction: discord.Interaction, owner_id: str):
    clean = owner_id.strip()[:64]
    await execute(
        """INSERT INTO shop_settings(key, value) VALUES('owner_discord_id', ?)
           ON CONFLICT(key) DO UPDATE SET value=excluded.value""",
        (clean,),
    )
    await interaction.response.send_message(
        embed=make_embed("Owner ID Saved", f"Manual delivery invoices now direct buyers to DM `{clean}`.", SUCCESS_COLOR),
        ephemeral=True,
    )


@bot.tree.command(name="product_add", description="Create a product with Automatic or Manual delivery type")
@app_commands.guild_only()
@app_commands.checks.has_permissions(administrator=True)
async def product_add(
    interaction: discord.Interaction,
    name: app_commands.Range[str, 1, 100],
    price: app_commands.Range[float, 0.01, 100000.0],
    delivery_type: Literal["automatic", "manual"] = "automatic",
    initial_stock: app_commands.Range[int, 0, 1000000] = 0,
    description: str = "",
    image_url: str = "",
):
    m_stock = int(initial_stock) if delivery_type == "manual" else 0
    await execute(
        "INSERT INTO products(guild_id, name, description, price, image_url, delivery_type, manual_stock, created_at) VALUES(?,?,?,?,?,?,?,?)",
        (str(interaction.guild_id), name, description[:1000], float(price), image_url[:500], delivery_type, m_stock, now()),
    )
    extra = f", initial stock `{m_stock}`" if delivery_type == "manual" else ""
    await interaction.response.send_message(
        embed=make_embed(
            "Product Added",
            f"Created **{name}** at {cash(price)} (`{delivery_type}` delivery{extra}).",
            SUCCESS_COLOR,
        ),
        ephemeral=True,
    )


@bot.tree.command(name="product_list", description="List all products")
@app_commands.guild_only()
@app_commands.checks.has_permissions(administrator=True)
async def product_list(interaction: discord.Interaction):
    rows = await many("SELECT id, name, price, COALESCE(delivery_type, 'automatic'), active FROM products ORDER BY id DESC LIMIT 25")
    lines = []
    for pid, pname, pprice, dtype, active in rows:
        sc = await stock_count(pid)
        lines.append(
            f"`#{pid}` **{pname}** — {cash(pprice)} · `{dtype}` · stock `{sc}` — {'Active' if active else 'Hidden'}"
        )
    desc = "\n".join(lines) or "No products."
    await interaction.response.send_message(embed=make_embed("Catalogue", desc, EMBED_COLOR), ephemeral=True)


@bot.tree.command(name="product_remove", description="Hide a product")
@app_commands.guild_only()
@app_commands.checks.has_permissions(administrator=True)
async def product_remove(interaction: discord.Interaction, product_id: int):
    await execute("UPDATE products SET active=0 WHERE id=?", (product_id,))
    await interaction.response.send_message(
        embed=make_embed("Product Hidden", f"Product `#{product_id}` hidden.", SUCCESS_COLOR), ephemeral=True
    )


@bot.tree.command(name="stock_add", description="Add stock lines (Automatic) or numeric quantity (Manual)")
@app_commands.guild_only()
@app_commands.checks.has_permissions(administrator=True)
async def stock_add(interaction: discord.Interaction, product_id: int, items: str):
    product = await get_product(product_id, interaction.guild_id)
    if not product:
        return await interaction.response.send_message(
            embed=make_embed("Not Found", "Product not found.", ERROR_COLOR), ephemeral=True
        )
    dtype = product[5] or "automatic"
    if dtype == "manual":
        raw_num = items.strip()
        if not raw_num.isdigit():
            return await interaction.response.send_message(
                embed=make_embed(
                    "Numeric Stock Only",
                    f"**{product[1]}** uses **Manual** delivery. Enter a whole number (e.g. `2`) or use `/stock_set`.",
                    WARN_COLOR,
                ),
                ephemeral=True,
            )
        qty_add = min(1000000, int(raw_num))
        await execute(
            "UPDATE products SET manual_stock = MIN(1000000, COALESCE(manual_stock, 0) + ?) WHERE id=?",
            (qty_add, product_id),
        )
        new_sc = await stock_count(product_id)
        return await interaction.response.send_message(
            embed=make_embed(
                "Manual Stock Added",
                f"Added **{qty_add}** unit(s) to **{product[1]}** (now `{new_sc}` in stock).",
                SUCCESS_COLOR,
            ),
            ephemeral=True,
        )

    lines = [line.strip() for line in items.splitlines() if line.strip()]
    if not lines or len(lines) > 100:
        return await interaction.response.send_message(
            embed=make_embed("Invalid Input", "Enter 1–100 stock items, one per line.", ERROR_COLOR),
            ephemeral=True,
        )
    await db.executemany(
        "INSERT INTO stock(product_id, item, created_at) VALUES(?,?,?)",
        [(product_id, x[:1000], now()) for x in lines],
    )
    await db.commit()
    await interaction.response.send_message(
        embed=make_embed("Stock Added", f"Added **{len(lines)}** stock unit(s) to **{product[1]}**.", SUCCESS_COLOR),
        ephemeral=True,
    )


@bot.tree.command(name="stock_set", description="Set or add numeric stock count for a Manual Delivery product")
@app_commands.guild_only()
@app_commands.checks.has_permissions(administrator=True)
async def stock_set(
    interaction: discord.Interaction,
    product_id: int,
    quantity: app_commands.Range[int, 0, 1000000],
    mode: Literal["set", "add"] = "set",
):
    product = await get_product(product_id, interaction.guild_id)
    if not product:
        return await interaction.response.send_message(
            embed=make_embed("Not Found", "Product not found.", ERROR_COLOR), ephemeral=True
        )
    if mode == "add":
        await execute(
            "UPDATE products SET manual_stock = MIN(1000000, COALESCE(manual_stock, 0) + ?) WHERE id=?",
            (int(quantity), product_id),
        )
    else:
        await execute(
            "UPDATE products SET manual_stock = ? WHERE id=?",
            (int(quantity), product_id),
        )
    new_sc = await stock_count(product_id)
    await interaction.response.send_message(
        embed=make_embed(
            "Manual Stock Updated",
            f"**{product[1]}** stock is now `{new_sc}` unit(s).",
            SUCCESS_COLOR,
        ),
        ephemeral=True,
    )


@bot.tree.command(name="stock_report", description="Show stock levels for every active product")
@app_commands.guild_only()
@app_commands.checks.has_permissions(administrator=True)
async def stock_report(interaction: discord.Interaction):
    rows = await many("SELECT id, name, COALESCE(delivery_type, 'automatic') FROM products WHERE active=1 ORDER BY name LIMIT 25")
    lines = [f"`#{pid}` **{name}** ({dtype}) — `{await stock_count(pid)}` available" for pid, name, dtype in rows]
    await interaction.response.send_message(
        embed=make_embed("Stock Report", "\n".join(lines) or "No active products.", EMBED_COLOR),
        ephemeral=True,
    )


@bot.tree.command(name="orders_pending", description="List pending orders and manual tickets")
@app_commands.guild_only()
@app_commands.checks.has_permissions(administrator=True)
async def orders_pending(interaction: discord.Interaction):
    rows = await many(
        "SELECT id, customer_username, order_type, total, status FROM orders WHERE status IN ('awaiting_payment', 'payment_submitted', 'ticket_open') ORDER BY id DESC LIMIT 20"
    )
    desc = "\n".join(f"`#{r[0]}` **{r[1]}** · {r[2]} · {cash(r[3])} · `{r[4]}`" for r in rows) or "No pending orders."
    await interaction.response.send_message(embed=make_embed("Pending Orders", desc, EMBED_COLOR), ephemeral=True)


@bot.tree.command(name="sales", description="View sales & revenue analytics")
@app_commands.guild_only()
@app_commands.checks.has_permissions(administrator=True)
async def sales(interaction: discord.Interaction):
    row = await one("SELECT COUNT(*), COALESCE(SUM(total), 0) FROM orders WHERE status='completed'")
    pending = await one(
        "SELECT COUNT(*) FROM orders WHERE status IN ('awaiting_payment', 'payment_submitted', 'ticket_open')"
    )
    embed = make_embed("Shop Analytics", "", EMBED_COLOR)
    embed.add_field(name="Completed Orders", value=str(row[0]), inline=True)
    embed.add_field(name="Revenue", value=cash(row[1]), inline=True)
    embed.add_field(name="Pending Orders", value=str(pending[0]), inline=True)
    await interaction.response.send_message(embed=embed, ephemeral=True)


@bot.tree.command(name="config_view", description="View current Discord & shop configuration (secrets masked)")
@app_commands.guild_only()
@app_commands.checks.has_permissions(administrator=True)
async def config_view(interaction: discord.Interaction):
    await sync_runtime_config()
    token_status = f"Configured (`...{TOKEN[-4:]}`)" if TOKEN and TOKEN != "PASTE_BOT_TOKEN_HERE" else "Not configured"
    embed = make_embed("Runtime Bot & Shop Configuration", "Manage full secrets & .env settings anytime via the Web Admin Console.", EMBED_COLOR)
    embed.add_field(name="Shop Name / Currency", value=f"{SHOP_NAME} (`{CURRENCY}`)", inline=True)
    embed.add_field(name="Bot Token", value=token_status, inline=True)
    embed.add_field(name="Guild ID", value=f"`{GUILD_ID or 'Not set'}`", inline=True)
    embed.add_field(name="Staff Role ID", value=f"`{STAFF_ROLE_ID or 'Not set'}`", inline=True)
    embed.add_field(name="Verified Role ID", value=f"`{VERIFIED_ROLE_ID or 'Not set'}`", inline=True)
    embed.add_field(name="Unverified Role ID", value=f"`{UNVERIFIED_ROLE_ID or 'Not set'}`", inline=True)
    embed.add_field(name="Verify Channel ID", value=f"`{VERIFY_CHANNEL_ID or 'Not set'}`", inline=True)
    embed.add_field(name="Order Category ID", value=f"`{ORDER_CATEGORY_ID or 'Not set'}`", inline=True)
    embed.add_field(name="Log Channel ID", value=f"`{LOG_CHANNEL_ID or 'Not set'}`", inline=True)
    embed.add_field(name="Owner Discord ID", value=f"`{OWNER_DISCORD_ID or 'Not set'}`", inline=True)
    embed.add_field(name="LTC Address", value=f"`{LTC_ADDRESS or 'Not set'}`", inline=False)
    embed.add_field(name="BTC Address", value=f"`{BTC_ADDRESS or 'Not set'}`", inline=False)
    embed.add_field(name="ETH Address", value=f"`{ETH_ADDRESS or 'Not set'}`", inline=False)
    embed.add_field(name="SOL Address", value=f"`{SOL_ADDRESS or 'Not set'}`", inline=False)
    await interaction.response.send_message(embed=embed, ephemeral=True)


@bot.tree.command(name="config_set", description="Update shop, crypto wallets, or Discord ID settings without opening bot files")
@app_commands.guild_only()
@app_commands.checks.has_permissions(administrator=True)
async def config_set(
    interaction: discord.Interaction,
    setting: Literal[
        "shop_name",
        "currency",
        "payment_instructions",
        "owner_discord_id",
        "ltc_address",
        "btc_address",
        "eth_address",
        "sol_address",
        "guild_id",
        "staff_role_id",
        "verified_role_id",
        "unverified_role_id",
        "verify_channel_id",
        "order_category_id",
        "log_channel_id",
    ],
    value: str,
):
    clean = value.strip()
    id_map = {
        "owner_discord_id": "owner_discord_id",
        "guild_id": "discord_guild_id",
        "staff_role_id": "discord_staff_role_id",
        "verified_role_id": "discord_verified_role_id",
        "unverified_role_id": "discord_unverified_role_id",
        "verify_channel_id": "discord_verify_channel_id",
        "order_category_id": "discord_order_category_id",
        "log_channel_id": "discord_log_channel_id",
    }
    if setting in id_map:
        if clean and (not clean.isdigit() or not (15 <= len(clean) <= 22)):
            return await interaction.response.send_message(
                embed=make_embed("Invalid ID", "Discord IDs must be 15–22 digits (or blank to clear).", ERROR_COLOR),
                ephemeral=True,
            )
        db_key = id_map[setting]
    elif setting in ("ltc_address", "btc_address", "eth_address", "sol_address"):
        db_key = setting
    else:
        if not clean:
            return await interaction.response.send_message(
                embed=make_embed("Invalid Value", "Value cannot be empty.", ERROR_COLOR),
                ephemeral=True,
            )
        db_key = setting

    await execute(
        "INSERT INTO shop_settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
        (db_key, clean[:500]),
    )
    await sync_runtime_config()

    extra_msg = ""
    if setting in ("unverified_role_id", "verify_channel_id", "verified_role_id") and UNVERIFIED_ROLE_ID and interaction.guild:
        u_role = interaction.guild.get_role(UNVERIFIED_ROLE_ID)
        v_role = interaction.guild.get_role(VERIFIED_ROLE_ID) if VERIFIED_ROLE_ID else None
        v_chan = interaction.guild.get_channel(VERIFY_CHANNEL_ID) if VERIFY_CHANNEL_ID else None
        if u_role:
            cnt = await apply_unverified_channel_lock(interaction.guild, v_chan, u_role, v_role, lock_everyone=False)
            extra_msg = f"\nAuto-hid non-verify channels on {u_role.mention} across `{cnt}` channel(s)."

    await interaction.response.send_message(
        embed=make_embed("Configuration Updated", f"Saved `{setting}` = `{clean[:120]}`.{extra_msg}", SUCCESS_COLOR),
        ephemeral=True,
    )


@bot.tree.command(name="backup_create", description="Create an atomic SQLite + sanitized JSON backup snapshot")
@app_commands.guild_only()
@app_commands.checks.has_permissions(administrator=True)
async def backup_create(interaction: discord.Interaction):
    await interaction.response.defer(ephemeral=True)
    backups_dir = Path("backups")
    backups_dir.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now(timezone.utc).strftime("%Y-%m-%d_%H-%M-%S")
    suffix = secrets.token_hex(3)
    sqlite_name = f"blank_store_backup_{stamp}_{suffix}.sqlite3"
    json_name = f"blank_store_backup_{stamp}_{suffix}.json"
    sqlite_path = backups_dir / sqlite_name
    json_path = backups_dir / json_name

    def _run_sqlite_backup():
        with sqlite3.connect(DATABASE) as src, sqlite3.connect(sqlite_path) as dst:
            src.backup(dst)

    await asyncio.to_thread(_run_sqlite_backup)

    safe_settings = [
        {"key": k, "value": v}
        for k, v in await many("SELECT key, value FROM shop_settings")
        if k not in ("discord_token", "session_secret")
    ]
    products_rows = await many("SELECT id, name, description, price, category, delivery_type, manual_stock, active, created_at FROM products ORDER BY id ASC")
    orders_rows = await many("SELECT id, customer_username, order_type, total, discount_code, discount_amount, status, created_at FROM orders ORDER BY id ASC")
    snapshot = {
        "exportedAt": now(),
        "shopName": SHOP_NAME,
        "products": [
            {
                "id": r[0], "name": r[1], "description": r[2], "price": r[3],
                "category": r[4], "delivery_type": r[5], "manual_stock": r[6], "active": r[7], "created_at": r[8],
            }
            for r in products_rows
        ],
        "orders": [
            {
                "id": r[0], "customer_username": r[1], "order_type": r[2], "total": r[3],
                "discount_code": r[4], "discount_amount": r[5], "status": r[6], "created_at": r[7],
            }
            for r in orders_rows
        ],
        "shop_settings": safe_settings,
    }
    json_path.write_text(json.dumps(snapshot, indent=2), encoding="utf-8")

    await interaction.followup.send(
        embed=make_embed(
            "Backup Snapshot Created",
            f"Saved in `backups/` (download from Main Admin Console -> **Backups**):\n"
            f"• `{sqlite_name}`\n"
            f"• `{json_name}`",
            SUCCESS_COLOR,
        ),
        ephemeral=True,
    )


@bot.tree.command(name="shop_help", description="List all bot commands")
@app_commands.guild_only()
async def shop_help(interaction: discord.Interaction):
    embed = make_embed("Shop Bot Commands", "All responses and panels use embedded cards.", EMBED_COLOR)
    embed.add_field(
        name="Setup, Gate & Config",
        value="`/setup_verify`, `/lock_unverified`, `/setup_shop`, `/set_owner_id`, `/config_view`, `/config_set`, `/backup_create`",
        inline=False,
    )
    embed.add_field(
        name="Vouchers & Receipts",
        value="`/coupon`, `/discount_create`, `/discount_edit`, `/discount_delete`, `/discount_list`, `/receipt_auto`, `/receipt_manual` (Paid/Unpaid stamp)",
        inline=False,
    )
    embed.add_field(
        name="Catalogue & Orders",
        value="`/product_add` (automatic/manual + stock), `/product_list`, `/product_remove`, `/stock_add`, `/stock_set`, `/stock_report`, `/orders_pending`, `/sales`",
        inline=False,
    )
    await interaction.response.send_message(embed=embed, ephemeral=True)


async def main():
    await init_db()
    await sync_runtime_config()
    if not TOKEN or TOKEN == "PASTE_BOT_TOKEN_HERE":
        raise RuntimeError("Set DISCORD_TOKEN via .env or the Main Admin Console -> Bot & Env Config tab.")
    async with bot:
        await bot.start(TOKEN)


if __name__ == "__main__":
    asyncio.run(main())
