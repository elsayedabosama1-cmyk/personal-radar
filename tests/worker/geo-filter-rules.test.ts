import { describe, expect, it } from 'vitest';
import {
  classifyCategory,
  prepareLocations,
  resolveItemGeo,
  type LocationRow
} from '../../worker/analysis/geo';

const ROWS: LocationRow[] = [
  { id: 1, name: 'المحلة الكبرى', aliases_json: '["المحلة","المحله الكبرى"]', kind: 'city', scope: 'mahalla', governorate: 'الغربية', parent_id: null },
  { id: 2, name: 'شارع الجمهورية', aliases_json: '[]', kind: 'street', scope: 'mahalla', governorate: 'الغربية', parent_id: null },
  { id: 3, name: 'بشبيش', aliases_json: '[]', kind: 'village', scope: 'mahalla', governorate: 'الغربية', parent_id: null },
  { id: 4, name: 'طنطا', aliases_json: '[]', kind: 'city', scope: 'gharbia', governorate: 'الغربية', parent_id: null },
  { id: 5, name: 'مستشفى المحلة العام', aliases_json: '["المستشفى العام"]', kind: 'hospital', scope: 'mahalla', governorate: 'الغربية', parent_id: null },
  { id: 6, name: 'زفتى', aliases_json: '[]', kind: 'city', scope: 'gharbia', governorate: 'الغربية', parent_id: null }
];

const prepared = prepareLocations(ROWS);

const decide = (title: string, opts: { excerpt?: string | null; sourceScope?: string; category?: string | null } = {}) =>
  resolveItemGeo({
    title,
    excerpt: opts.excerpt ?? null,
    prepared,
    sourceScope: opts.sourceScope ?? 'egypt',
    category: opts.category ?? classifyCategory(title)
  });

describe('قواعد الفلتر المحلي الجديدة', () => {
  it('اسم عمل فني بين «» ما يتحسبش مكان', () => {
    const d = decide('٢٥ صورة من أعمال محمد منير في السينما والدراما.. «جمهورية زفتى والمصير»');
    expect(['mahalla', 'gharbia']).not.toContain(d.geoScope);
  });

  it('اسم عمل فني بين "" ما يتحسبش مكان', () => {
    const d = decide('عرض فيلم "جمهورية زفتى" في مهرجان القاهرة');
    expect(['mahalla', 'gharbia']).not.toContain(d.geoScope);
  });

  it('عنوان «بالصور» من مصدر عام بلا علامة خدمية ما يتحسبش محلي', () => {
    const d = decide('بالصور.. جمهورية زفتى والمصير في السينما المصرية');
    expect(['mahalla', 'gharbia']).not.toContain(d.geoScope);
  });

  it('عنوان «بالصور» مع علامة خدمية يفضل محلي', () => {
    const d = decide('بالصور: إزالة ٧ حالات تعد على الأراضي الزراعية بالمحلة الكبرى');
    expect(d.geoScope).toBe('mahalla');
  });

  it('عنوان «بالصور» من مصدر محلي يفضل محلي', () => {
    const d = decide('قرية بشبيش.. مهنة توارثتها الأجيال (صور)', { sourceScope: 'mahalla' });
    expect(d.geoScope).toBe('mahalla');
  });

  it('خبر رياضي بنادي محلي يفضل محلي', () => {
    const d = decide('غزل المحلة يستضيف المقاولون العرب في الدوري');
    expect(d.geoScope).toBe('mahalla');
  });

  it('خبر رياضي من موقع عام بلا فريق محلي يتم رميه', () => {
    const d = decide('موعد مباراة الأهلي وسيراميكا كليوباترا في الدوري المصري');
    expect(d.drop).toBe(true);
  });

  it('خبر رياضي من مصدر محلي بلا فريق محلي ما يتحسبش محلي', () => {
    const d = decide('موعد مباراة الأهلي وسيراميكا كليوباترا في الدوري المصري', { sourceScope: 'mahalla' });
    expect(d.drop).toBe(false);
    expect(['mahalla', 'gharbia']).not.toContain(d.geoScope);
  });

  it('خبر عادي بالمكان يفضل محلي', () => {
    const d = decide('محافظ الغربية يتابع أعمال الرصف بشارع الجمهورية في المحلة');
    expect(d.geoScope).toBe('mahalla');
  });
});

describe('النطاق الافتراضي للمصادر المحلية', () => {
  it('خبر من مصدر محلي بلا مكان صريح بياخد نطاق المصدر', () => {
    const d = decide('رئيس الشركة يترأس اجتماعا لمناقشة موقف محطة المياه المرشحة', { sourceScope: 'gharbia' });
    expect(d.geoScope).toBe('gharbia');
  });

  it('خبر من مصدر محلي فيه مكان صريح بياخد المكان ده', () => {
    const d = decide('رئيس الشركة يتفقد محطة المياه بطنطا', { sourceScope: 'mahalla' });
    expect(d.geoScope).toBe('gharbia');
  });

  it('خبر من مصدر عام بلا مكان يفضل other', () => {
    const d = decide('رئيس الشركة يترأس اجتماعا لمناقشة موقف محطة المياه المرشحة', { sourceScope: 'egypt' });
    expect(d.geoScope).toBe('other');
  });
});
