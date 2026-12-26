import test from 'node:test';
import assert from 'node:assert/strict';
import {
  THRESHOLDS, toNum, hasHours, annualHours, suggestForm, priorityOf,
  evaluateActivity, isThreeReady, isRequirementComplete, computeMetrics, progressOf
} from '../server/services/calc.js';
import { proposal, sceneInputValue, sceneTextValue } from '../public/js/model.js';

const base = {
  name: '日常巡检', category: '运维', hasSop: false, monthlyCount: 10, minutes: 30, people: 1,
  sensitive: false, dataForm: 'export', standardProcess: true, deliverable: '巡检记录'
};

test('toNum 把空值转成 null，合法数字保留', () => {
  assert.equal(toNum(''), null);
  assert.equal(toNum(null), null);
  assert.equal(toNum(undefined), null);
  assert.equal(toNum('abc'), null);
  assert.equal(toNum('12.5'), 12.5);
  assert.equal(toNum(0), 0);
});

test('hasHours 要求月次数、单次耗时、人数三者都 > 0', () => {
  assert.equal(hasHours(base), true);
  assert.equal(hasHours({ ...base, monthlyCount: 0 }), false);
  assert.equal(hasHours({ ...base, minutes: null }), false);
  assert.equal(hasHours({ ...base, people: '' }), false);
});

test('年工时上界 = 月次数 × 单次耗时 × 人数 ÷ 60 × 12（保留 1 位小数）', () => {
  // 10 × 30 × 1 / 60 × 12 = 60
  assert.equal(annualHours(base), 60);
  // 3 × 45 × 2 / 60 × 12 = 54
  assert.equal(annualHours({ ...base, monthlyCount: 3, minutes: 45, people: 2 }), 54);
  // 7 × 25 × 1 / 60 × 12 = 35
  assert.equal(annualHours({ ...base, monthlyCount: 7, minutes: 25, people: 1 }), 35);
  // 1 × 10 × 1 / 60 × 12 = 2
  assert.equal(annualHours({ ...base, monthlyCount: 1, minutes: 10, people: 1 }), 2);
  // 缺数字 → 0
  assert.equal(annualHours({ ...base, minutes: null }), 0);
  // 小数保留 1 位：2 × 7 × 1 / 60 × 12 = 2.8
  assert.equal(annualHours({ ...base, monthlyCount: 2, minutes: 7, people: 1 }), 2.8);
});

test('优先级阈值：≥120 P0，60–120 P1，40–60 P2', () => {
  assert.equal(priorityOf(120), 'P0');
  assert.equal(priorityOf(119.9), 'P1');
  assert.equal(priorityOf(60), 'P1');
  assert.equal(priorityOf(59.9), 'P2');
  assert.equal(priorityOf(40), 'P2');
  assert.equal(THRESHOLDS.minAnnualHours, 40);
});

test('建议 AI 形态：SOP+高工时→嵌入系统自动化；数据/报告类→批处理 Agent；其余→AI 助手', () => {
  assert.equal(suggestForm({ ...base, hasSop: true, name: '日常巡检' }, 150), '嵌入系统自动化');
  assert.equal(suggestForm({ ...base, hasSop: false, name: '运营周报统计' }, 30), '批处理 Agent');
  assert.equal(suggestForm({ ...base, hasSop: false, name: '数据导出' }, 130), '批处理 Agent');
  assert.equal(suggestForm({ ...base, hasSop: false, name: '客户回访' }, 130), '嵌入系统自动化');
  assert.equal(suggestForm({ ...base, hasSop: false, name: '客户回访' }, 50), 'AI 助手 / 问答');
});

test('初筛六项：全部通过才进入候选', () => {
  const ok = evaluateActivity({ ...base, annualHours: undefined });
  assert.equal(ok.annualHours, 60);
  assert.equal(ok.isCandidate, true);
  assert.deepEqual(ok.failed, []);
  assert.equal(ok.suggestedForm, 'AI 助手 / 问答');
  assert.equal(ok.priority, 'P1');

  // 各项单独失败
  const cases = [
    [{ ...base, minutes: null }, ['hoursFilled', 'minHours']],
    [{ ...base, monthlyCount: 2, minutes: 30, people: 1 }, ['minHours']], // 12h < 40
    [{ ...base, sensitive: true }, ['notSensitive']],
    [{ ...base, dataForm: 'none' }, ['dataAccessible']],
    [{ ...base, dataForm: '' }, ['dataAccessible']],
    [{ ...base, standardProcess: false }, ['standardProcess']],
    [{ ...base, deliverable: '   ' }, ['deliverable']]
  ];
  for (const [act, keys] of cases) {
    const ev = evaluateActivity(act);
    assert.equal(ev.isCandidate, false, keys.join(','));
    assert.deepEqual(ev.failed, keys);
    assert.equal(ev.suggestedForm, '—');
    assert.equal(ev.priority, null);
  }
});

test('三件事写齐才算 threeReady，需求名称+三件事才算 complete', () => {
  assert.equal(isThreeReady({ problem: 'a', input: 'b', output: 'c' }), true);
  assert.equal(isThreeReady({ problem: 'a', input: ' ', output: 'c' }), false);
  assert.equal(isRequirementComplete({ name: '需求', problem: 'a', input: 'b', output: 'c' }), true);
  assert.equal(isRequirementComplete({ name: ' ', problem: 'a', input: 'b', output: 'c' }), false);
  assert.equal(isRequirementComplete({ name: '需求', problem: 'a', input: 'b', output: '' }), false);
});

test('汇总指标与阶段进度', () => {
  const activities = [
    { ...base, included: true, annualHours: 150, isCandidate: true, missingHours: false },
    { ...base, included: true, annualHours: 60, isCandidate: true, missingHours: false },
    { ...base, included: true, annualHours: 12, isCandidate: false, missingHours: false },
    { ...base, included: false, annualHours: 0, isCandidate: false, missingHours: true }
  ];
  const requirements = [
    { name: '需求1', complete: true },
    { name: '需求2', complete: false }
  ];
  const m = computeMetrics(activities, requirements);
  assert.equal(m.totalActivities, 4);
  assert.equal(m.includedCount, 3);
  assert.equal(m.notIncludedCount, 1);
  assert.equal(m.candidateCount, 2);
  assert.equal(m.pendingCount, 1);
  assert.equal(m.totalAnnualHours, 222);
  assert.equal(m.requirementCount, 2);
  assert.equal(m.completeRequirementCount, 1);
  assert.deepEqual(m.filters, { all: 4, included: 3, excluded: 1, candidates: 2, pending: 1 });

  const survey = { status: 'draft', positioning: '负责运维', duties: [{ name: '巡检' }], profile: { employeeNo: '1', name: 'a', department: 'b', role: 'c' } };
  const p = progressOf(survey, activities, requirements);
  assert.deepEqual(p.completed, [true, true, true, false, false, false]);
  const p2 = progressOf({ ...survey, status: 'submitted' }, activities, requirements);
  assert.equal(p2.step6, true);
  const p3 = progressOf({ status: 'draft', profile: {}, duties: [] }, [], []);
  assert.deepEqual(p3.completed, [false, false, false, false, false, false]);
});

test('旧选项值转成预设描述句，已经填写的自然语言保持不变', () => {
  const activity = {
    name: 'AI智能体评测',
    materials: '评测集（业务提供）',
    deliverable: 'agent评估报告',
    pains: ['重复劳动'],
    inputs: ['评测集（业务提供）'],
    actions: ['执行固定操作'],
    outputs: ['agent评估报告', '测试用例', '其他']
  };
  assert.equal(sceneTextValue(activity, 'pains'), '当前主要痛点是重复劳动，希望优先改善这一环节。');
  assert.equal(sceneTextValue(activity, 'inputs'), '需要用到评测集（业务提供）等资料。');
  assert.equal(sceneTextValue(activity, 'actions'), '希望 AI 能执行固定操作，并保留必要的人工确认。');
  assert.equal(sceneTextValue(activity, 'outputs'), '希望产出agent评估报告、测试用例、其他，由填写人复核后使用。');
  assert.equal(sceneInputValue(activity, 'pains'), '', '预设描述只作引导，不计为已填内容');
  assert.equal(sceneInputValue({ ...activity, sceneTextEdited: { pains: true } }, 'pains'), '重复劳动', '用户输入后按实际内容提交');
  const natural = { ...activity, inputs: ['业务系统导出的合同明细，需包含签署日期和金额字段。'] };
  assert.equal(sceneTextValue(natural, 'inputs'), '业务系统导出的合同明细，需包含签署日期和金额字段。');
  assert.equal(sceneInputValue(natural, 'inputs'), '业务系统导出的合同明细，需包含签署日期和金额字段。');
  assert.match(proposal(activity).input, /需要用到评测集（业务提供）等资料/);
  assert.equal(proposal(activity).title, 'AI智能体评测');
});
