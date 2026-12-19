import { describe, expect, it } from 'vitest';
import { classifyCategory, matchLocations, prepareLocations, resolveGeoScope, type LocationRow } from '../../worker/analysis/geo';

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
