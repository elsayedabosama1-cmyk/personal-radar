import type { Env } from '../env';
import { nowIso } from './time';

const SESSION_COOKIE = 'pr_session';
const DEVICE_COOKIE = 'pr_device';
const DEVICE_DAYS = 365;
/** يُمدَّد رمز الجهاز صامتًا كلما استُخدم وقارب على الانتهاء، فلا ينتهي على مستخدم نشط. */
const RENEW_BELOW_DAYS = 300;

function b64url(bytes: Uint8Array): string {
  let s = '';
  bytes.forEach((b) => (s += String.fromCharCode(b)));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function timingSafeEqualStr(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export function enrollmentConfigured(env: Env): boolean {
  return Boolean(env.ENROLL_CODE) || env.DEV_NO_AUTH === '1';
}

/**
 * رمز الاسترجاع: سرّ الخادم ENROLL_CODE. لا يُقبل إلا حين لا يوجد أي جهاز نشط
 * (أول تسجيل أو فقدان كل الأجهزة)، فلا يصلح لإضافة جهاز ثانٍ على جهاز مسروق.
 * كلمة المرور القديمة (ADMIN_PASSWORD) لم تعد طريقًا للتسجيل إطلاقًا.
 */
export async function matchesRecoveryCode(env: Env, candidate: string): Promise<boolean> {
  if (!env.ENROLL_CODE || !candidate) return false;
  return timingSafeEqualStr(await sha256Hex(candidate), await sha256Hex(env.ENROLL_CODE));
}

export async function activeDeviceCount(env: Env): Promise<number> {
  const row = await env.DB.prepare('SELECT COUNT(*) AS c FROM devices WHERE revoked = 0 AND expires_at > ?')
    .bind(nowIso())
    .first<{ c: number }>();
  return Number(row?.c ?? 0);
}

export const INVITE_TTL_MINUTES = 60;

export interface InviteRecord {
  id: number;
  code: string;
  expiresAt: string;
}

/** رابط تسجيل لمرة واحدة: الرمز يُعاد مرة واحدة فقط، والمخزَّن تجزئته. */
export async function createInvite(
  env: Env,
  options: { label?: string | null; ttlMinutes?: number } = {}
): Promise<InviteRecord> {
  const code = b64url(crypto.getRandomValues(new Uint8Array(24)));
  const codeHash = await sha256Hex(code);
  const ttl = Math.min(Math.max(options.ttlMinutes ?? INVITE_TTL_MINUTES, 5), 24 * 60);
  const expiresAt = new Date(Date.now() + ttl * 60_000).toISOString();
  const label = (options.label ?? '').trim().slice(0, 80) || null;
  const result = await env.DB.prepare(
    'INSERT INTO enroll_invites (code_hash, label, created_at, expires_at) VALUES (?, ?, ?, ?)'
  )
    .bind(codeHash, label, nowIso(), expiresAt)
    .run();
  return { id: Number(result.meta?.last_row_id ?? 0), code, expiresAt };
}

/**
 * يستهلك الدعوة ذرّيًا: التحديث مشروط بـ`used_at IS NULL`، فلو تشارك شخصان نفس الرابط
 * في اللحظة نفسها ينجح واحد فقط.
 */
export async function consumeInvite(env: Env, code: string): Promise<{ ok: boolean; id?: number }> {
  if (!code) return { ok: false };
  const codeHash = await sha256Hex(code);
  const row = await env.DB.prepare('SELECT id, expires_at, used_at, revoked FROM enroll_invites WHERE code_hash = ?')
    .bind(codeHash)
    .first<{ id: number; expires_at: string; used_at: string | null; revoked: number }>();
  if (!row || row.revoked || row.used_at) return { ok: false };
  if (new Date(row.expires_at).getTime() <= Date.now()) return { ok: false };
  const update = await env.DB.prepare('UPDATE enroll_invites SET used_at = ? WHERE id = ? AND used_at IS NULL')
    .bind(nowIso(), row.id)
    .run();
  if (!update.meta?.changes) return { ok: false };
  return { ok: true, id: row.id };
}

export async function markInviteUsed(env: Env, inviteId: number, deviceId: number): Promise<void> {
  await env.DB.prepare('UPDATE enroll_invites SET used_device_id = ? WHERE id = ?').bind(deviceId, inviteId).run();
}

export function parseCookies(req: Request): Record<string, string> {
  const header = req.headers.get('Cookie') ?? '';
  const out: Record<string, string> = {};
  header.split(';').forEach((part) => {
    const idx = part.indexOf('=');
    if (idx > 0) out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
  });
  return out;
}

function cookieHeader(env: Env, name: string, value: string, maxAgeSeconds: number): string {
  return `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}${
    env.ENVIRONMENT === 'production' ? '; Secure' : ''
  }`;
}

export function deviceCookie(env: Env, token: string): string {
  return cookieHeader(env, DEVICE_COOKIE, token, DEVICE_DAYS * 86400);
}

export function clearedCookies(env: Env): string[] {
  return [cookieHeader(env, DEVICE_COOKIE, '', 0), cookieHeader(env, SESSION_COOKIE, '', 0)];
}

function deviceExpiry(days = DEVICE_DAYS): string {
  return new Date(Date.now() + days * 86400_000).toISOString();
}

export interface DeviceRecord {
  id: number;
  token: string;
  label: string;
  expiresAt: string;
}

/** ينشئ جهازًا موثوقًا ويُعيد الرمز الخام مرة واحدة فقط (المخزَّن هو تجزئته). */
export async function createDevice(
  env: Env,
  options: { label?: string | null; userAgent?: string | null } = {}
): Promise<DeviceRecord> {
  const token = b64url(crypto.getRandomValues(new Uint8Array(32)));
  const tokenHash = await sha256Hex(token);
  const expiresAt = deviceExpiry();
  const label = (options.label ?? '').trim().slice(0, 80) || 'جهاز';
  const userAgent = (options.userAgent ?? '').slice(0, 300);
  const result = await env.DB.prepare(
    'INSERT INTO devices (token_hash, label, user_agent, created_at, expires_at) VALUES (?, ?, ?, ?, ?)'
  )
    .bind(tokenHash, label, userAgent, nowIso(), expiresAt)
    .run();
  return { id: Number(result.meta?.last_row_id ?? 0), token, label, expiresAt };
}

export type AuthResult =
  | { ok: true; mode: 'dev' | 'device' | 'session'; deviceId?: number }
  | { ok: false; reason: string };

function bearerToken(req: Request): string | null {
  const header = req.headers.get('Authorization') ?? '';
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  if (match && match[1].trim()) return match[1].trim();
  const alt = (req.headers.get('X-Device-Token') ?? '').trim();
  return alt || null;
}

export async function requireAuth(env: Env, req: Request): Promise<AuthResult> {
  const host = new URL(req.url).hostname;
  const isLocalHost = host === 'localhost' || host === '127.0.0.1' || host === '::1';
  // السماح بدون اعتماد للتطوير المحلي فقط، وعلى المضيف المحلي فقط.
  if (env.DEV_NO_AUTH === '1' && isLocalHost) return { ok: true, mode: 'dev' };
  if (!enrollmentConfigured(env)) return { ok: false, reason: 'not_configured' };

  const cookies = parseCookies(req);
  const deviceToken = bearerToken(req) ?? cookies[DEVICE_COOKIE] ?? null;

  if (deviceToken) {
    const tokenHash = await sha256Hex(deviceToken);
    const row = await env.DB.prepare('SELECT id, expires_at, revoked FROM devices WHERE token_hash = ?')
      .bind(tokenHash)
      .first<{ id: number; expires_at: string; revoked: number }>();
    if (row && !row.revoked) {
      const remainingDays = (new Date(row.expires_at).getTime() - Date.now()) / 86400_000;
      if (remainingDays <= 0) return { ok: false, reason: 'expired_device' };
      if (remainingDays < RENEW_BELOW_DAYS) {
        await env.DB.prepare('UPDATE devices SET expires_at = ?, last_seen_at = ? WHERE id = ?')
          .bind(deviceExpiry(), nowIso(), row.id)
          .run();
      } else {
        await env.DB.prepare('UPDATE devices SET last_seen_at = ? WHERE id = ?').bind(nowIso(), row.id).run();
      }
      return { ok: true, mode: 'device', deviceId: row.id };
    }
    // رمز جهاز غير صالح: نكمل للجلسة القديمة إن وُجدت (ترقية سلسة لمن كان داخلًا قبل هذا التغيير).
  }

  const sessionToken = cookies[SESSION_COOKIE];
  if (sessionToken) {
    const tokenHash = await sha256Hex(sessionToken);
    const row = await env.DB.prepare('SELECT id, expires_at, revoked FROM sessions WHERE token_hash = ?')
      .bind(tokenHash)
      .first<{ id: number; expires_at: string; revoked: number }>();
    if (!row || row.revoked) return { ok: false, reason: 'invalid_session' };
    if (new Date(row.expires_at).getTime() < Date.now()) return { ok: false, reason: 'expired_session' };
    await env.DB.prepare('UPDATE sessions SET last_seen_at = ? WHERE id = ?').bind(nowIso(), row.id).run();
    return { ok: true, mode: 'session' };
  }

  return { ok: false, reason: 'missing_session' };
}

/** يلغي اعتماد الطلب الحالي: رمز الجهاز (وكوكي الجلسة القديمة إن وُجد). */
export async function revokeCurrent(env: Env, req: Request): Promise<void> {
  const cookies = parseCookies(req);
  const deviceToken = bearerToken(req) ?? cookies[DEVICE_COOKIE] ?? null;
  if (deviceToken) {
    const tokenHash = await sha256Hex(deviceToken);
    await env.DB.prepare('UPDATE devices SET revoked = 1 WHERE token_hash = ?').bind(tokenHash).run();
  }
  const sessionToken = cookies[SESSION_COOKIE];
  if (sessionToken) {
    const tokenHash = await sha256Hex(sessionToken);
    await env.DB.prepare('UPDATE sessions SET revoked = 1 WHERE token_hash = ?').bind(tokenHash).run();
  }
}

export async function rateLimitLogin(env: Env, ip: string): Promise<{ allowed: boolean; retryAfterMinutes: number }> {
  const since = new Date(Date.now() - 15 * 60_000).toISOString();
  const row = await env.DB.prepare('SELECT COUNT(*) AS c FROM login_attempts WHERE ip = ? AND ok = 0 AND at >= ?')
    .bind(ip, since)
    .first<{ c: number }>();
  const failures = row?.c ?? 0;
  if (failures >= 5) return { allowed: false, retryAfterMinutes: 15 };
  return { allowed: true, retryAfterMinutes: 0 };
}

export async function recordLoginAttempt(env: Env, ip: string, ok: boolean): Promise<void> {
  await env.DB.prepare('INSERT INTO login_attempts (ip, ok, at) VALUES (?, ?, ?)').bind(ip, ok ? 1 : 0, nowIso()).run();
}
