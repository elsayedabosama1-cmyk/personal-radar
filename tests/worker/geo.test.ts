import { describe, expect, it } from 'vitest';
import {
  classifyCategory,
  excerptLocationMatches,
  isWestBankText,
  matchLocations,
  prepareLocations,
  resolveGeoScope,
  type LocationRow
} from '../../worker/analysis/geo';

const ROWS: LocationRow[] = [
  { id: 1, name: 'المحلة الكبرى', aliases_json: '["المحلة","المحله الكبرى"]', kind: 'city', scope: 'mahalla', governorate: 'الغربية', parent_id: null },
  { id: 2, name: 'شارع الجمهورية', aliases_json: '[]', kind: 'street', scope: 'mahalla', governorate: 'الغربية', parent_id: null },
  { id: 3, name: 'بشبيش', aliases_json: '[]', kind: 'village', scope: 'mahalla', governorate: 'الغربية', parent_id: null },
  { id: 4, name: 'طنطا', aliases_json: '[]', kind: 'city', scope: 'gharbia', governorate: 'الغربية', parent_id: null },
  { id: 5, name: 'مستشفى المحلة العام', aliases_json: '["المستشفى العام"]', kind: 'hospital', scope: 'mahalla', governorate: 'الغربية', parent_id: null }
];

const prepared = prepareLocations(ROWS);

describe('matchLocations', () => {
  it('يطابق اسم قرية داخل جملة', () => {
    const matches = matchLocations('انقطاع المياه في قرية بشبيش اليوم', prepared);
    expect(matches.map((m) => m.name)).toContain('بشبيش');
  });

  it('يطابق اسم المحلة الصريح', () => {
    const matches = matchLocations('شكوى من أهالي المحلة الكبرى بسبب القمامة', prepared);
    expect(matches[0]?.name).toBe('المحلة الكبرى');
  });

  it('لا يطابق كلمة عامة مثل «الجمهورية» وحدها', () => {
    const matches = matchLocations('بطولة الجمهورية لكرة القدم النسائية', prepared);
    expect(matches).toHaveLength(0);
  });

  it('لا يطابق اسمًا قصيرًا أو كلمة شائعة مثل «الشركة»', () => {
    const matches = matchLocations('أرباح الشركة ترتفع هذا الربع', prepared);
    expect(matches).toHaveLength(0);
  });
});

describe('resolveGeoScope', () => {
  it('يعطي mahalla عند وجود قرينة محلية', () => {
    const matches = matchLocations('بشبيش', prepared);
    expect(resolveGeoScope(matches, 'بشبيش')).toBe('mahalla');
  });

  it('يعطي gharbia عند قرينة المحافظة', () => {
    const matches = matchLocations('اجتماع في طنطا', prepared);
    expect(resolveGeoScope(matches, 'اجتماع في طنطا')).toBe('gharbia');
  });

  it('لا يفترض المحلة عند غياب القرائن', () => {
    expect(resolveGeoScope([], 'ارتفاع أسعار الذهب عالميًا')).toBe('other');
    expect(resolveGeoScope([], 'أخبار مصر اليوم')).toBe('egypt');
  });
});

describe('classifyCategory', () => {
  it('يصنّف المياه', () => {
    expect(classifyCategory('انقطاع المياه عن عدد من الشوارع')).toBe('water');
  });

  it('يصنّف الصرف الصحي', () => {
    expect(classifyCategory('طفح الصرف الصحي في الشارع')).toBe('sewage');
  });

  it('يعيد null عند عدم وجود دليل', () => {
    expect(classifyCategory('افتتاح معرض للكتاب')).toBeNull();
  });
});

describe('مطابقة المحافظة والأشكال الملزوقة', () => {
  const withGovernorate = prepareLocations([
    ...ROWS,
    { id: 20, name: 'محافظة الغربية', aliases_json: '["الغربية","محافظة الغربية"]', kind: 'governorate', scope: 'gharbia', governorate: 'الغربية', parent_id: null }
  ]);

  it('يطابق «بالغربية» بحرف الجر الملزوق', () => {
    const matches = matchLocations('40 محضر مخالفات لمخابز بلدية في حملات رقابية بالغربية', withGovernorate);
    expect(matches.map((m) => m.name)).toContain('محافظة الغربية');
  });

  it('يطابق الأشكال الملزوقة للمراكز', () => {
    const names = matchLocations('حملة بطنطا وبشبيش وبالمحلة', withGovernorate).map((m) => m.name);
    expect(names).toContain('طنطا');
    expect(names).toContain('بشبيش');
    expect(names).toContain('المحلة الكبرى');
  });

  it('يقبل مكان من الوصف لما العنوان مافيهوش مكان', () => {
    const matches = excerptLocationMatches('بلاغ يتهم ممرضًا بمركز قلب المحلة بتخدير مريضة', withGovernorate);
    expect(matches.map((m) => m.scope)).toContain('mahalla');
  });

  it('يرفض المكان اللي بعد أول ١٢٠ حرف', () => {
    const far = `${'كلمة '.repeat(40)} المحلة`;
    expect(excerptLocationMatches(far, withGovernorate)).toHaveLength(0);
  });

  it('يستثني «الضفة الغربية»', () => {
    expect(isWestBankText('جيش الاحتلال يغلق مداخل في الضفة الغربية')).toBe(true);
    expect(excerptLocationMatches('أحداث في الضفة الغربية اليوم', withGovernorate)).toHaveLength(0);
  });

  it('ما يطابقش «الصحف الغربية» كمحافظة', () => {
    const matches = matchLocations('مقال في الغارديان.. في جولتنا على الصحف الغربية اليوم', withGovernorate);
    expect(matches.map((m) => m.name)).not.toContain('محافظة الغربية');
  });

  it('يطابق «الغربية.. تحصين» كمحافظة', () => {
    const matches = matchLocations('الغربية.. تحصين 188 ألف رأس ماشية ضد الحمى القلاعية', withGovernorate);
    expect(matches.map((m) => m.name)).toContain('محافظة الغربية');
  });

  it('يستثني اسم شركة قبل المكان', () => {
    const matches = excerptLocationMatches('أرباح شركة المحلة للغزل والنسيج ترتفع', withGovernorate);
    expect(matches.map((m) => m.scope)).not.toContain('mahalla');
  });
});

describe('تصنيف الإعلانات', () => {
  it('يصنّف عنوان إعلاني كإعلان حتى لو فيه كلمة رياضة', () => {
    expect(classifyCategory('افضل دكتور اصابات ملاعب ومناظير مفاصل في المحلة الكبرى | احجز الآن مجانا')).toBe('ad');
  });

  it('يصنّف إعلان سيارة كإعلان', () => {
    expect(classifyCategory('اوكتافيا سكودا 2022 المحلة الكبرى - سيارات مستعملة للبيع')).toBe('ad');
  });

  it('ما يصنّفش خبرًا عاديًا كإعلان', () => {
    expect(classifyCategory('محافظ الغربية يتابع صيانة أعمدة الإنارة في مراكز ومدن المحافظة')).not.toBe('ad');
  });
});
