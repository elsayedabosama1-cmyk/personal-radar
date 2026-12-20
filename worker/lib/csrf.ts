/**
 * حماية CSRF/الأصل للطلبات التي تغيّر الحالة.
 *
 * CORS وحده ليس حماية: المتصفح قد يرسل طلب POST من صفحة خارجية (نموذج HTML) بلا
 * قراءة الرد. لذلك نرفض أي طلب مغيّر للحالة لا يحمل دليلًا على أنه من التطبيق نفسه:
 *
 * 1. `Origin` موجود ويطابق أصل الطلب (أو `Sec-Fetch-Site: same-origin`).
 * 2. أو ترويسة مخصصة (`X-PR-CSRF` / `X-Requested-With`) لا تستطيع صفحة خارجية إرسالها
 *    دون preflight يُرفض لأنه لا يوجد Access-Control-Allow-Origin.
 * 3. أو اعتماد جهاز في ترويسة (`X-Device-Key` / `Authorization`) — وهذا يخصّ العملاء
 *    غير المتصفحية (تطبيق أندرويد) ولا يمكن لصفحة خارجية تزويره دون preflight.
 *
 * الطلبات التي لا تغيّر الحالة (GET/HEAD/OPTIONS) لا تحتاج شيئًا من ذلك.
 */

const STATE_CHANGING = new Set(['POST', 'PATCH', 'PUT', 'DELETE']);

export type CsrfVerdict = { ok: true } | { ok: false; reason: string };

function ownOrigin(url: URL): string {
  return `${url.protocol}//${url.host}`;
}

export function checkCsrf(req: Request, url: URL): CsrfVerdict {
  if (!STATE_CHANGING.has(req.method.toUpperCase())) return { ok: true };

  const origin = req.headers.get('Origin');
  if (origin) {
    // Origin: null يعني إطارًا معزولًا أو سياقًا غامضًا — لا يُقبل.
    if (origin === ownOrigin(url)) return { ok: true };
    return { ok: false, reason: 'cross_origin' };
  }

  const site = req.headers.get('Sec-Fetch-Site');
  if (site === 'same-origin') return { ok: true };
  if (site === 'cross-site' || site === 'same-site') return { ok: false, reason: 'cross_site' };

  // متصفحات وWebView قديمة قد لا ترسل Origin ولا Sec-Fetch-Site؛ الـReferer دليل كافٍ
  // لأنه لا يأتي من صفحة خارجية إلى هذا المسار إلا إن كانت من نفس الأصل.
  const referer = req.headers.get('Referer');
  if (referer) {
    try {
      if (new URL(referer).origin === ownOrigin(url)) return { ok: true };
    } catch {
      /* referer غير قابل للتحليل: نكمل بقية الأدلة */
    }
  }

  if (req.headers.get('X-PR-CSRF') || req.headers.get('X-Requested-With')) return { ok: true };
  if (req.headers.get('X-Device-Key')) return { ok: true };
  const authorization = req.headers.get('Authorization') ?? '';
  if (/^(Bearer|Push)\s+\S/i.test(authorization)) return { ok: true };

  return { ok: false, reason: 'missing_origin' };
}
