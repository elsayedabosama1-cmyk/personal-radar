import type { Ctx } from '../env';
import { fail, json, readJson } from '../lib/http';
import {
  activeDeviceCount,
  clearedCookies,
  consumeInvite,
  createDevice,
  createInvite,
  deviceCookie,
  enrollmentConfigured,
  INVITE_TTL_MINUTES,
  markInviteUsed,
  matchesRecoveryCode,
  rateLimitLogin,
  recordLoginAttempt,
  requireAuth,
  revokeCurrent
} from '../lib/auth';
import { extractEnrollCode } from '../../shared/enroll-code';

/** رد يحمل أكثر من كوكي (Set-Cookie متكرر) — لا يكفي كائن headers عادي لذلك. */
function withCookies(data: unknown, cookies: string[], status = 200): Response {
  const headers = new Headers({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  for (const cookie of cookies) headers.append('Set-Cookie', cookie);
  return new Response(JSON.stringify(data), { status, headers });
}

/**
 * تسجيل جهاز: يقبل رمز التسجيل أو رابط التسجيل كاملًا، ويُصدر رمز جهاز طويل الأمد.
 * هذا هو المسار الوحيد لإصدار اعتماد؛ لا توجد كلمة مرور على شاشة الدخول بعد الآن.
 */
export async function enroll(ctx: Ctx): Promise<Response> {
  const body = await readJson<{ code?: string; label?: string }>(ctx.req);
  const code = extractEnrollCode(body?.code ?? '');
  if (!code) return fail('رمز التسجيل مطلوب', 400, 'code_required');
  if (!enrollmentConfigured(ctx.env)) {
    return fail('التسجيل غير مُعد على الخادم بعد (ENROLL_CODE)', 503, 'not_configured');
  }

  const ip = ctx.req.headers.get('CF-Connecting-IP') ?? 'unknown';
  const limit = await rateLimitLogin(ctx.env, ip);
  if (!limit.allowed) return fail('محاولات كثيرة. حاول بعد ١٥ دقيقة.', 429, 'rate_limited');

  // ١) رابط دعوة لمرة واحدة (ساعة واحدة) — الطريق العادي لإضافة جهاز.
  const invite = await consumeInvite(ctx.env, code);
  let mode: 'invite' | 'recovery' | null = invite.ok ? 'invite' : null;

  // ٢) رمز الاسترجاع: يعمل فقط حين لا يوجد أي جهاز نشط، فلا يفتح بابًا دائمًا.
  if (!mode && (await activeDeviceCount(ctx.env)) === 0 && (await matchesRecoveryCode(ctx.env, code))) {
    mode = 'recovery';
  }

  await recordLoginAttempt(ctx.env, ip, Boolean(mode));
  if (!mode) return fail('رمز التسجيل غير صحيح أو منتهٍ أو مستخدم من قبل', 401, 'invalid_code');

  const device = await createDevice(ctx.env, {
    label: body?.label ?? null,
    userAgent: ctx.req.headers.get('User-Agent')
  });
  if (mode === 'invite' && invite.id) await markInviteUsed(ctx.env, invite.id, device.id);

  return withCookies(
    { ok: true, mode, device_id: device.id, token: device.token, expires_at: device.expiresAt },
    [deviceCookie(ctx.env, device.token)]
  );
}

export async function logout(ctx: Ctx): Promise<Response> {
  await revokeCurrent(ctx.env, ctx.req);
  return withCookies({ ok: true }, clearedCookies(ctx.env));
}

export async function me(ctx: Ctx): Promise<Response> {
  const auth = await requireAuth(ctx.env, ctx.req);
  const cookies: string[] = [];
  let mode: string | null = auth.ok ? auth.mode : null;
  let token: string | null = null;

  // ترقية صامتة: من كان داخلًا بجلسة قديمة يحصل على اعتماد جهاز طويل الأمد بلا أي إجراء منه.
  if (auth.ok && auth.mode === 'session') {
    const device = await createDevice(ctx.env, {
      label: 'جهاز (ترقية تلقائية)',
      userAgent: ctx.req.headers.get('User-Agent')
    });
    cookies.push(deviceCookie(ctx.env, device.token));
    token = device.token;
    mode = 'device';
  }

  return withCookies(
    {
      authenticated: auth.ok,
      mode,
      reason: auth.ok ? null : auth.reason,
      configured: enrollmentConfigured(ctx.env),
      device_id: auth.ok && auth.mode === 'device' ? auth.deviceId ?? null : null,
      token
    },
    cookies
  );
}

/** قائمة الأجهزة المسجَّلة (بلا أي سرّ: التجزئة لا تُعاد أبدًا). */
export async function listEnrolledDevices(ctx: Ctx): Promise<Response> {
  const auth = await requireAuth(ctx.env, ctx.req);
  const currentId = auth.ok ? auth.deviceId ?? null : null;
  const rows = await ctx.env.DB.prepare(
    `SELECT id, label, user_agent, created_at, last_seen_at, expires_at, revoked
       FROM devices
      ORDER BY (revoked = 1), COALESCE(last_seen_at, created_at) DESC
      LIMIT 50`
  ).all<{
    id: number;
    label: string | null;
    user_agent: string | null;
    created_at: string;
    last_seen_at: string | null;
    expires_at: string;
    revoked: number;
  }>();
  return json({
    devices: (rows.results ?? []).map((row) => ({
      id: row.id,
      label: row.label ?? 'جهاز',
      user_agent: row.user_agent ?? '',
      created_at: row.created_at,
      last_seen_at: row.last_seen_at,
      expires_at: row.expires_at,
      revoked: Boolean(row.revoked),
      current: row.id === currentId
    }))
  });
}

/** إلغاء جهاز: يفقد اعتماده فورًا ويرجع لشاشة القفل. */
export async function revokeEnrolledDevice(ctx: Ctx): Promise<Response> {
  const body = await readJson<{ id?: number; confirm?: boolean }>(ctx.req);
  const id = Number(body?.id);
  if (!Number.isInteger(id) || id <= 0) return fail('معرّف الجهاز مطلوب', 400, 'device_id_required');
  // حماية الاسترجاع: لا نُلغي آخر جهاز نشط إلا بتأكيد صريح ومن وجود طريق استرجاع مُعد.
  const target = await ctx.env.DB.prepare('SELECT id, revoked FROM devices WHERE id = ?').bind(id).first<{ id: number; revoked: number }>();
  if (!target) return fail('الجهاز غير موجود', 404, 'device_not_found');
  if (!target.revoked) {
    const active = await activeDeviceCount(ctx.env);
    if (active <= 1) {
      if (!enrollmentConfigured(ctx.env)) {
        return fail('لا يوجد طريق استرجاع مُعد: إلغاء آخر جهاز سيقفل التطبيق نهائيًا.', 409, 'no_recovery_route');
      }
      if (body?.confirm !== true) {
        return fail('هذا آخر جهاز مسجَّل. أعد الإرسال مع confirm: true للمتابعة.', 409, 'last_device_confirmation_required');
      }
    }
  }
  const result = await ctx.env.DB.prepare('UPDATE devices SET revoked = 1 WHERE id = ?').bind(id).run();
  if (!result.meta?.changes) return fail('الجهاز غير موجود', 404, 'device_not_found');
  return json({ ok: true, id });
}

/** ينشئ رابط تسجيل لمرة واحدة — يتطلب جهازًا مسجَّلًا، فلا يُصدره أحد غير المستخدم. */
export async function createEnrollInvite(ctx: Ctx): Promise<Response> {
  const body = await readJson<{ label?: string }>(ctx.req);
  const invite = await createInvite(ctx.env, { label: body?.label ?? null });
  const origin = new URL(ctx.req.url).origin;
  return json({
    ok: true,
    id: invite.id,
    code: invite.code,
    url: `${origin}/#enroll=${invite.code}`,
    expires_at: invite.expiresAt,
    ttl_minutes: INVITE_TTL_MINUTES
  });
}

/** الدعوات القائمة (بلا أي رمز: المخزَّن تجزئة فقط). */
export async function listEnrollInvites(ctx: Ctx): Promise<Response> {
  const rows = await ctx.env.DB.prepare(
    `SELECT id, label, created_at, expires_at, used_at, used_device_id, revoked
       FROM enroll_invites
      ORDER BY id DESC
      LIMIT 50`
  ).all<{
    id: number;
    label: string | null;
    created_at: string;
    expires_at: string;
    used_at: string | null;
    used_device_id: number | null;
    revoked: number;
  }>();
  const now = Date.now();
  return json({
    invites: (rows.results ?? []).map((row) => ({
      id: row.id,
      label: row.label ?? '',
      created_at: row.created_at,
      expires_at: row.expires_at,
      used_at: row.used_at,
      used_device_id: row.used_device_id,
      status: row.revoked
        ? 'revoked'
        : row.used_at
          ? 'used'
          : new Date(row.expires_at).getTime() <= now
            ? 'expired'
            : 'active'
    }))
  });
}

export async function revokeEnrollInvite(ctx: Ctx): Promise<Response> {
  const body = await readJson<{ id?: number }>(ctx.req);
  const id = Number(body?.id);
  if (!Number.isInteger(id) || id <= 0) return fail('معرّف الدعوة مطلوب', 400, 'invite_id_required');
  const result = await ctx.env.DB.prepare('UPDATE enroll_invites SET revoked = 1 WHERE id = ?').bind(id).run();
  if (!result.meta?.changes) return fail('الدعوة غير موجودة', 404, 'invite_not_found');
  return json({ ok: true, id });
}
