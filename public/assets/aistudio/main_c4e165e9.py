import asyncio
import os
import secrets
from pathlib import Path

# Load key=value entries from .env when present. Panel environment variables
# take precedence, because setdefault never overwrites existing variables.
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
        if len(value) >= 2 and value[0] == value[-1] and value[0] in ("\"", "'"):
            value = value[1:-1]
        if key:
            os.environ.setdefault(key, value)

load_env_file()
from datetime import datetime, timezone
from typing import Optional

import aiosqlite
import discord
from discord.ext import commands
from discord import app_commands

# ----------------------------- CONFIG -----------------------------
TOKEN = os.getenv("DISCORD_TOKEN", "PASTE_BOT_TOKEN_HERE")
SHOP_NAME = os.getenv("SHOP_NAME", "KANE BOT")
CURRENCY = os.getenv("SHOP_CURRENCY", "$")
STAFF_ROLE_ID = int(os.getenv("STAFF_ROLE_ID", "0"))
ORDER_CATEGORY_ID = int(os.getenv("ORDER_CATEGORY_ID", "0"))
LOG_CHANNEL_ID = int(os.getenv("LOG_CHANNEL_ID", "0"))
GUILD_ID = int(os.getenv("GUILD_ID", "0"))  # 0 = global command sync
PAYMENT_INSTRUCTIONS = os.getenv(
    "PAYMENT_INSTRUCTIONS",
    "Contact staff for payment instructions, then submit your payment reference."
)
STRIPE_SECRET_KEY = os.getenv("STRIPE_SECRET_KEY", "")
STRIPE_WEBHOOK_SECRET = os.getenv("STRIPE_WEBHOOK_SECRET", "")
STRIPE_SUCCESS_URL = os.getenv("STRIPE_SUCCESS_URL", "https://example.com/success")
STRIPE_CANCEL_URL = os.getenv("STRIPE_CANCEL_URL", "https://example.com/cancel")
WEBHOOK_HOST = os.getenv("WEBHOOK_HOST", "0.0.0.0")
WEBHOOK_PORT = int(os.getenv("WEBHOOK_PORT", "8080"))
DATABASE = os.getenv("SHOP_DATABASE", "kane_shop.sqlite3")
MAX_CART_QUANTITY = 25
# ------------------------------------------------------------------

intents = discord.Intents.default()
intents.guilds = True
intents.members = True
bot = commands.Bot(command_prefix="!", intents=intents)
db: Optional[aiosqlite.Connection] = None
stripe_server = None


def now():
    return datetime.now(timezone.utc).isoformat()


def cash(amount):
    return f"{CURRENCY}{amount:,.2f}"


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


async def init_db():
    global db
    db = await aiosqlite.connect(DATABASE)
    await db.execute("PRAGMA journal_mode=WAL")
    await db.execute("PRAGMA foreign_keys=ON")
    await db.executescript("""
    CREATE TABLE IF NOT EXISTS products(
      id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id INTEGER NOT NULL,
      name TEXT NOT NULL, description TEXT DEFAULT '', price REAL NOT NULL,
      image_url TEXT DEFAULT '', active INTEGER DEFAULT 1, created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS stock(
      id INTEGER PRIMARY KEY AUTOINCREMENT, product_id INTEGER NOT NULL,
      item TEXT NOT NULL, order_id INTEGER, created_at TEXT NOT NULL,
      FOREIGN KEY(product_id) REFERENCES products(id)
    );
    CREATE TABLE IF NOT EXISTS carts(
      guild_id INTEGER NOT NULL, user_id INTEGER NOT NULL, product_id INTEGER NOT NULL,
      quantity INTEGER NOT NULL, PRIMARY KEY(guild_id,user_id,product_id)
    );
    CREATE TABLE IF NOT EXISTS discounts(
      code TEXT PRIMARY KEY, percent INTEGER NOT NULL, max_uses INTEGER DEFAULT 0,
      uses INTEGER DEFAULT 0, expires_at TEXT DEFAULT '', active INTEGER DEFAULT 1
    );
    CREATE TABLE IF NOT EXISTS orders(
      id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL, total REAL NOT NULL, discount_code TEXT DEFAULT '',
      discount_amount REAL DEFAULT 0, status TEXT NOT NULL,
      payment_reference TEXT DEFAULT '', payment_method TEXT DEFAULT 'manual',
      channel_id INTEGER, stripe_session_id TEXT DEFAULT '',
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS order_items(
      id INTEGER PRIMARY KEY AUTOINCREMENT, order_id INTEGER NOT NULL,
      product_id INTEGER NOT NULL, product_name TEXT NOT NULL,
      quantity INTEGER NOT NULL, unit_price REAL NOT NULL
    );
    CREATE TABLE IF NOT EXISTS reviews(
      id INTEGER PRIMARY KEY AUTOINCREMENT, order_id INTEGER NOT NULL UNIQUE,
      guild_id INTEGER NOT NULL, user_id INTEGER NOT NULL,
      rating INTEGER NOT NULL, comment TEXT DEFAULT '', created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS refunds(
      id INTEGER PRIMARY KEY AUTOINCREMENT, order_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL, reason TEXT NOT NULL, status TEXT NOT NULL,
      staff_id INTEGER DEFAULT 0, created_at TEXT NOT NULL
    );
    """)
    await db.commit()


def layout(title, body, footer=None):
    view = discord.ui.LayoutView(timeout=180)
    view.add_item(discord.ui.TextDisplay(f"## {title}\n{body}"))
    if footer:
        view.add_item(discord.ui.Separator())
        view.add_item(discord.ui.TextDisplay(f"-# {footer}"))
    return view


async def log(guild, message):
    if LOG_CHANNEL_ID:
        channel = guild.get_channel(LOG_CHANNEL_ID)
        if channel:
            try:
                await channel.send(message)
            except discord.HTTPException:
                pass


async def stock_count(product_id):
    row = await one(
        "SELECT COUNT(*) FROM stock WHERE product_id=? AND order_id IS NULL",
        (product_id,)
    )
    return row[0] if row else 0


async def get_product(product_id, guild_id):
    return await one(
        """SELECT id,name,description,price,image_url FROM products
        WHERE id=? AND guild_id=? AND active=1""", (product_id, guild_id)
    )


async def catalogue(guild_id):
    return await many(
        """SELECT id,name,description,price,image_url FROM products
        WHERE guild_id=? AND active=1 ORDER BY id DESC""", (guild_id,)
    )


class ProductPicker(discord.ui.Select):
    def __init__(self, products):
        opts = [
            discord.SelectOption(
                label=p[1][:100],
                description=f"{cash(p[3])} | {p[2][:65]}" if p[2] else cash(p[3]),
                value=str(p[0])
            ) for p in products[:25]
        ]
        super().__init__(
            placeholder="Browse products",
            min_values=1, max_values=1, options=opts,
            custom_id="kane:catalogue:select"
        )

    async def callback(self, interaction):
        product = await get_product(int(self.values[0]), interaction.guild_id)
        if not product:
            return await interaction.response.send_message("Product unavailable.", ephemeral=True)
        await interaction.response.send_message(
            view=ProductCard(product, await stock_count(product[0])),
            ephemeral=True
        )


class CatalogueView(discord.ui.LayoutView):
    def __init__(self, products):
        super().__init__(timeout=None)
        self.add_item(discord.ui.TextDisplay(
            f"# {SHOP_NAME}\n"
            "Welcome. Browse the catalogue, add products to your cart, and checkout when ready."
        ))
        self.add_item(discord.ui.Separator())
        if products:
            row = discord.ui.ActionRow()
            row.add_item(ProductPicker(products))
            self.add_item(row)
        else:
            self.add_item(discord.ui.TextDisplay("The catalogue is currently empty."))
        row = discord.ui.ActionRow()
        row.add_item(CartButton())
        row.add_item(HistoryButton())
        self.add_item(row)
        self.add_item(discord.ui.Separator())
        self.add_item(discord.ui.TextDisplay("-# Digital orders are delivered after payment approval."))


class ProductCard(discord.ui.LayoutView):
    def __init__(self, product, stock):
        super().__init__(timeout=180)
        text = (
            f"## {product[1]}\n{product[2] or 'No description provided.'}\n\n"
            f"**Price:** {cash(product[3])}\n**Available:** {stock}"
        )
        self.add_item(discord.ui.TextDisplay(text))
        if product[4]:
            self.add_item(discord.ui.MediaGallery(
                discord.MediaGalleryItem(product[4], description=product[1][:100])
            ))
        row = discord.ui.ActionRow()
        row.add_item(AddCartButton(product[0]))
        row.add_item(BuyNowButton(product[0]))
        self.add_item(row)


class AddCartButton(discord.ui.Button):
    def __init__(self, product_id):
        super().__init__(label="Add to cart", emoji="🛒", style=discord.ButtonStyle.primary,
                         custom_id=f"kane:addcart:{product_id}")
        self.product_id = product_id

    async def callback(self, interaction):
        product = await get_product(self.product_id, interaction.guild_id)
        if not product:
            return await interaction.response.send_message("Product unavailable.", ephemeral=True)
        if await stock_count(self.product_id) < 1:
            return await interaction.response.send_message("Out of stock.", ephemeral=True)
        await db.execute(
            """INSERT INTO carts(guild_id,user_id,product_id,quantity) VALUES(?,?,?,1)
            ON CONFLICT(guild_id,user_id,product_id)
            DO UPDATE SET quantity=MIN(quantity+1,?)""",
            (interaction.guild_id, interaction.user.id, self.product_id, MAX_CART_QUANTITY)
        )
        await db.commit()
        await interaction.response.send_message("Added to your cart.", ephemeral=True)


class BuyNowButton(discord.ui.Button):
    def __init__(self, product_id):
        super().__init__(label="Buy now", emoji="⚡", style=discord.ButtonStyle.success,
                         custom_id=f"kane:buynow:{product_id}")
        self.product_id = product_id

    async def callback(self, interaction):
        product = await get_product(self.product_id, interaction.guild_id)
        if not product:
            return await interaction.response.send_message("Product unavailable.", ephemeral=True)
        if await stock_count(self.product_id) < 1:
            return await interaction.response.send_message("Out of stock.", ephemeral=True)
        await db.execute("DELETE FROM carts WHERE guild_id=? AND user_id=?",
                         (interaction.guild_id, interaction.user.id))
        await db.execute("INSERT INTO carts VALUES(?,?,?,1)",
                         (interaction.guild_id, interaction.user.id, self.product_id))
        await db.commit()
        await interaction.response.send_message(
            view=await CartView.make(interaction.guild_id, interaction.user.id), ephemeral=True
        )


class CartButton(discord.ui.Button):
    def __init__(self):
        super().__init__(label="My cart", emoji="🛍️", style=discord.ButtonStyle.secondary,
                         custom_id="kane:cart:open")

    async def callback(self, interaction):
        await interaction.response.send_message(
            view=await CartView.make(interaction.guild_id, interaction.user.id), ephemeral=True
        )


class HistoryButton(discord.ui.Button):
    def __init__(self):
        super().__init__(label="Order history", emoji="📦", style=discord.ButtonStyle.secondary,
                         custom_id="kane:history:open")

    async def callback(self, interaction):
        rows = await many(
            "SELECT id,total,status,created_at FROM orders WHERE guild_id=? AND user_id=? ORDER BY id DESC LIMIT 10",
            (interaction.guild_id, interaction.user.id)
        )
        body = "\n".join(
            f"`#{r[0]}` — {cash(r[1])} — `{r[2]}` — {r[3][:10]}" for r in rows
        ) or "You have no orders yet."
        await interaction.response.send_message(view=layout("Your orders", body), ephemeral=True)


class DiscountModal(discord.ui.Modal, title="Apply discount code"):
    code = discord.ui.TextInput(label="Discount code", max_length=40)

    async def on_submit(self, interaction):
        code = self.code.value.strip().upper()
        row = await one("SELECT percent,max_uses,uses,expires_at,active FROM discounts WHERE code=?", (code,))
        if not row or not row[4]:
            return await interaction.response.send_message("Invalid discount code.", ephemeral=True)
        if row[1] and row[2] >= row[1]:
            return await interaction.response.send_message("This code has reached its usage limit.", ephemeral=True)
        if row[3] and row[3] < now():
            return await interaction.response.send_message("This code has expired.", ephemeral=True)
        await db.execute("UPDATE carts SET quantity=quantity WHERE guild_id=? AND user_id=?",
                         (interaction.guild_id, interaction.user.id))
        await db.commit()
        await interaction.response.send_message(
            f"Code **{code}** is valid for **{row[0]}% off**. Use `/checkout` with this code.",
            ephemeral=True
        )


class DiscountButton(discord.ui.Button):
    def __init__(self):
        super().__init__(label="Discount code", emoji="🏷️", style=discord.ButtonStyle.secondary,
                         custom_id="kane:discount:apply")

    async def callback(self, interaction):
        await interaction.response.send_modal(DiscountModal())


class CheckoutModal(discord.ui.Modal, title="Checkout"):
    discount = discord.ui.TextInput(label="Discount code (optional)", required=False, max_length=40)

    async def on_submit(self, interaction):
        await create_order(interaction, self.discount.value.strip().upper())


class CheckoutButton(discord.ui.Button):
    def __init__(self):
        super().__init__(label="Checkout", emoji="💳", style=discord.ButtonStyle.success,
                         custom_id="kane:checkout")

    async def callback(self, interaction):
        await interaction.response.send_modal(CheckoutModal())


class CartView(discord.ui.LayoutView):
    def __init__(self, guild_id, user_id):
        super().__init__(timeout=180)
        self.guild_id = guild_id
        self.user_id = user_id

    async def interaction_check(self, interaction):
        if interaction.user.id != self.user_id:
            await interaction.response.send_message("This cart belongs to someone else.", ephemeral=True)
            return False
        return True

    async def on_timeout(self):
        pass

    async def build(self):
        rows = await many(
            """SELECT c.product_id,c.quantity,p.name,p.price
            FROM carts c JOIN products p ON p.id=c.product_id
            WHERE c.guild_id=? AND c.user_id=? AND p.active=1""",
            (self.guild_id, self.user_id)
        )
        lines, total = [], 0
        for pid, qty, name, price in rows:
            available = await stock_count(pid)
            lines.append(f"**{name}** × `{qty}` — {cash(price*qty)} (stock: {available})")
            total += price * qty
        body = "\n".join(lines) or "Your cart is empty."
        self.add_item(discord.ui.TextDisplay(f"## Your cart\n{body}\n\n**Subtotal:** {cash(total)}"))
        row = discord.ui.ActionRow()
        row.add_item(DiscountButton())
        row.add_item(CheckoutButton())
        row.add_item(ClearCartButton())
        self.add_item(row)

    @classmethod
    async def make(cls, guild_id, user_id):
        view = cls(guild_id, user_id)
        await view.build()
        return view


class ClearCartButton(discord.ui.Button):
    def __init__(self):
        super().__init__(label="Clear", emoji="🗑️", style=discord.ButtonStyle.danger,
                         custom_id="kane:cart:clear")

    async def callback(self, interaction):
        await execute("DELETE FROM carts WHERE guild_id=? AND user_id=?",
                      (interaction.guild_id, interaction.user.id))
        await interaction.response.edit_message(
            view=await CartView.make(interaction.guild_id, interaction.user.id)
        )


async def create_order(interaction, discount_code=""):
    cart = await many(
        """SELECT c.product_id,c.quantity,p.name,p.price
        FROM carts c JOIN products p ON p.id=c.product_id
        WHERE c.guild_id=? AND c.user_id=? AND p.active=1""",
        (interaction.guild_id, interaction.user.id)
    )
    if not cart:
        return await interaction.response.send_message("Your cart is empty.", ephemeral=True)
    for pid, qty, _, _ in cart:
        if await stock_count(pid) < qty:
            return await interaction.response.send_message(
                "One or more products no longer have enough stock.", ephemeral=True
            )
    subtotal = sum(qty * price for _, qty, _, price in cart)
    discount_amount, valid_code = 0.0, ""
    if discount_code:
        d = await one("SELECT percent,max_uses,uses,expires_at,active FROM discounts WHERE code=?",
                      (discount_code,))
        if d and d[4] and (not d[1] or d[2] < d[1]) and (not d[3] or d[3] >= now()):
            discount_amount = round(subtotal * d[0] / 100, 2)
            valid_code = discount_code
        else:
            return await interaction.response.send_message("Discount code is invalid or expired.", ephemeral=True)
    total = round(max(0, subtotal - discount_amount), 2)
    await db.execute(
        """INSERT INTO orders(guild_id,user_id,total,discount_code,discount_amount,status,created_at,updated_at)
        VALUES(?,?,?,?,?,'awaiting_payment',?,?)""",
        (interaction.guild_id, interaction.user.id, total, valid_code, discount_amount, now(), now())
    )
    order_id = (await one("SELECT last_insert_rowid()"))[0]
    for pid, qty, name, price in cart:
        await db.execute(
            "INSERT INTO order_items(order_id,product_id,product_name,quantity,unit_price) VALUES(?,?,?,?,?)",
            (order_id, pid, name, qty, price)
        )
    await db.execute("DELETE FROM carts WHERE guild_id=? AND user_id=?",
                     (interaction.guild_id, interaction.user.id))
    if valid_code:
        await db.execute("UPDATE discounts SET uses=uses+1 WHERE code=?", (valid_code,))
    await db.commit()
    await create_order_channel(interaction, order_id, cart, total, discount_amount)
    await interaction.response.send_message(
        f"Order **#{order_id}** created. Check your private order channel.", ephemeral=True
    )


async def create_order_channel(interaction, order_id, cart, total, discount_amount):
    guild = interaction.guild
    overwrites = {
        guild.default_role: discord.PermissionOverwrite(view_channel=False),
        interaction.user: discord.PermissionOverwrite(view_channel=True, send_messages=True,
                                                        read_message_history=True),
        guild.me: discord.PermissionOverwrite(view_channel=True, send_messages=True,
                                               read_message_history=True, manage_channels=True)
    }
    for role in guild.roles:
        if STAFF_ROLE_ID and role.id == STAFF_ROLE_ID:
            overwrites[role] = discord.PermissionOverwrite(view_channel=True, send_messages=True,
                                                            read_message_history=True)
    category = guild.get_channel(ORDER_CATEGORY_ID) if ORDER_CATEGORY_ID else None
    channel = await guild.create_text_channel(
        f"order-{order_id}", overwrites=overwrites,
        category=category if isinstance(category, discord.CategoryChannel) else None,
        topic=f"Order #{order_id} | buyer={interaction.user.id}"
    )
    await execute("UPDATE orders SET channel_id=? WHERE id=?", (channel.id, order_id))
    details = "\n".join(f"**{name}** × {qty} — {cash(price*qty)}" for _, qty, name, price in cart)
    body = (
        f"**Order:** `#{order_id}`\n**Buyer:** {interaction.user.mention}\n\n{details}\n\n"
        f"**Discount:** {cash(discount_amount)}\n**Total:** **{cash(total)}**\n\n"
        f"### Payment\n{PAYMENT_INSTRUCTIONS}\n\n"
        "Submit your payment reference below. Staff will verify payment before delivery."
    )
    await channel.send(view=OrderControlView(order_id, interaction.user.id, body))
    await log(guild, f"🧾 Order **#{order_id}** created by {interaction.user.mention} — {cash(total)}")


class PaymentReferenceModal(discord.ui.Modal, title="Submit payment reference"):
    reference = discord.ui.TextInput(label="Transaction ID / payment reference",
                                     min_length=3, max_length=200)

    def __init__(self, order_id):
        super().__init__()
        self.order_id = order_id

    async def on_submit(self, interaction):
        order = await one("SELECT user_id,status FROM orders WHERE id=?", (self.order_id,))
        if not order or order[0] != interaction.user.id:
            return await interaction.response.send_message("This is not your order.", ephemeral=True)
        if order[1] != "awaiting_payment":
            return await interaction.response.send_message("This order is not awaiting payment.", ephemeral=True)
        await execute(
            "UPDATE orders SET payment_reference=?,status='payment_submitted',updated_at=? WHERE id=?",
            (self.reference.value, now(), self.order_id)
        )
        await interaction.response.send_message("Payment reference submitted for staff review.")
        await log(interaction.guild, f"Payment reference submitted for order #{self.order_id}.")


class PaymentRefButton(discord.ui.Button):
    def __init__(self, order_id):
        super().__init__(label="Submit payment reference", style=discord.ButtonStyle.primary,
                         custom_id=f"kane:payref:{order_id}")
        self.order_id = order_id

    async def callback(self, interaction):
        await interaction.response.send_modal(PaymentReferenceModal(self.order_id))


class ReviewButton(discord.ui.Button):
    def __init__(self, order_id, action):
        label, style = {
            "approve": ("Approve & deliver", discord.ButtonStyle.success),
            "reject": ("Reject", discord.ButtonStyle.danger),
            "refund": ("Approve refund", discord.ButtonStyle.danger)
        }[action]
        super().__init__(label=label, style=style, custom_id=f"kane:review:{order_id}:{action}")
        self.order_id, self.action = order_id, action

    async def callback(self, interaction):
        if not staff_check(interaction.user):
            return await interaction.response.send_message("Staff only.", ephemeral=True)
        order = await one("SELECT user_id,status FROM orders WHERE id=?", (self.order_id,))
        if not order:
            return await interaction.response.send_message("Order not found.", ephemeral=True)
        if self.action == "approve":
            if order[1] not in ("payment_submitted", "awaiting_payment"):
                return await interaction.response.send_message("Order cannot be approved.", ephemeral=True)
            items = await many(
                """SELECT oi.product_id,oi.quantity FROM order_items oi WHERE oi.order_id=?""",
                (self.order_id,)
            )
            selected = []
            for pid, qty in items:
                rows = await many(
                    "SELECT id,item FROM stock WHERE product_id=? AND order_id IS NULL ORDER BY id LIMIT ?",
                    (pid, qty)
                )
                if len(rows) < qty:
                    return await interaction.response.send_message(
                        "Not enough stock to fulfil this order. Add stock first.", ephemeral=True
                    )
                selected.extend(rows)
            delivered = []
            for stock_id, item in selected:
                await db.execute("UPDATE stock SET order_id=? WHERE id=? AND order_id IS NULL",
                                 (self.order_id, stock_id))
                delivered.append(item)
            await db.execute("UPDATE orders SET status='completed',updated_at=? WHERE id=?",
                             (now(), self.order_id))
            await db.commit()
            try:
                user = await bot.fetch_user(order[0])
                await user.send(f"# Order #{self.order_id} delivered\n" +
                                "\n".join(f"`{x}`" for x in delivered))
            except discord.HTTPException:
                await interaction.channel.send(
                    "The buyer's DMs are closed. Deliver these items securely:\n" +
                    "\n".join(f"`{x}`" for x in delivered)
                )
            await interaction.response.send_message(f"Order #{self.order_id} approved and delivered.")
            await log(interaction.guild, f"✅ Order #{self.order_id} completed by {interaction.user.mention}.")
        elif self.action == "reject":
            if order[1] in ("completed", "rejected", "refunded"):
                return await interaction.response.send_message("Order already closed.", ephemeral=True)
            await execute("UPDATE orders SET status='rejected',updated_at=? WHERE id=?",
                          (now(), self.order_id))
            await interaction.response.send_message(f"Order #{self.order_id} rejected.")
            try:
                await (await bot.fetch_user(order[0])).send(
                    f"Your order #{self.order_id} was rejected. Please contact shop staff."
                )
            except discord.HTTPException:
                pass
        else:
            refund = await one("SELECT id FROM refunds WHERE order_id=? AND status='pending'",
                               (self.order_id,))
            if not refund:
                return await interaction.response.send_message("No pending refund request.", ephemeral=True)
            await execute("UPDATE refunds SET status='approved',staff_id=? WHERE id=?",
                          (interaction.user.id, refund[0]))
            await execute("UPDATE orders SET status='refund_approved',updated_at=? WHERE id=?",
                          (now(), self.order_id))
            await interaction.response.send_message(
                "Refund request approved. Process the actual payment-provider refund manually."
            )
            await log(interaction.guild, f"Refund approved for order #{self.order_id}.")


class OrderControlView(discord.ui.LayoutView):
    def __init__(self, order_id, buyer_id, body):
        super().__init__(timeout=None)
        self.add_item(discord.ui.TextDisplay(f"# Order details\n{body}"))
        row = discord.ui.ActionRow()
        row.add_item(PaymentRefButton(order_id))
        row.add_item(ReviewButton(order_id, "approve"))
        row.add_item(ReviewButton(order_id, "reject"))
        self.add_item(row)
        self.add_item(discord.ui.Separator())
        self.add_item(discord.ui.TextDisplay("-# Staff controls are restricted to configured staff and administrators."))


class RefundModal(discord.ui.Modal, title="Request a refund"):
    reason = discord.ui.TextInput(label="Reason", style=discord.TextStyle.paragraph,
                                  min_length=5, max_length=500)

    def __init__(self, order_id):
        super().__init__()
        self.order_id = order_id

    async def on_submit(self, interaction):
        order = await one("SELECT user_id,status FROM orders WHERE id=?", (self.order_id,))
        if not order or order[0] != interaction.user.id or order[1] != "completed":
            return await interaction.response.send_message(
                "Only the buyer can request a refund for a completed order.", ephemeral=True
            )
        exists = await one("SELECT id FROM refunds WHERE order_id=? AND status='pending'",
                           (self.order_id,))
        if exists:
            return await interaction.response.send_message("A refund request is already pending.", ephemeral=True)
        await db.execute(
            "INSERT INTO refunds(order_id,user_id,reason,status,created_at) VALUES(?,?,?,'pending',?)",
            (self.order_id, interaction.user.id, self.reason.value, now())
        )
        await db.commit()
        await interaction.response.send_message("Refund request sent to staff.")
        await log(interaction.guild,
                  f"Refund requested for order #{self.order_id} by {interaction.user.mention}: {self.reason.value}")


class ReviewModal(discord.ui.Modal, title="Leave a shop review"):
    rating = discord.ui.TextInput(label="Rating (1 to 5)", min_length=1, max_length=1)
    comment = discord.ui.TextInput(label="Comment", style=discord.TextStyle.paragraph,
                                   required=False, max_length=500)

    def __init__(self, order_id):
        super().__init__()
        self.order_id = order_id

    async def on_submit(self, interaction):
        order = await one("SELECT user_id,status,guild_id FROM orders WHERE id=?", (self.order_id,))
        if not order or order[0] != interaction.user.id or order[1] != "completed":
            return await interaction.response.send_message("You can review only your completed orders.", ephemeral=True)
        try:
            rating = int(self.rating.value)
            if rating < 1 or rating > 5:
                raise ValueError
        except ValueError:
            return await interaction.response.send_message("Rating must be 1–5.", ephemeral=True)
        try:
            await execute(
                "INSERT INTO reviews(order_id,guild_id,user_id,rating,comment,created_at) VALUES(?,?,?,?,?,?)",
                (self.order_id, interaction.guild_id, interaction.user.id, rating, self.comment.value, now())
            )
        except aiosqlite.IntegrityError:
            return await interaction.response.send_message("You already reviewed this order.", ephemeral=True)
        await interaction.response.send_message("Thanks for your review!")


class RefundButton(discord.ui.Button):
    def __init__(self, order_id):
        super().__init__(label="Request refund", style=discord.ButtonStyle.danger,
                         custom_id=f"kane:refund:{order_id}")
        self.order_id = order_id

    async def callback(self, interaction):
        await interaction.response.send_modal(RefundModal(self.order_id))


class ReviewOpenButton(discord.ui.Button):
    def __init__(self, order_id):
        super().__init__(label="Leave review", style=discord.ButtonStyle.secondary,
                         custom_id=f"kane:reviewform:{order_id}")
        self.order_id = order_id

    async def callback(self, interaction):
        await interaction.response.send_modal(ReviewModal(self.order_id))


# Persistent views register generic IDs only; per-order views are restored on startup.
class GenericPersistentView(discord.ui.View):
    def __init__(self):
        super().__init__(timeout=None)


@bot.event
async def on_ready():
    try:
        if GUILD_ID:
            guild = discord.Object(id=GUILD_ID)
            bot.tree.copy_global_to(guild=guild)
            await bot.tree.sync(guild=guild)
        else:
            await bot.tree.sync()
    except Exception as exc:
        print("Slash command sync failed:", repr(exc))
    # Register static panel components. Order-specific controls are rebuilt below.
    products = await catalogue(GUILD_ID) if GUILD_ID else []
    # Dynamic catalogue options are loaded per /setup_shop invocation.
    for row in await many(
        "SELECT id,user_id,channel_id,status FROM orders WHERE channel_id IS NOT NULL AND status IN ('awaiting_payment','payment_submitted','completed')"
    ):
        oid, uid, cid, status = row
        channel = bot.get_channel(cid)
        if not channel:
            continue
        items = await many("SELECT product_name,quantity,unit_price FROM order_items WHERE order_id=?", (oid,))
        order = await one("SELECT total,discount_amount FROM orders WHERE id=?", (oid,))
        details = "\n".join(f"**{n}** × `{q}` — {cash(p*q)}" for n,q,p in items)
        body = f"**Order:** `#{oid}`\n**Buyer:** <@{uid}>\n\n{details}\n\n**Discount:** {cash(order[1])}\n**Total:** **{cash(order[0])}**"
        view = OrderControlView(oid, uid, body)
        if status == "completed":
            rowview = discord.ui.ActionRow()
            rowview.add_item(RefundButton(oid))
            rowview.add_item(ReviewOpenButton(oid))
            view.add_item(rowview)
        bot.add_view(view)
    print(f"Ready as {bot.user}")


@bot.tree.command(name="setup_shop", description="Post the shop catalogue panel")
@app_commands.guild_only()
@app_commands.checks.has_permissions(administrator=True)
async def setup_shop(interaction):
    products = await catalogue(interaction.guild_id)
    await interaction.response.send_message(view=CatalogueView(products))


@bot.tree.command(name="product_add", description="Create a product")
@app_commands.guild_only()
@app_commands.checks.has_permissions(administrator=True)
async def product_add(interaction, name: app_commands.Range[str, 1, 100],
                      price: app_commands.Range[float, 0.01, 100000.0],
                      description: str = "", image_url: str = ""):
    if image_url and not image_url.startswith(("https://", "http://")):
        return await interaction.response.send_message("Image URL must start with http:// or https://.", ephemeral=True)
    await execute(
        "INSERT INTO products(guild_id,name,description,price,image_url,created_at) VALUES(?,?,?,?,?,?)",
        (interaction.guild_id, name, description[:1000], float(price), image_url[:500], now())
    )
    await interaction.response.send_message("Product created. Re-run `/setup_shop` to refresh the panel.", ephemeral=True)


@bot.tree.command(name="product_edit", description="Edit a product")
@app_commands.guild_only()
@app_commands.checks.has_permissions(administrator=True)
async def product_edit(interaction, product_id: int, name: str, price: app_commands.Range[float, 0.01, 100000.0],
                       description: str = "", image_url: str = ""):
    await execute(
        "UPDATE products SET name=?,price=?,description=?,image_url=? WHERE id=? AND guild_id=?",
        (name[:100], float(price), description[:1000], image_url[:500], product_id, interaction.guild_id)
    )
    await interaction.response.send_message("Product updated.", ephemeral=True)


@bot.tree.command(name="product_remove", description="Hide a product")
@app_commands.guild_only()
@app_commands.checks.has_permissions(administrator=True)
async def product_remove(interaction, product_id: int):
    await execute("UPDATE products SET active=0 WHERE id=? AND guild_id=?",
                  (product_id, interaction.guild_id))
    await interaction.response.send_message("Product hidden from the shop.", ephemeral=True)


@bot.tree.command(name="stock_add", description="Add digital stock (one item per line)")
@app_commands.guild_only()
@app_commands.checks.has_permissions(administrator=True)
async def stock_add(interaction, product_id: int, items: str):
    product = await get_product(product_id, interaction.guild_id)
    if not product:
        return await interaction.response.send_message("Product not found.", ephemeral=True)
    lines = [line.strip() for line in items.splitlines() if line.strip()]
    if not lines or len(lines) > 100:
        return await interaction.response.send_message("Enter 1–100 stock items, one per line.", ephemeral=True)
    await db.executemany("INSERT INTO stock(product_id,item,created_at) VALUES(?,?,?)",
                         [(product_id, x[:1000], now()) for x in lines])
    await db.commit()
    await interaction.response.send_message(f"Added {len(lines)} stock item(s).", ephemeral=True)


@bot.tree.command(name="stock_view", description="View available stock count")
@app_commands.guild_only()
@app_commands.checks.has_permissions(administrator=True)
async def stock_view(interaction, product_id: int):
    count = await stock_count(product_id)
    await interaction.response.send_message(f"Available stock: **{count}**", ephemeral=True)


@bot.tree.command(name="discount_create", description="Create a percentage discount code")
@app_commands.guild_only()
@app_commands.checks.has_permissions(administrator=True)
async def discount_create(interaction, code: str, percent: app_commands.Range[int, 1, 90],
                          max_uses: app_commands.Range[int, 0, 100000] = 0):
    code = code.upper().strip()
    if not code.replace("-", "").isalnum() or len(code) > 40:
        return await interaction.response.send_message("Use letters, numbers and hyphens only.", ephemeral=True)
    try:
        await execute("INSERT INTO discounts(code,percent,max_uses) VALUES(?,?,?)",
                      (code, percent, max_uses))
    except aiosqlite.IntegrityError:
        return await interaction.response.send_message("That code already exists.", ephemeral=True)
    await interaction.response.send_message(f"Discount `{code}` created: {percent}% off.", ephemeral=True)


@bot.tree.command(name="discount_remove", description="Disable a discount code")
@app_commands.guild_only()
@app_commands.checks.has_permissions(administrator=True)
async def discount_remove(interaction, code: str):
    await execute("UPDATE discounts SET active=0 WHERE code=?", (code.upper(),))
    await interaction.response.send_message("Discount disabled.", ephemeral=True)


@bot.tree.command(name="orders", description="View recent shop orders")
@app_commands.guild_only()
@app_commands.checks.has_permissions(administrator=True)
async def orders(interaction, limit: app_commands.Range[int, 1, 20] = 10):
    rows = await many(
        "SELECT id,user_id,total,status,created_at FROM orders WHERE guild_id=? ORDER BY id DESC LIMIT ?",
        (interaction.guild_id, limit)
    )
    body = "\n".join(
        f"`#{r[0]}` <@{r[1]}> — {cash(r[2])} — `{r[3]}` — {r[4][:10]}" for r in rows
    ) or "No orders yet."
    await interaction.response.send_message(view=layout("Recent orders", body), ephemeral=True)


@bot.tree.command(name="sales", description="View sales statistics")
@app_commands.guild_only()
@app_commands.checks.has_permissions(administrator=True)
async def sales(interaction):
    row = await one(
        """SELECT COUNT(*),COALESCE(SUM(total),0) FROM orders
        WHERE guild_id=? AND status='completed'""", (interaction.guild_id,)
    )
    pending = await one(
        "SELECT COUNT(*) FROM orders WHERE guild_id=? AND status IN ('awaiting_payment','payment_submitted')",
        (interaction.guild_id,)
    )
    reviews = await one("SELECT COUNT(*),AVG(rating) FROM reviews WHERE guild_id=?", (interaction.guild_id,))
    body = (
        f"**Completed orders:** {row[0]}\n**Completed revenue:** {cash(row[1])}\n"
        f"**Pending orders:** {pending[0]}\n**Reviews:** {reviews[0]}\n"
        f"**Average rating:** {f'{reviews[1]:.2f}/5' if reviews[1] else 'No reviews yet'}"
    )
    await interaction.response.send_message(view=layout("Shop analytics", body), ephemeral=True)


@bot.tree.command(name="refunds", description="View pending refund requests")
@app_commands.guild_only()
@app_commands.checks.has_permissions(administrator=True)
async def refunds(interaction):
    rows = await many(
        "SELECT id,order_id,user_id,reason FROM refunds WHERE status='pending' ORDER BY id DESC LIMIT 15"
    )
    body = "\n".join(f"`Refund {r[0]}` | Order `#{r[1]}` | <@{r[2]}> | {r[3]}" for r in rows) or "No pending refunds."
    await interaction.response.send_message(view=layout("Pending refunds", body), ephemeral=True)


@bot.tree.command(name="refund_review", description="Approve or reject a refund request")
@app_commands.guild_only()
@app_commands.checks.has_permissions(administrator=True)
async def refund_review(interaction, refund_id: int, approve: bool):
    row = await one("SELECT order_id,status FROM refunds WHERE id=?", (refund_id,))
    if not row or row[1] != "pending":
        return await interaction.response.send_message("Pending refund not found.", ephemeral=True)
    status = "approved" if approve else "rejected"
    await execute("UPDATE refunds SET status=?,staff_id=? WHERE id=?",
                  (status, interaction.user.id, refund_id))
    if approve:
        await execute("UPDATE orders SET status='refund_approved',updated_at=? WHERE id=?",
                      (now(), row[0]))
    await interaction.response.send_message(
        f"Refund request {status}. Process the actual payment refund manually with your provider."
    )


@bot.tree.command(name="review_publish", description="Publish recent customer reviews")
@app_commands.guild_only()
@app_commands.checks.has_permissions(administrator=True)
async def review_publish(interaction):
    rows = await many(
        "SELECT user_id,rating,comment,order_id FROM reviews WHERE guild_id=? ORDER BY id DESC LIMIT 10",
        (interaction.guild_id,)
    )
    body = "\n\n".join(f"**{r[1]}/5** — <@{r[0]}>\n{r[2] or 'No comment.'}\n-# Order #{r[3]}" for r in rows)
    await interaction.response.send_message(view=layout("Customer reviews", body or "No reviews yet."))


@bot.tree.command(name="order_lookup", description="Look up an order by ID")
@app_commands.guild_only()
@app_commands.checks.has_permissions(administrator=True)
async def order_lookup(interaction, order_id: int):
    row = await one("SELECT user_id,total,status,payment_reference,created_at FROM orders WHERE id=? AND guild_id=?",
                    (order_id, interaction.guild_id))
    if not row:
        return await interaction.response.send_message("Order not found.", ephemeral=True)
    items = await many("SELECT product_name,quantity,unit_price FROM order_items WHERE order_id=?", (order_id,))
    detail = "\n".join(f"{n} × {q} — {cash(p*q)}" for n,q,p in items)
    body = (f"**Buyer:** <@{row[0]}>\n**Total:** {cash(row[1])}\n**Status:** `{row[2]}`\n"
            f"**Payment ref:** `{row[3] or 'None'}`\n**Created:** {row[4]}\n\n{detail}")
    await interaction.response.send_message(view=layout(f"Order #{order_id}", body), ephemeral=True)


@bot.tree.command(name="shop_config", description="Show shop configuration")
@app_commands.guild_only()
@app_commands.checks.has_permissions(administrator=True)
async def shop_config(interaction):
    body = (
        f"**Shop:** {SHOP_NAME}\n**Currency:** `{CURRENCY}`\n"
        f"**Staff role:** `{STAFF_ROLE_ID or 'Administrators only'}`\n"
        f"**Order category:** `{ORDER_CATEGORY_ID or 'Not configured'}`\n"
        f"**Log channel:** `{LOG_CHANNEL_ID or 'Not configured'}`\n"
        f"**Stripe:** {'Configured' if STRIPE_SECRET_KEY else 'Not configured'}"
    )
    await interaction.response.send_message(view=layout("Configuration", body), ephemeral=True)



# -------------------------- EXTRA ADMIN COMMANDS --------------------------

def admin_only():
    return [app_commands.guild_only(), app_commands.checks.has_permissions(administrator=True)]


@bot.tree.command(name="product_list", description="List all products in your shop")
@app_commands.guild_only()
@app_commands.checks.has_permissions(administrator=True)
async def product_list(interaction):
    rows = await many("SELECT id,name,price,active FROM products WHERE guild_id=? ORDER BY id DESC LIMIT 25", (interaction.guild_id,))
    body = "\n".join(f"`#{r[0]}` **{r[1]}** — {cash(r[2])} — {'Active' if r[3] else 'Hidden'}" for r in rows) or "No products created yet."
    await interaction.response.send_message(view=layout("Product catalogue", body), ephemeral=True)


@bot.tree.command(name="product_restore", description="Restore a hidden product")
@app_commands.guild_only()
@app_commands.checks.has_permissions(administrator=True)
async def product_restore(interaction, product_id: int):
    cur = await db.execute("UPDATE products SET active=1 WHERE id=? AND guild_id=?", (product_id, interaction.guild_id))
    await db.commit()
    await interaction.response.send_message("Product restored." if cur.rowcount else "Product not found.", ephemeral=True)


@bot.tree.command(name="product_duplicate", description="Duplicate a product listing")
@app_commands.guild_only()
@app_commands.checks.has_permissions(administrator=True)
async def product_duplicate(interaction, product_id: int, new_name: app_commands.Range[str, 1, 100]):
    row = await one("SELECT description,price,image_url FROM products WHERE id=? AND guild_id=?", (product_id, interaction.guild_id))
    if not row:
        return await interaction.response.send_message("Product not found.", ephemeral=True)
    await execute("INSERT INTO products(guild_id,name,description,price,image_url,created_at) VALUES(?,?,?,?,?,?)", (interaction.guild_id, new_name, row[0], row[1], row[2], now()))
    await interaction.response.send_message(f"Created copy: **{new_name}**. Add stock separately.", ephemeral=True)


@bot.tree.command(name="stock_remove", description="Remove one available stock item by ID")
@app_commands.guild_only()
@app_commands.checks.has_permissions(administrator=True)
async def stock_remove(interaction, stock_id: int):
    cur = await db.execute("DELETE FROM stock WHERE id=? AND order_id IS NULL AND product_id IN (SELECT id FROM products WHERE guild_id=?)", (stock_id, interaction.guild_id))
    await db.commit()
    await interaction.response.send_message("Stock item removed." if cur.rowcount else "Available stock item not found.", ephemeral=True)


@bot.tree.command(name="stock_clear", description="Clear all available stock for a product")
@app_commands.guild_only()
@app_commands.checks.has_permissions(administrator=True)
async def stock_clear(interaction, product_id: int, confirm: bool):
    if not confirm:
        return await interaction.response.send_message("Set confirm to True to clear available stock.", ephemeral=True)
    cur = await db.execute("DELETE FROM stock WHERE product_id=? AND order_id IS NULL AND product_id IN (SELECT id FROM products WHERE guild_id=?)", (product_id, interaction.guild_id))
    await db.commit()
    await interaction.response.send_message(f"Removed {cur.rowcount} available stock item(s).", ephemeral=True)


@bot.tree.command(name="stock_report", description="Show stock levels for every product")
@app_commands.guild_only()
@app_commands.checks.has_permissions(administrator=True)
async def stock_report(interaction):
    rows = await many("SELECT id,name FROM products WHERE guild_id=? AND active=1 ORDER BY name", (interaction.guild_id,))
    lines = []
    for pid, name in rows[:25]:
        lines.append(f"**{name}** (`#{pid}`): {await stock_count(pid)}")
    await interaction.response.send_message(view=layout("Stock report", "\n".join(lines) or "No active products."), ephemeral=True)


@bot.tree.command(name="discount_list", description="List discount codes")
@app_commands.guild_only()
@app_commands.checks.has_permissions(administrator=True)
async def discount_list(interaction):
    rows = await many("SELECT code,percent,uses,max_uses,active FROM discounts ORDER BY code LIMIT 25")
    body = "\n".join(f"`{r[0]}` — {r[1]}% — uses {r[2]}/{r[3] or '∞'} — {'Active' if r[4] else 'Disabled'}" for r in rows) or "No discount codes."
    await interaction.response.send_message(view=layout("Discount codes", body), ephemeral=True)


@bot.tree.command(name="discount_edit", description="Change a discount percentage or usage limit")
@app_commands.guild_only()
@app_commands.checks.has_permissions(administrator=True)
async def discount_edit(interaction, code: str, percent: app_commands.Range[int, 1, 90], max_uses: app_commands.Range[int, 0, 100000] = 0):
    cur = await db.execute("UPDATE discounts SET percent=?,max_uses=?,active=1 WHERE code=?", (percent, max_uses, code.upper().strip()))
    await db.commit()
    await interaction.response.send_message("Discount updated." if cur.rowcount else "Discount code not found.", ephemeral=True)


@bot.tree.command(name="order_cancel", description="Cancel an order that has not been delivered")
@app_commands.guild_only()
@app_commands.checks.has_permissions(administrator=True)
async def order_cancel(interaction, order_id: int, reason: str = "Cancelled by staff"):
    row = await one("SELECT user_id,status FROM orders WHERE id=? AND guild_id=?", (order_id, interaction.guild_id))
    if not row:
        return await interaction.response.send_message("Order not found.", ephemeral=True)
    if row[1] in ("completed", "refund_approved", "cancelled"):
        return await interaction.response.send_message(f"This order cannot be cancelled (status: {row[1]}).", ephemeral=True)
    await execute("UPDATE orders SET status='cancelled',updated_at=? WHERE id=?", (now(), order_id))
    try:
        await (await bot.fetch_user(row[0])).send(f"Your order #{order_id} was cancelled. Reason: {reason[:300]}")
    except discord.HTTPException:
        pass
    await log(interaction.guild, f"Order #{order_id} cancelled by {interaction.user.mention}: {reason[:300]}")
    await interaction.response.send_message(f"Order #{order_id} cancelled.", ephemeral=True)


@bot.tree.command(name="order_search", description="Find a customer's recent orders")
@app_commands.guild_only()
@app_commands.checks.has_permissions(administrator=True)
async def order_search(interaction, customer: discord.User):
    rows = await many("SELECT id,total,status,created_at FROM orders WHERE guild_id=? AND user_id=? ORDER BY id DESC LIMIT 15", (interaction.guild_id, customer.id))
    body = "\n".join(f"`#{r[0]}` — {cash(r[1])} — `{r[2]}` — {r[3][:10]}" for r in rows) or "No orders found for this customer."
    await interaction.response.send_message(view=layout(f"Orders for {customer}", body), ephemeral=True)


@bot.tree.command(name="customer_summary", description="View a customer's shop activity")
@app_commands.guild_only()
@app_commands.checks.has_permissions(administrator=True)
async def customer_summary(interaction, customer: discord.User):
    row = await one("SELECT COUNT(*),COALESCE(SUM(total),0) FROM orders WHERE guild_id=? AND user_id=? AND status='completed'", (interaction.guild_id, customer.id))
    pending = await one("SELECT COUNT(*) FROM orders WHERE guild_id=? AND user_id=? AND status IN ('awaiting_payment','payment_submitted')", (interaction.guild_id, customer.id))
    reviews = await one("SELECT COUNT(*),AVG(rating) FROM reviews WHERE guild_id=? AND user_id=?", (interaction.guild_id, customer.id))
    body = f"**Completed orders:** {row[0]}\n**Total spent:** {cash(row[1])}\n**Pending orders:** {pending[0]}\n**Reviews:** {reviews[0]}\n**Average rating:** {f'{reviews[1]:.1f}/5' if reviews[1] else 'None'}"
    await interaction.response.send_message(view=layout(f"Customer: {customer}", body), ephemeral=True)


@bot.tree.command(name="review_list", description="View recent customer reviews privately")
@app_commands.guild_only()
@app_commands.checks.has_permissions(administrator=True)
async def review_list(interaction, limit: app_commands.Range[int, 1, 20] = 10):
    rows = await many("SELECT user_id,rating,comment,order_id FROM reviews WHERE guild_id=? ORDER BY id DESC LIMIT ?", (interaction.guild_id, limit))
    body = "\n\n".join(f"**{r[1]}/5** by <@{r[0]}> — order `#{r[3]}`\n{r[2] or 'No comment'}" for r in rows) or "No reviews yet."
    await interaction.response.send_message(view=layout("Recent reviews", body), ephemeral=True)


@bot.tree.command(name="review_delete", description="Remove a customer review")
@app_commands.guild_only()
@app_commands.checks.has_permissions(administrator=True)
async def review_delete(interaction, order_id: int):
    cur = await db.execute("DELETE FROM reviews WHERE order_id=? AND guild_id=?", (order_id, interaction.guild_id))
    await db.commit()
    await interaction.response.send_message("Review deleted." if cur.rowcount else "Review not found.", ephemeral=True)


@bot.tree.command(name="shop_overview", description="Show a detailed shop overview")
@app_commands.guild_only()
@app_commands.checks.has_permissions(administrator=True)
async def shop_overview(interaction):
    products = await one("SELECT COUNT(*) FROM products WHERE guild_id=? AND active=1", (interaction.guild_id,))
    stock = await one("SELECT COUNT(*) FROM stock s JOIN products p ON p.id=s.product_id WHERE p.guild_id=? AND s.order_id IS NULL", (interaction.guild_id,))
    orders_row = await one("SELECT COUNT(*),COALESCE(SUM(total),0) FROM orders WHERE guild_id=? AND status='completed'", (interaction.guild_id,))
    pending = await one("SELECT COUNT(*) FROM orders WHERE guild_id=? AND status IN ('awaiting_payment','payment_submitted')", (interaction.guild_id,))
    body = f"**Active products:** {products[0]}\n**Available stock units:** {stock[0]}\n**Completed orders:** {orders_row[0]}\n**Revenue:** {cash(orders_row[1])}\n**Pending orders:** {pending[0]}"
    await interaction.response.send_message(view=layout("Shop overview", body), ephemeral=True)


@bot.tree.command(name="top_products", description="Show best-selling products")
@app_commands.guild_only()
@app_commands.checks.has_permissions(administrator=True)
async def top_products(interaction):
    rows = await many("SELECT product_name,SUM(quantity),SUM(quantity*unit_price) FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE o.guild_id=? AND o.status='completed' GROUP BY oi.product_id,product_name ORDER BY SUM(quantity) DESC LIMIT 10", (interaction.guild_id,))
    body = "\n".join(f"**{r[0]}** — {r[1]} sold — {cash(r[2])}" for r in rows) or "No completed sales yet."
    await interaction.response.send_message(view=layout("Top products", body), ephemeral=True)


@bot.tree.command(name="orders_pending", description="List orders waiting for payment or review")
@app_commands.guild_only()
@app_commands.checks.has_permissions(administrator=True)
async def orders_pending(interaction):
    rows = await many("SELECT id,user_id,total,status FROM orders WHERE guild_id=? AND status IN ('awaiting_payment','payment_submitted') ORDER BY id DESC LIMIT 20", (interaction.guild_id,))
    body = "\n".join(f"`#{r[0]}` <@{r[1]}> — {cash(r[2])} — `{r[3]}`" for r in rows) or "No pending orders."
    await interaction.response.send_message(view=layout("Pending orders", body), ephemeral=True)


@bot.tree.command(name="orders_export", description="Export order summary as CSV")
@app_commands.guild_only()
@app_commands.checks.has_permissions(administrator=True)
async def orders_export(interaction):
    import csv, io
    rows = await many("SELECT id,user_id,total,status,created_at FROM orders WHERE guild_id=? ORDER BY id DESC LIMIT 500", (interaction.guild_id,))
    buffer = io.StringIO()
    writer = csv.writer(buffer)
    writer.writerow(["order_id", "user_id", "total", "status", "created_at"])
    writer.writerows(rows)
    file = discord.File(fp=io.BytesIO(buffer.getvalue().encode("utf-8")), filename="kane_orders.csv")
    await interaction.response.send_message("Order export (up to 500 latest orders):", file=file, ephemeral=True)


@bot.tree.command(name="shop_help", description="Show all Kane Bot shop commands")
@app_commands.guild_only()
@app_commands.checks.has_permissions(administrator=True)
async def shop_help(interaction):
    groups = {
        "Shop": "/setup_shop, /shop_config, /shop_overview, /shop_help",
        "Products": "/product_add, /product_edit, /product_remove, /product_restore, /product_duplicate, /product_list",
        "Stock": "/stock_add, /stock_view, /stock_remove, /stock_clear, /stock_report",
        "Orders": "/orders, /orders_pending, /order_lookup, /order_search, /order_cancel, /orders_export",
        "Discounts": "/discount_create, /discount_edit, /discount_remove, /discount_list",
        "Customers & Reviews": "/customer_summary, /review_list, /review_publish, /review_delete",
        "Analytics & Refunds": "/sales, /top_products, /refunds, /refund_review"
    }
    body = "\n\n".join(f"**{name}**\n{commands}" for name, commands in groups.items())
    await interaction.response.send_message(view=layout("Kane Bot commands", body), ephemeral=True)


@bot.tree.error
async def command_error(interaction, error):
    print("Command error:", repr(error))
    msg = "Something went wrong. Check the bot console for details."
    if isinstance(error, app_commands.MissingPermissions):
        msg = "Administrator permission required."
    try:
        if interaction.response.is_done():
            await interaction.followup.send(msg, ephemeral=True)
        else:
            await interaction.response.send_message(msg, ephemeral=True)
    except discord.HTTPException:
        pass


async def main():
    if not TOKEN or TOKEN == "PASTE_BOT_TOKEN_HERE":
        raise RuntimeError("Set DISCORD_TOKEN in your environment or edit TOKEN in the file.")
    await init_db()
    async with bot:
        await bot.start(TOKEN)


if __name__ == "__main__":
    asyncio.run(main())
