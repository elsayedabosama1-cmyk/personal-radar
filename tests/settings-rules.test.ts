import { describe, expect, it } from 'vitest';
import { EDITABLE_SETTING_KEYS, SETTING_RULES, validateSettings } from '../shared/settings-rules';

describe('قواعد الإعدادات المشتركة', () => {
  it('تغطي كل المفاتيح القابلة للضبط', () => {
    expect(EDITABLE_SETTING_KEYS).toHaveLength(11);
    expect(EDITABLE_SETTING_KEYS).toContain('trend.threshold_rising');
    expect(EDITABLE_SETTING_KEYS).toContain('retention.window_hours');
  });

  it('تقبل القيم الافتراضية المشحونة في قاعدة البيانات', () => {
    const defaults = {
      'trend.threshold_rising': '15',
      'trend.threshold_fast_growth': '30',
      'trend.threshold_high_activity': '45',
      'trend.threshold_declining': '6',
      'cluster.similarity_threshold': '0.42',
      'alerts.min_score': '35',
      'alerts.surge_delta': '5',
      'reports.morning_hour_cairo': '6',
      'reports.evening_hour_cairo': '18',
      'sources.max_items_per_run': '40',
      'retention.window_hours': '48'
    };
    expect(validateSettings(defaults)).toEqual([]);
  });

  it('ترفض القيم غير الرقمية', () => {
    const issues = validateSettings({ 'trend.threshold_rising': 'abc' });
    expect(issues).toHaveLength(1);
    expect(issues[0].message).toContain('ليست رقمًا');
  });

  it('ترفض القيم خارج المدى', () => {
    expect(validateSettings({ 'reports.morning_hour_cairo': '99' })[0].message).toContain('بين 0 و23');
    expect(validateSettings({ 'cluster.similarity_threshold': '2' })[0].message).toContain('بين 0.05 و1');
    expect(validateSettings({ 'retention.window_hours': '0' })[0].message).toContain('بين 1 و8760');
  });

  it('ترفض القيم الفارغة والأعداد غير الصحيحة في حقول الساعات', () => {
    expect(validateSettings({ 'alerts.min_score': '' })[0].message).toBe('القيمة فارغة');
    expect(validateSettings({ 'reports.evening_hour_cairo': '7.5' })[0].message).toBe('يجب أن تكون عددًا صحيحًا');
  });

  it('تتجاهل المفاتيح غير القابلة للضبط', () => {
    expect(validateSettings({ 'app.name': 'PERSONAL RADAR', 'ai.enabled': '0' })).toEqual([]);
  });

  it('كل قاعدة تحمل تسمية عربية ومدى صحيحًا', () => {
    for (const rule of SETTING_RULES) {
      expect(rule.label.length).toBeGreaterThan(2);
      expect(rule.max).toBeGreaterThan(rule.min);
    }
  });
});
