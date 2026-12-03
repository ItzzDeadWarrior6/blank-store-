# KANE BOT

A Discord digital-goods shop bot built with discord.py 2.7.1, SQLite, and Discord Components V2.

## Features
- Borderless Components V2 catalogue and product cards
- Product descriptions, images, pricing, and stock counts
- Cart, buy-now, checkout, and percentage discount codes
- Private order channels and customer order history
- Staff payment-reference review and digital stock delivery
- Refund requests, customer reviews, and sales analytics
- CSV order export and customer/order lookup
- SQLite persistence

## All slash commands

**Shop:** `/setup_shop`, `/shop_config`, `/shop_overview`, `/shop_help`

**Products:** `/product_add`, `/product_edit`, `/product_remove`, `/product_restore`, `/product_duplicate`, `/product_list`

**Stock:** `/stock_add`, `/stock_view`, `/stock_remove`, `/stock_clear`, `/stock_report`

**Orders:** `/orders`, `/orders_pending`, `/order_lookup`, `/order_search`, `/order_cancel`, `/orders_export`

**Discounts:** `/discount_create`, `/discount_edit`, `/discount_remove`, `/discount_list`

**Customers and reviews:** `/customer_summary`, `/review_list`, `/review_publish`, `/review_delete`

**Analytics and refunds:** `/sales`, `/top_products`, `/refunds`, `/refund_review`

## Install
Python 3.11+ is recommended.

```bash
python -m pip install -r requirements.txt
```

Set the bot token as an environment variable:

```bash
export DISCORD_TOKEN="YOUR_BOT_TOKEN"
```

On Windows PowerShell:

```powershell
$env:DISCORD_TOKEN="YOUR_BOT_TOKEN"
```

Run:

```bash
python bot.py
```

## Discord setup
1. Create a bot in the Discord Developer Portal.
2. Invite it with the `bot` and `applications.commands` scopes.
3. Enable the Server Members Intent if your server configuration requires it.
4. Give it View Channels, Send Messages, Read Message History, Manage Channels, and Manage Roles only if your setup requires them.
5. Set `STAFF_ROLE_ID`, `ORDER_CATEGORY_ID`, `LOG_CHANNEL_ID`, and optionally `GUILD_ID` as environment variables.
6. Start the bot and run `/setup_shop`.

## Payment notes
Payment verification is manual: staff must independently confirm the payment before approving delivery. A payment reference is not proof of payment. Refund requests are tracked, but actual refunds must be processed manually through the payment provider. No automatic Stripe, crypto, or bank-transfer processing is included.

Keep your bot token and digital stock private. Back up `kane_shop.sqlite3` regularly and test the bot in a private server before using it for real orders.
