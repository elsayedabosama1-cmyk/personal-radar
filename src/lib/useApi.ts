import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError } from './api';

export interface ApiState<T> {
  data: T | null;
  loading: boolean;
  refreshing: boolean;
  error: string | null;
  reload: () => void;
}

/**
 * قراءة مسار API مع حالة تحميل أولية فقط: إعادة التحميل (تحديث تلقائي أو يدوي)
 * لا تُفرغ الشاشة ولا تُظهر دوّارًا كاملًا فوق بيانات موجودة.
 */
export function useApi<T>(path: string | null, deps: unknown[] = []): ApiState<T> {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState<boolean>(Boolean(path));
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const hasLoaded = useRef(false);

  const reload = useCallback(() => setTick((t) => t + 1), []);

  useEffect(() => {
    if (!path) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    if (hasLoaded.current) setRefreshing(true);
    else setLoading(true);
    setError(null);
    api<T>(path)
      .then((result) => {
        if (cancelled) return;
        setData(result);
        hasLoaded.current = true;
      })
      .catch((err: ApiError) => {
        if (!cancelled) setError(err.message);
      })
      .finally(() => {
        if (cancelled) return;
        setLoading(false);
        setRefreshing(false);
      });
    return () => {
      cancelled = true;
    };
  }, [path, tick, ...deps]);

  return { data, loading, refreshing, error, reload };
}
