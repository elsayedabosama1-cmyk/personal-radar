/** وسم مقروء للجهاز يُخزَّن مع اعتماده حتى يتعرّف عليه في قائمة الأجهزة. */
export function deviceLabel(): string {
  if (typeof navigator === 'undefined') return 'جهاز';
  const ua = navigator.userAgent;
  const platform = /android/i.test(ua)
    ? 'أندرويد'
    : /iphone|ipad|ipod/i.test(ua)
      ? 'آيفون'
      : /macintosh|mac os/i.test(ua)
        ? 'ماك'
        : /windows/i.test(ua)
          ? 'ويندوز'
          : /linux/i.test(ua)
            ? 'لينكس'
            : 'جهاز';
  const browser = /edg\//i.test(ua)
    ? 'Edge'
    : /opr\//i.test(ua)
      ? 'Opera'
      : /chrome|crios/i.test(ua)
        ? 'Chrome'
        : /firefox|fxios/i.test(ua)
          ? 'Firefox'
          : /safari/i.test(ua)
            ? 'Safari'
            : 'متصفح';
  return `${browser} — ${platform}`;
}
