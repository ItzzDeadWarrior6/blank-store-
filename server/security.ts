import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { NextFunction, Request, Response } from 'express';
import { ALL_PERMISSIONS, type AdminPermission, db, logSecurityEvent, nowIso } from './db.ts';

const EPHEMERAL_FALLBACK_SECRET = crypto.randomBytes(32).toString('hex');
const TOKEN_TTL_MS = 8 * 60 * 60 * 1000; // 8 hours
const SCRYPT_PARAMS = { N: 16384, r: 8, p: 1 };

function getSigningSecret(): string {
  try {
    const row = db
      .prepare("SELECT value FROM shop_settings WHERE key = 'session_secret'")
      .get() as { value?: string } | undefined;
    if (row?.value && row.value.trim().length >= 32) {
      return row.value.trim();
    }
  } catch {
    // Database might not be initialized yet
  }
  return process.env.SESSION_SECRET || EPHEMERAL_FALLBACK_SECRET;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16);
  const derived = crypto.scryptSync(password, salt, 64, SCRYPT_PARAMS);
  return `scrypt$${salt.toString('hex')}$${derived.toString('hex')}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') {
    return false;
  }
  const [, saltHex, hashHex] = parts;
  if (!/^[0-9a-f]+$/i.test(saltHex) || !/^[0-9a-f]+$/i.test(hashHex)) {
    return false;
  }
  const salt = Buffer.from(saltHex, 'hex');
  const expected = Buffer.from(hashHex, 'hex');
  const actual = crypto.scryptSync(password, salt, expected.length, SCRYPT_PARAMS);
  if (actual.length !== expected.length) {
    return false;
  }
  return crypto.timingSafeEqual(actual, expected);
}

export function safeCompareStrings(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    // Burn comparable time before returning false
    crypto.timingSafeEqual(bufA, bufA);
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

interface TokenPayload {
  jti: string;
  sub: number;
  type: 'customer' | 'admin';
  username: string;
  iat: number;
  exp: number;
}

function base64UrlEncode(input: Buffer | string): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function base64UrlDecode(input: string): string {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((input.length + 3) % 4);
  return Buffer.from(padded, 'base64').toString('utf8');
}

function signPayload(encodedPayload: string): string {
  return base64UrlEncode(
    crypto.createHmac('sha256', getSigningSecret()).update(encodedPayload).digest()
  );
}

export function issueSessionToken(
  subjectType: 'customer' | 'admin',
  subjectId: number,
  username: string,
  ipAddress: string
): string {
  const jti = crypto.randomBytes(16).toString('hex');
  const iat = Date.now();
  const exp = iat + TOKEN_TTL_MS;
  const payload: TokenPayload = {
    jti,
    sub: subjectId,
    type: subjectType,
    username,
    iat,
    exp,
  };
  const encodedPayload = base64UrlEncode(JSON.stringify(payload));
  const sig = signPayload(encodedPayload);

  db.prepare(`
    INSERT INTO sessions (token_id, subject_type, subject_id, username, expires_at, revoked, ip_address, created_at)
    VALUES (?, ?, ?, ?, ?, 0, ?, ?)
  `).run(jti, subjectType, subjectId, username, new Date(exp).toISOString(), ipAddress, nowIso());

  return `${encodedPayload}.${sig}`;
}

export function verifySessionToken(token: string): TokenPayload | null {
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0) {
    return null;
  }
  const encodedPayload = token.slice(0, dotIdx);
  const providedSig = token.slice(dotIdx + 1);
  if (!encodedPayload || !providedSig) {
    return null;
  }
  const expectedSig = signPayload(encodedPayload);
  if (!safeCompareStrings(providedSig, expectedSig)) {
    return null;
  }

  let parsed: TokenPayload;
  try {
    parsed = JSON.parse(base64UrlDecode(encodedPayload)) as TokenPayload;
  } catch {
    return null;
  }

  if (!parsed || !parsed.jti || !parsed.exp || parsed.exp < Date.now()) {
    return null;
  }

  const sessionRow = db
    .prepare('SELECT revoked, expires_at FROM sessions WHERE token_id = ?')
    .get(parsed.jti) as { revoked: number; expires_at: string } | undefined;

  if (!sessionRow || sessionRow.revoked !== 0 || new Date(sessionRow.expires_at).getTime() < Date.now()) {
    return null;
  }

  return parsed;
}

export function revokeSessionToken(token: string): void {
  const payload = verifySessionToken(token);
  if (payload) {
    db.prepare('UPDATE sessions SET revoked = 1 WHERE token_id = ?').run(payload.jti);
  }
}

// Per-account + IP sliding-window brute force guard
const failedAttempts = new Map<string, { count: number; lockedUntil: number }>();
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MS = 5 * 60 * 1000; // 5 minutes

export function checkLoginLockout(key: string): { locked: boolean; retryAfterSec: number } {
  const entry = failedAttempts.get(key);
  if (!entry) return { locked: false, retryAfterSec: 0 };
  if (entry.lockedUntil > Date.now()) {
    return {
      locked: true,
      retryAfterSec: Math.ceil((entry.lockedUntil - Date.now()) / 1000),
    };
  }
  if (entry.lockedUntil > 0 && entry.lockedUntil <= Date.now()) {
    failedAttempts.delete(key);
  }
  return { locked: false, retryAfterSec: 0 };
}

export function recordFailedLogin(key: string, username: string, ip: string): void {
  const current = failedAttempts.get(key) || { count: 0, lockedUntil: 0 };
  current.count += 1;
  if (current.count >= MAX_FAILED_ATTEMPTS) {
    current.lockedUntil = Date.now() + LOCKOUT_MS;
    logSecurityEvent(username || 'unknown', 'system', 'LOGIN_LOCKOUT', `Account temporarily locked after ${current.count} failed attempts`, ip);
  }
  failedAttempts.set(key, current);
}

export function clearFailedLogin(key: string): void {
  failedAttempts.delete(key);
}

export interface AuthenticatedCustomer {
  id: number;
  username: string;
  discordUserId: string | null;
}

export interface AuthenticatedAdmin {
  id: number;
  username: string;
  isSuperAdmin: boolean;
  permissions: AdminPermission[];
}

export interface AuthedRequest extends Request {
  customer?: AuthenticatedCustomer;
  admin?: AuthenticatedAdmin;
  tokenJti?: string;
  rawToken?: string;
}

function extractBearer(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    return null;
  }
  return header.slice(7).trim();
}

export function requireCustomer(req: AuthedRequest, res: Response, next: NextFunction): void {
  const token = extractBearer(req);
  if (!token) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const payload = verifySessionToken(token);
  if (!payload || payload.type !== 'customer') {
    res.status(401).json({ error: 'Invalid or expired customer session.' });
    return;
  }
  const user = db
    .prepare('SELECT id, username, discord_user_id, verified FROM web_users WHERE id = ?')
    .get(payload.sub) as { id: number; username: string; discord_user_id: string | null; verified: number } | undefined;

  if (!user || user.verified !== 1) {
    res.status(403).json({ error: 'Account is not verified or has been suspended.' });
    return;
  }

  req.customer = {
    id: user.id,
    username: user.username,
    discordUserId: user.discord_user_id,
  };
  req.tokenJti = payload.jti;
  req.rawToken = token;
  next();
}

export function requireAdmin(permission?: AdminPermission) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    const token = extractBearer(req);
    if (!token) {
      res.status(401).json({ error: 'Admin authentication required.' });
      return;
    }
    const payload = verifySessionToken(token);
    if (!payload || payload.type !== 'admin') {
      res.status(401).json({ error: 'Invalid or expired admin session.' });
      return;
    }

    // Env override super-admin (sub === 0)
    if (payload.sub === 0) {
      const envUser = (process.env.ADMIN_USERNAME || '').trim();
      const envPass = process.env.ADMIN_PASSWORD || '';
      if (!envUser || !envPass || !safeCompareStrings(payload.username.toLowerCase(), envUser.toLowerCase())) {
        res.status(401).json({ error: 'Admin session is no longer valid.' });
        return;
      }
      req.admin = {
        id: 0,
        username: envUser,
        isSuperAdmin: true,
        permissions: [...ALL_PERMISSIONS],
      };
      req.tokenJti = payload.jti;
      req.rawToken = token;
      next();
      return;
    }

    const adminRow = db
      .prepare('SELECT id, username, is_super_admin, permissions, active FROM admins WHERE id = ?')
      .get(payload.sub) as
      | { id: number; username: string; is_super_admin: number; permissions: string; active: number }
      | undefined;

    if (!adminRow || adminRow.active !== 1) {
      res.status(403).json({ error: 'Admin account disabled or not found.' });
      return;
    }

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
    if (isSuper) {
      perms = [...ALL_PERMISSIONS];
    }

    if (permission && !isSuper && !perms.includes(permission)) {
      res.status(403).json({ error: `Missing required permission: ${permission}` });
      return;
    }

    req.admin = {
      id: adminRow.id,
      username: adminRow.username,
      isSuperAdmin: isSuper,
      permissions: perms,
    };
    req.tokenJti = payload.jti;
    req.rawToken = token;
    next();
  };
}

export function sanitizeImageUrl(url: string): string {
  const trimmed = (url || '').trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('/src/assets/')) return trimmed.slice(0, 500);
  if (/^\/uploads\/[a-f0-9-]{8,64}\.(png|jpg|webp)$/.test(trimmed)) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return trimmed.slice(0, 500);
    }
  } catch {
    return '';
  }
  return '';
}

export function saveValidatedImageUpload(dataUrl: string, uploadsDir: string): string {
  const match = /^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(
    (dataUrl || '').trim()
  );
  if (!match) {
    throw new Error('Only PNG, JPEG, or WEBP image uploads are allowed.');
  }

  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.length === 0 || buffer.length > 2 * 1024 * 1024) {
    throw new Error('Image file must be under 2 MB.');
  }

  let ext: 'png' | 'jpg' | 'webp' | null = null;
  // Magic byte verification
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    ext = 'png';
  } else if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    ext = 'jpg';
  } else if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    ext = 'webp';
  }

  if (!ext) {
    throw new Error('Invalid image file signature.');
  }

  const baseDir = path.resolve(uploadsDir);
  fs.mkdirSync(baseDir, { recursive: true });

  const filename = `${crypto.randomUUID()}.${ext}`;
  const targetPath = path.resolve(baseDir, filename);
  if (!targetPath.startsWith(baseDir + path.sep)) {
    throw new Error('Invalid upload target path.');
  }

  fs.writeFileSync(targetPath, buffer);
  return `/uploads/${filename}`;
}
