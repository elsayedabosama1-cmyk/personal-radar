import type { Ctx } from '../env';
import { fail, json, readJson } from '../lib/http';
import { clearCookie, createSession, rateLimitLogin, recordLoginAttempt, requireAuth, revokeSession, verifyPassword } from '../lib/auth';

export async function login(ctx: Ctx): Promise<Response> {
  const body = await readJson<{ password?: string }>(ctx.req);
  if (!body?.password) return fail('كلمة المرور مطلوبة', 400, 'password_required');
  if (!ctx.env.ADMIN_PASSWORD) return fail('لم يتم إعداد كلمة المرور على الخادم (ADMIN_PASSWORD)', 503, 'not_configured');

  const ip = ctx.req.headers.get('CF-Connecting-IP') ?? 'unknown';
  const limit = await rateLimitLogin(ctx.env, ip);
  if (!limit.allowed) return fail('محاولات كثيرة. حاول بعد ١٥ دقيقة.', 429, 'rate_limited');

  const ok = await verifyPassword(ctx.env, body.password);
  await recordLoginAttempt(ctx.env, ip, ok);
  if (!ok) return fail('كلمة المرور غير صحيحة', 401, 'invalid_credentials');

  const session = await createSession(ctx.env);
  return json({ ok: true }, 200, { 'Set-Cookie': session.cookie });
}

export async function logout(ctx: Ctx): Promise<Response> {
  await revokeSession(ctx.env, ctx.req);
  return json({ ok: true }, 200, { 'Set-Cookie': clearCookie(ctx.env) });
}

export async function me(ctx: Ctx): Promise<Response> {
  const auth = await requireAuth(ctx.env, ctx.req);
  return json({
    authenticated: auth.ok,
    mode: auth.ok ? auth.mode : null,
    reason: auth.ok ? null : auth.reason,
    configured: Boolean(ctx.env.ADMIN_PASSWORD) || ctx.env.DEV_NO_AUTH === '1'
  });
}
