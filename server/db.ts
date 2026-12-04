import Database from 'better-sqlite3';
import path from 'path';

export const DB_FILENAME = path.basename(process.env.SHOP_DATABASE || 'blank_store.sqlite3');
export const DB_PATH = path.resolve(process.cwd(), DB_FILENAME);

export const db = new Database(DB_PATH);

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

export const GUILD_ID = process.env.GUILD_ID || '782345721621119007';
export const SHOP_NAME = process.env.SHOP_NAME || 'BLANK STORE';
export const SHOP_CURRENCY = process.env.SHOP_CURRENCY || '$';

export const ALL_PERMISSIONS = [
  'manage_products',
  'manage_stock',
  'manage_orders',
  'view_revenue',
  'manage_admins',
  'manage_users',
] as const;

export type AdminPermission = (typeof ALL_PERMISSIONS)[number];

export function nowIso(): string {
  return new Date().toISOString();
}

export function initDatabase(): void {
  db.exec(`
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
  `);

  try {
    db.exec("ALTER TABLE products ADD COLUMN delivery_type TEXT NOT NULL DEFAULT 'automatic'");
  } catch {
    // Column already exists
  }

  try {
    db.exec('ALTER TABLE products ADD COLUMN manual_stock INTEGER NOT NULL DEFAULT 0');
  } catch {
    // Column already exists
  }

  try {
    db.exec('ALTER TABLE orders ADD COLUMN receipt_posted INTEGER DEFAULT 0');
  } catch {
    // Column already exists
  }

  seedInitialSettings();
  seedInitialCatalogue();
}

function seedInitialSettings(): void {
  const upsertDefault = db.prepare(
    'INSERT OR IGNORE INTO shop_settings (key, value) VALUES (?, ?)'
  );
  upsertDefault.run('shop_name', SHOP_NAME);
  upsertDefault.run('logo_url', '/src/assets/images/product_digital_key_1796314950779.jpg');
  upsertDefault.run('currency', SHOP_CURRENCY);
  upsertDefault.run(
    'payment_instructions',
    process.env.PAYMENT_INSTRUCTIONS ||
      'Contact staff for payment instructions, then submit your payment reference.'
  );
  upsertDefault.run('owner_discord_id', (process.env.OWNER_DISCORD_ID || '').trim());
  upsertDefault.run('ltc_address', (process.env.LTC_ADDRESS || '').trim());
  upsertDefault.run('btc_address', (process.env.BTC_ADDRESS || '').trim());
  upsertDefault.run('eth_address', (process.env.ETH_ADDRESS || '').trim());
  upsertDefault.run('sol_address', (process.env.SOL_ADDRESS || '').trim());
  upsertDefault.run('stripe_secret_key', (process.env.STRIPE_SECRET_KEY || '').trim());
  upsertDefault.run('stripe_publishable_key', (process.env.STRIPE_PUBLISHABLE_KEY || '').trim());
  upsertDefault.run('stripe_webhook_secret', (process.env.STRIPE_WEBHOOK_SECRET || '').trim());
  upsertDefault.run('stripe_currency', (process.env.STRIPE_CURRENCY || 'usd').trim().toLowerCase() || 'usd');
  upsertDefault.run('discord_guild_id', (process.env.GUILD_ID || '').trim());
  upsertDefault.run('discord_staff_role_id', (process.env.STAFF_ROLE_ID || '').trim());
  upsertDefault.run('discord_verified_role_id', (process.env.VERIFIED_ROLE_ID || '').trim());
  upsertDefault.run('discord_unverified_role_id', (process.env.UNVERIFIED_ROLE_ID || '').trim());
  upsertDefault.run('discord_verify_channel_id', (process.env.VERIFY_CHANNEL_ID || '').trim());
  upsertDefault.run('discord_order_category_id', (process.env.ORDER_CATEGORY_ID || '').trim());
  upsertDefault.run('discord_log_channel_id', (process.env.LOG_CHANNEL_ID || '').trim());
  upsertDefault.run('bot_restart_requested_at', '');
}

function normalizeStripeCurrency(raw: string | undefined): string {
  const cleaned = (raw || '').trim().toLowerCase();
  return /^[a-z]{3}$/.test(cleaned) ? cleaned : 'usd';
}

export function getStripeSecrets(): {
  secretKey: string;
  publishableKey: string;
  webhookSecret: string;
  currency: string;
} {
  const rows = db.prepare('SELECT key, value FROM shop_settings').all() as Array<{
    key: string;
    value: string;
  }>;
  const map = new Map(rows.map((r) => [r.key, r.value]));
  const rawSecret = (map.get('stripe_secret_key') || process.env.STRIPE_SECRET_KEY || '').trim();
  const secretKey =
    rawSecret && rawSecret !== 'PASTE_STRIPE_SECRET_KEY_HERE' ? rawSecret : '';
  const publishableKey = (
    map.get('stripe_publishable_key') ||
    process.env.STRIPE_PUBLISHABLE_KEY ||
    ''
  ).trim();
  const rawWh = (map.get('stripe_webhook_secret') || process.env.STRIPE_WEBHOOK_SECRET || '').trim();
  const webhookSecret = rawWh && rawWh !== 'PASTE_STRIPE_WEBHOOK_SECRET_HERE' ? rawWh : '';
  const currency = normalizeStripeCurrency(
    map.get('stripe_currency') || process.env.STRIPE_CURRENCY
  );
  return { secretKey, publishableKey, webhookSecret, currency };
}

export function getShopSettings(): {
  shopName: string;
  logoUrl: string;
  currency: string;
  paymentInstructions: string;
  ownerDiscordId: string;
  cryptoAddresses: {
    LTC: string;
    BTC: string;
    ETH: string;
    SOL: string;
  };
  stripeEnabled: boolean;
  stripePublishableKey: string;
  stripeCurrency: string;
} {
  const rows = db.prepare('SELECT key, value FROM shop_settings').all() as Array<{
    key: string;
    value: string;
  }>;
  const map = new Map(rows.map((r) => [r.key, r.value]));
  const stripe = getStripeSecrets();
  return {
    shopName: map.get('shop_name') || SHOP_NAME,
    logoUrl: map.get('logo_url') || '',
    currency: map.get('currency') || SHOP_CURRENCY,
    paymentInstructions:
      map.get('payment_instructions') ||
      'Contact staff for payment instructions, then submit your payment reference.',
    ownerDiscordId: map.get('owner_discord_id') || (process.env.OWNER_DISCORD_ID || '').trim(),
    cryptoAddresses: {
      LTC: (map.get('ltc_address') || process.env.LTC_ADDRESS || '').trim(),
      BTC: (map.get('btc_address') || process.env.BTC_ADDRESS || '').trim(),
      ETH: (map.get('eth_address') || process.env.ETH_ADDRESS || '').trim(),
      SOL: (map.get('sol_address') || process.env.SOL_ADDRESS || '').trim(),
    },
    stripeEnabled: Boolean(stripe.secretKey),
    stripePublishableKey: stripe.publishableKey,
    stripeCurrency: stripe.currency,
  };
}

export interface RuntimeBotConfig {
  shopName: string;
  currency: string;
  paymentInstructions: string;
  ownerDiscordId: string;
  ltcAddress: string;
  btcAddress: string;
  ethAddress: string;
  solAddress: string;
  stripePublishableKey: string;
  stripeCurrency: string;
  stripeSecretConfigured: boolean;
  stripeSecretHint: string;
  stripeWebhookConfigured: boolean;
  stripeWebhookHint: string;
  guildId: string;
  staffRoleId: string;
  verifiedRoleId: string;
  unverifiedRoleId: string;
  verifyChannelId: string;
  orderCategoryId: string;
  logChannelId: string;
  botToken: string;
  botTokenConfigured: boolean;
  botTokenHint: string;
  botRestartRequestedAt: string;
}

export function getRuntimeBotConfig(): RuntimeBotConfig {
  const rows = db.prepare('SELECT key, value FROM shop_settings').all() as Array<{
    key: string;
    value: string;
  }>;
  const map = new Map(rows.map((r) => [r.key, r.value]));

  const rawToken = (map.get('discord_token') || process.env.DISCORD_TOKEN || '').trim();
  const botTokenConfigured = Boolean(rawToken && rawToken !== 'PASTE_BOT_TOKEN_HERE');
  const botTokenHint = botTokenConfigured
    ? `Configured (ends in ...${rawToken.slice(-4)})`
    : 'Not configured';

  const stripe = getStripeSecrets();
  const stripeSecretConfigured = Boolean(stripe.secretKey);
  const stripeSecretHint = stripeSecretConfigured
    ? `Configured (ends in ...${stripe.secretKey.slice(-4)})`
    : 'Not configured';
  const stripeWebhookConfigured = Boolean(stripe.webhookSecret);
  const stripeWebhookHint = stripeWebhookConfigured
    ? `Configured (ends in ...${stripe.webhookSecret.slice(-4)})`
    : 'Optional · Not configured';

  return {
    shopName: map.get('shop_name') || process.env.SHOP_NAME || SHOP_NAME,
    currency: map.get('currency') || process.env.SHOP_CURRENCY || SHOP_CURRENCY,
    paymentInstructions:
      map.get('payment_instructions') ||
      process.env.PAYMENT_INSTRUCTIONS ||
      'Contact staff for payment instructions, then submit your payment reference.',
    ownerDiscordId: (map.get('owner_discord_id') || process.env.OWNER_DISCORD_ID || '').trim(),
    ltcAddress: (map.get('ltc_address') || process.env.LTC_ADDRESS || '').trim(),
    btcAddress: (map.get('btc_address') || process.env.BTC_ADDRESS || '').trim(),
    ethAddress: (map.get('eth_address') || process.env.ETH_ADDRESS || '').trim(),
    solAddress: (map.get('sol_address') || process.env.SOL_ADDRESS || '').trim(),
    stripePublishableKey: stripe.publishableKey,
    stripeCurrency: stripe.currency,
    stripeSecretConfigured,
    stripeSecretHint,
    stripeWebhookConfigured,
    stripeWebhookHint,
    guildId: (map.get('discord_guild_id') || process.env.GUILD_ID || '').trim(),
    staffRoleId: (map.get('discord_staff_role_id') || process.env.STAFF_ROLE_ID || '').trim(),
    verifiedRoleId: (map.get('discord_verified_role_id') || process.env.VERIFIED_ROLE_ID || '').trim(),
    unverifiedRoleId: (map.get('discord_unverified_role_id') || process.env.UNVERIFIED_ROLE_ID || '').trim(),
    verifyChannelId: (map.get('discord_verify_channel_id') || process.env.VERIFY_CHANNEL_ID || '').trim(),
    orderCategoryId: (map.get('discord_order_category_id') || process.env.ORDER_CATEGORY_ID || '').trim(),
    logChannelId: (map.get('discord_log_channel_id') || process.env.LOG_CHANNEL_ID || '').trim(),
    botToken: botTokenConfigured ? rawToken : '',
    botTokenConfigured,
    botTokenHint,
    botRestartRequestedAt: map.get('bot_restart_requested_at') || '',
  };
}

function seedInitialCatalogue(): void {
  const existingCount = db
    .prepare('SELECT COUNT(*) as cnt FROM products')
    .get() as { cnt: number };

  if (existingCount.cnt > 0) {
    return;
  }

  const created = nowIso();
  const initialProducts = [
    {
      name: 'CapCut Pro Lifetime',
      description:
        'CapCut Pro access with premium editing tools, AI features and watermark-free exports. Non-Full Access account; do not change the login details.',
      price: 0.55,
      category: 'Streaming & Apps',
      delivery_type: 'automatic',
      manual_stock: 0,
      image_url: '/src/assets/images/product_digital_key_1796314950779.jpg',
    },
    {
      name: 'Netflix Premium 4K Key',
      description:
        'Subscription redemption key with instant delivery. Includes support and replacement for eligible activation issues. Confirm the subscription duration shown at redemption.',
      price: 0.4,
      category: 'Streaming & Apps',
      delivery_type: 'automatic',
      manual_stock: 0,
      image_url: '/src/assets/images/product_digital_key_1796314950779.jpg',
    },
    {
      name: 'Spotify Premium Autopay',
      description:
        'Premium account with full access and autopay. Includes a 7-day warranty and support for eligible issues.',
      price: 2.01,
      category: 'Streaming & Apps',
      delivery_type: 'automatic',
      manual_stock: 0,
      image_url: '/src/assets/images/product_digital_key_1796314950779.jpg',
    },
    {
      name: 'Discord 2020 Aged Account',
      description:
        'Aged Discord account listing. Account access and promotional eligibility may vary. No-ban guarantees cannot be assured.',
      price: 0.68,
      category: 'Aged Accounts',
      delivery_type: 'automatic',
      manual_stock: 0,
      image_url: '/src/assets/images/product_digital_key_1796314950779.jpg',
    },
    {
      name: 'Discord OWO Subscription - 1 Month',
      description: 'OWO subscription for 1 month. Listed stock: 12 months.',
      price: 0.24,
      category: 'Subscriptions & Currency',
      delivery_type: 'manual',
      manual_stock: 0,
      image_url: '/src/assets/images/product_digital_key_1796314950779.jpg',
    },
    {
      name: 'Discord Server Boosts - 14x / 1 Month',
      description: 'Package includes 14 server boosts for 1 month. Listed stock: 320 boosts.',
      price: 2.0,
      category: 'Server Boosts',
      delivery_type: 'manual',
      manual_stock: 0,
      image_url: '/src/assets/images/product_digital_key_1796314950779.jpg',
    },
    {
      name: '2023 Aged Account [Full Access]',
      description:
        'Email access [FirstMails]. No 2FA is listed. Clean registration history. Nitro redemption eligibility for 1-month or 3-month offers depends on Discord current eligibility rules. Instant delivery.',
      price: 0.35,
      category: 'Aged Accounts',
      delivery_type: 'automatic',
      manual_stock: 0,
      image_url: '/src/assets/images/product_digital_key_1796314950779.jpg',
    },
    {
      name: '2022 Aged Account [Full Access]',
      description:
        'Email access [FirstMails]. No 2FA is listed. Clean registration history. Nitro redemption eligibility for 1-month or 3-month offers depends on Discord current eligibility rules. Instant delivery.',
      price: 0.44,
      category: 'Aged Accounts',
      delivery_type: 'automatic',
      manual_stock: 0,
      image_url: '/src/assets/images/product_digital_key_1796314950779.jpg',
    },
    {
      name: '2021 Aged Account [Full Access]',
      description:
        'Email access [FirstMails]. No 2FA is listed. Clean registration history. Nitro redemption eligibility for 1-month or 3-month offers depends on Discord current eligibility rules. Instant delivery.',
      price: 0.52,
      category: 'Aged Accounts',
      delivery_type: 'automatic',
      manual_stock: 0,
      image_url: '/src/assets/images/product_digital_key_1796314950779.jpg',
    },
    {
      name: '2019 Aged Account [Full Access]',
      description:
        'Email access [FirstMails]. No 2FA is listed. Clean registration history. Nitro redemption eligibility for 1-month or 3-month offers depends on Discord current eligibility rules. Instant delivery.',
      price: 0.77,
      category: 'Aged Accounts',
      delivery_type: 'automatic',
      manual_stock: 0,
      image_url: '/src/assets/images/product_digital_key_1796314950779.jpg',
    },
    {
      name: '2018 Aged Account [Full Access]',
      description:
        'Email access [FirstMails]. No 2FA is listed. Clean registration history. Nitro redemption eligibility for 1-month or 3-month offers depends on Discord current eligibility rules. Instant delivery.',
      price: 1.0,
      category: 'Aged Accounts',
      delivery_type: 'automatic',
      manual_stock: 0,
      image_url: '/src/assets/images/product_digital_key_1796314950779.jpg',
    },
  ];

  const insertProduct = db.prepare(`
    INSERT INTO products (guild_id, name, description, price, image_url, category, delivery_type, manual_stock, active, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
  `);

  const insertMany = db.transaction(() => {
    for (const p of initialProducts) {
      insertProduct.run(
        GUILD_ID,
        p.name,
        p.description,
        p.price,
        p.image_url,
        p.category,
        p.delivery_type,
        p.manual_stock,
        created
      );
    }
  });

  insertMany();
}

export function logSecurityEvent(
  actor: string,
  actorType: 'customer' | 'admin' | 'system',
  action: string,
  details: string,
  ipAddress = ''
): void {
  try {
    db.prepare(`
      INSERT INTO security_audit_logs (actor, actor_type, action, details, ip_address, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(
      actor.slice(0, 120),
      actorType,
      action.slice(0, 120),
      details.slice(0, 500),
      ipAddress.slice(0, 80),
      nowIso()
    );
  } catch {
    // Non-blocking audit log write
  }
}
