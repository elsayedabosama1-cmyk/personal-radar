import type { Env } from '../env';
import type { CollectResult, RawItem, SourceRow } from './types';
import { collectRss } from './rss';
import { collectHtml } from './html';
import { collectYoutube } from './youtube';
import { collectTelegram } from './telegram';
import { canonicalUrl, sha256Hex, truncate , unwrapRedirectUrl } from '../lib/text';
import { nowIso , sanitizePublishedAt } from '../lib/time';
import { classifyCategory, loadLocations, prepareLocations, resolveItemGeo } from '../analysis/geo';
import { assignPendingItems, resolveGenericTokens } from '../analysis/cluster';
import { loadLastSnapshotTimes, readTrendSettings, refreshTrend, type TrendResult } from '../analysis/trend';
import { evaluateAlerts } from '../analysis/alerts';
import { computeTopicInsights } from '../analysis/insights';
import { pruneOldData, cutoffIso } from '../analysis/retention';
import { isBlockedUrl, loadBlockedDomains } from '../lib/blocklist';
import { instrumentEnv, metricsEnabled, metricsLogLine, metricsReport, metricsTopReads, metricsTopWrites, setPhase, startMetrics } from '../lib/db-metrics';
import { currentCycleWrites, readWriteBudget, recordWriteUsage } from '../lib/write-budget';
import { loadDnsCache, saveDnsCache } from '../lib/dns-store';

export interface IngestSummary {
  startedAt: string;
  finishedAt: string;
  sourcesRun: number;
  sourcesFailed: number;
  itemsFound: number;
  itemsNew: number;
  topicsCreated: number;
  topicsUpdated: number;
  alertsCreated: number;
  perSource: { key: string; status: string; found: number; added: number; error?: string }[];
}

/**
 * إيقاف مؤقت مجدول لمصادر، من غير أي خطوة يدوية:
 *   sources.paused_keys   — مفاتيح المصادر
 *   sources.paused_from   — بداية الإيقاف (اختياري؛ من غيره الإيقاف فوري)
 *   sources.paused_until  — نهاية الإيقاف والرجوع التلقائي
 * الإيقاف بيستخدم `enabled = 0`، والرجوع بيفعّل تاني ويمسح الصفوف الثلاثة.
 */
export async function restorePausedSources(env: Env): Promise<string[]> {
  const settings = await getSettings(env);
  const keys = (settings.get('sources.paused_keys') ?? '').split(',').map((k) => k.trim()).filter(Boolean);
  if (keys.length === 0) return [];
  const until = settings.get('sources.paused_until');
  const from = settings.get('sources.paused_from');
  const untilMs = until ? new Date(until).getTime() : NaN;
  const fromMs = from ? new Date(from).getTime() : NaN;
  const now = Date.now();

  // لسه ما جاش وقت الإيقاف.
  if (Number.isFinite(fromMs) && now < fromMs) return [];

  // الوقت خلص: رجّعهم وامسح الصفوف.
  if (Number.isFinite(untilMs) && now >= untilMs) {
    const restored: string[] = [];
    for (const key of keys) {
      const res = await env.DB.prepare('UPDATE sources SET enabled = 1, updated_at = ? WHERE key = ? AND enabled = 0')
        .bind(nowIso(), key)
        .run();
      if ((res.meta?.changes ?? 0) > 0) restored.push(key);
    }
    await env.DB.prepare(
      "DELETE FROM user_settings WHERE key IN ('sources.paused_keys','sources.paused_until','sources.paused_from')"
    ).run();
    return restored;
  }

  // جوه نافذة الإيقاف: اتأكد إنهم متوقفين فعلًا.
  if (Number.isFinite(untilMs)) {
    for (const key of keys) {
      await env.DB.prepare('UPDATE sources SET enabled = 0, updated_at = ? WHERE key = ? AND enabled = 1')
        .bind(nowIso(), key)
        .run();
    }
  }
  return [];
}

export async function getSettings(env: Env): Promise<Map<string, string>> {
  const rows = await env.DB.prepare('SELECT key, value FROM user_settings').all<{ key: string; value: string }>();
  return new Map((rows.results ?? []).map((r) => [r.key, r.value]));
}

export async function setSetting(env: Env, key: string, value: string): Promise<void> {
  await env.DB.prepare(
    'INSERT INTO user_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at'
  )
    .bind(key, value, nowIso())
    .run();
}

function pickCollector(source: SourceRow): ((s: SourceRow, env: Env) => Promise<CollectResult>) | null {
  if (source.platform === 'rss') return (s, env) => collectRss(s, env);
  if (source.platform === 'website') return (s, env) => collectHtml(s, env);
  if (source.platform === 'youtube') return (s, env) => collectYoutube(s, env);
  if (source.platform === 'telegram') return (s, env) => collectTelegram(s, env);
  return null;
}

function isDue(source: SourceRow, force: boolean): boolean {
  if (force) return true;
  if (!source.last_run_at) return true;
  const next = new Date(source.last_run_at).getTime() + source.interval_minutes * 60_000;
  // سماحية دقيقتين: الدورات كل ٣٠ دقيقة بالظبط، ومصدر فاصلته ٣٠ دقيقة واشتغل
  // الساعة ١٧:٠١ يبقى مستحق ١٧:٣١ — يعني الدورة اللي بعدها بتفوتها بدقيقة
  // وتقعد فاضية. السماحية دي بتخلي كل دورة تشغّل المصادر المستحقة فعلاً.
  return Date.now() + 120_000 >= next;
}

export async function storeItems(env: Env, source: SourceRow, rawItems: RawItem[], maxItems: number, windowHours = 48): Promise<number> {
  const locations = prepareLocations(await loadLocations(env.DB));
  const cutoff = cutoffIso(windowHours);
  // نطاقات محجوبة (مواقع بتعيد تأريخ أخبار قديمة): تُفحص على الرابط النهائي.
  const blocked = await loadBlockedDomains(env.DB);
  let added = 0;

  for (const raw of rawItems.slice(0, maxItems)) {
    if (!raw.url || !raw.title) continue;
    // وقت النشر يُنقّى أولًا (لا توقيت مستقبلي)، ثم تُطبَّق نافذة الرصد عليه.
    const publishedAt = sanitizePublishedAt(raw.publishedAt);
    if (publishedAt && publishedAt < cutoff) continue;
    const targetUrl = unwrapRedirectUrl(raw.url);
    if (isBlockedUrl(targetUrl, blocked)) continue;
    const canonical = canonicalUrl(targetUrl);
    const contentHash = await sha256Hex(`${canonical}|${raw.title}`);
    const titleHash = await sha256Hex(raw.title.toLowerCase());
    const text = `${raw.title} ${raw.excerpt ?? ''}`;
    // المطابقة تبدأ بالعنوان. المطابقة من الوصف وحده تستبعد اسم المدينة العام
    // لتقليل الأخطاء الناتجة عن روابط وعناوين أخرى داخل وصف الخلاصة.
    const category = classifyCategory(text) ?? source.category ?? null;
    const decision = resolveItemGeo({
      title: raw.title,
      excerpt: raw.excerpt,
      prepared: locations,
      sourceScope: source.scope,
      sourceKind: source.kind,
      sourceKey: source.key,
      category
    });
    // خبر رياضة من موقع عام من غير أي فريق محلي: ما يتخزنش أصلًا.
    if (decision.drop) continue;
    const { geoScope, matches } = decision;


    const result = await env.DB.prepare(
      `INSERT OR IGNORE INTO collected_items
        (source_id, external_id, url, canonical_url, title, excerpt, body, author, platform, published_at,
         content_hash, title_hash, engagement_json, geo_scope, locations_json, category, processing_status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')`
    )
      .bind(
        source.id,
        raw.externalId,
        targetUrl,
        canonical,
        truncate(raw.title, 240),
        raw.excerpt ? truncate(raw.excerpt, 600) : null,
        raw.body ? truncate(raw.body, 8000) : null,
        raw.author,
        source.platform,
        publishedAt,
        contentHash,
        titleHash,
        raw.engagement ? JSON.stringify(raw.engagement) : null,
        geoScope,
        JSON.stringify(matches),
        category
      )
      .run();

    if (result.meta.changes > 0) added += 1;
  }

  return added;
}

/** المصادر المحلية اللي بتشتغل في كل دورة، مهما كان السقف. */
export const LOCAL_PRIORITY_KEYS = [
  'gnews-mahalla',
  'gnews-gharbia',
  'gnews-ghazl',
  'cairo24',
  'ghwsc-gharbia',
  'bing-mahalla',
  'bing-gharbia',
  'gharbianews'
];

function isLocalPriority(source: { key: string; scope?: string }): boolean {
  return LOCAL_PRIORITY_KEYS.includes(source.key) || source.scope === 'mahalla' || source.scope === 'gharbia';
}

/**
 * ترتيب المصادر داخل الدورة:
 * ١) المحلية غير التابعة لـGoogle — كلها، كل دورة.
 * ٢) مصدر Google واحد (الأقدم تشغيلًا) — المحلي منه أو العام.
 * ٣) الباقي بالأقدم تشغيلًا حتى السقف.
 * والتنفيذ بيقطع عند maxSources بعد تخطي اللي مش مستحق.
 */
export function orderSourcesForCycle<T extends { key: string; scope?: string; last_run_at?: string | null; id?: number }>(
  all: T[],
  maxSources: number
): T[] {
  const byAge = (a: T, b: T) => String(a.last_run_at ?? '').localeCompare(String(b.last_run_at ?? '')) || (a.id ?? 0) - (b.id ?? 0);
  const isGoogle = (s: T) => s.key.startsWith('gnews-');
  const local = all.filter((s) => isLocalPriority(s) && !isGoogle(s)).sort(byAge);
  const google = all.filter(isGoogle).sort(byAge);
  const rest = all.filter((s) => !isLocalPriority(s) && !isGoogle(s)).sort(byAge);
  // مصدر Google واحد في الدورة (رجوع عن قاعدة المصدرين ٢٣ ديسمبر: نسبة الأخطاء
  // وصلت ٧٢٪ مقابل ٤٤٪ قبلها). الاختيار عادل: الأقدم تشغيلًا، والمحلي منه
  // بياخد الأولوية عند التقارب.
  const nextGoogle = google.slice().sort((a, b) => {
    const byRun = byAge(a, b);
    if (byRun !== 0) return byRun;
    return Number(isLocalPriority(b)) - Number(isLocalPriority(a));
  })[0];
  const fixed = nextGoogle ? [...local, nextGoogle] : local;
  // المحلية أولًا دائمًا، ثم مصدرا Google، ثم الأقدم من الباقي.
  // بنرجّع ضعف السقف مش السقف نفسه: المصادر اللي مش مستحقة بتتخطى بعد كده،
  // فقائمة بحجم السقف بتخلّي الدورة تشغّل ٤ مصادر بدل ١٥ (حصلت ١٦:٠٠).
  const cap = Math.max(maxSources, fixed.length);
  return [...fixed, ...rest.slice(0, cap)];
}

export async function runIngestion(envInput: Env, options: { sourceId?: number; force?: boolean } = {}): Promise<IngestSummary> {
  const startedAt = nowIso();
  // كل استعلام في الدورة بيتعدّ (صفوف كتابة/قراءة) من غير أي كتابة إضافية،
  // والحصيلة اليومية بتتحفظ في صف إعدادات واحد في آخر الدورة.
  const env = instrumentEnv(envInput);
  startMetrics();
  setPhase('settings');
  await loadDnsCache(env);
  const budget = await readWriteBudget(env);
  const lean = budget.lean;
  if (lean) {
    console.warn(`write-budget: وضع خفيف — استُهلك ${budget.used} من ${budget.limit} صف اليوم؛ الرصد مستمر والتحليل المؤجَّل متوقف`);
  }
  // الرجوع من أي إيقاف مؤقت مجدول قبل اختيار المصادر (الإيقاف المؤقت بيستخدم enabled=0).
  const restoredSources = await restorePausedSources(env);
  if (restoredSources.length) console.log(`sources: رجع شغال بعد إيقاف مجدول — ${restoredSources.join(', ')}`);
  const settings = await getSettings(env);
  const maxItems = Number(settings.get('sources.max_items_per_run') ?? '40');
  // حد الطلبات الفرعية لكل تنفيذ Worker (٥٠ في الخطة المجانية) يفرض عدم تشغيل كل المصادر في دورة واحدة.
  // نأخذ الأقدم تشغيلًا أولًا حتى تُغطّى كل المصادر على دورات متتالية.
  const maxSources = Number(settings.get('sources.max_sources_per_run') ?? '10');
  // نافذة القبول عند الجمع منفصلة عن نافذة الاحتفاظ. الاحتفاظ (retention) بيحدد
  // إمتى نمسح، والقبول بيحدد إمتى نرفض خبر قديم أصلًا. خلطهم معناه إن توسيع
  // الاحتفاظ لـ٣٠ يوم بيدخّل أخبار عمرها شهر كأنها جديدة — حصل فعلًا ٢٠ ديسمبر.
  const rawIngest = Number(settings.get('sources.ingest_window_hours') ?? '48');
  const ingestWindowHours = Number.isFinite(rawIngest) && rawIngest >= 6 ? Math.min(rawIngest, 24 * 14) : 48;

  const sourcesQuery = options.sourceId
    ? env.DB.prepare('SELECT * FROM sources WHERE id = ?').bind(options.sourceId)
    // نقرأ كل المصادر المفعّلة: الترتيب بيتحسب في orderSourcesForCycle.
    : env.DB.prepare('SELECT * FROM sources WHERE enabled = 1 ORDER BY COALESCE(last_run_at, \'1970-01-01\') ASC, id ASC');

  const allSources = (await sourcesQuery.all<SourceRow>()).results ?? [];
  // المصادر المحلية أولوية دائمة في كل دورة: تغطية المحلة والغربية هي غرض الرادار،
  // وما يصحّش تتبدّل مع مصادر وطنية. الباقي بيتناوب، ومصدر Google واحد بس في الدورة
  // (Google News بترفض الطلبات المتتابعة من مراكز البيانات) — والاختيار فيهم عادل:
  // الأقدم تشغيلًا أولًا.
  const sources = options.sourceId ? allSources : orderSourcesForCycle(allSources, maxSources);
  const perSource: IngestSummary['perSource'] = [];
  let itemsFound = 0;
  let itemsNew = 0;
  let failed = 0;
  let ran = 0;

  for (const source of sources) {
    // لا نتجاوز ميزانية الطلبات الفرعية للتنفيذ الواحد؛ الباقي في الدورة التالية.
    if (!options.sourceId && ran >= maxSources) break;
    if (!isDue(source, options.force ?? false)) continue;
    if (source.status === 'needs_setup' && source.access !== 'public') {
      perSource.push({ key: source.key, status: 'skipped', found: 0, added: 0, error: 'المصدر يحتاج إعدادًا/صلاحية' });
      continue;
    }
    const collector = pickCollector(source);
    if (!collector) {
      perSource.push({ key: source.key, status: 'skipped', found: 0, added: 0, error: 'لا يوجد جامع لهذه المنصة' });
      continue;
    }

    // Google News بترد 503 على الطلبات المتتابعة من مراكز البيانات، فبناخد وقفة أطول قبلها.
    const pauseMs = source.key.startsWith('gnews-') ? 5000 : 1500;
    if (ran > 0) await new Promise((resolve) => setTimeout(resolve, pauseMs));
    setPhase('sources');
    const run = await env.DB.prepare('INSERT INTO collection_runs (source_id, started_at, status) VALUES (?, ?, ?)')
      .bind(source.id, nowIso(), 'running')
      .run();
    const runId = Number(run.meta.last_row_id);
    ran += 1;

    try {
      setPhase('fetch');
      const result = await collector(source, env);
      setPhase('store');
      const added = await storeItems(env, source, result.items, maxItems, ingestWindowHours);
      itemsFound += result.items.length;
      itemsNew += added;
      perSource.push({ key: source.key, status: 'ok', found: result.items.length, added });

      // لا نعيد تفعيل مصدر موقوف يدويًا (مثل Google News المحجوب) تلقائيًا أبدًا.
      await env.DB.prepare(
        `UPDATE sources SET last_run_at = ?, last_success_at = ?, last_error = NULL, consecutive_failures = 0,
          status = CASE WHEN status IN ('limited','needs_setup','paused') THEN status ELSE 'active' END,
          updated_at = ? WHERE id = ?`
      )
        .bind(nowIso(), nowIso(), nowIso(), source.id)
        .run();
      await env.DB.prepare('UPDATE collection_runs SET finished_at = ?, status = ?, items_found = ?, items_new = ? WHERE id = ?')
        .bind(nowIso(), 'ok', result.items.length, added, runId)
        .run();
    } catch (error) {
      const message = truncate((error as Error).message, 300);
      failed += 1;
      perSource.push({ key: source.key, status: 'error', found: 0, added: 0, error: message });
      await env.DB.prepare(
        `UPDATE sources SET last_run_at = ?, last_error = ?, consecutive_failures = consecutive_failures + 1,
          status = CASE WHEN consecutive_failures + 1 >= 3 THEN 'error' ELSE status END, updated_at = ? WHERE id = ?`
      )
        .bind(nowIso(), message, nowIso(), source.id)
        .run();
      await env.DB.prepare('UPDATE collection_runs SET finished_at = ?, status = ?, error = ? WHERE id = ?')
        .bind(nowIso(), 'error', message, runId)
        .run();
    }
  }

  // تسجيل الاستهلاك بعد الجمع مباشرة: أكبر بند كتابة هو إدخال المنشورات، ولازم
  // يتحسب حتى لو مرحلة تحليل بعد كده فشلت (حصلت في دورة 00:30 UTC).
  const collectionWrites = currentCycleWrites();
  await recordWriteUsage(envInput, collectionWrites);
  // تفصيل بنود الكتابة بيتحفظ في صف إعدادات واحد عشان نعرف من غير tail أنهي
  // استعلام بياكل الحصة (صف واحد لكل دورة).
  try {
    await envInput.DB.prepare(
      'INSERT INTO user_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at'
    )
      .bind('writes.last_cycle_top', `${collectionWrites} :: ${metricsTopWrites(10)}`, nowIso())
      .run();
  } catch {
    /* القياس ما يكسرش الدورة */
  }

  setPhase('cluster');
  // الكلمات الشائعة بتتحسب مرة كل ٢٤ ساعة: قوالب «سعر X اليوم» مش دليل على نفس الحدث.
  const genericTokens = await resolveGenericTokens(env);
  const trendCfg = readTrendSettings(settings);
  const assign = await assignPendingItems(env, {
    threshold: Number(settings.get('cluster.similarity_threshold') ?? '0.55'),
    windowHours: Number(settings.get('cluster.window_hours') ?? '72'),
    topicPoolLimit: Number(settings.get('cluster.topic_pool_limit') ?? '800'),
    maxAgeHours: Number(settings.get('cluster.match_max_age_hours') ?? '48'),
    genericTokens,
    trendSettings: trendCfg,
    lean
  });
  // القضايا دي اتكتب لها ترندها واتجاهها في نفس سطر الـINSERT، فمفيش داعي
  // نقراها من القاعدة ونكتب عليها نفس القيم تاني في نفس الدورة.
  const freshTopicIds = new Set(assign.freshTopicIds);
  // القضايا الملموسة بترجع من assignPendingItems نفسها بدل ما نمسح topic_items
  // كل الدورة: نفس النتيجة بالظبط (مفيش حد تاني بيكتب topic_items داخل الدورة).
  const touchedIds = assign.touchedTopicIds;
  // لقطة الترند مرة كل فترة (افتراضيًا ساعة) بدل كل دورة: الحد اليومي للكتابة
  // في D1 على مستوى الحساب كله، واللقطات كانت أكبر بند متكرر فيه.
  setPhase('trend');
  const snapshotIntervalMinutes = Number(settings.get('trend.snapshot_interval_minutes') ?? '60');
  const lastSnapshots = await loadLastSnapshotTimes(env, touchedIds);
  const claimIntervalHours = Number(settings.get('claims.extract_interval_hours') ?? '6');
  const trendByTopic = new Map<number, TrendResult>();
  for (const topicId of touchedIds) {
    if (freshTopicIds.has(topicId)) continue;
    const trend = await refreshTrend(env, topicId, trendCfg, {
      lastSnapshotAt: lastSnapshots.get(topicId) ?? null,
      snapshotIntervalMinutes,
      writeTopic: false,
      skipSnapshots: lean
    });
    if (trend) trendByTopic.set(topicId, trend);
  }
  setPhase('insights');
  for (const topicId of touchedIds) {
    if (freshTopicIds.has(topicId)) continue;
    const trend = trendByTopic.get(topicId);
    const insights = lean ? null : await computeTopicInsights(env, topicId, { claimIntervalHours });
    if (!trend && !insights) continue;
    // كتابة واحدة لكل قضية في الدورة: درجة الترند + اتجاه النقاش + الملخص + الثقة.
    if (trend && insights) {
      await env.DB.prepare(
        'UPDATE topics SET trend_score = ?, trend_state = ?, sentiment_label = ?, sentiment_score = ?, confidence = ?, summary = ?, updated_at = ? WHERE id = ?'
      )
        .bind(trend.score, trend.state, insights.label, insights.score, insights.confidence, insights.summary, nowIso(), topicId)
        .run();
    } else if (trend) {
      await env.DB.prepare('UPDATE topics SET trend_score = ?, trend_state = ?, updated_at = ? WHERE id = ?')
        .bind(trend.score, trend.state, nowIso(), topicId)
        .run();
    } else if (insights) {
      await env.DB.prepare(
        'UPDATE topics SET sentiment_label = ?, sentiment_score = ?, confidence = ?, summary = ?, updated_at = ? WHERE id = ?'
      )
        .bind(insights.label, insights.score, insights.confidence, insights.summary, nowIso(), topicId)
        .run();
    }
  }

  // التنبيهات والتقليم مش أساسيين للرصد: فشلهم ما يمنعش تسجيل الاستهلاك
  // ولا الدورة اللي بعدهم.
  setPhase('alerts');
  let alertsCreated = 0;
  try {
    alertsCreated = await evaluateAlerts(env, settings);
  } catch (error) {
    console.error('alerts failed', (error as Error).message);
  }
  setPhase('prune');
  try {
    await pruneOldData(env, settings);
  } catch (error) {
    console.error('prune failed', (error as Error).message);
  }

  setPhase('budget');
  await saveDnsCache(env);
  const cycleWrites = currentCycleWrites();
  const dayTotal = await recordWriteUsage(envInput, cycleWrites - collectionWrites);
  // صف واحد في الدورة بيحفظ أكبر بنود القراءة: سقف قراءة D1 على مستوى الحساب
  // كله، ولما بيضرب بنحتاج اسم الاستعلام مش تخمين.
  try {
    await envInput.DB.prepare(
      'INSERT INTO user_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at'
    )
      .bind('reads.last_cycle_top', `${metricsReport().totalReads} :: ${metricsTopReads(10)}`, nowIso())
      .run();
  } catch {
    /* القياس ما يكسرش الدورة */
  }
  if (metricsEnabled(env)) console.log(metricsLogLine());
  if (dayTotal >= 0) console.log(`write-budget: الدورة كتبت ${cycleWrites} صف؛ إجمالي اليوم ${dayTotal} من ${budget.limit}`);

  return {
    startedAt,
    finishedAt: nowIso(),
    sourcesRun: ran,
    sourcesFailed: failed,
    itemsFound,
    itemsNew,
    topicsCreated: assign.created,
    topicsUpdated: assign.attached,
    alertsCreated,
    perSource
  };
}
