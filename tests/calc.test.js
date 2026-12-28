import test from 'node:test';
import assert from 'node:assert/strict';
import {
  toNum,
  hasHours,
  annualHours,
  evaluateActivity,
  isThreeReady,
  isRequirementComplete,
  computeMetrics,
  progressOf
} from '../server/services/calc.js';
import { proposal, sceneInputValue, sceneTextValue } from '../public/js/model.js';

const base = { monthlyCount: 10, minutes: 30 };

test('toNum 把空值转成 null，合法数字保留', () => {
  assert.equal(toNum(''), null);
  assert.equal(toNum(null), null);
  assert.equal(toNum(undefined), null);
  assert.equal(toNum('abc'), null);
  assert.equal(toNum('12.5'), 12.5);
  assert.equal(toNum(0), 0);
});

test('V3 工时只要求月次数和单次耗时', () => {
  assert.equal(hasHours(base), true);
  assert.equal(hasHours({ ...base, monthlyCount: 0 }), false);
  assert.equal(hasHours({ ...base, minutes: null }), false);
  assert.equal(hasHours({ monthlyCount: 10, minutes: 30, people: null }), true);
});

test('V3 预计年工时 = 月次数 × 单次耗时 ÷ 60 × 12', () => {
  assert.equal(annualHours(base), 60);
  assert.equal(annualHours({ monthlyCount: 3, minutes: 45 }), 27);
  assert.equal(annualHours({ monthlyCount: 7, minutes: 25 }), 35);
  assert.equal(annualHours({ monthlyCount: 2, minutes: 7 }), 2.8);
  assert.equal(annualHours({ monthlyCount: 1, minutes: 10 }), 2);
  assert.equal(annualHours({ monthlyCount: 1, minutes: null }), 0);
  const evaluated = evaluateActivity(base);
  assert.equal(evaluated.annualHours, 60);
  assert.equal(evaluated.hoursFilled, true);
  assert.equal(evaluated.missingHours, false);
});

test('需求三件事和完整度口径保持稳定', () => {
  assert.equal(isThreeReady({ problem: 'a', input: 'b', output: 'c' }), true);
  assert.equal(isThreeReady({ problem: 'a', input: ' ', output: 'c' }), false);
  assert.equal(isRequirementComplete({ name: '需求', problem: 'a', input: 'b', output: 'c' }), true);
  assert.equal(isRequirementComplete({ name: ' ', problem: 'a', input: 'b', output: 'c' }), false);
});

test('汇总指标和 V3 阶段进度', () => {
  const activities = [
    { included: true, annualHours: 150, missingHours: false },
    { included: true, annualHours: 60, missingHours: false },
    { included: true, annualHours: 12, missingHours: false },
    { included: false, annualHours: 0, missingHours: true }
  ];
  const requirements = [{ complete: true }, { complete: false }];
  const metrics = computeMetrics(activities, requirements);
  assert.equal(metrics.totalActivities, 4);
  assert.equal(metrics.includedCount, 3);
  assert.equal(metrics.totalAnnualHours, 222);
  assert.equal(metrics.requirementCount, 2);
  assert.equal(metrics.completeRequirementCount, 1);

  const survey = {
    status: 'draft',
    workItems: [{ id: 'wi1', title: '核对进度', description: '核对项目计划与进展' }],
    profile: { employeeNo: '1', name: 'a', department: 'b', role: 'c' },
    form: { usage: '偶尔', aiScenarioUse: '无', workItems: [{ id: 'wi1', title: '核对进度' }] }
  };
  const progress = progressOf(survey, activities, requirements);
  assert.deepEqual(progress.completed, [true, true, true, false, true, false]);
  const submitted = progressOf({ ...survey, status: 'submitted' }, activities, requirements);
  assert.equal(submitted.step6, true);
});

test('旧预设文本继续作为填写引导，不计作已填内容', () => {
  const activity = {
    name: 'AI智能体评测',
    materials: '评测集（业务提供）',
    deliverable: 'agent评估报告',
    pains: ['重复劳动'],
    inputs: ['评测集（业务提供）'],
    actions: ['执行固定操作'],
    outputs: ['agent评估报告', '测试用例', '其他']
  };
  assert.match(sceneTextValue(activity, 'pains'), /当前主要痛点是重复劳动/);
  assert.match(sceneTextValue(activity, 'inputs'), /评测集/);
  assert.equal(sceneInputValue(activity, 'pains'), '');
  const natural = { ...activity, inputs: ['业务系统导出的合同明细，需包含签署日期和金额字段。'] };
  assert.equal(sceneInputValue(natural, 'inputs'), '业务系统导出的合同明细，需包含签署日期和金额字段。');
  assert.equal(proposal(activity).title, 'AI智能体评测');
  const compact = {
    name: '进度跟踪',
    pains: ['人工整理耗时'],
    inputs: ['项目周报'],
    actions: ['提取进展并生成跟踪清单'],
    outputs: [],
    deliverable: ''
  };
  assert.equal(proposal(compact).output, '提取进展并生成跟踪清单');
});
