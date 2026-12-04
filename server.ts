import 'dotenv/config';
import crypto from 'crypto';
import express from 'express';
import rateLimit from 'express-rate-limit';
import fs from 'fs';
import helmet from 'helmet';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import {
  ALL_PERMISSIONS,
  type AdminPermission,
  db,
  getRuntimeBotConfig,
  getShopSettings,
  getStripeSecrets,
  GUILD_ID,
  initDatabase,
  logSecurityEvent,
  nowIso,
  SHOP_CURRENCY,
  SHOP_NAME,
} from './server/db.ts';
import {
  applyUnverifiedRoleLockdown,
  createManualTicketChannel,
  postLogEmbed,
  sendDiscordDM,
} from './server/discord.ts';
import {
  type AuthedRequest,
  checkLoginLockout,
  clearFailedLogin,
  hashPassword,
  issueSessionToken,
  recordFailedLogin,
  requireAdmin,
  requireCustomer,
  revokeSessionToken,
  safeCompareStrings,
  sanitizeImageUrl,
  saveValidatedImageUpload,
  verifyPassword,
} from './server/security.ts';

const rawPort = Number(process.env.PORT || process.env.SERVER_PORT || 3000);
const PORT = Number.isInteger(rawPort) && rawPort >= 1 && rawPort <= 65535 ? rawPort : 3000;
const MAX_CART_QUANTITY = 25;
const UPLOADS_DIR = path.resolve(process.cwd(), 'uploads');
const BACKUPS_DIR = path.resolve(process.cwd(), 'backups');
const ENV_FILE_PATH = path.resolve(process.cwd(), '.env');

initDatabase();

const app = express();
app.set('trust proxy', 1);

// Z+ Security Headers (iframe-compatible CSP, strict MIME/referrer/permissions policies)
app.use(
  helmet({
    frameguard: false,
    crossOriginEmbedderPolicy: false,
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", "'unsafe-inline'", "'unsafe-eval'"],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
        imgSrc: ["'self'", 'data:', 'https:'],
        connectSrc: ["'self'", 'ws:', 'wss:'],
        frameAncestors: ["'self'", 'https://aistudio.google.com', 'https://*.google.com'],
      },
    },
    referrerPolicy: { policy: 'no-referrer' },
  })
);

app.use((_req, res, next) => {
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
});

const apiLimiter = rateLimit({
  windowMs: 5 * 60 * 1000,
  max: 400,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Rate limit exceeded. Please slow down.' },
});

// Stripe Webhook MUST receive exact raw bytes before express.json() parses request bodies
app.post(
  '/api/webhooks/stripe',
  apiLimiter,
  express.raw({ type: 'application/json', limit: '2mb' }),
  async (req, res) => {
    const { webhookSecret } = getStripeSecrets();
    if (!webhookSecret) {
      res.status(400).json({ error: 'Stripe webhook secret is not configured.' });
      return;
    }
    const sigHeader = String(req.headers['stripe-signature'] || '');
    const rawBuffer = Buffer.isBuffer(req.body) ? req.body : Buffer.from('');
    if (!rawBuffer.length || !verifyStripeWebhookSignature(rawBuffer, sigHeader, webhookSecret)) {
      res.status(400).json({ error: 'Invalid Stripe webhook signature.' });
      return;
    }

    let event: { type?: string; data?: { object?: Record<string, unknown> } } = {};
    try {
      event = JSON.parse(rawBuffer.toString('utf8'));
    } catch {
      res.status(400).json({ error: 'Malformed webhook JSON payload.' });
      return;
    }

    if (
      event.type === 'checkout.session.completed' ||
      event.type === 'checkout.session.async_payment_succeeded'
    ) {
      const sessionObj = event.data?.object || {};
      const paymentStatus = String(sessionObj.payment_status || '').toLowerCase();
      if (paymentStatus === 'paid') {
        const meta = (sessionObj.metadata || {}) as Record<string, unknown>;
        const sessionId = String(sessionObj.id || '').trim();
        let orderId = Number(meta.order_id || sessionObj.client_reference_id || 0);
        if (!Number.isInteger(orderId) || orderId <= 0) {
          if (sessionId) {
            const found = db
              .prepare('SELECT id FROM orders WHERE stripe_session_id = ?')
              .get(sessionId) as { id: number } | undefined;
            if (found) orderId = found.id;
          }
        }
        if (Number.isInteger(orderId) && orderId > 0) {
          const paymentRef = String(sessionObj.payment_intent || sessionId || 'STRIPE_PAID').slice(0, 180);
          const result = await fulfillOrderById(
            orderId,
            'Stripe Webhook',
            'system',
            paymentRef,
            getClientIp(req)
          );
          if (!result.ok && !result.alreadyCompleted) {
            logSecurityEvent(
              'Stripe Webhook',
              'system',
              'STRIPE_FULFILL_WARN',
              `Webhook paid order #${orderId} failed delivery: ${result.error}`,
              getClientIp(req)
            );
          }
        }
      }
    }

    res.json({ received: true });
  }
);

app.use(express.json({ limit: '4mb' }));

app.use(
  '/uploads',
  express.static(UPLOADS_DIR, {
    setHeaders: (res) => {
      res.setHeader('X-Content-Type-Options', 'nosniff');
    },
  })
);

const authLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many authentication attempts. Please wait a few minutes.' },
});

app.use('/api/auth', authLimiter);
app.use('/api', apiLimiter);

function getClientIp(req: express.Request): string {
  return (req.ip || req.socket.remoteAddress || 'unknown').slice(0, 80);
}

function normalizeDeliveryType(raw: unknown): 'automatic' | 'manual' {
  return typeof raw === 'string' && raw.trim().toLowerCase() === 'manual' ? 'manual' : 'automatic';
}

function buildManualDeliveryNote(ownerDiscordId: string): string {
  const ownerLabel = ownerDiscordId ? `Owner ID (${ownerDiscordId})` : 'the Shop Owner';
  return `Download your invoice (PNG receipt) from Orders & Bills and DM ${ownerLabel} with the invoice so we can deliver your product directly to your account.`;
}

const ZERO_DECIMAL_CURRENCIES = new Set([
  'bif', 'clp', 'djf', 'gnf', 'jpy', 'kmf', 'krw', 'mga', 'pyg', 'rwf', 'ugx', 'vnd', 'vuv', 'xaf', 'xof', 'xpf',
]);

function getPublicOrigin(req: express.Request): string {
  const rawProto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http')
    .split(',')[0]
    .trim()
    .toLowerCase();
  const proto = rawProto === 'https' ? 'https' : 'http';
  const rawHost = String(req.headers['x-forwarded-host'] || req.headers.host || `localhost:${PORT}`)
    .split(',')[0]
    .trim();
  const safeHost = /^[a-zA-Z0-9._:-]+$/.test(rawHost) ? rawHost : `localhost:${PORT}`;
  return `${proto}://${safeHost}`;
}

function verifyStripeWebhookSignature(
  rawBody: Buffer,
  sigHeader: string,
  secret: string
): boolean {
  if (!sigHeader || !secret) return false;
  const parts = sigHeader.split(',').map((p) => p.trim());
  let timestamp = '';
  const signatures: string[] = [];
  for (const part of parts) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    const k = part.slice(0, eq).trim();
    const v = part.slice(eq + 1).trim();
    if (k === 't') timestamp = v;
    else if (k === 'v1' && v) signatures.push(v);
  }
  if (!/^\d+$/.test(timestamp) || signatures.length === 0) return false;
  const tsNum = Number(timestamp);
  const nowSec = Math.floor(Date.now() / 1000);
  if (Math.abs(nowSec - tsNum) > 300) return false;

  const signedPayload = Buffer.concat([
    Buffer.from(`${timestamp}.`, 'utf8'),
    rawBody,
  ]);
  const expectedHex = crypto
    .createHmac('sha256', secret)
    .update(signedPayload)
    .digest('hex');

  return signatures.some((sig) => {
    if (!/^[a-fA-F0-9]{64}$/.test(sig)) return false;
    return safeCompareStrings(expectedHex, sig.toLowerCase());
  });
}

async function createStripeCheckoutSession(params: {
  secretKey: string;
  currency: string;
  origin: string;
  orderId: number;
  shopName: string;
  customerUsername: string;
  total: number;
  itemsSummary: string;
}): Promise<{ sessionId: string; checkoutUrl: string }> {
  const unitMultiplier = ZERO_DECIMAL_CURRENCIES.has(params.currency.toLowerCase()) ? 1 : 100;
  const unitAmount = Math.round(params.total * unitMultiplier);
  if (unitAmount <= 0) {
    throw new Error('Stripe Checkout requires an order total greater than 0.');
  }

  const form = new URLSearchParams();
  form.set('mode', 'payment');
  form.set('payment_method_types[0]', 'card');
  form.set(
    'success_url',
    `${params.origin}/?stripe_success=1&order_id=${params.orderId}&session_id={CHECKOUT_SESSION_ID}`
  );
  form.set('cancel_url', `${params.origin}/?stripe_cancel=1&order_id=${params.orderId}`);
  form.set('client_reference_id', String(params.orderId));
  form.set('metadata[order_id]', String(params.orderId));
  form.set('metadata[customer_username]', params.customerUsername.slice(0, 100));
  form.set('line_items[0][quantity]', '1');
  form.set('line_items[0][price_data][currency]', params.currency.toLowerCase());
  form.set('line_items[0][price_data][unit_amount]', String(unitAmount));
  form.set(
    'line_items[0][price_data][product_data][name]',
    `${params.shopName} · Order #${params.orderId}`.slice(0, 120)
  );
  if (params.itemsSummary) {
    form.set(
      'line_items[0][price_data][product_data][description]',
      params.itemsSummary.replace(/\s+/g, ' ').slice(0, 220)
    );
  }

  const response = await fetch('https://api.stripe.com/v1/checkout/sessions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${params.secretKey}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: form.toString(),
  });
  const payload = (await response.json().catch(() => ({}))) as {
    id?: string;
    url?: string;
    error?: { message?: string };
  };
  if (!response.ok || !payload.id || !payload.url) {
    throw new Error(payload.error?.message || `Stripe rejected Checkout Session (${response.status}).`);
  }
  return { sessionId: payload.id, checkoutUrl: payload.url };
}

async function retrieveStripeCheckoutSession(
  secretKey: string,
  sessionId: string
): Promise<{
  id: string;
  payment_status: string;
  payment_intent?: string;
  client_reference_id?: string;
  metadata?: Record<string, string>;
}> {
  const response = await fetch(
    `https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(sessionId)}`,
    {
      headers: { Authorization: `Bearer ${secretKey}` },
    }
  );
  const payload = (await response.json().catch(() => ({}))) as {
    id?: string;
    payment_status?: string;
    payment_intent?: string;
    client_reference_id?: string;
    metadata?: Record<string, string>;
    error?: { message?: string };
  };
  if (!response.ok || !payload.id) {
    throw new Error(payload.error?.message || `Failed to verify Stripe session (${response.status}).`);
  }
  return {
    id: payload.id,
    payment_status: String(payload.payment_status || ''),
    payment_intent: typeof payload.payment_intent === 'string' ? payload.payment_intent : undefined,
    client_reference_id:
      typeof payload.client_reference_id === 'string' ? payload.client_reference_id : undefined,
    metadata: payload.metadata,
  };
}

async function fulfillOrderById(
  orderId: number,
  actorLabel: string,
  actorType: 'admin' | 'customer' | 'system',
  paymentRefOverride = '',
  ipAddress = ''
): Promise<{
  ok: boolean;
  alreadyCompleted?: boolean;
  deliveredCount: number;
  error?: string;
}> {
  let errorMsg = '';
  let alreadyCompleted = false;
  let deliveredCount = 0;
  let deliveredItems: string[] = [];
  let hasManualDelivery = false;
  let targetDiscordUserId: string | null = null;
  let orderTotal = 0;
  let customerUsername = '';

  const tx = db.transaction(() => {
    const order = db
      .prepare(
        'SELECT id, status, user_id, web_user_id, customer_username, order_type, total FROM orders WHERE id = ?'
      )
      .get(orderId) as
      | {
          id: number;
          status: string;
          user_id: number;
          web_user_id: number | null;
          customer_username: string;
          order_type: string;
          total: number;
        }
      | undefined;

    if (!order) {
      errorMsg = 'Order not found.';
      return;
    }
    if (order.status === 'completed') {
      alreadyCompleted = true;
      return;
    }
    if (!['awaiting_payment', 'payment_submitted', 'ticket_open'].includes(order.status)) {
      errorMsg = `Order cannot be approved from status: ${order.status}`;
      return;
    }

    orderTotal = order.total;
    customerUsername = order.customer_username;
    if (order.web_user_id) {
      const wu = db
        .prepare('SELECT discord_user_id FROM web_users WHERE id = ?')
        .get(order.web_user_id) as { discord_user_id: string | null } | undefined;
      targetDiscordUserId = wu?.discord_user_id || null;
    } else if (String(order.user_id).length >= 15) {
      targetDiscordUserId = String(order.user_id);
    }

    const items = db
      .prepare(
        `SELECT oi.product_id, oi.product_name, oi.quantity,
                COALESCE(p.delivery_type, 'automatic') as delivery_type
         FROM order_items oi
         LEFT JOIN products p ON p.id = oi.product_id
         WHERE oi.order_id = ?`
      )
      .all(orderId) as Array<{
      product_id: number;
      product_name: string;
      quantity: number;
      delivery_type: 'automatic' | 'manual';
    }>;

    hasManualDelivery =
      order.order_type === 'manual_ticket' || items.some((i) => i.delivery_type === 'manual');

    const selectedStock: Array<{ id: number; item: string }> = [];
    const manualDeductions: Array<{ product_id: number; product_name: string; quantity: number }> = [];
    for (const item of items) {
      if (item.product_id <= 0) continue;
      if (item.delivery_type === 'manual') {
        const prodRow = db
          .prepare('SELECT COALESCE(manual_stock, 0) as cnt FROM products WHERE id = ?')
          .get(item.product_id) as { cnt: number } | undefined;
        const avail = prodRow?.cnt ?? 0;
        if (avail < item.quantity) {
          errorMsg = `Insufficient manual stock for ${item.product_name} (need ${item.quantity}, have ${avail}). Update stock first.`;
          return;
        }
        manualDeductions.push({
          product_id: item.product_id,
          product_name: item.product_name,
          quantity: item.quantity,
        });
        continue;
      }
      const stockRows = db
        .prepare(
          'SELECT id, item FROM stock WHERE product_id = ? AND order_id IS NULL ORDER BY id ASC LIMIT ?'
        )
        .all(item.product_id, item.quantity) as Array<{ id: number; item: string }>;
      if (stockRows.length < item.quantity) {
        errorMsg = `Insufficient stock for ${item.product_name}. Add stock first.`;
        return;
      }
      for (const s of stockRows) selectedStock.push(s);
    }

    const assignStmt = db.prepare('UPDATE stock SET order_id = ? WHERE id = ? AND order_id IS NULL');
    for (const s of selectedStock) {
      assignStmt.run(orderId, s.id);
      deliveredItems.push(s.item);
      deliveredCount += 1;
    }

    const deductManualStmt = db.prepare(
      'UPDATE products SET manual_stock = manual_stock - ? WHERE id = ? AND COALESCE(manual_stock, 0) >= ?'
    );
    for (const m of manualDeductions) {
      const upd = deductManualStmt.run(m.quantity, m.product_id, m.quantity);
      if (upd.changes === 0) {
        errorMsg = `Insufficient manual stock for ${m.product_name}.`;
        throw new Error(errorMsg);
      }
      deliveredCount += m.quantity;
    }

    if (paymentRefOverride) {
      db.prepare(
        "UPDATE orders SET status = 'completed', payment_method = 'STRIPE', payment_reference = ?, updated_at = ? WHERE id = ?"
      ).run(paymentRefOverride.slice(0, 200), nowIso(), orderId);
    } else {
      db.prepare("UPDATE orders SET status = 'completed', updated_at = ? WHERE id = ?").run(
        nowIso(),
        orderId
      );
    }
  });

  try {
    tx();
  } catch (err) {
    if (!errorMsg) errorMsg = err instanceof Error ? err.message : 'Failed to fulfill order.';
  }

  if (alreadyCompleted) {
    return { ok: true, alreadyCompleted: true, deliveredCount: 0 };
  }
  if (errorMsg) {
    return { ok: false, deliveredCount: 0, error: errorMsg };
  }

  logSecurityEvent(
    actorLabel,
    actorType,
    paymentRefOverride ? 'STRIPE_PAYMENT_VERIFIED' : 'ORDER_APPROVE',
    `Approved & delivered order #${orderId} (${deliveredCount} units)`,
    ipAddress
  );

  const settings = getShopSettings();
  const manualNote = hasManualDelivery ? buildManualDeliveryNote(settings.ownerDiscordId) : '';
  const dmLines: string[] = [];
  if (deliveredItems.length > 0) {
    dmLines.push('**Delivered Items:**\n' + deliveredItems.map((x) => `\`${x}\``).join('\n'));
  }
  if (manualNote) {
    dmLines.push(`**Manual Delivery Instructions:**\n${manualNote}`);
  }
  if (dmLines.length === 0) {
    dmLines.push('Your order is marked **PAID** and completed.');
  }

  await sendDiscordDM(targetDiscordUserId, {
    title: `${settings.shopName} · Order #${orderId} PAID & Completed`,
    description: dmLines.join('\n\n').slice(0, 3800),
    color: 0x10b981,
    fields: [
      { name: 'Invoice', value: `INV-${String(orderId).padStart(5, '0')}`, inline: true },
      { name: 'Stamp', value: 'PAID', inline: true },
      { name: 'Total', value: `${settings.currency}${orderTotal.toFixed(2)}`, inline: true },
    ],
  });

  await postLogEmbed({
    title: paymentRefOverride
      ? `Stripe Payment Verified · Order #${orderId}`
      : `Order #${orderId} Approved & Delivered`,
    color: 0x10b981,
    fields: [
      { name: 'Customer', value: customerUsername || 'Member', inline: true },
      { name: 'Verified By', value: actorLabel, inline: true },
      { name: 'Auto Units Delivered', value: String(deliveredCount), inline: true },
    ],
  });

  return { ok: true, deliveredCount };
}

// --------------------------- PUBLIC & STOREFRONT ---------------------------

app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

app.get('/api/shop/info', (_req, res) => {
  const runtimeCfg = getRuntimeBotConfig();
  const discordConfigured = Boolean(
    runtimeCfg.botTokenConfigured && /^\d{15,22}$/.test(runtimeCfg.logChannelId)
  );
  const settings = getShopSettings();
  res.json({
    shopName: settings.shopName,
    logoUrl: settings.logoUrl,
    currency: settings.currency,
    paymentInstructions: settings.paymentInstructions,
    ownerDiscordId: settings.ownerDiscordId,
    cryptoAddresses: settings.cryptoAddresses,
    stripeEnabled: settings.stripeEnabled,
    stripePublishableKey: settings.stripePublishableKey,
    stripeCurrency: settings.stripeCurrency,
    discordConnected: discordConfigured,
  });
});

app.get('/api/products', (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
  const maxPriceRaw = typeof req.query.maxPrice === 'string' ? Number(req.query.maxPrice) : NaN;
  const hasMaxPrice = Number.isFinite(maxPriceRaw) && maxPriceRaw > 0;

  const rows = db
    .prepare(
      `SELECT p.id, p.name, p.description, p.price, p.image_url, p.category,
              COALESCE(p.delivery_type, 'automatic') as delivery_type,
              CASE
                WHEN COALESCE(p.delivery_type, 'automatic') = 'manual'
                THEN COALESCE(p.manual_stock, 0)
                ELSE (SELECT COUNT(*) FROM stock s WHERE s.product_id = p.id AND s.order_id IS NULL)
              END as stock_count
       FROM products p
       WHERE p.active = 1
       ORDER BY p.id DESC`
    )
    .all() as Array<{
    id: number;
    name: string;
    description: string;
    price: number;
    image_url: string;
    category: string;
    delivery_type: 'automatic' | 'manual';
    stock_count: number;
  }>;

  const filtered = rows.filter((p) => {
    const matchesQuery =
      !q ||
      p.name.toLowerCase().includes(q) ||
      p.description.toLowerCase().includes(q) ||
      p.category.toLowerCase().includes(q);
    const matchesPrice = !hasMaxPrice || p.price <= maxPriceRaw;
    return matchesQuery && matchesPrice;
  });

  res.json({ products: filtered });
});

// --------------------------- AUTHENTICATION ---------------------------

// Customer Login ONLY (Users register in Discord #verify/#register)
app.post('/api/auth/login', (req, res) => {
  const ip = getClientIp(req);
  const username = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (!username || !password || username.length > 64 || password.length > 200) {
    res.status(400).json({ error: 'Discord username and password are required.' });
    return;
  }

  const lockKey = `cust:${username.toLowerCase()}:${ip}`;
  const lock = checkLoginLockout(lockKey);
  if (lock.locked) {
    res
      .status(429)
      .json({ error: `Account locked temporarily. Try again in ${lock.retryAfterSec}s.` });
    return;
  }

  const user = db
    .prepare(
      'SELECT id, username, discord_user_id, password_hash, verified FROM web_users WHERE username = ? COLLATE NOCASE'
    )
    .get(username) as
    | {
        id: number;
        username: string;
        discord_user_id: string | null;
        password_hash: string;
        verified: number;
      }
    | undefined;

  if (!user || !verifyPassword(password, user.password_hash)) {
    recordFailedLogin(lockKey, username, ip);
    logSecurityEvent(username, 'customer', 'LOGIN_FAILED', 'Invalid credentials', ip);
    res.status(401).json({ error: 'Invalid Discord username or password.' });
    return;
  }

  if (user.verified !== 1) {
    res.status(403).json({
      error: 'Your Discord account is not verified yet. Complete registration in #verify.',
    });
    return;
  }

  clearFailedLogin(lockKey);
  db.prepare('UPDATE web_users SET last_login_at = ? WHERE id = ?').run(nowIso(), user.id);
  const token = issueSessionToken('customer', user.id, user.username, ip);
  logSecurityEvent(user.username, 'customer', 'LOGIN_SUCCESS', 'Customer logged in', ip);

  res.json({
    token,
    user: {
      id: user.id,
      username: user.username,
      discordUserId: user.discord_user_id,
      role: 'customer',
    },
  });
});

app.get('/api/auth/admin/bootstrap-status', (_req, res) => {
  const envConfigured = Boolean(
    (process.env.ADMIN_USERNAME || '').trim() && (process.env.ADMIN_PASSWORD || '')
  );
  const countRow = db.prepare('SELECT COUNT(*) as cnt FROM admins').get() as { cnt: number };
  res.json({
    needsSetup: !envConfigured && countRow.cnt === 0,
    envManaged: envConfigured,
  });
});

app.post('/api/auth/admin/bootstrap', (req, res) => {
  const ip = getClientIp(req);
  const envConfigured = Boolean(
    (process.env.ADMIN_USERNAME || '').trim() && (process.env.ADMIN_PASSWORD || '')
  );
  if (envConfigured) {
    res.status(403).json({ error: 'Admin account is managed via environment Secrets.' });
    return;
  }

  const username = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (username.length < 3 || username.length > 64) {
    res.status(400).json({ error: 'Admin username must be 3–64 characters.' });
    return;
  }
  if (password.length < 8 || password.length > 200) {
    res.status(400).json({ error: 'Admin password must be at least 8 characters.' });
    return;
  }

  let createdAdminId: number | null = null;
  const claimTx = db.transaction(() => {
    const countRow = db.prepare('SELECT COUNT(*) as cnt FROM admins').get() as { cnt: number };
    if (countRow.cnt > 0) {
      return false;
    }
    const hash = hashPassword(password);
    const result = db
      .prepare(
        `INSERT INTO admins (username, password_hash, is_super_admin, permissions, active, created_by, created_at, last_login_at)
         VALUES (?, ?, 1, ?, 1, 'first_run_setup', ?, ?)`
      )
      .run(username, hash, JSON.stringify([...ALL_PERMISSIONS]), nowIso(), nowIso());
    createdAdminId = Number(result.lastInsertRowid);
    return true;
  });

  const claimed = claimTx();
  if (!claimed || createdAdminId === null) {
    res.status(403).json({ error: 'Main Admin account has already been claimed.' });
    return;
  }

  const token = issueSessionToken('admin', createdAdminId, username, ip);
  logSecurityEvent(username, 'admin', 'ADMIN_BOOTSTRAP', 'Main Admin account claimed', ip);

  res.status(201).json({
    token,
    admin: {
      id: createdAdminId,
      username,
      isSuperAdmin: true,
      permissions: [...ALL_PERMISSIONS],
      role: 'admin',
    },
  });
});

app.post('/api/auth/admin/login', (req, res) => {
  const ip = getClientIp(req);
  const username = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (!username || !password || username.length > 64 || password.length > 200) {
    res.status(400).json({ error: 'Admin username and password are required.' });
    return;
  }

  const lockKey = `admin:${username.toLowerCase()}:${ip}`;
  const lock = checkLoginLockout(lockKey);
  if (lock.locked) {
    res
      .status(429)
      .json({ error: `Admin login temporarily locked. Try again in ${lock.retryAfterSec}s.` });
    return;
  }

  // 1. Check env override first (configured ADMIN_USERNAME + ADMIN_PASSWORD always wins)
  const envUser = (process.env.ADMIN_USERNAME || '').trim();
  const envPass = process.env.ADMIN_PASSWORD || '';
  if (
    envUser &&
    envPass &&
    safeCompareStrings(username.toLowerCase(), envUser.toLowerCase()) &&
    safeCompareStrings(password, envPass)
  ) {
    clearFailedLogin(lockKey);
    const token = issueSessionToken('admin', 0, envUser, ip);
    logSecurityEvent(envUser, 'admin', 'ADMIN_LOGIN_ENV', 'Super admin logged in via env secret', ip);
    res.json({
      token,
      admin: {
        id: 0,
        username: envUser,
        isSuperAdmin: true,
        permissions: [...ALL_PERMISSIONS],
        role: 'admin',
      },
    });
    return;
  }

  // 2. Check database admins table
  const adminRow = db
    .prepare(
      'SELECT id, username, password_hash, is_super_admin, permissions, active FROM admins WHERE username = ? COLLATE NOCASE'
    )
    .get(username) as
    | {
        id: number;
        username: string;
        password_hash: string;
        is_super_admin: number;
        permissions: string;
        active: number;
      }
    | undefined;

  if (!adminRow || !verifyPassword(password, adminRow.password_hash)) {
    recordFailedLogin(lockKey, username, ip);
    logSecurityEvent(username, 'admin', 'ADMIN_LOGIN_FAILED', 'Invalid admin credentials', ip);
    res.status(401).json({ error: 'Invalid admin credentials.' });
    return;
  }

  if (adminRow.active !== 1) {
    res.status(403).json({ error: 'This admin account is disabled.' });
    return;
  }

  clearFailedLogin(lockKey);
  db.prepare('UPDATE admins SET last_login_at = ? WHERE id = ?').run(nowIso(), adminRow.id);

  let perms: AdminPermission[] = [];
  try {
    const parsed = JSON.parse(adminRow.permissions);
    if (Array.isArray(parsed)) {
      perms = parsed.filter((p): p is AdminPermission =>
        ALL_PERMISSIONS.includes(p as AdminPermission)
      );
    }
  } catch {
    perms = [];
  }
  const isSuper = adminRow.is_super_admin === 1;
  if (isSuper) perms = [...ALL_PERMISSIONS];

  const token = issueSessionToken('admin', adminRow.id, adminRow.username, ip);
  logSecurityEvent(adminRow.username, 'admin', 'ADMIN_LOGIN', 'Admin logged in', ip);

  res.json({
    token,
    admin: {
      id: adminRow.id,
      username: adminRow.username,
      isSuperAdmin: isSuper,
      permissions: perms,
      role: 'admin',
    },
  });
});

app.post('/api/auth/logout', (req: AuthedRequest, res) => {
  const header = req.headers.authorization;
  if (header && header.startsWith('Bearer ')) {
    revokeSessionToken(header.slice(7).trim());
  }
  res.json({ ok: true });
});

// --------------------------- CUSTOMER PORTAL ---------------------------

app.get('/api/customer/cart', requireCustomer, (req: AuthedRequest, res) => {
  const rows = db
    .prepare(
      `SELECT c.product_id, c.quantity, p.name, p.price, p.image_url,
              COALESCE(p.delivery_type, 'automatic') as delivery_type,
              CASE
                WHEN COALESCE(p.delivery_type, 'automatic') = 'manual'
                THEN COALESCE(p.manual_stock, 0)
                ELSE (SELECT COUNT(*) FROM stock s WHERE s.product_id = p.id AND s.order_id IS NULL)
              END as stock_count
       FROM carts c
       JOIN products p ON p.id = c.product_id
       WHERE c.user_id = ? AND p.active = 1`
    )
    .all(req.customer!.id) as Array<{
    product_id: number;
    quantity: number;
    name: string;
    price: number;
    image_url: string;
    delivery_type: 'automatic' | 'manual';
    stock_count: number;
  }>;

  const subtotal = rows.reduce((sum, item) => sum + item.price * item.quantity, 0);
  res.json({ items: rows, subtotal: Number(subtotal.toFixed(2)) });
});

app.post('/api/customer/cart', requireCustomer, (req: AuthedRequest, res) => {
  const productId = Number(req.body?.productId);
  const quantity = Number(req.body?.quantity ?? 1);

  if (!Number.isInteger(productId) || productId <= 0) {
    res.status(400).json({ error: 'Invalid product ID.' });
    return;
  }
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_CART_QUANTITY) {
    res.status(400).json({ error: `Quantity must be 1–${MAX_CART_QUANTITY}.` });
    return;
  }

  const product = db
    .prepare(
      "SELECT id, COALESCE(delivery_type, 'automatic') as delivery_type, COALESCE(manual_stock, 0) as manual_stock FROM products WHERE id = ? AND active = 1"
    )
    .get(productId) as { id: number; delivery_type: string; manual_stock: number } | undefined;
  if (!product) {
    res.status(404).json({ error: 'Product unavailable.' });
    return;
  }

  const availStock =
    product.delivery_type === 'manual'
      ? product.manual_stock
      : (
          db
            .prepare('SELECT COUNT(*) as cnt FROM stock WHERE product_id = ? AND order_id IS NULL')
            .get(productId) as { cnt: number }
        ).cnt;

  if (availStock < quantity) {
    res.status(400).json({ error: `Only ${availStock} unit(s) available in stock.` });
    return;
  }

  db.prepare(
    `INSERT INTO carts (user_id, product_id, quantity) VALUES (?, ?, ?)
     ON CONFLICT(user_id, product_id) DO UPDATE SET quantity = MIN(excluded.quantity, ?)`
  ).run(req.customer!.id, productId, quantity, MAX_CART_QUANTITY);

  res.json({ ok: true });
});

app.delete('/api/customer/cart/:productId', requireCustomer, (req: AuthedRequest, res) => {
  const productId = Number(req.params.productId);
  if (!Number.isInteger(productId) || productId <= 0) {
    res.status(400).json({ error: 'Invalid product ID.' });
    return;
  }
  db.prepare('DELETE FROM carts WHERE user_id = ? AND product_id = ?').run(
    req.customer!.id,
    productId
  );
  res.json({ ok: true });
});

app.delete('/api/customer/cart', requireCustomer, (req: AuthedRequest, res) => {
  db.prepare('DELETE FROM carts WHERE user_id = ?').run(req.customer!.id);
  res.json({ ok: true });
});

app.post('/api/customer/discount/check', requireCustomer, (req, res) => {
  const code = typeof req.body?.code === 'string' ? req.body.code.trim().toUpperCase() : '';
  if (!code) {
    res.status(400).json({ error: 'Enter a discount code.' });
    return;
  }
  const d = db
    .prepare('SELECT code, percent, max_uses, uses, expires_at, active FROM discounts WHERE code = ?')
    .get(code) as
    | { code: string; percent: number; max_uses: number; uses: number; expires_at: string; active: number }
    | undefined;

  if (!d || d.active !== 1) {
    res.status(404).json({ error: 'Invalid discount code.' });
    return;
  }
  if (d.max_uses > 0 && d.uses >= d.max_uses) {
    res.status(400).json({ error: 'Discount code usage limit reached.' });
    return;
  }
  if (d.expires_at && d.expires_at < nowIso()) {
    res.status(400).json({ error: 'Discount code has expired.' });
    return;
  }

  res.json({ code: d.code, percent: d.percent });
});

const VALID_CRYPTO_METHODS = new Set(['LTC', 'BTC', 'ETH', 'SOL']);
const VALID_CHECKOUT_METHODS = new Set(['LTC', 'BTC', 'ETH', 'SOL', 'STRIPE']);

app.post('/api/customer/checkout', requireCustomer, async (req: AuthedRequest, res) => {
  const mode = req.body?.mode === 'manual_ticket' ? 'manual_ticket' : 'auto_buy';
  const discountCode =
    typeof req.body?.discountCode === 'string' ? req.body.discountCode.trim().toUpperCase() : '';
  const rawMethod =
    typeof req.body?.paymentMethod === 'string' ? req.body.paymentMethod.trim().toUpperCase() : '';
  const paymentReference =
    typeof req.body?.paymentReference === 'string' ? req.body.paymentReference.trim().slice(0, 200) : '';
  const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim().slice(0, 500) : '';

  if (mode === 'auto_buy' && !VALID_CHECKOUT_METHODS.has(rawMethod)) {
    res.status(400).json({
      error: 'Please select a payment method (LTC, BTC, ETH, SOL, or Stripe Card) before checking out.',
    });
    return;
  }

  const resolvedPaymentMethod = VALID_CHECKOUT_METHODS.has(rawMethod)
    ? rawMethod
    : mode === 'manual_ticket'
      ? 'MANUAL_TICKET'
      : '';

  const settingsSnapshot = getShopSettings();
  const stripeSecrets = getStripeSecrets();
  if (resolvedPaymentMethod === 'STRIPE' && !stripeSecrets.secretKey) {
    res.status(400).json({
      error: 'Stripe is not configured yet. Add STRIPE_SECRET_KEY in .env or Admin → Bot & Env Config.',
    });
    return;
  }
  if (
    VALID_CRYPTO_METHODS.has(resolvedPaymentMethod) &&
    !settingsSnapshot.cryptoAddresses[resolvedPaymentMethod as 'LTC' | 'BTC' | 'ETH' | 'SOL']
  ) {
    const anyConfigured = Object.values(settingsSnapshot.cryptoAddresses).some(Boolean);
    if (anyConfigured) {
      res.status(400).json({
        error: `${resolvedPaymentMethod} wallet address is not configured yet. Select a configured coin or contact staff.`,
      });
      return;
    }
  }

  const cartItems = db
    .prepare(
      `SELECT c.product_id, c.quantity, p.name, p.price, COALESCE(p.delivery_type, 'automatic') as delivery_type
       FROM carts c
       JOIN products p ON p.id = c.product_id
       WHERE c.user_id = ? AND p.active = 1`
    )
    .all(req.customer!.id) as Array<{
    product_id: number;
    quantity: number;
    name: string;
    price: number;
    delivery_type: 'automatic' | 'manual';
  }>;

  if (cartItems.length === 0) {
    res.status(400).json({ error: 'Your cart is empty.' });
    return;
  }

  let resultOrderId = 0;
  let total = 0;
  let discountAmount = 0;
  let errorMsg = '';

  const tx = db.transaction(() => {
    for (const item of cartItems) {
      if (item.delivery_type === 'manual') {
        const prodStock = db
          .prepare('SELECT COALESCE(manual_stock, 0) as cnt FROM products WHERE id = ?')
          .get(item.product_id) as { cnt: number } | undefined;
        const cnt = prodStock?.cnt ?? 0;
        if (cnt < item.quantity) {
          errorMsg = `Insufficient stock for ${item.name}. Available: ${cnt}.`;
          return;
        }
      } else if (mode === 'auto_buy') {
        const stock = db
          .prepare('SELECT COUNT(*) as cnt FROM stock WHERE product_id = ? AND order_id IS NULL')
          .get(item.product_id) as { cnt: number };
        if (stock.cnt < item.quantity) {
          errorMsg = `Insufficient stock for ${item.name}. Available: ${stock.cnt}.`;
          return;
        }
      }
    }

    const subtotal = cartItems.reduce((sum, i) => sum + i.price * i.quantity, 0);
    let validCode = '';
    if (discountCode) {
      const d = db
        .prepare('SELECT percent, max_uses, uses, expires_at, active FROM discounts WHERE code = ?')
        .get(discountCode) as
        | { percent: number; max_uses: number; uses: number; expires_at: string; active: number }
        | undefined;
      if (!d || d.active !== 1 || (d.max_uses > 0 && d.uses >= d.max_uses) || (d.expires_at && d.expires_at < nowIso())) {
        errorMsg = 'Discount code is invalid or expired.';
        return;
      }
      discountAmount = Number(((subtotal * d.percent) / 100).toFixed(2));
      validCode = discountCode;
      db.prepare('UPDATE discounts SET uses = uses + 1 WHERE code = ?').run(validCode);
    }

    total = Number(Math.max(0, subtotal - discountAmount).toFixed(2));
    const status =
      mode === 'manual_ticket'
        ? 'ticket_open'
        : paymentReference
          ? 'payment_submitted'
          : 'awaiting_payment';
    const ts = nowIso();
    const numericUserId =
      req.customer!.discordUserId && /^\d+$/.test(req.customer!.discordUserId)
        ? Number(req.customer!.discordUserId)
        : req.customer!.id;

    const orderInsert = db
      .prepare(
        `INSERT INTO orders (
          guild_id, user_id, web_user_id, customer_username, order_type,
          total, discount_code, discount_amount, status, payment_reference,
          payment_method, notes, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        GUILD_ID,
        numericUserId,
        req.customer!.id,
        req.customer!.username,
        mode,
        total,
        validCode,
        discountAmount,
        status,
        paymentReference,
        resolvedPaymentMethod,
        notes,
        ts,
        ts
      );

    resultOrderId = Number(orderInsert.lastInsertRowid);

    const insertItem = db.prepare(
      'INSERT INTO order_items (order_id, product_id, product_name, quantity, unit_price) VALUES (?, ?, ?, ?, ?)'
    );
    for (const item of cartItems) {
      insertItem.run(resultOrderId, item.product_id, item.name, item.quantity, item.price);
    }

    db.prepare('DELETE FROM carts WHERE user_id = ?').run(req.customer!.id);
  });

  tx();

  if (errorMsg) {
    res.status(400).json({ error: errorMsg });
    return;
  }

  const settings = getShopSettings();
  const hasManualDelivery =
    mode === 'manual_ticket' || cartItems.some((item) => item.delivery_type === 'manual');
  const manualDeliveryNote = hasManualDelivery
    ? buildManualDeliveryNote(settings.ownerDiscordId)
    : '';

  const itemsSummary = cartItems
    .map(
      (i) =>
        `• ${i.name} × ${i.quantity} (${settings.currency}${(i.price * i.quantity).toFixed(2)}) [${
          i.delivery_type === 'manual' ? 'Manual Delivery' : 'Auto Stock'
        }]`
    )
    .join('\n');

  let checkoutUrl = '';
  let stripeSessionId = '';
  if (resolvedPaymentMethod === 'STRIPE') {
    try {
      const sessionRes = await createStripeCheckoutSession({
        secretKey: stripeSecrets.secretKey,
        currency: stripeSecrets.currency,
        origin: getPublicOrigin(req),
        orderId: resultOrderId,
        shopName: settings.shopName,
        customerUsername: req.customer!.username,
        total,
        itemsSummary,
      });
      checkoutUrl = sessionRes.checkoutUrl;
      stripeSessionId = sessionRes.sessionId;
      db.prepare('UPDATE orders SET stripe_session_id = ?, updated_at = ? WHERE id = ?').run(
        stripeSessionId,
        nowIso(),
        resultOrderId
      );
    } catch (err) {
      const rollbackTx = db.transaction(() => {
        const restoreCart = db.prepare(
          'INSERT OR REPLACE INTO carts (user_id, product_id, quantity) VALUES (?, ?, ?)'
        );
        for (const item of cartItems) {
          restoreCart.run(req.customer!.id, item.product_id, item.quantity);
        }
        if (discountCode) {
          db.prepare('UPDATE discounts SET uses = MAX(0, uses - 1) WHERE code = ?').run(discountCode);
        }
        db.prepare('DELETE FROM order_items WHERE order_id = ?').run(resultOrderId);
        db.prepare('DELETE FROM orders WHERE id = ?').run(resultOrderId);
      });
      rollbackTx();
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to start Stripe Checkout session.',
      });
      return;
    }
  }

  let channelId: string | null = null;
  let discordDispatched = false;

  if (mode === 'manual_ticket') {
    const ticketRes = await createManualTicketChannel({
      orderId: resultOrderId,
      customerUsername: req.customer!.username,
      discordUserId: req.customer!.discordUserId,
      itemsSummary,
      total,
      notes,
    });
    channelId = ticketRes.channelId;
    discordDispatched = ticketRes.dispatched;
    if (channelId) {
      db.prepare('UPDATE orders SET channel_id = ? WHERE id = ?').run(channelId, resultOrderId);
    }
  } else {
    discordDispatched = await postLogEmbed({
      title: `New Auto-Buy Order #${resultOrderId}`,
      color: 0x10b981,
      fields: [
        { name: 'Customer', value: req.customer!.username, inline: true },
        { name: 'Payment Method', value: resolvedPaymentMethod, inline: true },
        { name: 'Total', value: `${settings.currency}${total.toFixed(2)}`, inline: true },
        {
          name: 'Payment Ref',
          value:
            resolvedPaymentMethod === 'STRIPE'
              ? `Stripe Session ${stripeSessionId}`
              : paymentReference || 'Awaiting reference',
          inline: true,
        },
        { name: 'Items', value: itemsSummary.slice(0, 1000) },
      ],
    });
  }

  const invoiceNumber = `INV-${String(resultOrderId).padStart(5, '0')}`;
  await sendDiscordDM(req.customer!.discordUserId, {
    title: `${settings.shopName} · Purchase Details #${resultOrderId}`,
    description: hasManualDelivery
      ? `Thank you for your order!\n\n**Manual Delivery Instructions:**\n${manualDeliveryNote}`
      : `Thank you for your order! Your purchase details are listed below.`,
    color: 0x3b82f6,
    fields: [
      { name: 'Invoice', value: invoiceNumber, inline: true },
      { name: 'Payment Method', value: resolvedPaymentMethod, inline: true },
      { name: 'Status Stamp', value: 'UNPAID (Pending Verification)', inline: true },
      { name: 'Total', value: `${settings.currency}${total.toFixed(2)}`, inline: true },
      { name: 'Items', value: itemsSummary.slice(0, 1000) },
      { name: 'Payment Instructions', value: settings.paymentInstructions.slice(0, 500) },
    ],
  });

  res.status(201).json({
    orderId: resultOrderId,
    mode,
    paymentMethod: resolvedPaymentMethod,
    total,
    channelId,
    discordDispatched,
    hasManualDelivery,
    manualDeliveryNote,
    checkoutUrl,
    stripeSessionId,
  });
});

app.post('/api/customer/orders/:id/stripe-session', requireCustomer, async (req: AuthedRequest, res) => {
  const orderId = Number(req.params.id);
  if (!Number.isInteger(orderId) || orderId <= 0) {
    res.status(400).json({ error: 'Invalid order ID.' });
    return;
  }
  const order = db
    .prepare('SELECT id, web_user_id, status, total FROM orders WHERE id = ?')
    .get(orderId) as { id: number; web_user_id: number; status: string; total: number } | undefined;

  if (!order || order.web_user_id !== req.customer!.id) {
    res.status(404).json({ error: 'Order not found.' });
    return;
  }
  if (!['awaiting_payment', 'ticket_open'].includes(order.status)) {
    res.status(400).json({ error: 'This order is no longer awaiting payment.' });
    return;
  }

  const stripe = getStripeSecrets();
  if (!stripe.secretKey) {
    res.status(400).json({
      error: 'Stripe is not configured yet. Add STRIPE_SECRET_KEY in .env or Admin → Bot & Env Config.',
    });
    return;
  }

  const items = db
    .prepare('SELECT product_name, quantity FROM order_items WHERE order_id = ?')
    .all(orderId) as Array<{ product_name: string; quantity: number }>;
  const itemsSummary = items.map((i) => `${i.product_name} × ${i.quantity}`).join(', ');
  const settings = getShopSettings();

  try {
    const sessionRes = await createStripeCheckoutSession({
      secretKey: stripe.secretKey,
      currency: stripe.currency,
      origin: getPublicOrigin(req),
      orderId,
      shopName: settings.shopName,
      customerUsername: req.customer!.username,
      total: order.total,
      itemsSummary,
    });
    db.prepare(
      "UPDATE orders SET payment_method = 'STRIPE', stripe_session_id = ?, updated_at = ? WHERE id = ?"
    ).run(sessionRes.sessionId, nowIso(), orderId);

    res.json({
      checkoutUrl: sessionRes.checkoutUrl,
      sessionId: sessionRes.sessionId,
      paymentMethod: 'STRIPE',
    });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Unable to start Stripe Checkout session.',
    });
  }
});

app.post('/api/customer/orders/:id/verify-stripe', requireCustomer, async (req: AuthedRequest, res) => {
  const orderId = Number(req.params.id);
  if (!Number.isInteger(orderId) || orderId <= 0) {
    res.status(400).json({ error: 'Invalid order ID.' });
    return;
  }
  const order = db
    .prepare('SELECT id, web_user_id, status, stripe_session_id FROM orders WHERE id = ?')
    .get(orderId) as
    | { id: number; web_user_id: number; status: string; stripe_session_id: string }
    | undefined;

  if (!order || order.web_user_id !== req.customer!.id) {
    res.status(404).json({ error: 'Order not found.' });
    return;
  }
  if (order.status === 'completed') {
    res.json({ ok: true, status: 'completed', alreadyCompleted: true, deliveredCount: 0 });
    return;
  }
  if (!['awaiting_payment', 'payment_submitted', 'ticket_open'].includes(order.status)) {
    res.status(400).json({ error: `Order status is ${order.status}.` });
    return;
  }

  const requestedSid = typeof req.body?.sessionId === 'string' ? req.body.sessionId.trim() : '';
  const sessionId = (order.stripe_session_id || '').trim() || requestedSid;
  if (!sessionId || (order.stripe_session_id && requestedSid && requestedSid !== order.stripe_session_id)) {
    res.status(400).json({ error: 'No matching Stripe checkout session found for this order.' });
    return;
  }

  const stripe = getStripeSecrets();
  if (!stripe.secretKey) {
    res.status(400).json({
      error: 'Stripe is not configured yet. Add STRIPE_SECRET_KEY in .env or Admin → Bot & Env Config.',
    });
    return;
  }

  try {
    const session = await retrieveStripeCheckoutSession(stripe.secretKey, sessionId);
    const metaOrderId = String(session.metadata?.order_id || session.client_reference_id || '');
    if (metaOrderId && metaOrderId !== String(orderId)) {
      res.status(400).json({ error: 'Stripe session does not match this order.' });
      return;
    }
    if (session.payment_status.toLowerCase() !== 'paid') {
      res.status(400).json({
        error: `Stripe reports payment status "${session.payment_status}". Complete payment on the Stripe page first.`,
      });
      return;
    }

    const paymentRef = String(session.payment_intent || session.id).slice(0, 180);
    const fulfill = await fulfillOrderById(
      orderId,
      req.customer!.username,
      'customer',
      paymentRef,
      getClientIp(req)
    );
    if (!fulfill.ok) {
      res.status(400).json({ error: fulfill.error || 'Failed to deliver order.' });
      return;
    }
    res.json({ ok: true, status: 'completed', deliveredCount: fulfill.deliveredCount });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Unable to verify Stripe payment.',
    });
  }
});

app.post('/api/customer/orders/:id/payment-ref', requireCustomer, async (req: AuthedRequest, res) => {
  const orderId = Number(req.params.id);
  const reference =
    typeof req.body?.reference === 'string' ? req.body.reference.trim().slice(0, 200) : '';
  const rawMethod =
    typeof req.body?.paymentMethod === 'string' ? req.body.paymentMethod.trim().toUpperCase() : '';

  if (!Number.isInteger(orderId) || orderId <= 0 || reference.length < 3) {
    res.status(400).json({ error: 'Valid order ID and payment reference (min 3 chars) required.' });
    return;
  }

  const order = db
    .prepare('SELECT id, web_user_id, status, payment_method FROM orders WHERE id = ?')
    .get(orderId) as { id: number; web_user_id: number; status: string; payment_method: string } | undefined;

  if (!order || order.web_user_id !== req.customer!.id) {
    res.status(404).json({ error: 'Order not found.' });
    return;
  }

  if (!['awaiting_payment', 'ticket_open'].includes(order.status)) {
    res.status(400).json({ error: 'This order is not awaiting payment.' });
    return;
  }

  const chosenMethod = VALID_CRYPTO_METHODS.has(rawMethod)
    ? rawMethod
    : VALID_CRYPTO_METHODS.has((order.payment_method || '').toUpperCase())
      ? order.payment_method.toUpperCase()
      : '';

  if (!chosenMethod) {
    res.status(400).json({
      error: 'Please select a cryptocurrency payment method (LTC, BTC, ETH, or SOL) before submitting TXID.',
    });
    return;
  }

  db.prepare(
    "UPDATE orders SET payment_reference = ?, payment_method = ?, status = 'payment_submitted', updated_at = ? WHERE id = ?"
  ).run(reference, chosenMethod, nowIso(), orderId);

  await postLogEmbed({
    title: `Payment Reference Submitted · Order #${orderId}`,
    color: 0xf59e0b,
    fields: [
      { name: 'Customer', value: req.customer!.username, inline: true },
      { name: 'Payment Method', value: chosenMethod, inline: true },
      { name: 'Reference', value: `\`${reference}\``, inline: true },
    ],
  });

  res.json({ ok: true, paymentMethod: chosenMethod });
});

app.get('/api/customer/orders', requireCustomer, (req: AuthedRequest, res) => {
  const orders = db
    .prepare(
      `SELECT id, order_type, total, discount_code, discount_amount, status, payment_reference, payment_method, stripe_session_id, channel_id, notes, created_at, updated_at
       FROM orders
       WHERE web_user_id = ?
       ORDER BY id DESC`
    )
    .all(req.customer!.id) as Array<{
    id: number;
    order_type: string;
    total: number;
    discount_code: string;
    discount_amount: number;
    status: string;
    payment_reference: string;
    payment_method: string;
    stripe_session_id: string;
    channel_id: string;
    notes: string;
    created_at: string;
    updated_at: string;
  }>;

  const itemsStmt = db.prepare(
    `SELECT oi.product_id, oi.product_name, oi.quantity, oi.unit_price,
            COALESCE(p.delivery_type, 'automatic') as delivery_type
     FROM order_items oi
     LEFT JOIN products p ON p.id = oi.product_id
     WHERE oi.order_id = ?`
  );

  const enriched = orders.map((o) => {
    const items = itemsStmt.all(o.id) as Array<{
      product_id: number;
      product_name: string;
      quantity: number;
      unit_price: number;
      delivery_type: 'automatic' | 'manual';
    }>;
    const hasManualDelivery =
      o.order_type === 'manual_ticket' || items.some((it) => it.delivery_type === 'manual');
    return {
      ...o,
      has_manual_delivery: hasManualDelivery,
      items,
    };
  });

  res.json({ orders: enriched });
});

app.get('/api/customer/orders/:id/bill', requireCustomer, (req: AuthedRequest, res) => {
  const orderId = Number(req.params.id);
  if (!Number.isInteger(orderId) || orderId <= 0) {
    res.status(400).json({ error: 'Invalid order ID.' });
    return;
  }

  const order = db
    .prepare(
      `SELECT id, customer_username, order_type, total, discount_code, discount_amount, status, payment_reference, payment_method, stripe_session_id, notes, created_at, updated_at
       FROM orders
       WHERE id = ? AND web_user_id = ?`
    )
    .get(orderId, req.customer!.id) as
    | {
        id: number;
        customer_username: string;
        order_type: string;
        total: number;
        discount_code: string;
        discount_amount: number;
        status: string;
        payment_reference: string;
        payment_method: string;
        stripe_session_id: string;
        notes: string;
        created_at: string;
        updated_at: string;
      }
    | undefined;

  if (!order) {
    res.status(404).json({ error: 'Bill not found.' });
    return;
  }

  const items = db
    .prepare(
      `SELECT oi.product_id, oi.product_name, oi.quantity, oi.unit_price,
              COALESCE(p.delivery_type, 'automatic') as delivery_type
       FROM order_items oi
       LEFT JOIN products p ON p.id = oi.product_id
       WHERE oi.order_id = ?`
    )
    .all(orderId) as Array<{
    product_id: number;
    product_name: string;
    quantity: number;
    unit_price: number;
    delivery_type: 'automatic' | 'manual';
  }>;

  const deliveredStock =
    order.status === 'completed'
      ? (db
          .prepare('SELECT item FROM stock WHERE order_id = ? ORDER BY id ASC')
          .all(orderId) as Array<{ item: string }>).map((r) => r.item)
      : [];

  const settings = getShopSettings();
  const hasManualDelivery =
    order.order_type === 'manual_ticket' || items.some((it) => it.delivery_type === 'manual');
  const manualDeliveryNote = hasManualDelivery
    ? buildManualDeliveryNote(settings.ownerDiscordId)
    : '';

  res.json({
    bill: {
      invoiceNumber: `INV-${String(order.id).padStart(5, '0')}`,
      shopName: settings.shopName,
      currency: settings.currency,
      ownerDiscordId: settings.ownerDiscordId,
      hasManualDelivery,
      manualDeliveryNote,
      ...order,
      items,
      deliveredItems: deliveredStock,
    },
  });
});

app.get('/api/customer/enquiries', requireCustomer, (req: AuthedRequest, res) => {
  const rows = db
    .prepare(
      `SELECT e.id, e.query_product, e.target_price, e.notes, e.matched_product_id, e.status, e.staff_offer, e.created_at,
              p.name as matched_product_name, p.price as matched_product_price
       FROM enquiries e
       LEFT JOIN products p ON p.id = e.matched_product_id
       WHERE e.web_user_id = ?
       ORDER BY e.id DESC`
    )
    .all(req.customer!.id);

  res.json({ enquiries: rows });
});

app.post('/api/customer/enquiries', requireCustomer, async (req: AuthedRequest, res) => {
  const queryProduct =
    typeof req.body?.queryProduct === 'string' ? req.body.queryProduct.trim().slice(0, 120) : '';
  const targetPrice = Number(req.body?.targetPrice);
  const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim().slice(0, 500) : '';

  if (queryProduct.length < 2) {
    res.status(400).json({ error: 'Describe the product you are searching for.' });
    return;
  }
  if (!Number.isFinite(targetPrice) || targetPrice <= 0 || targetPrice > 100000) {
    res.status(400).json({ error: 'Enter a valid target price.' });
    return;
  }

  // Check if active catalogue has matching product within or near targetPrice
  const candidates = db
    .prepare(
      `SELECT id, name, price,
              CASE
                WHEN COALESCE(delivery_type, 'automatic') = 'manual'
                THEN COALESCE(manual_stock, 0)
                ELSE (SELECT COUNT(*) FROM stock s WHERE s.product_id = products.id AND s.order_id IS NULL)
              END as stock_count
       FROM products
       WHERE active = 1 AND LOWER(name) LIKE ? AND price <= ?
       ORDER BY price DESC LIMIT 1`
    )
    .all(`%${queryProduct.toLowerCase()}%`, targetPrice) as Array<{
    id: number;
    name: string;
    price: number;
    stock_count: number;
  }>;

  const matched = candidates[0] || null;
  const status = matched && matched.stock_count > 0 ? 'matched' : 'pending';
  const ts = nowIso();

  const insertRes = db
    .prepare(
      `INSERT INTO enquiries (
        web_user_id, discord_user_id, customer_username, query_product, target_price,
        notes, matched_product_id, status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      req.customer!.id,
      req.customer!.discordUserId || '',
      req.customer!.username,
      queryProduct,
      Number(targetPrice.toFixed(2)),
      notes,
      matched ? matched.id : null,
      status,
      ts,
      ts
    );

  const enquiryId = Number(insertRes.lastInsertRowid);

  const discordDispatched = await postLogEmbed({
    title: `Product Search Enquiry #${enquiryId}`,
    description:
      'A customer submitted a search enquiry from the web portal. DM them on Discord with an offer and deal if available.',
    color: matched ? 0x10b981 : 0x6366f1,
    fields: [
      { name: 'Discord Username', value: req.customer!.username, inline: true },
      { name: 'Requested Product', value: queryProduct, inline: true },
      {
        name: 'Target Price',
        value: `${SHOP_CURRENCY}${targetPrice.toFixed(2)}`,
        inline: true,
      },
      {
        name: 'Catalogue Match',
        value: matched
          ? `${matched.name} (${SHOP_CURRENCY}${matched.price.toFixed(2)}, stock: ${matched.stock_count})`
          : 'No exact match under budget — manual sourcing needed',
      },
      ...(notes ? [{ name: 'Notes', value: notes }] : []),
    ],
  });

  res.status(201).json({
    enquiryId,
    status,
    matched,
    discordDispatched,
  });
});

// --------------------------- ADMIN PANEL (RBAC) ---------------------------

app.get('/api/admin/overview', requireAdmin(), (req: AuthedRequest, res) => {
  const canViewRevenue =
    req.admin!.isSuperAdmin || req.admin!.permissions.includes('view_revenue');

  const productCount = (
    db.prepare('SELECT COUNT(*) as cnt FROM products WHERE active = 1').get() as { cnt: number }
  ).cnt;
  const autoStockCount = (
    db
      .prepare(
        "SELECT COUNT(*) as cnt FROM stock s JOIN products p ON p.id = s.product_id WHERE p.active = 1 AND COALESCE(p.delivery_type, 'automatic') != 'manual' AND s.order_id IS NULL"
      )
      .get() as { cnt: number }
  ).cnt;
  const manualStockCount = (
    db
      .prepare(
        "SELECT COALESCE(SUM(COALESCE(manual_stock, 0)), 0) as cnt FROM products WHERE active = 1 AND COALESCE(delivery_type, 'automatic') = 'manual'"
      )
      .get() as { cnt: number }
  ).cnt;
  const stockCount = autoStockCount + manualStockCount;
  const pendingOrders = (
    db
      .prepare(
        "SELECT COUNT(*) as cnt FROM orders WHERE status IN ('awaiting_payment', 'payment_submitted', 'ticket_open')"
      )
      .get() as { cnt: number }
  ).cnt;
  const pendingEnquiries = (
    db
      .prepare("SELECT COUNT(*) as cnt FROM enquiries WHERE status IN ('pending', 'matched')")
      .get() as { cnt: number }
  ).cnt;
  const verifiedUsers = (
    db.prepare('SELECT COUNT(*) as cnt FROM web_users WHERE verified = 1').get() as { cnt: number }
  ).cnt;

  let revenueStats: {
    totalRevenue: number;
    completedOrders: number;
    avgOrderValue: number;
    topProducts: Array<{ product_name: string; units_sold: number; revenue: number }>;
  } | null = null;

  if (canViewRevenue) {
    const rev = db
      .prepare(
        "SELECT COUNT(*) as cnt, COALESCE(SUM(total), 0) as sum_total FROM orders WHERE status = 'completed'"
      )
      .get() as { cnt: number; sum_total: number };
    const topProducts = db
      .prepare(
        `SELECT oi.product_name, SUM(oi.quantity) as units_sold, SUM(oi.quantity * oi.unit_price) as revenue
         FROM order_items oi
         JOIN orders o ON o.id = oi.order_id
         WHERE o.status = 'completed'
         GROUP BY oi.product_id, oi.product_name
         ORDER BY units_sold DESC LIMIT 8`
      )
      .all() as Array<{ product_name: string; units_sold: number; revenue: number }>;

    revenueStats = {
      totalRevenue: Number(rev.sum_total.toFixed(2)),
      completedOrders: rev.cnt,
      avgOrderValue: rev.cnt > 0 ? Number((rev.sum_total / rev.cnt).toFixed(2)) : 0,
      topProducts,
    };
  }

  res.json({
    admin: req.admin,
    counts: {
      productCount,
      stockCount,
      pendingOrders,
      pendingEnquiries,
      verifiedUsers,
    },
    revenue: revenueStats,
  });
});

app.get('/api/admin/products', requireAdmin(), (_req, res) => {
  const products = db
    .prepare(
      `SELECT p.id, p.name, p.description, p.price, p.image_url, p.category,
              COALESCE(p.delivery_type, 'automatic') as delivery_type,
              COALESCE(p.manual_stock, 0) as manual_stock,
              p.active, p.created_at,
              CASE
                WHEN COALESCE(p.delivery_type, 'automatic') = 'manual'
                THEN COALESCE(p.manual_stock, 0)
                ELSE (SELECT COUNT(*) FROM stock s WHERE s.product_id = p.id AND s.order_id IS NULL)
              END as stock_count
       FROM products p
       ORDER BY p.id DESC`
    )
    .all();
  res.json({ products });
});

app.post('/api/admin/products', requireAdmin('manage_products'), (req: AuthedRequest, res) => {
  const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 120) : '';
  const description =
    typeof req.body?.description === 'string' ? req.body.description.trim().slice(0, 1000) : '';
  const category =
    typeof req.body?.category === 'string' && req.body.category.trim()
      ? req.body.category.trim().slice(0, 60)
      : 'Aged Accounts';
  const deliveryType = normalizeDeliveryType(req.body?.deliveryType);
  const manualStockRaw = Number(req.body?.manualStock ?? 0);
  const manualStock =
    deliveryType === 'manual' && Number.isFinite(manualStockRaw)
      ? Math.max(0, Math.min(1000000, Math.floor(manualStockRaw)))
      : 0;
  const price = Number(req.body?.price);
  const imageUrl = sanitizeImageUrl(typeof req.body?.imageUrl === 'string' ? req.body.imageUrl : '');

  if (name.length < 2) {
    res.status(400).json({ error: 'Product name must be at least 2 characters.' });
    return;
  }
  if (!Number.isFinite(price) || price <= 0 || price > 100000) {
    res.status(400).json({ error: 'Price must be between 0.01 and 100,000.' });
    return;
  }

  const info = db
    .prepare(
      `INSERT INTO products (guild_id, name, description, price, image_url, category, delivery_type, manual_stock, active, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
    )
    .run(
      GUILD_ID,
      name,
      description,
      Number(price.toFixed(2)),
      imageUrl,
      category,
      deliveryType,
      manualStock,
      nowIso()
    );

  logSecurityEvent(
    req.admin!.username,
    'admin',
    'PRODUCT_ADD',
    `Added product #${info.lastInsertRowid}: ${name} (${deliveryType}${
      deliveryType === 'manual' ? `, stock=${manualStock}` : ''
    })`,
    getClientIp(req)
  );
  res.status(201).json({ id: Number(info.lastInsertRowid) });
});

// Mass product importer
app.post('/api/admin/products/mass', requireAdmin('manage_products'), (req: AuthedRequest, res) => {
  const items = Array.isArray(req.body?.products) ? req.body.products : [];
  if (items.length === 0 || items.length > 100) {
    res.status(400).json({ error: 'Provide between 1 and 100 products to import.' });
    return;
  }

  const insertProd = db.prepare(
    `INSERT INTO products (guild_id, name, description, price, image_url, category, delivery_type, manual_stock, active, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
  );
  const insertStock = db.prepare(
    'INSERT INTO stock (product_id, item, created_at) VALUES (?, ?, ?)'
  );

  let createdCount = 0;
  let stockAdded = 0;
  const ts = nowIso();

  const tx = db.transaction(() => {
    for (const raw of items) {
      const name = typeof raw?.name === 'string' ? raw.name.trim().slice(0, 120) : '';
      const price = Number(raw?.price);
      if (name.length < 2 || !Number.isFinite(price) || price <= 0 || price > 100000) {
        continue;
      }
      const description =
        typeof raw?.description === 'string' ? raw.description.trim().slice(0, 1000) : '';
      const category =
        typeof raw?.category === 'string' && raw.category.trim()
          ? raw.category.trim().slice(0, 60)
          : 'Aged Accounts';
      const deliveryType = normalizeDeliveryType(raw?.deliveryType);
      const imageUrl = sanitizeImageUrl(typeof raw?.imageUrl === 'string' ? raw.imageUrl : '');

      let manualStock = 0;
      if (deliveryType === 'manual') {
        const rawNum = Number(raw?.manualStock);
        if (Number.isFinite(rawNum) && rawNum >= 0) {
          manualStock = Math.min(1000000, Math.floor(rawNum));
        } else if (Array.isArray(raw?.stockItems) && raw.stockItems.length === 1 && /^\d+$/.test(String(raw.stockItems[0]).trim())) {
          manualStock = Math.min(1000000, Number(String(raw.stockItems[0]).trim()));
        } else if (Array.isArray(raw?.stockItems)) {
          manualStock = raw.stockItems.length;
        }
      }

      const info = insertProd.run(
        GUILD_ID,
        name,
        description,
        Number(price.toFixed(2)),
        imageUrl,
        category,
        deliveryType,
        manualStock,
        ts
      );
      const pid = Number(info.lastInsertRowid);
      createdCount += 1;

      if (deliveryType === 'manual') {
        stockAdded += manualStock;
      } else if (Array.isArray(raw?.stockItems)) {
        for (const s of raw.stockItems.slice(0, 200)) {
          if (typeof s === 'string' && s.trim()) {
            insertStock.run(pid, s.trim().slice(0, 1000), ts);
            stockAdded += 1;
          }
        }
      }
    }
  });

  tx();
  logSecurityEvent(
    req.admin!.username,
    'admin',
    'PRODUCT_MASS_IMPORT',
    `Imported ${createdCount} products and ${stockAdded} stock items`,
    getClientIp(req)
  );
  res.status(201).json({ createdCount, stockAdded });
});

app.patch('/api/admin/products/:id', requireAdmin('manage_products'), (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid product ID.' });
    return;
  }

  const existing = db
    .prepare(
      "SELECT id, name, description, price, category, image_url, COALESCE(delivery_type, 'automatic') as delivery_type, COALESCE(manual_stock, 0) as manual_stock, active FROM products WHERE id = ?"
    )
    .get(id) as
    | {
        id: number;
        name: string;
        description: string;
        price: number;
        category: string;
        image_url: string;
        delivery_type: 'automatic' | 'manual';
        manual_stock: number;
        active: number;
      }
    | undefined;

  if (!existing) {
    res.status(404).json({ error: 'Product not found.' });
    return;
  }

  const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 120) : existing.name;
  const description =
    typeof req.body?.description === 'string'
      ? req.body.description.trim().slice(0, 1000)
      : existing.description;
  const category =
    typeof req.body?.category === 'string'
      ? req.body.category.trim().slice(0, 60)
      : existing.category;
  const deliveryType =
    req.body?.deliveryType !== undefined
      ? normalizeDeliveryType(req.body.deliveryType)
      : existing.delivery_type;
  const manualStock =
    req.body?.manualStock !== undefined && Number.isFinite(Number(req.body.manualStock))
      ? Math.max(0, Math.min(1000000, Math.floor(Number(req.body.manualStock))))
      : existing.manual_stock;
  const price = req.body?.price !== undefined ? Number(req.body.price) : existing.price;
  const active =
    req.body?.active !== undefined ? (req.body.active ? 1 : 0) : existing.active;
  const imageUrl =
    req.body?.imageUrl !== undefined
      ? sanitizeImageUrl(String(req.body.imageUrl))
      : existing.image_url;

  if (!Number.isFinite(price) || price <= 0) {
    res.status(400).json({ error: 'Invalid price.' });
    return;
  }

  db.prepare(
    'UPDATE products SET name = ?, description = ?, price = ?, category = ?, image_url = ?, delivery_type = ?, manual_stock = ?, active = ? WHERE id = ?'
  ).run(name, description, Number(price.toFixed(2)), category, imageUrl, deliveryType, manualStock, active, id);

  res.json({ ok: true });
});

app.delete('/api/admin/products/:id', requireAdmin('manage_products'), (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid product ID.' });
    return;
  }

  db.prepare('UPDATE products SET active = 0 WHERE id = ?').run(id);
  logSecurityEvent(req.admin!.username, 'admin', 'PRODUCT_REMOVE', `Hidden product #${id}`, getClientIp(req));
  res.json({ ok: true });
});

// Stock Management
app.get('/api/admin/products/:id/stock', requireAdmin('manage_stock'), (req, res) => {
  const productId = Number(req.params.id);
  if (!Number.isInteger(productId) || productId <= 0) {
    res.status(400).json({ error: 'Invalid product ID.' });
    return;
  }

  const rows = db
    .prepare(
      'SELECT id, item, created_at FROM stock WHERE product_id = ? AND order_id IS NULL ORDER BY id ASC LIMIT 500'
    )
    .all(productId);
  res.json({ stock: rows });
});

app.post('/api/admin/products/:id/stock', requireAdmin('manage_stock'), (req: AuthedRequest, res) => {
  const productId = Number(req.params.id);
  const rawItems = typeof req.body?.items === 'string' ? req.body.items : '';

  if (!Number.isInteger(productId) || productId <= 0) {
    res.status(400).json({ error: 'Invalid product ID.' });
    return;
  }
  const prod = db
    .prepare(
      "SELECT id, name, COALESCE(delivery_type, 'automatic') as delivery_type, COALESCE(manual_stock, 0) as manual_stock FROM products WHERE id = ?"
    )
    .get(productId) as
    | { id: number; name: string; delivery_type: 'automatic' | 'manual'; manual_stock: number }
    | undefined;
  if (!prod) {
    res.status(404).json({ error: 'Product not found.' });
    return;
  }

  if (prod.delivery_type === 'manual' || req.body?.quantity !== undefined) {
    const qtyInput =
      req.body?.quantity !== undefined
        ? Number(req.body.quantity)
        : /^\d+$/.test(rawItems.trim())
          ? Number(rawItems.trim())
          : NaN;
    const mode = req.body?.mode === 'add' ? 'add' : 'set';

    if (!Number.isInteger(qtyInput) || qtyInput < 0 || qtyInput > 1000000) {
      res.status(400).json({ error: 'Enter a whole stock number between 0 and 1,000,000.' });
      return;
    }

    const nextStock =
      mode === 'add' ? Math.min(1000000, prod.manual_stock + qtyInput) : qtyInput;
    db.prepare('UPDATE products SET manual_stock = ? WHERE id = ?').run(nextStock, productId);

    logSecurityEvent(
      req.admin!.username,
      'admin',
      'MANUAL_STOCK_UPDATE',
      `${mode === 'add' ? 'Added' : 'Set'} manual stock for ${prod.name} (#${productId}) -> ${nextStock}`,
      getClientIp(req)
    );
    res.status(200).json({ added: qtyInput, manualStock: nextStock, mode });
    return;
  }

  const lines = rawItems
    .split(/\r?\n/)
    .map((l: string) => l.trim())
    .filter(Boolean);

  if (lines.length === 0 || lines.length > 500) {
    res.status(400).json({ error: 'Provide 1–500 non-empty stock lines.' });
    return;
  }

  const stmt = db.prepare('INSERT INTO stock (product_id, item, created_at) VALUES (?, ?, ?)');
  const ts = nowIso();
  const tx = db.transaction(() => {
    for (const line of lines) {
      stmt.run(productId, line.slice(0, 1000), ts);
    }
  });
  tx();

  logSecurityEvent(
    req.admin!.username,
    'admin',
    'STOCK_ADD',
    `Added ${lines.length} unit(s) to ${prod.name} (#${productId})`,
    getClientIp(req)
  );
  res.status(201).json({ added: lines.length });
});

app.delete('/api/admin/stock/:stockId', requireAdmin('manage_stock'), (req: AuthedRequest, res) => {
  const stockId = Number(req.params.stockId);
  if (!Number.isInteger(stockId) || stockId <= 0) {
    res.status(400).json({ error: 'Invalid stock ID.' });
    return;
  }
  const info = db
    .prepare('DELETE FROM stock WHERE id = ? AND order_id IS NULL')
    .run(stockId);
  if (info.changes === 0) {
    res.status(404).json({ error: 'Available stock item not found.' });
    return;
  }
  logSecurityEvent(req.admin!.username, 'admin', 'STOCK_REMOVE', `Removed stock unit #${stockId}`, getClientIp(req));
  res.json({ ok: true });
});

app.delete('/api/admin/products/:id/stock', requireAdmin('manage_stock'), (req: AuthedRequest, res) => {
  const productId = Number(req.params.id);
  if (!Number.isInteger(productId) || productId <= 0) {
    res.status(400).json({ error: 'Invalid product ID.' });
    return;
  }
  const prod = db
    .prepare("SELECT COALESCE(delivery_type, 'automatic') as delivery_type, COALESCE(manual_stock, 0) as manual_stock FROM products WHERE id = ?")
    .get(productId) as { delivery_type: string; manual_stock: number } | undefined;

  if (prod?.delivery_type === 'manual') {
    db.prepare('UPDATE products SET manual_stock = 0 WHERE id = ?').run(productId);
    logSecurityEvent(
      req.admin!.username,
      'admin',
      'MANUAL_STOCK_CLEAR',
      `Cleared manual stock (${prod.manual_stock}) for product #${productId}`,
      getClientIp(req)
    );
    res.json({ removed: prod.manual_stock });
    return;
  }

  const info = db
    .prepare('DELETE FROM stock WHERE product_id = ? AND order_id IS NULL')
    .run(productId);
  logSecurityEvent(
    req.admin!.username,
    'admin',
    'STOCK_CLEAR',
    `Cleared ${info.changes} stock unit(s) for product #${productId}`,
    getClientIp(req)
  );
  res.json({ removed: info.changes });
});

// Orders & Enquiries Management
app.get('/api/admin/orders', requireAdmin('manage_orders'), (_req, res) => {
  const orders = db
    .prepare(
      `SELECT id, customer_username, order_type, total, discount_code, discount_amount, status,
              payment_reference, payment_method, channel_id, notes, created_at, updated_at
       FROM orders
       ORDER BY id DESC LIMIT 200`
    )
    .all() as Array<Record<string, unknown>>;

  const itemStmt = db.prepare(
    'SELECT product_id, product_name, quantity, unit_price FROM order_items WHERE order_id = ?'
  );

  res.json({
    orders: orders.map((o) => ({
      ...o,
      items: itemStmt.all(o.id),
    })),
  });
});

app.post('/api/admin/orders/:id/approve', requireAdmin('manage_orders'), async (req: AuthedRequest, res) => {
  const orderId = Number(req.params.id);
  if (!Number.isInteger(orderId) || orderId <= 0) {
    res.status(400).json({ error: 'Invalid order ID.' });
    return;
  }

  const result = await fulfillOrderById(
    orderId,
    req.admin!.username,
    'admin',
    '',
    getClientIp(req)
  );
  if (!result.ok) {
    res.status(400).json({ error: result.error || 'Failed to approve order.' });
    return;
  }

  res.json({ ok: true, deliveredCount: result.deliveredCount });
});

app.post('/api/admin/orders/:id/reject', requireAdmin('manage_orders'), (req: AuthedRequest, res) => {
  const orderId = Number(req.params.id);
  if (!Number.isInteger(orderId) || orderId <= 0) {
    res.status(400).json({ error: 'Invalid order ID.' });
    return;
  }
  const order = db.prepare('SELECT status FROM orders WHERE id = ?').get(orderId) as
    | { status: string }
    | undefined;
  if (!order) {
    res.status(404).json({ error: 'Order not found.' });
    return;
  }
  if (['completed', 'rejected', 'cancelled'].includes(order.status)) {
    res.status(400).json({ error: 'Order is already closed.' });
    return;
  }

  db.prepare("UPDATE orders SET status = 'rejected', updated_at = ? WHERE id = ?").run(
    nowIso(),
    orderId
  );
  logSecurityEvent(req.admin!.username, 'admin', 'ORDER_REJECT', `Rejected order #${orderId}`, getClientIp(req));
  res.json({ ok: true });
});

app.get('/api/admin/enquiries', requireAdmin('manage_orders'), (_req, res) => {
  const rows = db
    .prepare(
      `SELECT e.*, p.name as matched_product_name, p.price as matched_product_price
       FROM enquiries e
       LEFT JOIN products p ON p.id = e.matched_product_id
       ORDER BY e.id DESC LIMIT 200`
    )
    .all();
  res.json({ enquiries: rows });
});

app.post('/api/admin/enquiries/:id/respond', requireAdmin('manage_orders'), async (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  const offerText =
    typeof req.body?.staffOffer === 'string' ? req.body.staffOffer.trim().slice(0, 500) : '';
  const status = req.body?.status === 'closed' ? 'closed' : 'offer_sent';

  if (!Number.isInteger(id) || id <= 0 || !offerText) {
    res.status(400).json({ error: 'Valid enquiry ID and offer response are required.' });
    return;
  }

  const enquiry = db
    .prepare('SELECT id, customer_username, query_product, target_price FROM enquiries WHERE id = ?')
    .get(id) as
    | { id: number; customer_username: string; query_product: string; target_price: number }
    | undefined;

  if (!enquiry) {
    res.status(404).json({ error: 'Enquiry not found.' });
    return;
  }

  db.prepare('UPDATE enquiries SET staff_offer = ?, status = ?, updated_at = ? WHERE id = ?').run(
    offerText,
    status,
    nowIso(),
    id
  );

  await postLogEmbed({
    title: `Enquiry #${id} Offer Prepared`,
    color: 0x3b82f6,
    fields: [
      { name: 'Customer', value: enquiry.customer_username, inline: true },
      { name: 'Product', value: enquiry.query_product, inline: true },
      { name: 'Offer', value: offerText },
      { name: 'Handled By', value: req.admin!.username, inline: true },
    ],
  });

  res.json({ ok: true });
});

// Discounts
app.get('/api/admin/discounts', requireAdmin('manage_products'), (_req, res) => {
  const discounts = db.prepare('SELECT * FROM discounts ORDER BY code ASC').all();
  res.json({ discounts });
});

app.post('/api/admin/discounts', requireAdmin('manage_products'), (req: AuthedRequest, res) => {
  const code = typeof req.body?.code === 'string' ? req.body.code.trim().toUpperCase() : '';
  const percent = Number(req.body?.percent);
  const maxUses = Number(req.body?.maxUses ?? 0);

  if (!/^[A-Z0-9-]{2,32}$/.test(code)) {
    res.status(400).json({ error: 'Discount code must be 2–32 letters, numbers, or hyphens.' });
    return;
  }
  if (!Number.isInteger(percent) || percent < 1 || percent > 90) {
    res.status(400).json({ error: 'Discount percent must be 1–90.' });
    return;
  }
  if (!Number.isInteger(maxUses) || maxUses < 0) {
    res.status(400).json({ error: 'Invalid max uses.' });
    return;
  }

  db.prepare(
    `INSERT INTO discounts (code, percent, max_uses, uses, active)
     VALUES (?, ?, ?, 0, 1)
     ON CONFLICT(code) DO UPDATE SET percent = excluded.percent, max_uses = excluded.max_uses, active = 1`
  ).run(code, percent, maxUses);

  logSecurityEvent(req.admin!.username, 'admin', 'DISCOUNT_CREATE', `${code} (${percent}%)`, getClientIp(req));
  res.status(201).json({ ok: true });
});

app.patch('/api/admin/discounts/:code', requireAdmin('manage_products'), (req: AuthedRequest, res) => {
  const existingCode = (req.params.code || '').trim().toUpperCase();
  const existing = db
    .prepare('SELECT code, percent, max_uses, uses, active FROM discounts WHERE code = ?')
    .get(existingCode) as
    | { code: string; percent: number; max_uses: number; uses: number; active: number }
    | undefined;

  if (!existing) {
    res.status(404).json({ error: 'Voucher code not found.' });
    return;
  }

  const nextCode =
    typeof req.body?.newCode === 'string' && req.body.newCode.trim()
      ? req.body.newCode.trim().toUpperCase()
      : existing.code;
  const percent =
    req.body?.percent !== undefined ? Number(req.body.percent) : existing.percent;
  const maxUses =
    req.body?.maxUses !== undefined ? Number(req.body.maxUses) : existing.max_uses;
  const active =
    req.body?.active !== undefined ? (Number(req.body.active) ? 1 : 0) : existing.active;
  const resetUses = Boolean(req.body?.resetUses);

  if (!/^[A-Z0-9-]{2,32}$/.test(nextCode)) {
    res.status(400).json({ error: 'Voucher code must be 2–32 letters, numbers, or hyphens.' });
    return;
  }
  if (!Number.isInteger(percent) || percent < 1 || percent > 90) {
    res.status(400).json({ error: 'Discount percent must be 1–90.' });
    return;
  }
  if (!Number.isInteger(maxUses) || maxUses < 0) {
    res.status(400).json({ error: 'Invalid max uses.' });
    return;
  }

  if (nextCode !== existingCode) {
    const conflict = db.prepare('SELECT code FROM discounts WHERE code = ?').get(nextCode);
    if (conflict) {
      res.status(409).json({ error: 'Another voucher already uses that code.' });
      return;
    }
  }

  const nextUses = resetUses ? 0 : existing.uses;
  db.prepare(
    'UPDATE discounts SET code = ?, percent = ?, max_uses = ?, uses = ?, active = ? WHERE code = ?'
  ).run(nextCode, percent, maxUses, nextUses, active, existingCode);

  if (nextCode !== existingCode) {
    try {
      db.prepare('UPDATE discord_cart_coupons SET code = ? WHERE code = ?').run(nextCode, existingCode);
    } catch {
      // Ignore if bot-managed table does not exist yet
    }
  }

  logSecurityEvent(
    req.admin!.username,
    'admin',
    'DISCOUNT_EDIT',
    `${existingCode} -> ${nextCode} (${percent}%, active=${active})`,
    getClientIp(req)
  );
  res.json({ ok: true });
});

app.delete('/api/admin/discounts/:code', requireAdmin('manage_products'), (req: AuthedRequest, res) => {
  const code = (req.params.code || '').trim().toUpperCase();
  const result = db.prepare('DELETE FROM discounts WHERE code = ?').run(code);
  if (result.changes === 0) {
    res.status(404).json({ error: 'Voucher code not found.' });
    return;
  }
  try {
    db.prepare('DELETE FROM discord_cart_coupons WHERE code = ?').run(code);
  } catch {
    // Ignore if bot-managed table does not exist yet
  }
  logSecurityEvent(req.admin!.username, 'admin', 'DISCOUNT_DELETE', code, getClientIp(req));
  res.json({ ok: true });
});

// Verified Discord Members Management
app.get('/api/admin/users', requireAdmin('manage_users'), (_req, res) => {
  const users = db
    .prepare(
      'SELECT id, discord_user_id, username, verified, created_at, last_login_at FROM web_users ORDER BY id DESC LIMIT 200'
    )
    .all();
  res.json({ users });
});

app.post('/api/admin/users', requireAdmin('manage_users'), (req: AuthedRequest, res) => {
  const username = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const discordUserId =
    typeof req.body?.discordUserId === 'string' && req.body.discordUserId.trim()
      ? req.body.discordUserId.trim()
      : null;

  if (username.length < 2 || username.length > 64) {
    res.status(400).json({ error: 'Discord username must be 2–64 characters.' });
    return;
  }
  if (password.length < 6 || password.length > 200) {
    res.status(400).json({ error: 'Password must be at least 6 characters.' });
    return;
  }
  if (discordUserId && !/^\d{15,22}$/.test(discordUserId)) {
    res.status(400).json({ error: 'Discord User ID must be a valid numeric snowflake.' });
    return;
  }

  const existing = db
    .prepare('SELECT id FROM web_users WHERE username = ? COLLATE NOCASE')
    .get(username);
  if (existing) {
    res.status(409).json({ error: 'That Discord username is already registered.' });
    return;
  }

  const hash = hashPassword(password);
  const info = db
    .prepare(
      `INSERT INTO web_users (discord_user_id, username, password_hash, verified, created_at)
       VALUES (?, ?, ?, 1, ?)`
    )
    .run(discordUserId, username, hash, nowIso());

  logSecurityEvent(
    req.admin!.username,
    'admin',
    'USER_PROVISIONED',
    `Verified member created: ${username}`,
    getClientIp(req)
  );
  res.status(201).json({ id: Number(info.lastInsertRowid) });
});

app.patch('/api/admin/users/:id', requireAdmin('manage_users'), (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid user ID.' });
    return;
  }
  const verified = req.body?.verified ? 1 : 0;
  db.prepare('UPDATE web_users SET verified = ? WHERE id = ?').run(verified, id);
  logSecurityEvent(req.admin!.username, 'admin', 'USER_TOGGLE', `User #${id} verified=${verified}`, getClientIp(req));
  res.json({ ok: true });
});

// Multi-Admin RBAC Management
app.get('/api/admin/admins', requireAdmin('manage_admins'), (_req, res) => {
  const rows = db
    .prepare(
      'SELECT id, username, is_super_admin, permissions, active, created_by, created_at, last_login_at FROM admins ORDER BY id ASC'
    )
    .all() as Array<{
    id: number;
    username: string;
    is_super_admin: number;
    permissions: string;
    active: number;
    created_by: string;
    created_at: string;
    last_login_at: string;
  }>;

  res.json({
    admins: rows.map((r) => ({
      ...r,
      isSuperAdmin: r.is_super_admin === 1,
      permissions: (() => {
        try {
          return JSON.parse(r.permissions);
        } catch {
          return [];
        }
      })(),
    })),
    availablePermissions: ALL_PERMISSIONS,
  });
});

app.post('/api/admin/admins', requireAdmin('manage_admins'), (req: AuthedRequest, res) => {
  const username = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const rawPerms = Array.isArray(req.body?.permissions) ? req.body.permissions : [];

  if (username.length < 3 || username.length > 64) {
    res.status(400).json({ error: 'Admin username must be 3–64 characters.' });
    return;
  }
  if (password.length < 8 || password.length > 200) {
    res.status(400).json({ error: 'Admin password must be at least 8 characters.' });
    return;
  }

  // Only super admins can grant manage_admins
  const filteredPerms = rawPerms.filter(
    (p: unknown): p is AdminPermission =>
      typeof p === 'string' &&
      ALL_PERMISSIONS.includes(p as AdminPermission) &&
      (req.admin!.isSuperAdmin || p !== 'manage_admins')
  );

  const existing = db
    .prepare('SELECT id FROM admins WHERE username = ? COLLATE NOCASE')
    .get(username);
  if (existing) {
    res.status(409).json({ error: 'An admin with that username already exists.' });
    return;
  }

  const hash = hashPassword(password);
  const info = db
    .prepare(
      `INSERT INTO admins (username, password_hash, is_super_admin, permissions, active, created_by, created_at)
       VALUES (?, ?, 0, ?, 1, ?, ?)`
    )
    .run(username, hash, JSON.stringify(filteredPerms), req.admin!.username, nowIso());

  logSecurityEvent(
    req.admin!.username,
    'admin',
    'ADMIN_CREATED',
    `Created sub-admin ${username} with perms: ${filteredPerms.join(', ')}`,
    getClientIp(req)
  );
  res.status(201).json({ id: Number(info.lastInsertRowid) });
});

app.patch('/api/admin/admins/:id', requireAdmin('manage_admins'), (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid admin ID.' });
    return;
  }
  const target = db
    .prepare('SELECT id, username, is_super_admin FROM admins WHERE id = ?')
    .get(id) as { id: number; username: string; is_super_admin: number } | undefined;

  if (!target) {
    res.status(404).json({ error: 'Admin not found.' });
    return;
  }
  if (target.is_super_admin === 1) {
    res.status(403).json({ error: 'Main Admin permissions cannot be downgraded.' });
    return;
  }

  const rawPerms = Array.isArray(req.body?.permissions) ? req.body.permissions : null;
  const active = req.body?.active !== undefined ? (req.body.active ? 1 : 0) : null;

  if (rawPerms) {
    const filteredPerms = rawPerms.filter(
      (p: unknown): p is AdminPermission =>
        typeof p === 'string' &&
        ALL_PERMISSIONS.includes(p as AdminPermission) &&
        (req.admin!.isSuperAdmin || p !== 'manage_admins')
    );
    db.prepare('UPDATE admins SET permissions = ? WHERE id = ?').run(
      JSON.stringify(filteredPerms),
      id
    );
  }
  if (active !== null) {
    db.prepare('UPDATE admins SET active = ? WHERE id = ?').run(active, id);
    if (active === 0) {
      db.prepare("UPDATE sessions SET revoked = 1 WHERE subject_type = 'admin' AND subject_id = ?").run(
        id
      );
    }
  }

  logSecurityEvent(req.admin!.username, 'admin', 'ADMIN_UPDATED', `Updated admin #${id}`, getClientIp(req));
  res.json({ ok: true });
});

app.delete('/api/admin/admins/:id', requireAdmin('manage_admins'), (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid admin ID.' });
    return;
  }
  const target = db
    .prepare('SELECT is_super_admin, username FROM admins WHERE id = ?')
    .get(id) as { is_super_admin: number; username: string } | undefined;

  if (!target) {
    res.status(404).json({ error: 'Admin not found.' });
    return;
  }
  if (target.is_super_admin === 1) {
    res.status(403).json({ error: 'Main Admin cannot be deleted.' });
    return;
  }

  db.prepare("UPDATE sessions SET revoked = 1 WHERE subject_type = 'admin' AND subject_id = ?").run(id);
  db.prepare('DELETE FROM admins WHERE id = ?').run(id);
  logSecurityEvent(req.admin!.username, 'admin', 'ADMIN_DELETED', `Deleted admin ${target.username}`, getClientIp(req));
  res.json({ ok: true });
});

app.get('/api/admin/audit-logs', requireAdmin('manage_admins'), (_req, res) => {
  const logs = db
    .prepare('SELECT * FROM security_audit_logs ORDER BY id DESC LIMIT 100')
    .all();
  res.json({ logs });
});

app.post('/api/admin/upload-image', requireAdmin('manage_products'), (req: AuthedRequest, res) => {
  const dataUrl = typeof req.body?.dataUrl === 'string' ? req.body.dataUrl : '';
  try {
    const url = saveValidatedImageUpload(dataUrl, UPLOADS_DIR);
    logSecurityEvent(
      req.admin!.username,
      'admin',
      'IMAGE_UPLOADED',
      `Uploaded validated image asset ${url}`,
      getClientIp(req)
    );
    res.status(201).json({ url });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid image upload.' });
  }
});

app.patch('/api/admin/shop-settings', requireAdmin('manage_products'), (req: AuthedRequest, res) => {
  const upsert = db.prepare(
    'INSERT INTO shop_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  );
  const envUpdates: Record<string, string | null> = {};
  if (typeof req.body?.shopName === 'string' && req.body.shopName.trim()) {
    upsert.run('shop_name', req.body.shopName.trim().slice(0, 60));
  }
  if (typeof req.body?.logoUrl === 'string') {
    upsert.run('logo_url', sanitizeImageUrl(req.body.logoUrl));
  }
  if (typeof req.body?.currency === 'string' && req.body.currency.trim()) {
    upsert.run('currency', req.body.currency.trim().slice(0, 6));
  }
  if (typeof req.body?.paymentInstructions === 'string' && req.body.paymentInstructions.trim()) {
    upsert.run('payment_instructions', req.body.paymentInstructions.trim().slice(0, 500));
  }
  if (typeof req.body?.ownerDiscordId === 'string') {
    upsert.run('owner_discord_id', req.body.ownerDiscordId.trim().slice(0, 64));
  }
  const cryptoFields: Array<[string, string, string]> = [
    ['ltcAddress', 'ltc_address', 'LTC_ADDRESS'],
    ['btcAddress', 'btc_address', 'BTC_ADDRESS'],
    ['ethAddress', 'eth_address', 'ETH_ADDRESS'],
    ['solAddress', 'sol_address', 'SOL_ADDRESS'],
  ];
  for (const [bodyKey, dbKey, envKey] of cryptoFields) {
    if (typeof req.body?.[bodyKey] === 'string') {
      const cleaned = sanitizeEnvLineValue(req.body[bodyKey]).slice(0, 160);
      upsert.run(dbKey, cleaned);
      process.env[envKey] = cleaned;
      envUpdates[envKey] = cleaned;
    }
  }
  if (Object.keys(envUpdates).length > 0) {
    try {
      upsertEnvFile(envUpdates);
    } catch {
      // Non-fatal if .env is read-only
    }
  }
  logSecurityEvent(
    req.admin!.username,
    'admin',
    'SHOP_SETTINGS_UPDATED',
    'Updated shop branding / wallet settings',
    getClientIp(req)
  );
  res.json({ settings: getShopSettings() });
});

// --------------------------- MAIN ADMIN: ENV CONFIG, SECRETS & BACKUPS ---------------------------

function requireSuperAdmin(req: AuthedRequest, res: express.Response, next: express.NextFunction): void {
  if (!req.admin?.isSuperAdmin) {
    res.status(403).json({ error: 'Only the Main Admin can manage bot environment settings or backups.' });
    return;
  }
  next();
}

function isValidSnowflakeOrEmpty(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  return trimmed === '' || /^\d{15,22}$/.test(trimmed);
}

function sanitizeEnvLineValue(value: string): string {
  return value.replace(/[\r\n]/g, '').trim();
}

function upsertEnvFile(updates: Record<string, string | null>): void {
  const lines = fs.existsSync(ENV_FILE_PATH)
    ? fs.readFileSync(ENV_FILE_PATH, 'utf8').split(/\r?\n/)
    : [];
  const handled = new Set<string>();
  const nextLines: string[] = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#') || !trimmed.includes('=')) {
      if (line !== '' || nextLines.length > 0) {
        nextLines.push(line);
      }
      continue;
    }
    const eqIdx = line.indexOf('=');
    const key = line.slice(0, eqIdx).trim();
    if (Object.prototype.hasOwnProperty.call(updates, key)) {
      handled.add(key);
      const val = updates[key];
      if (val === null) {
        continue;
      }
      const safe = sanitizeEnvLineValue(val).replace(/"/g, '\\"');
      nextLines.push(`${key}="${safe}"`);
    } else {
      nextLines.push(line);
    }
  }

  for (const [key, val] of Object.entries(updates)) {
    if (!handled.has(key) && val !== null) {
      const safe = sanitizeEnvLineValue(val).replace(/"/g, '\\"');
      nextLines.push(`${key}="${safe}"`);
    }
  }

  const content = nextLines.join('\n').replace(/\n+$/, '') + '\n';
  fs.writeFileSync(ENV_FILE_PATH, content, { encoding: 'utf8', mode: 0o600 });
}

app.get('/api/admin/env-config', requireAdmin(), requireSuperAdmin, (_req, res) => {
  const cfg = getRuntimeBotConfig();
  const secretRow = db
    .prepare("SELECT value FROM shop_settings WHERE key = 'session_secret'")
    .get() as { value?: string } | undefined;
  const sessionSecretConfigured = Boolean(
    (secretRow?.value && secretRow.value.trim().length >= 32) ||
      (process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim().length >= 32)
  );
  const adminEnvManaged = Boolean(
    (process.env.ADMIN_USERNAME || '').trim() && (process.env.ADMIN_PASSWORD || '')
  );

  res.json({
    config: {
      shopName: cfg.shopName,
      currency: cfg.currency,
      paymentInstructions: cfg.paymentInstructions,
      ownerDiscordId: cfg.ownerDiscordId,
      ltcAddress: cfg.ltcAddress,
      btcAddress: cfg.btcAddress,
      ethAddress: cfg.ethAddress,
      solAddress: cfg.solAddress,
      stripePublishableKey: cfg.stripePublishableKey,
      stripeCurrency: cfg.stripeCurrency,
      stripeSecretConfigured: cfg.stripeSecretConfigured,
      stripeSecretHint: cfg.stripeSecretHint,
      stripeWebhookConfigured: cfg.stripeWebhookConfigured,
      stripeWebhookHint: cfg.stripeWebhookHint,
      guildId: cfg.guildId,
      staffRoleId: cfg.staffRoleId,
      verifiedRoleId: cfg.verifiedRoleId,
      unverifiedRoleId: cfg.unverifiedRoleId,
      verifyChannelId: cfg.verifyChannelId,
      orderCategoryId: cfg.orderCategoryId,
      logChannelId: cfg.logChannelId,
      botTokenConfigured: cfg.botTokenConfigured,
      botTokenHint: cfg.botTokenHint,
      botRestartRequestedAt: cfg.botRestartRequestedAt,
      sessionSecretConfigured,
      adminEnvManaged,
    },
  });
});

app.patch('/api/admin/env-config', requireAdmin(), requireSuperAdmin, async (req: AuthedRequest, res) => {
  const snowflakeFields: Array<[string, string, string]> = [
    ['guildId', 'discord_guild_id', 'GUILD_ID'],
    ['staffRoleId', 'discord_staff_role_id', 'STAFF_ROLE_ID'],
    ['verifiedRoleId', 'discord_verified_role_id', 'VERIFIED_ROLE_ID'],
    ['unverifiedRoleId', 'discord_unverified_role_id', 'UNVERIFIED_ROLE_ID'],
    ['verifyChannelId', 'discord_verify_channel_id', 'VERIFY_CHANNEL_ID'],
    ['orderCategoryId', 'discord_order_category_id', 'ORDER_CATEGORY_ID'],
    ['logChannelId', 'discord_log_channel_id', 'LOG_CHANNEL_ID'],
    ['ownerDiscordId', 'owner_discord_id', 'OWNER_DISCORD_ID'],
  ];

  const body = (req.body || {}) as Record<string, unknown>;
  for (const [fieldKey] of snowflakeFields) {
    if (body[fieldKey] !== undefined && !isValidSnowflakeOrEmpty(body[fieldKey])) {
      res.status(400).json({ error: `${fieldKey} must be empty or a valid 15–22 digit Discord ID.` });
      return;
    }
  }

  const upsert = db.prepare(
    'INSERT INTO shop_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  );
  const envUpdates: Record<string, string | null> = {};

  for (const [bodyKey, dbKey, envKey] of snowflakeFields) {
    if (typeof body[bodyKey] === 'string') {
      const cleaned = sanitizeEnvLineValue(body[bodyKey]);
      upsert.run(dbKey, cleaned);
      process.env[envKey] = cleaned;
      envUpdates[envKey] = cleaned;
    }
  }

  const cryptoEnvFields: Array<[string, string, string]> = [
    ['ltcAddress', 'ltc_address', 'LTC_ADDRESS'],
    ['btcAddress', 'btc_address', 'BTC_ADDRESS'],
    ['ethAddress', 'eth_address', 'ETH_ADDRESS'],
    ['solAddress', 'sol_address', 'SOL_ADDRESS'],
  ];
  for (const [bodyKey, dbKey, envKey] of cryptoEnvFields) {
    if (typeof body[bodyKey] === 'string') {
      const cleaned = sanitizeEnvLineValue(body[bodyKey]).slice(0, 160);
      upsert.run(dbKey, cleaned);
      process.env[envKey] = cleaned;
      envUpdates[envKey] = cleaned;
    }
  }

  if (typeof body.stripePublishableKey === 'string') {
    const pk = sanitizeEnvLineValue(body.stripePublishableKey).slice(0, 240);
    if (pk && (!pk.startsWith('pk_') || /\s/.test(pk))) {
      res.status(400).json({ error: 'STRIPE_PUBLISHABLE_KEY must start with pk_ or be empty.' });
      return;
    }
    upsert.run('stripe_publishable_key', pk);
    process.env.STRIPE_PUBLISHABLE_KEY = pk;
    envUpdates.STRIPE_PUBLISHABLE_KEY = pk;
  }

  if (typeof body.stripeCurrency === 'string') {
    const sc = sanitizeEnvLineValue(body.stripeCurrency).toLowerCase() || 'usd';
    if (!/^[a-z]{3}$/.test(sc)) {
      res.status(400).json({ error: 'STRIPE_CURRENCY must be a 3-letter ISO code (e.g. usd, eur, gbp).' });
      return;
    }
    upsert.run('stripe_currency', sc);
    process.env.STRIPE_CURRENCY = sc;
    envUpdates.STRIPE_CURRENCY = sc;
  }

  if (body.clearStripeSecretKey === true) {
    db.prepare("DELETE FROM shop_settings WHERE key = 'stripe_secret_key'").run();
    delete process.env.STRIPE_SECRET_KEY;
    envUpdates.STRIPE_SECRET_KEY = '';
  } else if (typeof body.stripeSecretKey === 'string' && body.stripeSecretKey.trim()) {
    const sk = sanitizeEnvLineValue(body.stripeSecretKey);
    if (/[\s\r\n]/.test(sk) || (!(sk.startsWith('sk_') || sk.startsWith('rk_')) || sk.length < 20 || sk.length > 240)) {
      res.status(400).json({ error: 'STRIPE_SECRET_KEY must start with sk_ or rk_.' });
      return;
    }
    upsert.run('stripe_secret_key', sk);
    process.env.STRIPE_SECRET_KEY = sk;
    envUpdates.STRIPE_SECRET_KEY = sk;
  }

  if (body.clearStripeWebhookSecret === true) {
    db.prepare("DELETE FROM shop_settings WHERE key = 'stripe_webhook_secret'").run();
    delete process.env.STRIPE_WEBHOOK_SECRET;
    envUpdates.STRIPE_WEBHOOK_SECRET = '';
  } else if (typeof body.stripeWebhookSecret === 'string' && body.stripeWebhookSecret.trim()) {
    const wh = sanitizeEnvLineValue(body.stripeWebhookSecret);
    if (/[\s\r\n]/.test(wh) || !wh.startsWith('whsec_') || wh.length < 20 || wh.length > 240) {
      res.status(400).json({ error: 'STRIPE_WEBHOOK_SECRET must start with whsec_.' });
      return;
    }
    upsert.run('stripe_webhook_secret', wh);
    process.env.STRIPE_WEBHOOK_SECRET = wh;
    envUpdates.STRIPE_WEBHOOK_SECRET = wh;
  }

  if (typeof body.shopName === 'string' && body.shopName.trim()) {
    const cleaned = sanitizeEnvLineValue(body.shopName).slice(0, 60);
    upsert.run('shop_name', cleaned);
    process.env.SHOP_NAME = cleaned;
    envUpdates.SHOP_NAME = cleaned;
  }
  if (typeof body.currency === 'string' && body.currency.trim()) {
    const cleaned = sanitizeEnvLineValue(body.currency).slice(0, 6);
    upsert.run('currency', cleaned);
    process.env.SHOP_CURRENCY = cleaned;
    envUpdates.SHOP_CURRENCY = cleaned;
  }
  if (typeof body.paymentInstructions === 'string' && body.paymentInstructions.trim()) {
    const cleaned = sanitizeEnvLineValue(body.paymentInstructions).slice(0, 500);
    upsert.run('payment_instructions', cleaned);
    process.env.PAYMENT_INSTRUCTIONS = cleaned;
    envUpdates.PAYMENT_INSTRUCTIONS = cleaned;
  }

  let tokenChanged = false;
  if (body.clearDiscordToken === true) {
    db.prepare("DELETE FROM shop_settings WHERE key = 'discord_token'").run();
    delete process.env.DISCORD_TOKEN;
    envUpdates.DISCORD_TOKEN = '';
    tokenChanged = true;
  } else if (typeof body.discordToken === 'string' && body.discordToken.trim()) {
    const token = body.discordToken.trim();
    if (/[\s\r\n]/.test(token) || token.length < 20 || token.length > 200) {
      res.status(400).json({ error: 'Discord bot token format looks invalid.' });
      return;
    }
    upsert.run('discord_token', token);
    process.env.DISCORD_TOKEN = token;
    envUpdates.DISCORD_TOKEN = token;
    tokenChanged = true;
  }

  if (tokenChanged) {
    upsert.run('bot_restart_requested_at', nowIso());
  }

  try {
    if (Object.keys(envUpdates).length > 0) {
      upsertEnvFile(envUpdates);
    }
  } catch {
    // SQLite settings remain authoritative if .env cannot be written
  }

  let lockdownUpdatedChannels = 0;
  const updated = getRuntimeBotConfig();
  if (updated.botTokenConfigured && updated.guildId && updated.unverifiedRoleId) {
    const lockRes = await applyUnverifiedRoleLockdown();
    if (lockRes.ok) {
      lockdownUpdatedChannels = lockRes.updatedChannels;
    }
  }

  logSecurityEvent(
    req.admin!.username,
    'admin',
    'ENV_CONFIG_UPDATED',
    tokenChanged ? 'Updated Discord/Stripe config and rotated bot token' : 'Updated Discord/Stripe env settings',
    getClientIp(req)
  );

  res.json({
    lockdownUpdatedChannels,
    config: {
      shopName: updated.shopName,
      currency: updated.currency,
      paymentInstructions: updated.paymentInstructions,
      ownerDiscordId: updated.ownerDiscordId,
      ltcAddress: updated.ltcAddress,
      btcAddress: updated.btcAddress,
      ethAddress: updated.ethAddress,
      solAddress: updated.solAddress,
      stripePublishableKey: updated.stripePublishableKey,
      stripeCurrency: updated.stripeCurrency,
      stripeSecretConfigured: updated.stripeSecretConfigured,
      stripeSecretHint: updated.stripeSecretHint,
      stripeWebhookConfigured: updated.stripeWebhookConfigured,
      stripeWebhookHint: updated.stripeWebhookHint,
      guildId: updated.guildId,
      staffRoleId: updated.staffRoleId,
      verifiedRoleId: updated.verifiedRoleId,
      unverifiedRoleId: updated.unverifiedRoleId,
      verifyChannelId: updated.verifyChannelId,
      orderCategoryId: updated.orderCategoryId,
      logChannelId: updated.logChannelId,
      botTokenConfigured: updated.botTokenConfigured,
      botTokenHint: updated.botTokenHint,
      botRestartRequestedAt: updated.botRestartRequestedAt,
    },
  });
});

app.post('/api/admin/discord/lock-unverified', requireAdmin(), requireSuperAdmin, async (req: AuthedRequest, res) => {
  const result = await applyUnverifiedRoleLockdown();
  if (!result.ok) {
    res.status(400).json({ error: result.error || 'Failed to apply channel lockdown.' });
    return;
  }
  logSecurityEvent(
    req.admin!.username,
    'admin',
    'UNVERIFIED_LOCKDOWN_APPLIED',
    `Hidden all non-verify channels on Unverified Role across ${result.updatedChannels} channel(s)`,
    getClientIp(req)
  );
  res.json({ ok: true, updatedChannels: result.updatedChannels });
});

app.post('/api/admin/bot/restart', requireAdmin(), requireSuperAdmin, (req: AuthedRequest, res) => {
  const ts = nowIso();
  db.prepare(
    "INSERT INTO shop_settings (key, value) VALUES ('bot_restart_requested_at', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value"
  ).run(ts);
  logSecurityEvent(req.admin!.username, 'admin', 'BOT_RESTART_REQUESTED', 'Queued Discord bot worker restart', getClientIp(req));
  res.json({ ok: true, botRestartRequestedAt: ts });
});

app.post('/api/admin/change-password', requireAdmin(), (req: AuthedRequest, res) => {
  const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
  const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

  if (req.admin!.id === 0) {
    res.status(400).json({
      error: 'Admin credentials are currently overridden by ADMIN_USERNAME / ADMIN_PASSWORD environment variables.',
    });
    return;
  }

  if (newPassword.length < 8 || newPassword.length > 200) {
    res.status(400).json({ error: 'New password must be 8–200 characters.' });
    return;
  }

  const row = db
    .prepare('SELECT id, password_hash FROM admins WHERE id = ?')
    .get(req.admin!.id) as { id: number; password_hash: string } | undefined;

  if (!row || !verifyPassword(currentPassword, row.password_hash)) {
    res.status(401).json({ error: 'Current password is incorrect.' });
    return;
  }

  const nextHash = hashPassword(newPassword);
  db.prepare('UPDATE admins SET password_hash = ? WHERE id = ?').run(nextHash, row.id);
  db.prepare(
    "UPDATE sessions SET revoked = 1 WHERE subject_type = 'admin' AND subject_id = ? AND token_id != ?"
  ).run(row.id, req.tokenJti || '');

  logSecurityEvent(req.admin!.username, 'admin', 'ADMIN_PASSWORD_CHANGED', 'Admin password updated', getClientIp(req));
  res.json({ ok: true });
});

app.post('/api/admin/rotate-session-secret', requireAdmin(), requireSuperAdmin, (req: AuthedRequest, res) => {
  const nextSecret = crypto.randomBytes(32).toString('hex');
  db.prepare(
    "INSERT INTO shop_settings (key, value) VALUES ('session_secret', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value"
  ).run(nextSecret);
  process.env.SESSION_SECRET = nextSecret;
  try {
    upsertEnvFile({ SESSION_SECRET: nextSecret });
  } catch {
    // Non-fatal if filesystem blocks .env creation
  }

  db.prepare('UPDATE sessions SET revoked = 1').run();
  const newToken = issueSessionToken('admin', req.admin!.id, req.admin!.username, getClientIp(req));

  logSecurityEvent(
    req.admin!.username,
    'admin',
    'SESSION_SECRET_ROTATED',
    'Rotated HMAC session signing key and invalidated all prior sessions',
    getClientIp(req)
  );
  res.json({ ok: true, newToken });
});

const BACKUP_FILENAME_REGEX = /^blank_store_backup_\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}(?:_[a-f0-9]{6})?\.(sqlite3|json)$/;

function listBackupFiles(): Array<{
  filename: string;
  format: 'sqlite3' | 'json';
  sizeBytes: number;
  createdAt: string;
}> {
  fs.mkdirSync(BACKUPS_DIR, { recursive: true });
  const entries = fs.readdirSync(BACKUPS_DIR, { withFileTypes: true });
  const results: Array<{
    filename: string;
    format: 'sqlite3' | 'json';
    sizeBytes: number;
    createdAt: string;
  }> = [];

  for (const entry of entries) {
    if (!entry.isFile() || !BACKUP_FILENAME_REGEX.test(entry.name)) {
      continue;
    }
    const resolved = path.resolve(BACKUPS_DIR, entry.name);
    if (!resolved.startsWith(BACKUPS_DIR + path.sep)) {
      continue;
    }
    const stat = fs.statSync(resolved);
    results.push({
      filename: entry.name,
      format: entry.name.endsWith('.sqlite3') ? 'sqlite3' : 'json',
      sizeBytes: stat.size,
      createdAt: stat.mtime.toISOString(),
    });
  }

  results.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return results;
}

app.get('/api/admin/backups', requireAdmin(), requireSuperAdmin, (_req, res) => {
  res.json({ backups: listBackupFiles() });
});

app.post('/api/admin/backups', requireAdmin(), requireSuperAdmin, async (req: AuthedRequest, res) => {
  try {
    fs.mkdirSync(BACKUPS_DIR, { recursive: true });
    const stamp = new Date()
      .toISOString()
      .replace(/T/, '_')
      .replace(/:/g, '-')
      .slice(0, 19);
    const suffix = crypto.randomBytes(3).toString('hex');
    const sqliteFilename = `blank_store_backup_${stamp}_${suffix}.sqlite3`;
    const jsonFilename = `blank_store_backup_${stamp}_${suffix}.json`;

    const sqlitePath = path.resolve(BACKUPS_DIR, sqliteFilename);
    const jsonPath = path.resolve(BACKUPS_DIR, jsonFilename);
    if (!sqlitePath.startsWith(BACKUPS_DIR + path.sep) || !jsonPath.startsWith(BACKUPS_DIR + path.sep)) {
      res.status(400).json({ error: 'Invalid backup destination path.' });
      return;
    }

    await db.backup(sqlitePath);

    // Sanitized JSON snapshot (excludes password hashes, session tokens, and raw bot/Stripe/signing secrets)
    const safeSettings = (
      db.prepare('SELECT key, value FROM shop_settings').all() as Array<{ key: string; value: string }>
    ).filter(
      (r) =>
        !['discord_token', 'session_secret', 'stripe_secret_key', 'stripe_webhook_secret'].includes(
          r.key
        )
    );

    const snapshot = {
      exportedAt: nowIso(),
      shopName: getShopSettings().shopName,
      products: db.prepare('SELECT * FROM products ORDER BY id ASC').all(),
      stock: db.prepare('SELECT * FROM stock ORDER BY id ASC').all(),
      discounts: db.prepare('SELECT * FROM discounts ORDER BY code ASC').all(),
      orders: db.prepare('SELECT * FROM orders ORDER BY id ASC').all(),
      order_items: db.prepare('SELECT * FROM order_items ORDER BY id ASC').all(),
      enquiries: db.prepare('SELECT * FROM enquiries ORDER BY id ASC').all(),
      web_users: db
        .prepare('SELECT id, discord_user_id, username, verified, created_at, last_login_at FROM web_users ORDER BY id ASC')
        .all(),
      shop_settings: safeSettings,
      security_audit_logs: db
        .prepare('SELECT * FROM security_audit_logs ORDER BY id DESC LIMIT 500')
        .all(),
    };

    fs.writeFileSync(jsonPath, JSON.stringify(snapshot, null, 2), { encoding: 'utf8', mode: 0o600 });
    try {
      fs.chmodSync(sqlitePath, 0o600);
    } catch {
      // Optional on platforms that ignore chmod
    }

    logSecurityEvent(
      req.admin!.username,
      'admin',
      'BACKUP_CREATED',
      `Created backups ${sqliteFilename} & ${jsonFilename}`,
      getClientIp(req)
    );

    res.status(201).json({ backups: listBackupFiles() });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to create backup.' });
  }
});

app.get('/api/admin/backups/:filename/download', requireAdmin(), requireSuperAdmin, (req: AuthedRequest, res) => {
  const filename = typeof req.params.filename === 'string' ? req.params.filename : '';
  if (!BACKUP_FILENAME_REGEX.test(filename)) {
    res.status(400).json({ error: 'Invalid backup filename.' });
    return;
  }
  const resolved = path.resolve(BACKUPS_DIR, filename);
  if (!resolved.startsWith(BACKUPS_DIR + path.sep) || !fs.existsSync(resolved)) {
    res.status(404).json({ error: 'Backup file not found.' });
    return;
  }
  logSecurityEvent(
    req.admin!.username,
    'admin',
    'BACKUP_DOWNLOADED',
    `Downloaded backup ${filename}`,
    getClientIp(req)
  );
  res.download(resolved, filename);
});

app.delete('/api/admin/backups/:filename', requireAdmin(), requireSuperAdmin, (req: AuthedRequest, res) => {
  const filename = typeof req.params.filename === 'string' ? req.params.filename : '';
  if (!BACKUP_FILENAME_REGEX.test(filename)) {
    res.status(400).json({ error: 'Invalid backup filename.' });
    return;
  }
  const resolved = path.resolve(BACKUPS_DIR, filename);
  if (!resolved.startsWith(BACKUPS_DIR + path.sep) || !fs.existsSync(resolved)) {
    res.status(404).json({ error: 'Backup file not found.' });
    return;
  }
  fs.unlinkSync(resolved);
  logSecurityEvent(
    req.admin!.username,
    'admin',
    'BACKUP_DELETED',
    `Deleted backup ${filename}`,
    getClientIp(req)
  );
  res.json({ ok: true, backups: listBackupFiles() });
});

app.post('/api/admin/backups/restore', requireAdmin(), requireSuperAdmin, (req: AuthedRequest, res) => {
  const snapshot = req.body?.snapshot as Record<string, unknown> | undefined;
  if (!snapshot || typeof snapshot !== 'object' || !Array.isArray(snapshot.products)) {
    res.status(400).json({ error: 'Invalid JSON backup snapshot payload (expected products array).' });
    return;
  }

  try {
    const existingHashes = new Map<number, string>();
    const existingUsers = db.prepare('SELECT id, password_hash FROM web_users').all() as Array<{
      id: number;
      password_hash: string;
    }>;
    for (const u of existingUsers) {
      existingHashes.set(u.id, u.password_hash);
    }

    const tx = db.transaction(() => {
      db.pragma('foreign_keys = OFF');
      db.exec(`
        DELETE FROM order_items;
        DELETE FROM stock;
        DELETE FROM orders;
        DELETE FROM enquiries;
        DELETE FROM discounts;
        DELETE FROM carts;
        DELETE FROM cart_discounts;
        DELETE FROM products;
        DELETE FROM web_users;
      `);

      const insProd = db.prepare(
        `INSERT INTO products (id, guild_id, name, description, price, image_url, category, delivery_type, manual_stock, active, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const p of snapshot.products as Array<Record<string, unknown>>) {
        insProd.run(
          Number(p.id),
          String(p.guild_id || GUILD_ID),
          String(p.name || 'Product'),
          String(p.description || ''),
          Number(p.price || 0),
          String(p.image_url || ''),
          String(p.category || 'Aged Accounts'),
          p.delivery_type === 'manual' ? 'manual' : 'automatic',
          Number(p.manual_stock || 0),
          p.active === 0 ? 0 : 1,
          String(p.created_at || nowIso())
        );
      }

      if (Array.isArray(snapshot.stock)) {
        const insStock = db.prepare(
          'INSERT INTO stock (id, product_id, item, order_id, created_at) VALUES (?, ?, ?, ?, ?)'
        );
        for (const s of snapshot.stock as Array<Record<string, unknown>>) {
          insStock.run(
            Number(s.id),
            Number(s.product_id),
            String(s.item || ''),
            s.order_id === null || s.order_id === undefined ? null : Number(s.order_id),
            String(s.created_at || nowIso())
          );
        }
      }

      if (Array.isArray(snapshot.discounts)) {
        const insDisc = db.prepare(
          'INSERT INTO discounts (code, percent, max_uses, uses, expires_at, active) VALUES (?, ?, ?, ?, ?, ?)'
        );
        for (const d of snapshot.discounts as Array<Record<string, unknown>>) {
          insDisc.run(
            String(d.code || '').toUpperCase(),
            Number(d.percent || 0),
            Number(d.max_uses || 0),
            Number(d.uses || 0),
            String(d.expires_at || ''),
            d.active === 0 ? 0 : 1
          );
        }
      }

      if (Array.isArray(snapshot.web_users)) {
        const insUser = db.prepare(
          'INSERT INTO web_users (id, discord_user_id, username, password_hash, verified, created_at, last_login_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
        );
        for (const u of snapshot.web_users as Array<Record<string, unknown>>) {
          const uid = Number(u.id);
          const ph = existingHashes.get(uid) || hashPassword(crypto.randomBytes(24).toString('hex'));
          insUser.run(
            uid,
            u.discord_user_id ? String(u.discord_user_id) : null,
            String(u.username || `user_${uid}`),
            ph,
            u.verified === 0 ? 0 : 1,
            String(u.created_at || nowIso()),
            String(u.last_login_at || '')
          );
        }
      }

      if (Array.isArray(snapshot.orders)) {
        const insOrd = db.prepare(
          `INSERT INTO orders (id, guild_id, user_id, web_user_id, customer_username, order_type, total, discount_code, discount_amount, status, payment_reference, payment_method, channel_id, notes, stripe_session_id, created_at, updated_at, receipt_posted)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        );
        for (const o of snapshot.orders as Array<Record<string, unknown>>) {
          insOrd.run(
            Number(o.id),
            String(o.guild_id || GUILD_ID),
            Number(o.user_id || 0),
            o.web_user_id === null || o.web_user_id === undefined ? null : Number(o.web_user_id),
            String(o.customer_username || ''),
            String(o.order_type || 'auto_buy'),
            Number(o.total || 0),
            String(o.discount_code || ''),
            Number(o.discount_amount || 0),
            String(o.status || 'awaiting_payment'),
            String(o.payment_reference || ''),
            String(o.payment_method || 'manual'),
            String(o.channel_id || ''),
            String(o.notes || ''),
            String(o.stripe_session_id || ''),
            String(o.created_at || nowIso()),
            String(o.updated_at || nowIso()),
            Number(o.receipt_posted ?? 1)
          );
        }
      }

      if (Array.isArray(snapshot.order_items)) {
        const insOi = db.prepare(
          'INSERT INTO order_items (id, order_id, product_id, product_name, quantity, unit_price) VALUES (?, ?, ?, ?, ?, ?)'
        );
        for (const oi of snapshot.order_items as Array<Record<string, unknown>>) {
          insOi.run(
            Number(oi.id),
            Number(oi.order_id),
            Number(oi.product_id),
            String(oi.product_name || ''),
            Number(oi.quantity || 1),
            Number(oi.unit_price || 0)
          );
        }
      }

      if (Array.isArray(snapshot.enquiries)) {
        const insEnq = db.prepare(
          `INSERT INTO enquiries (id, web_user_id, discord_user_id, customer_username, query_product, target_price, notes, matched_product_id, status, staff_offer, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        );
        for (const e of snapshot.enquiries as Array<Record<string, unknown>>) {
          insEnq.run(
            Number(e.id),
            e.web_user_id === null || e.web_user_id === undefined ? null : Number(e.web_user_id),
            String(e.discord_user_id || ''),
            String(e.customer_username || ''),
            String(e.query_product || ''),
            Number(e.target_price || 0),
            String(e.notes || ''),
            e.matched_product_id === null || e.matched_product_id === undefined ? null : Number(e.matched_product_id),
            String(e.status || 'pending'),
            String(e.staff_offer || ''),
            String(e.created_at || nowIso()),
            String(e.updated_at || nowIso())
          );
        }
      }

      if (Array.isArray(snapshot.shop_settings)) {
        const insSet = db.prepare(
          'INSERT INTO shop_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
        );
        for (const st of snapshot.shop_settings as Array<Record<string, unknown>>) {
          const k = String(st.key || '');
          if (
            k &&
            !['discord_token', 'session_secret', 'stripe_secret_key', 'stripe_webhook_secret'].includes(k)
          ) {
            insSet.run(k, String(st.value ?? ''));
          }
        }
      }

      db.pragma('foreign_keys = ON');
    });

    tx();

    logSecurityEvent(
      req.admin!.username,
      'admin',
      'BACKUP_RESTORED',
      `Restored JSON backup (${snapshot.products.length} product(s))`,
      getClientIp(req)
    );
    res.json({ ok: true, restoredProducts: snapshot.products.length });
  } catch (err) {
    db.pragma('foreign_keys = ON');
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to restore JSON backup.' });
  }
});

// --------------------------- VITE / STATIC SERVING ---------------------------

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`${SHOP_NAME} server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
