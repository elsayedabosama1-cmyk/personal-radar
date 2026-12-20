const BASE = (import.meta.env.VITE_API_BASE as string | undefined) ?? '';

/** يُطلق عند أي رد 401 حتى تعيد الواجهة التحقق من اعتماد الجهاز وترجع لشاشة القفل. */
export const UNAUTHORIZED_EVENT = 'pr:unauthorized';

const DEVICE_TOKEN_KEY = 'pr_device_token';

/**
 * رمز الجهاز يُحفظ أيضًا في التخزين المحلي ويُرسل كترويسة، فيعمل التطبيق حتى لو
 * منع المتصفح أو الـWebView كوكي الطرف الأول. الكوكي يبقى الأساس (HttpOnly).
 */
export function setDeviceToken(token: string | null): void {
  try {
    if (token) window.localStorage.setItem(DEVICE_TOKEN_KEY, token);
    else window.localStorage.removeItem(DEVICE_TOKEN_KEY);
  } catch {
    /* التخزين قد يكون ممنوعًا (تصفح خاص) — الكوكي يكفي */
  }
}

export function storedDeviceToken(): string | null {
  try {
    return window.localStorage.getItem(DEVICE_TOKEN_KEY);
  } catch {
    return null;
  }
}

export class ApiError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function parseBody(text: string): unknown {
  if (!text) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return { error: text.slice(0, 300) };
  }
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = storedDeviceToken();
  let response: Response;
  try {
    response = await fetch(`${BASE}${path}`, {
      ...init,
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(init.headers ?? {})
      }
    });
  } catch {
    throw new ApiError('تعذّر الاتصال بالخادم. تحقق من الشبكة ثم أعد المحاولة.', 0, 'network');
  }

  const text = await response.text();
  const data = parseBody(text);

  if (!response.ok) {
    const payload = data as { error?: string; code?: string } | null;
    if (response.status === 401 && typeof window !== 'undefined') {
      // اعتماد مرفوض: نمسح الرمز المحلي فورًا حتى لا يظل العميل يرسل اعتمادًا ميتًا،
      // وتعود الواجهة لشاشة القفل عبر حدث 401.
      setDeviceToken(null);
      window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
    }
    throw new ApiError(payload?.error ?? `تعذّر تنفيذ الطلب (HTTP ${response.status})`, response.status, payload?.code);
  }
  return data as T;
}

export interface HealthSnapshot {
  status: number;
  ok: boolean;
  readiness: string | null;
  database: string | null;
  databaseError: string | null;
  schemaReady: boolean;
  raw: Record<string, unknown> | null;
}

/**
 * قراءة الحالة دون اعتبار 503 استثناءً: الخادم يرجّع 503 حين لا تكون قاعدة البيانات جاهزة،
 * ونحتاج قراءة السبب لعرضه بدل تعليق الشاشة على «جارٍ القراءة».
 */
export async function apiHealth(): Promise<HealthSnapshot> {
  try {
    const response = await fetch(`${BASE}/api/health`, { credentials: 'include' });
    const data = parseBody(await response.text()) as
      | { ok?: boolean; readiness?: string; database?: string; database_error?: string | null; schema_ready?: boolean }
      | null;
    return {
      status: response.status,
      ok: Boolean(data?.ok),
      readiness: data?.readiness ?? null,
      database: data?.database ?? null,
      databaseError: data?.database_error ?? null,
      schemaReady: Boolean(data?.schema_ready),
      raw: (data as Record<string, unknown> | null) ?? null
    };
  } catch {
    return {
      status: 0,
      ok: false,
      readiness: 'unreachable',
      database: null,
      databaseError: null,
      schemaReady: false,
      raw: null
    };
  }
}

export function qs(params: Record<string, string | number | undefined | null>): string {
  const search = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && `${value}` !== '') search.set(key, String(value));
  });
  const str = search.toString();
  return str ? `?${str}` : '';
}
