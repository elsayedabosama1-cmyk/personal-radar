#!/usr/bin/env node
/**
 * فحص سلامة البيانات المعروضة: الروابط الأصلية، التوقيتات، ومنع تكرار المنشورات.
 *
 * الاستخدام:
 *   node scripts/data-integrity.mjs --base https://... --pass-file /path/enroll-code [--sample 10]
 *
 * يفشل (exit 1) لو: رابط غير مطلق، أو تكرار بعد التوحيد، أو توقيت نشر في المستقبل، أو منشور بلا وقت رصد.
 */
import fs from 'node:fs';

const args = process.argv.slice(2);
const argOf = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i !== -1 && args[i + 1] ? args[i + 1] : fallback;
};

const BASE = argOf('base', 'https://personal-radar-api.elsayedabosama1.workers.dev').replace(/\/$/, '');
const PASS_FILE = argOf('pass-file', '/home/sandbox/.pr-app-pass');
const SAMPLE = Number(argOf('sample', '10'));
const enrollCode = fs.readFileSync(PASS_FILE, 'utf8').trim();

const checks = [];
const record = (name, ok, detail) => {
  checks.push({ name, ok, detail });
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
};

/** توحيد الرابط بنفس قواعد الـWorker: بلا شرائح تتبع، بلا شريط نهائي، بلا جزء #، مضيف بأحرف صغيرة. */
const canonical = (raw) => {
  try {
    const url = new URL(raw);
    const drop = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'fbclid', 'gclid', 'ref', 'ref_src'];
    for (const key of drop) url.searchParams.delete(key);
    url.hash = '';
    let text = url.toString();
    if (text.endsWith('/')) text = text.slice(0, -1);
    return text.toLowerCase();
  } catch {
    return raw;
  }
};

const enrollment = await fetch(BASE + '/api/auth/enroll', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ code: enrollCode, label: 'فحص سلامة البيانات' })
});
const cookie = (enrollment.headers.get('set-cookie') || '').split(';')[0];
record('تسجيل الجهاز للفحص', enrollment.status === 200 && cookie.includes('pr_device'), `HTTP ${enrollment.status}`);

const items = [];
for (let page = 0; page < 5; page += 1) {
  const res = await fetch(`${BASE}/api/items?limit=100`, { headers: { Cookie: cookie } });
  if (res.status !== 200) break;
  const body = await res.json();
  const batch = body.items || [];
  for (const item of batch) {
    if (!items.some((existing) => existing.id === item.id)) items.push(item);
  }
  if (batch.length < 100) break;
}

record('قراءة المنشورات من الـAPI', items.length > 0, `${items.length} منشورًا`);

const badScheme = items.filter((item) => !/^https?:\/\//i.test(String(item.url || '')));
record('كل الروابط مطلقة http/https', badScheme.length === 0, badScheme.length ? `أمثلة: ${badScheme.slice(0, 3).map((i) => i.url).join(' , ')}` : `${items.length} رابطًا`);

const unparsable = items.filter((item) => {
  try {
    new URL(item.url);
    return false;
  } catch {
    return true;
  }
});
record('كل الروابط قابلة للتحليل', unparsable.length === 0, unparsable.length ? `${unparsable.length} رابطًا تالفًا` : 'لا شيء');

const seen = new Map();
const duplicates = [];
for (const item of items) {
  const key = canonical(item.url);
  if (seen.has(key)) duplicates.push({ key, a: seen.get(key), b: item.id });
  else seen.set(key, item.id);
}
record('لا تكرار للمنشورات بعد توحيد الروابط', duplicates.length === 0, duplicates.length ? `${duplicates.length} تكرارًا، مثال: ${duplicates[0].key}` : `${items.length} رابطًا فريدًا`);

const titleDupes = new Map();
let titleDupeCount = 0;
for (const item of items) {
  const key = String(item.title || '').trim();
  if (!key) continue;
  if (titleDupes.has(key)) titleDupeCount += 1;
  else titleDupes.set(key, item.id);
}
record('لا عناوين مكررة حرفيًا', titleDupeCount === 0, titleDupeCount ? `${titleDupeCount} عنوانًا مكررًا` : 'لا شيء');

const now = Date.now();
const future = items.filter((item) => item.published_at && new Date(item.published_at).getTime() > now + 3600_000);
record('لا توقيت نشر في المستقبل', future.length === 0, future.length ? `${future.length} منشورًا، مثال: ${future[0].published_at}` : 'لا شيء');

const noCollected = items.filter((item) => !item.collected_at);
record('كل منشور له وقت رصد', noCollected.length === 0, noCollected.length ? `${noCollected.length} بلا وقت رصد` : `${items.length} منشورًا`);

const withPublished = items.filter((item) => item.published_at).length;
const publishedRatio = items.length ? Math.round((withPublished / items.length) * 100) : 0;
record('نسبة توفر وقت النشر (تقارير فقط، لا تفشل)', true, `${publishedRatio}% (${withPublished}/${items.length})`);

const noTopic = items.filter((item) => !item.topic_id).length;
record('نسبة ربط المنشورات بقضايا (تقارير فقط)', true, `${items.length - noTopic}/${items.length}`);

// فحص حياة عيّنة من الروابط (كل مصدر مرة واحدة)
const bySource = new Map();
for (const item of items) {
  if (!bySource.has(item.source_name)) bySource.set(item.source_name, item);
}
const sample = [...bySource.values()].slice(0, SAMPLE);
const linkResults = [];
for (const item of sample) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const res = await fetch(item.url, {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; PersonalRadarLinkCheck/1.0)' }
    });
    linkResults.push({ source: item.source_name, url: item.url, status: res.status });
  } catch (error) {
    linkResults.push({ source: item.source_name, url: item.url, status: 0, error: String(error.message || error) });
  } finally {
    clearTimeout(timer);
  }
}
const alive = linkResults.filter((r) => r.status >= 200 && r.status < 400).length;
const blocked = linkResults.filter((r) => r.status === 403 || r.status === 429 || r.status === 0).length;
const dead = linkResults.filter((r) => r.status >= 400 && r.status !== 403 && r.status !== 429).length;
record(
  'عيّنة الروابط تفتح فعلًا (أو محجوبة أمام الفحص الآلي)',
  dead === 0,
  `${alive} فتحت، ${blocked} حجب/مهلة، ${dead} ميتة — ${linkResults.map((r) => `${r.status}`).join(',')}`
);
for (const result of linkResults) {
  console.log(`     ${String(result.status).padEnd(4)} ${result.source} — ${result.url.slice(0, 90)}`);
}

fs.writeFileSync('/tmp/data-integrity-report.json', JSON.stringify({ base: BASE, at: new Date().toISOString(), items: items.length, checks, linkResults }, null, 2));
const failures = checks.filter((c) => !c.ok).length;
console.log(`\n${failures === 0 ? 'نجح' : 'فشل'}: ${checks.length} فحصًا، ${failures} إخفاق.`);
process.exit(failures === 0 ? 0 : 1);
