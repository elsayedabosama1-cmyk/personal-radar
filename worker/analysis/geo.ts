import { normalizeArabic } from '../lib/text';

export interface LocationRow {
  id: number;
  name: string;
  aliases_json: string | null;
  kind: string;
  scope: string;
  governorate: string | null;
  parent_id: number | null;
}

export interface GeoMatch {
  id: number;
  name: string;
  kind: string;
  scope: string;
  matched: string;
  /** موضع بداية الكلمة المطابقة في النص المُطبَّع (للنافذة والاستثناءات). */
  index?: number;
}

/** حروف الجر والـ«ال» اللي العربي بيلزقها في أول الكلمة: بالمحلة، وطنطا، بسمنود. */
const ARABIC_PREFIXES = [
  'ب', 'ل', 'و', 'ك', 'ف',
  'ال', 'بال', 'لل', 'وال', 'ول', 'كال', 'فال',
  // تراكيب شائعة في العناوين: «وبالمحلة»، «وللأهالي»
  'وب', 'ول', 'وك', 'وف', 'وبال', 'وكال', 'وفال', 'ولل'
];

function wordMatchesNeedle(word: string, needle: string): boolean {
  if (word === needle) return true;
  for (const prefix of ARABIC_PREFIXES) {
    if (word.length > needle.length && word.startsWith(prefix) && word.slice(prefix.length) === needle) return true;
  }
  return false;
}

/** سياقات فيها كلمة «الغربية» ومش المقصود بيها محافظة الغربية. */
const GHARBIA_FALSE_CONTEXTS = [
  'الضفه الغربيه',
  'الصحف الغربيه',
  'الدول الغربيه',
  'المنطقه الغربيه',
  'الجبهه الغربيه',
  'الحضاره الغربيه',
  'الثقافه الغربيه',
  'الكنيسه الغربيه',
  'الاقاليم الغربيه',
  'الغارديان'
];

/** «الضفة الغربية» مش محافظة الغربية — بنشيل قرينة المحافظة من النص ده. */
export function isWestBankText(text: string): boolean {
  return normalizeArabic(text).includes('الضفه الغربيه');
}

/** كلمات عامة لا تكفي وحدها للجزم بأن المنشور يخص المحلة (القسم ٣ من الوثيقة). */
const WEAK_ALIASES = new Set([
  'البحر',
  'الشركه',
  'الغزل',
  'المحافظه',
  'المستشفي',
  'الملعب',
  'المدينه',
  'الوحده المحليه',
  'قسم اول',
  'قسم ثان',
  'قسم ثالث',
  'الشركة',
  'الغزل',
  'الجمهوريه',
  'الجمهورية',
  'السوق',
  'المحطه',
  'الاستاد',
  'الجامعه',
  'النادي',
  'المسجد',
  'الكنيسه',
  'المدرسه'
]);

/**
 * أسماء الأعمال الفنية بين علامات التنصيص بتتلخبط مع أسماء الأماكن:
 * «جمهورية زفتى» فيلم، مش خبر من زفتى. بنستبدل اللي بين علامتي التنصيص
 * بمسافات بنفس الطول، فالمطابقة تتجاهله ومواضع الكلمات ما تتغيّرش.
 */
const QUOTE_PAIRS: [string, string][] = [
  ['\u00AB', '\u00BB'], // «»
  ['\u201C', '\u201D'], // “”
  ['\u201E', '\u201C'], // „“
  ['"', '"'],
  ['\u2018', '\u2019'], // ‘’
  ["'", "'"]
];

export function maskQuotedTitles(text: string): string {
  let out = '';
  let i = 0;
  while (i < text.length) {
    const pair = QUOTE_PAIRS.find(([open]) => open === text[i]);
    if (!pair) {
      out += text[i];
      i += 1;
      continue;
    }
    const end = text.indexOf(pair[1], i + 1);
    if (end === -1) {
      out += text[i];
      i += 1;
      continue;
    }
    out += ' '.repeat(end - i + 1);
    i = end + 1;
  }
  return out;
}

/** عناوين «بالصور/فيديو/شاهد» غالبًا محتوى ترفيهي مش خبر خدمي — بتحتاج تحقّق إضافي. */
const MEDIA_MARKERS = ['بالصور', 'صور', 'صوره', 'فيديو', 'شاهد', 'البوم', 'انفوجرافيك', 'كاريكاتير'];

export function hasMediaMarker(text: string): boolean {
  const norm = normalizeArabic(text);
  return MEDIA_MARKERS.some((m) => norm.includes(normalizeArabic(m)));
}

/** أندية محلية بتدخل الدوري المصري من غير إن اسمها فيه مكان مسجّل. */
const LOCAL_CLUB_TOKENS = ['غزل المحله', 'بلبيس', 'الاولمبي', 'اوليمبي المحله', 'نجوم المحله', 'مصر للمقاصه', 'امل المحله'];

export function hasLocalClubToken(text: string): boolean {
  const norm = normalizeArabic(text);
  return LOCAL_CLUB_TOKENS.some((t) => norm.includes(normalizeArabic(t)));
}

/** كلمات بتقول إن الخبر من قسم رياضة حتى لو المصدر عام. */
const SPORTS_MARKERS = [
  'مباراه', 'الدوري', 'بث مباشر', 'تشكيل', 'لاعب', 'لاعبين', 'هداف', 'ملعب', 'الفريق', 'كوره',
  'كره القدم', 'كاس', 'منتخب', 'ميركاتو', 'مران', 'تدريبات', 'سبور', 'نادي', 'انديه', 'اهداف',
  'ملاعب', 'بطوله', 'الجوله', 'ديربي', 'انتقالات'
];

export function hasSportsMarker(text: string): boolean {
  const norm = normalizeArabic(text);
  return SPORTS_MARKERS.some((m) => norm.includes(normalizeArabic(m)));
}

export function parseAliases(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function loadLocations(db: D1Database): Promise<LocationRow[]> {
  return db
    .prepare('SELECT id, name, aliases_json, kind, scope, governorate, parent_id FROM locations WHERE active = 1')
    .all<LocationRow>()
    .then((r) => r.results ?? []);
}

export interface PreparedLocation {
  row: LocationRow;
  needles: { text: string; original: string }[];
}

export function prepareLocations(rows: LocationRow[]): PreparedLocation[] {
  return rows
    .map((row) => {
      // الاسم الأساسي قد يكون قصيرًا (طنطا، زفتى، قطور) وهو اسم علم مميز،
      // أما الأسماء البديلة فتحتاج ٥ أحرف على الأقل لتقليل المطابقات العامة.
      const primary = { text: normalizeArabic(row.name), original: row.name };
      const aliasNeedles = parseAliases(row.aliases_json)
        .map((n) => ({ text: normalizeArabic(n), original: n }))
        .filter((n) => n.text.length >= 5);
      const needles = [primary, ...aliasNeedles].filter((n) => {
        if (!n.text) return false;
        if (WEAK_ALIASES.has(n.text)) return false;
        return n.text.length >= 3;
      });
      return { row, needles };
    })
    .filter((p) => p.needles.length > 0);
}

export function matchLocations(
  text: string,
  prepared: PreparedLocation[],
  opts: { maxIndex?: number } = {}
): GeoMatch[] {
  const norm = normalizeArabic(text);
  if (norm.length < 3) return [];
  // الكلمات مع موضعها مرة واحدة، بدل includes على كل كلمة مفتاحية.
  const words: { word: string; at: number }[] = [];
  let cursor = 0;
  for (const word of norm.split(' ')) {
    if (word) words.push({ word, at: cursor });
    cursor += word.length + 1;
  }
  const found: GeoMatch[] = [];
  const seen = new Set<number>();
  // لو النص بيقول «الصحف الغربية» أو «الضفة الغربية»، صف المحافظة نفسه يتشال
  // والمدن (طنطا، سمنود…) تفضل شغالة.
  const suppressGovernorate = GHARBIA_FALSE_CONTEXTS.some((ctx) => norm.includes(ctx));
  for (const p of prepared) {
    if (suppressGovernorate && p.row.kind === 'governorate') continue;
    for (const needle of p.needles) {
      const hit = words.find((entry) => wordMatchesNeedle(entry.word, needle.text));
      if (!hit) continue;
      if (opts.maxIndex !== undefined && hit.at > opts.maxIndex) continue;
      if (seen.has(p.row.id)) break;
      found.push({ id: p.row.id, name: p.row.name, kind: p.row.kind, scope: p.row.scope, matched: needle.original, index: hit.at });
      seen.add(p.row.id);
      break;
    }
  }
  return found;
}

/**
 * مطابقة من وصف الخبر لما العنوان مافيهوش مكان: بنقبل أول matchWindowChars حرف
 * بس، وبنستثني «الضفة الغربية» وأسماء الشركات. قبل كده كانت كل تطابقات
 * المدينة/المحلة من الوصف بتترمي، فخبر زي «اتهام ممرض بمركز قلب المحلة»
 * (العنوان من غير مكان) كان بيتصنّف خارج النطاق.
 */
export function excerptLocationMatches(
  excerpt: string | null,
  prepared: PreparedLocation[],
  matchWindowChars = 120
): GeoMatch[] {
  if (!excerpt) return [];
  if (isWestBankText(excerpt)) return [];
  const norm = normalizeArabic(excerpt);
  return matchLocations(excerpt, prepared, { maxIndex: matchWindowChars }).filter((m) => {
    if (m.index === undefined) return true;
    const before = norm.slice(Math.max(0, m.index - 25), m.index);
    return !before.includes('شركه');
  });
}

/** يحدد النطاق الجغرافي من قرائن صريحة فقط؛ الافتراضي «other» لا «mahalla». */
export function resolveGeoScope(matches: GeoMatch[], text: string): 'mahalla' | 'gharbia' | 'egypt' | 'other' {
  if (matches.some((m) => m.scope === 'mahalla')) return 'mahalla';
  if (matches.some((m) => m.scope === 'gharbia')) return 'gharbia';
  const norm = normalizeArabic(text);
  if (norm.includes('مصر') || norm.includes('القاهره') || norm.includes('الجيزه')) return 'egypt';
  return 'other';
}

export const CATEGORIES: { key: string; label: string; keywords: string[] }[] = [
  { key: 'water', label: 'المياه', keywords: ['مياه', 'المياه', 'انقطاع المياه', 'شبكه المياه', 'مياه الشرب', 'عكاره'] },
  { key: 'power', label: 'الكهرباء', keywords: ['كهرباء', 'الكهرباء', 'انقطاع التيار', 'التيار الكهربائي', 'محول', 'احمال', 'صيانه الكهرباء'] },
  { key: 'gas', label: 'الغاز', keywords: ['غاز', 'الغاز الطبيعي', 'انابيب الغاز', 'اسطوانه'] },
  { key: 'sewage', label: 'الصرف الصحي', keywords: ['صرف صحي', 'الصرف', 'طفح', 'بياره', 'غرفه تفتيش', 'شبكه الصرف'] },
  { key: 'cleaning', label: 'النظافة', keywords: ['نظافه', 'القمامه', 'زباله', 'مخلفات', 'اشغالات', 'تراكم القمامه'] },
  { key: 'roads', label: 'الطرق والكباري', keywords: ['طريق', 'شارع', 'كوبري', 'رصف', 'حفريات', 'مطبات', 'نفق'] },
  { key: 'health', label: 'الصحة', keywords: ['مستشفي', 'وحده صحيه', 'صحه', 'تامين صحي', 'اسعاف', 'طبيب', 'دواء', 'مرض'] },
  { key: 'education', label: 'التعليم', keywords: ['مدرسه', 'تعليم', 'طلاب', 'امتحان', 'فصل', 'كثافه', 'مديريه التعليم'] },
  { key: 'prices', label: 'الأسعار والأسواق', keywords: ['سعر', 'اسعار', 'السوق', 'سلعه', 'خضار', 'لحمه', 'دقيق', 'رغيف', 'تموين'] },
  { key: 'sports', label: 'غزل المحلة والرياضة', keywords: ['غزل المحله', 'النادي', 'مباراه', 'الدوري', 'لاعب', 'فريق', 'كوره'] },
  { key: 'decisions', label: 'قرارات المحافظة', keywords: ['محافظ', 'قرار', 'مجلس المدينه', 'المحافظه', 'الوحده المحليه', 'اجتماع'] },
  { key: 'complaints', label: 'شكاوى المواطنين', keywords: ['شكوي', 'شكاوى', 'مطلب', 'مطالب', 'استغاثه', 'نطالب', 'احتجاج'] },
  { key: 'incidents', label: 'الحوادث والأزمات', keywords: ['حادث', 'حريق', 'وفاه', 'اصابه', 'انهيار', 'ازمه', 'انقاذ'] },
  { key: 'ad', label: 'إعلان', keywords: ['احجز', 'اطلب', 'ابلكيشن', 'للطلب', 'استفسار', 'سيارات مستعمل', 'معرض سيارات', 'سعر الكاش', 'تقسيط', 'للبيع', 'للايجار', 'اطقم', 'مول '] },
  { key: 'services', label: 'الخدمات والمرافق', keywords: ['خدمات', 'مرفق', 'مرافق', 'مكتب', 'شهر عقاري', 'سجل مدني', 'تموين'] }
];

export function classifyCategory(text: string): string | null {
  const norm = normalizeArabic(text);
  // الإعلان ليه أولوية: عنوان زي «افضل دكتور اصابات ملاعب… احجز الآن» بيلمس
  // كلمة رياضة («لاعب» جوه «ملاعب») وكان بيتصنّف رياضة وهو إعلان.
  const adKeywords = CATEGORIES.find((c) => c.key === 'ad')?.keywords ?? [];
  if (adKeywords.some((kw) => norm.includes(normalizeArabic(kw)))) return 'ad';
  let best: { key: string; hits: number } | null = null;
  for (const cat of CATEGORIES) {
    let hits = 0;
    for (const kw of cat.keywords) if (norm.includes(normalizeArabic(kw))) hits += 1;
    if (hits > 0 && (!best || hits > best.hits)) best = { key: cat.key, hits };
  }
  return best?.key ?? null;
}

export function categoryLabel(key: string | null | undefined): string {
  return CATEGORIES.find((c) => c.key === key)?.label ?? 'غير مصنف';
}

export interface GeoDecision {
  geoScope: 'mahalla' | 'gharbia' | 'egypt' | 'other';
  matches: GeoMatch[];
  /** خبر رياضة من موقع عام من غير أي فريق محلي: ما يتخزنش أصلًا. */
  drop: boolean;
}

/**
 * قرار النطاق الجغرافي لمنشور واحد، مجمّع في مكان واحد عشان يبقى قابل
 * للاختبار وإعادة التشغيل على بيانات محفوظة.
 */
/** علامات خدمية بتخلي عنوان «بالصور/فيديو» خبر محلي حقيقي مش محتوى ترفيهي. */
const LOCAL_SERVICE_MARKERS = [
  'ازاله', 'ضبط', 'حمله', 'قرار', 'محافظ', 'مديريه', 'مدرسه', 'مستشفي', 'وحده محليه',
  'طريق', 'مياه', 'صرف', 'كهرباء', 'تموين', 'مجلس المدينه', 'شكوي', 'مشروع', 'افتتاح',
  'تطوير', 'رصف', 'انقطاع', 'اسعاف', 'مركز المدينه'
];

export function hasLocalServiceMarker(text: string): boolean {
  const norm = normalizeArabic(text);
  return LOCAL_SERVICE_MARKERS.some((m) => norm.includes(normalizeArabic(m)));
}

export function resolveItemGeo(args: {
  title: string;
  excerpt: string | null;
  prepared: PreparedLocation[];
  sourceScope: string;
  /** نوع المصدر: search مصادر بحث (Google/Bing) بترجع نتائج بره النطاق، فما بتاخدش نطاقًا افتراضيًا. */
  sourceKind?: string;
  /** مفتاح المصدر — بيحل نطاق «local» العام لمحافظة معروفة زي gharbianews. */
  sourceKey?: string;
  category: string | null;
}): GeoDecision {
  const maskedTitle = maskQuotedTitles(args.title);
  const titleMatches = matchLocations(maskedTitle, args.prepared);
  const allowExcerpt = !hasMediaMarker(args.title);
  const rawMatches =
    titleMatches.length || !allowExcerpt ? titleMatches : excerptLocationMatches(args.excerpt, args.prepared);
  let matches = isWestBankText(`${args.title} ${args.excerpt ?? ''}`)
    ? rawMatches.filter((m) => m.scope !== 'gharbia')
    : rawMatches;
  // عنوان «صور/فيديو/شاهد» ما يتحسبش محلي غير لو معاه علامة خدمية أو نادي محلي:
  // «٢٥ صورة من أعمال محمد منير.. جمهورية زفتى والمصير» مش خبر من زفتى.
  const localSource = args.sourceScope === 'mahalla' || args.sourceScope === 'gharbia';
  // لو الفلتر شال المكان بقرار (رياضة من غير نادي محلي، عنوان «صور» ترفيهي)
  // ما نرجّعوش بالنطاق الافتراضي بتاع المصدر.
  let demoted = false;
  if (hasMediaMarker(args.title) && !localSource) {
    const strongLocal =
      (hasLocalClubToken(maskedTitle) || hasLocalServiceMarker(maskedTitle)) &&
      titleMatches.some((m) => m.scope === 'mahalla' || m.scope === 'gharbia');
    if (!strongLocal && matches.some((m) => m.scope === 'mahalla' || m.scope === 'gharbia')) {
      matches = matches.filter((m) => m.scope !== 'mahalla' && m.scope !== 'gharbia');
      demoted = true;
    }
  }
  if (args.category === 'sports') {
    const localInTitle =
      titleMatches.some((m) => m.scope === 'mahalla' || m.scope === 'gharbia') || hasLocalClubToken(maskedTitle);
    if (!localInTitle) {
      demoted = true;
      if (!localSource && hasSportsMarker(args.title)) return { geoScope: 'other', matches: [], drop: true };
      if (matches.some((m) => m.scope === 'mahalla' || m.scope === 'gharbia')) demoted = true;
      matches = matches.filter((m) => m.scope !== 'mahalla' && m.scope !== 'gharbia');
    }
  }
  // مصدر محلي (شركة مياه الغربية، غزل المحلة…) وخبر من غير أي مكان صريح:
  // النطاق الافتراضي هو نطاق المصدر. قبل كده خبر زي «رئيس مياه الغربية يتابع
  // محطة قطور» كان بيتحسب «other» لأن العنوان ما ذكرش اسم مكان صريح.
  // النطاق الافتراضي للمصادر المحلية المؤسسية بس (صفحة شركة المياه، خلاصة موقع محلي).
  // مصادر البحث (gnews/bing) بترجع نتائج من بره النطاق، فما ينفعش تاخد افتراضي.
  const institutional = args.sourceKind !== 'search';
  let scope = args.sourceScope;
  // بعض المصادر مسجّلة «local» من غير محافظة (غربية نيوز). بنستنتجها من مفتاح المصدر.
  if (scope === 'local') {
    const key = (args.sourceKey ?? '').toLowerCase();
    if (key.includes('gharbia') || key.includes('gharbiya')) scope = 'gharbia';
    else if (key.includes('mahalla')) scope = 'mahalla';
  }
  const sourceDefault = institutional && (scope === 'mahalla' || scope === 'gharbia') ? scope : null;
  if (sourceDefault && !demoted && rawMatches.length === 0 && matches.length === 0) {
    return { geoScope: sourceDefault, matches: [], drop: false };
  }
  return { geoScope: resolveGeoScope(matches, args.title), matches, drop: false };
}
