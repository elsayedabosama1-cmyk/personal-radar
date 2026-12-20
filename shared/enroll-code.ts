/**
 * رمز التسجيل: يُقرأ من رابط تسجيل كامل أو من نص خام.
 * الرابط يُقبل بأي من هذه الصور:
 *   https://<host>/#enroll=CODE
 *   https://<host>/?enroll=CODE
 *   #enroll=CODE   /   ?enroll=CODE
 *   CODE
 */
export function extractEnrollCode(raw: string | null | undefined): string {
  const text = (raw ?? '').trim();
  if (!text) return '';

  const isUrl = /^(https?:)?\/\//i.test(text);
  const isHash = text.startsWith('#');
  const isQuery = text.startsWith('?');
  if (!isUrl && !isHash && !isQuery) return text;

  let search = '';
  let hash = '';
  if (isUrl) {
    try {
      const url = new URL(text.startsWith('//') ? `https:${text}` : text);
      search = url.search;
      hash = url.hash;
    } catch {
      return '';
    }
  } else if (isQuery) {
    search = text;
  } else {
    hash = text;
  }

  const fromQuery = new URLSearchParams(search).get('enroll');
  if (fromQuery && fromQuery.trim()) return fromQuery.trim();

  const bare = hash.replace(/^#/, '');
  if (!bare) return '';
  const parsed = new URLSearchParams(bare.startsWith('/') ? bare.slice(1) : bare).get('enroll');
  return (parsed ?? '').trim();
}
