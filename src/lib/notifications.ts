export type NotificationSupport = 'supported' | 'denied' | 'unsupported' | 'insecure';

export function notificationSupport(): NotificationSupport {
  if (typeof window === 'undefined') return 'unsupported';
  if (!('Notification' in window)) return 'unsupported';
  if (!window.isSecureContext && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') return 'insecure';
  if (Notification.permission === 'denied') return 'denied';
  return 'supported';
}

export async function requestNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (notificationSupport() !== 'supported') return 'unsupported';
  try {
    return await Notification.requestPermission();
  } catch {
    return 'unsupported';
  }
}

const LAST_SEEN_KEY = 'pr.lastAlertId';

export function getLastSeenAlertId(): number {
  const raw = localStorage.getItem(LAST_SEEN_KEY);
  const value = Number(raw);
  return Number.isFinite(value) ? value : 0;
}

export function setLastSeenAlertId(id: number): void {
  localStorage.setItem(LAST_SEEN_KEY, String(id));
}

/** يعرض إشعارًا محليًا عبر Service Worker إن أمكن، وإلا عبر Notification مباشرة. */
export async function showLocalNotification(title: string, body: string, tag: string): Promise<boolean> {
  if (notificationSupport() !== 'supported' || Notification.permission !== 'granted') return false;
  try {
    const registration = await navigator.serviceWorker?.getRegistration();
    if (registration) {
      await registration.showNotification(title, { body, tag, dir: 'rtl', lang: 'ar', icon: '/icons/icon-192.png', badge: '/icons/icon-192.png' });
      return true;
    }
    new Notification(title, { body, tag, dir: 'rtl', lang: 'ar', icon: '/icons/icon-192.png' });
    return true;
  } catch {
    return false;
  }
}

export interface AlertLike {
  id: number;
  title: string;
  body: string | null;
  severity: string;
}

/** يقارن التنبيهات الواردة بآخر تنبيه معروف ويعرض الجديد فقط. */
export async function notifyNewAlerts(alerts: AlertLike[]): Promise<number> {
  if (alerts.length === 0) return 0;
  const lastSeen = getLastSeenAlertId();
  const newest = alerts.reduce((max, alert) => (alert.id > max ? alert.id : max), lastSeen);
  const fresh = alerts.filter((alert) => alert.id > lastSeen);
  let shown = 0;
  for (const alert of fresh.slice(0, 3)) {
    const ok = await showLocalNotification(alert.title, alert.body ?? 'تنبيه جديد من PERSONAL RADAR', `pr-alert-${alert.id}`);
    if (ok) shown += 1;
  }
  setLastSeenAlertId(newest);
  return shown;
}
