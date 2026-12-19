import { truncate } from '../lib/text';

const CLAIM_MARKERS = [
  'قال',
  'اكد',
  'أكد',
  'زعم',
  'شائعه',
  'شائعة',
  'تداول',
  'يزعم',
  'مصادر',
  'افاد',
  'أفاد',
  'صرح',
  'نفي',
  'نفى',
  'انتشر',
  'متداول'
];

const NUMERIC_HINT = /\d|مليون|الف|ألف|%|٪/;

export interface ClaimCandidate {
  text: string;
  score: number;
}

/** استخراج مرشّحي الادعاءات من نصوص القضية — لا تصنيف تلقائي (القسم ٩ من الوثيقة). */
export function extractClaimCandidates(texts: string[], limit = 5): ClaimCandidate[] {
  const sentences: string[] = [];
  for (const text of texts) {
    const parts = text
      .replace(/\s+/g, ' ')
      .split(/[.!؟?\n]+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 30 && s.length <= 320);
    sentences.push(...parts);
  }

  const scored = sentences.map((sentence) => {
    let score = 0;
    if (CLAIM_MARKERS.some((m) => sentence.includes(m))) score += 2;
    if (NUMERIC_HINT.test(sentence)) score += 1;
    if (/(شائعه|شائعة|متداول|زعم|يزعم|نفي|نفى)/.test(sentence)) score += 2;
    return { text: truncate(sentence, 300), score };
  });

  const unique = new Map<string, ClaimCandidate>();
  for (const candidate of scored) {
    if (candidate.score < 2) continue;
    const key = candidate.text.slice(0, 80);
    const existing = unique.get(key);
    if (!existing || existing.score < candidate.score) unique.set(key, candidate);
  }

  return Array.from(unique.values())
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}
