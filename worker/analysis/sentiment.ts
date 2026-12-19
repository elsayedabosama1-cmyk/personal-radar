import { normalizeArabic } from '../lib/text';

export type Direction = 'مؤيد' | 'معارض' | 'قلق' | 'غاضب' | 'محايد' | 'غير واضح';

const LEXICON: Record<Exclude<Direction, 'محايد' | 'غير واضح'>, string[]> = {
  مؤيد: ['اشاده', 'اشاد', 'دعم', 'شكر', 'تقدير', 'تحسن', 'نجاح', 'استجابه سريعه', 'جهود مشكوره', 'بشري', 'افتتاح'],
  معارض: ['رفض', 'اعتراض', 'مطالب', 'استنكار', 'لا يوافق', 'احتجاج', 'تجاهل', 'فساد', 'تقصير'],
  قلق: ['قلق', 'خوف', 'تخوف', 'مخاوف', 'تساؤل', 'استفسار', 'هل', 'لماذا', 'متي', 'متى'],
  غاضب: ['غضب', 'سخط', 'هجوم', 'كارثه', 'فوضى', 'اهمال', 'تلوث', 'انفجار', 'مأساه', 'ماساه', 'استغاثه']
};

export interface SentimentResult {
  label: Direction;
  score: number;
  confidence: number;
  counts: Record<string, number>;
}

/** تقدير آلي بالكلمات المفتاحية — ليس حقيقة، ويُعرض دائمًا كتقدير (القسم ١٩). */
export function estimateDirection(texts: string[]): SentimentResult {
  const counts: Record<string, number> = { مؤيد: 0, معارض: 0, قلق: 0, غاضب: 0 };
  const joined = normalizeArabic(texts.join(' '));
  if (!joined) return { label: 'غير واضح', score: 0, confidence: 0.1, counts };

  (Object.keys(LEXICON) as (keyof typeof LEXICON)[]).forEach((key) => {
    for (const word of LEXICON[key]) {
      const norm = normalizeArabic(word);
      if (!norm) continue;
      const occurrences = joined.split(norm).length - 1;
      counts[key] += Math.max(0, occurrences);
    }
  });

  const entries = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  const total = entries.reduce((sum, [, v]) => sum + v, 0);
  if (total === 0) return { label: 'محايد', score: 0, confidence: 0.2, counts };

  const [topLabel, topCount] = entries[0];
  const dominance = topCount / total;
  const confidence = Math.min(0.85, 0.25 + dominance * 0.5 + Math.min(total, 10) * 0.02);
  const score = (counts['مؤيد'] - counts['معارض'] - counts['غاضب']) / Math.max(total, 1);
  return { label: topLabel as Direction, score: Number(score.toFixed(3)), confidence: Number(confidence.toFixed(2)), counts };
}
