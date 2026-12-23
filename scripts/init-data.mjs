// Reuse startup DDL and runtime data loading, without starting HTTP or seeding surveys.
import assert from 'node:assert/strict';
import { createApp } from '../server/app.js';
import { THRESHOLDS } from '../server/services/calc.js';

const { db, service, close } = createApp();
try {
  const m = service.meta;
  for (const key of ['roles', 'departments', 'officeTools', 'aiTools', 'models', 'categories',
    'freqLabels', 'volatilityOptions', 'dataForms', 'sopTypes', 'forms']) {
    const values = m[key].map(item => item.id ?? item.value ?? item);
    assert.ok(values.length && values.every(v => typeof v === 'string' && v.trim()), key);
    assert.equal(new Set(values).size, values.length, key + ' 存在重复项');
  }
  for (const key of ['minAnnualHours', 'p0', 'p1']) assert.equal(m.thresholds[key], THRESHOLDS[key], key);
  assert.ok(service.matcher.total > 0, '案例库为空');
  const options = {
    category: m.categories, freqLabel: m.freqLabels, volatility: m.volatilityOptions,
    dataForm: m.dataForms.map(f => f.value), sopType: m.sopTypes
  };
  for (const role of m.roles) {
    assert.ok(role.label && role.duties.length && role.activities.length, role.id);
    for (const a of role.activities) {
      assert.ok(a.name, role.id + ' 活动名称为空');
      for (const [key, values] of Object.entries(options)) {
        if (key === 'sopType' && !a[key]) continue;
        assert.ok(values.includes(a[key]), role.label + ' / ' + a.name + ' 选项异常 ' + key);
      }
      if (![a.monthlyCount, a.minutes, a.people].every(n => n > 0)) {
        console.warn('待核定工时（保留空值）', role.label, a.name);
      }
    }
  }
  assert.equal(db.prepare('PRAGMA quick_check').get().quick_check, 'ok');
  assert.equal(db.prepare('PRAGMA foreign_key_check').all().length, 0, '存在无效外键');
  const counts = db.prepare(`SELECT (SELECT count(*) FROM quick_surveys) AS quickSurveys, (SELECT count(*) FROM surveys) AS surveys,
    (SELECT count(*) FROM activities) AS activities, (SELECT count(*) FROM requirements) AS requirements`).get();
  console.log('基础数据检查通过', {
    部门: m.departments.length, 岗位: m.roles.length, 职责: m.roles.flatMap(r => r.duties).length,
    活动模板: m.roles.flatMap(r => r.activities).length, 案例: service.matcher.total
  });
  console.log('当前业务记录（未新增或覆盖）', { ...counts });
} finally {
  close();
}
