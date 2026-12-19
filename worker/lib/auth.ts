import type { Env } from '../env';
import { nowIso } from './time';

const COOKIE = 'pr_session';
const SESSION_DAYS = 30;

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

export async function verifyPassword(env: Env, candidate: string): Promise<boolean> {
  const expected = env.ADMIN_PASSWORD ?? '';
  if (!expected) return false;
  const [a, b] = await Promise.all([sha256Hex(candidate), sha256Hex(expected)]);
  return timingSafeEqualStr(a, b);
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

export async function createSession(env: Env): Promise<{ token: string; cookie: string }> {
  const raw = b64url(crypto.getRandomValues(new Uint8Array(32)));
  const tokenHash = await sha256Hex(raw);
  const expires = new Date(Date.now() + SESSION_DAYS * 86400_000).toISOString();
  await env.DB.prepare('INSERT INTO sessions (token_hash, created_at, expires_at) VALUES (?, ?, ?)')
    .bind(tokenHash, nowIso(), expires)
    .run();
  const cookie = `${COOKIE}=${raw}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}${
    env.ENVIRONMENT === 'production' ? '; Secure' : ''
  }`;
  return { token: raw, cookie };
}

export function clearCookie(env: Env): string {
  return `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${env.ENVIRONMENT === 'production' ? '; Secure' : ''}`;
}

export type AuthResult = { ok: true; mode: 'dev' | 'session' } | { ok: false; reason: string };

export async function requireAuth(env: Env, req: Request): Promise<AuthResult> {
  const host = new URL(req.url).hostname;
  const isLocalHost = host === 'localhost' || host === '127.0.0.1' || host === '::1';
  // السماح بدون جلسة للتطوير المحلي فقط، وعلى المضيف المحلي فقط.
  if (env.DEV_NO_AUTH === '1' && isLocalHost) return { ok: true, mode: 'dev' };
  if (!env.ADMIN_PASSWORD) return { ok: false, reason: 'not_configured' };
  const token = parseCookies(req)[COOKIE];
  if (!token) return { ok: false, reason: 'missing_session' };
  const tokenHash = await sha256Hex(token);
  const row = await env.DB.prepare('SELECT id, expires_at, revoked FROM sessions WHERE token_hash = ?')
    .bind(tokenHash)
    .first<{ id: number; expires_at: string; revoked: number }>();
  if (!row || row.revoked) return { ok: false, reason: 'invalid_session' };
  if (new Date(row.expires_at).getTime() < Date.now()) return { ok: false, reason: 'expired_session' };
  await env.DB.prepare('UPDATE sessions SET last_seen_at = ? WHERE id = ?').bind(nowIso(), row.id).run();
  return { ok: true, mode: 'session' };
}

export async function revokeSession(env: Env, req: Request): Promise<void> {
  const token = parseCookies(req)[COOKIE];
  if (!token) return;
  const tokenHash = await sha256Hex(token);
  await env.DB.prepare('UPDATE sessions SET revoked = 1 WHERE token_hash = ?').bind(tokenHash).run();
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
