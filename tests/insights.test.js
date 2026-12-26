import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server/app.js';
import { validate, skills } from '../server/services/insight-model.js';
import { analyze } from '../server/services/analysis.js';
import { sheets } from '../server/services/insights.js';

const score = {
  boundary: '普通只读',
  boundaryReason: '资料可脱敏读取',
  reach: 50,
  overhead: 20,
  scores: Array(13).fill(80),
  evidence: Array(13).fill('依据'),
  plan: '先人工复核再试点',
  reason: '需求和工时明确',
  actions: '提取并汇总',
  confidence: '中',
  gaps: '补齐验收样本'
};

function validSurvey(service) {
  const { id } = service.createSurvey({
    integrated: true,
    role: 'AI产品经理',
    profile: {
      employeeNo: 'EMP-INS-001',
      name: '隐私姓名',
      department: '信息中心-AI研究室',
      role: 'AI产品经理',
      summary: '汇总AI开发进度并形成跟踪清单'
    }
  });
  service.updateSurvey(id, {
    profile: {
      employeeNo: 'EMP-INS-001',
      name: '隐私姓名',
      department: '信息中心-AI研究室',
      role: 'AI产品经理',
      summary: '汇总AI开发进度并形成跟踪清单'
    },
    duties: [{ id: 'wi_ins', name: '汇总AI开发进度', desc: '收集进度并形成清单', deliverable: '' }]
  });
  service.addActivity(id, {
    name: '汇总AI开发进度',
    description: '收集各项目进度，整理延期问题并形成跟踪清单',
    deliverable: 'AI开发进度跟踪清单',
    monthlyCount: 10,
    minutes: 30,
    included: true
  });
  const current = service.aggregate(id);
  const form = current.form;
  form.workItems = [{ id: 'wi_ins', title: '汇总AI开发进度', description: '收集进度并形成清单', sourceQuote: '汇总AI开发进度' }];
  form.usage = '偶尔';
  form.aiScenarioUse = '无';
  const activity = form.activities[0];
  Object.assign(activity, {
    focus: true,
    pains: ['人工收集进度耗时且容易遗漏延期问题'],
    inputs: ['项目周报、任务看板、会议纪要'],
    actions: ['提取进展、延期和待办并汇总'],
    outputs: ['项目进度跟踪清单和风险摘要'],
    sopStatus: '不确定',
    response: '自动生成'
  });
  service.updateSurvey(id, { form });
  return service.submit(id);
}

test('两个分析 Skill 已注册，评分校验不依赖旧字典', () => {
  assert.deepEqual(skills.map((skill) => skill.id), ['overall-demand-analysis', 'opportunity-mining']);
  const value = validate('score', { ...score, scores: [null, null, ...score.scores.slice(2)] }, {});
  assert.equal(value.value, null);
  assert.equal(value.feasibility, 80);
  assert.equal(value.confidence, '低');
  assert.throws(() => validate('score', { ...score, scores: Array(13).fill(110) }, {}));
});

test('V3 评分、机会挖掘、采纳和试点不回写调查', async (t) => {
  const calls = [];
  const ctx = createApp({
    dbPath: ':memory:',
    insightOptions: {
      key: 'mock',
      request: async (_, options) => {
        const input = JSON.parse(JSON.parse(options.body).messages[1].content);
        calls.push(input);
        const response = input.candidates
          ? { rows: input.candidates.map((v) => ({ id: v.id, value: 80, feasibility: 75, merge: null, ref: null, reason: '资料充分' })) }
          : input.demands
            ? { paragraphs: Array(7).fill('基于当前 V3 调研生成试点建议') }
            : input.demand
              ? score
              : input.items
                ? { groups: [{ title: '进度汇总能力', members: input.items.map((v) => v.id), difference: '数据源不同', shared: '提取汇总', plan: '先试点' }] }
                : { ideas: [{ title: '开发进度助手', kind: '全新机会', theme: '进度汇总自动化', related: null, reason: '人工汇总重复', input: '项目进度记录', output: '进度清单', plan: '先试运行', checks: '人工抽查', risk: '需核验数据权限', reuse: '项目管理岗位', difficulty: '中' }] };
        return { ok: true, json: async () => ({ choices: [{ message: { content: JSON.stringify(response) } }], usage: { total_tokens: 12 } }) };
      }
    }
  });
  t.after(() => ctx.close());
  const service = ctx.service;
  const raw = validSurvey(service);
  const engine = service.insights;
  const records = [{ ...raw.form, raw, requirements: raw.requirements.filter((requirement) => !requirement.focusCard) }];
  const build = () => engine.build(records, analyze(records));
  const run = async (mode) => {
    engine.run(build, mode);
    while (engine.status().running) await new Promise((resolve) => setTimeout(resolve, 5));
    assert.equal(engine.status().failed, 0, JSON.stringify(engine.status()));
    return build().info;
  };

  const scored = await run('score');
  assert.equal(scored.items.length, 1);
  assert.equal(scored.items[0].hours, 60);
  assert.equal(scored.items[0].high, true);
  assert.equal(scored.items[0].gate, '可直接试点');
  assert.equal(scored.groups.length, 0, '单项不触发聚类');
  const callsAfterScore = calls.length;
  await run('score');
  assert.equal(calls.length, callsAfterScore, '相同内容复用缓存');

  const mined = await run('mine');
  assert.equal(mined.analyzed, 1);
  assert.equal(mined.ideas.length, 1);
  assert.equal(mined.ideas[0].theme, '进度汇总自动化');
  const strategy = await run('strategy');
  assert.equal(strategy.summary.length, 7);
  assert.match(strategy.summary[0], /1 份调研/);
  assert.ok(!JSON.stringify(calls).includes(raw.profile.employeeNo));
  assert.ok(!JSON.stringify(calls).includes(raw.profile.name));

  const idea = mined.ideas[0];
  assert.throws(() => engine.decide(build().info, { id: idea.id, status: '已关联', note: '' }));
  engine.decide(build().info, { id: idea.id, status: '已采纳', note: '纳入试点' });
  const afterAdopt = await run('score');
  assert.equal(afterAdopt.items.length, 2);
  assert.equal(Object.keys(sheets(afterAdopt)).length, 4);
  assert.equal(build().tabs.AI需求池.length, 3);

  engine.pilot(afterAdopt, { id: afterAdopt.items[0].id, actual: 0, stage: '验证中', note: '试点' });
  assert.equal(build().info.items[0].pilot.actual, 0);
  engine.decide(build().info, { id: idea.id, status: '暂缓', note: '稍后评估' });
  assert.equal(build().info.items.length, 1);
  assert.deepEqual(service.aggregate(raw.id).requirements.filter((r) => !r.focusCard).length, 0);
});

import { allocate, estimate, decision } from '../server/services/opportunity.js';

test('V3 AI 建议分层：禁止项、专项风险、缺资料和可直接试点', () => {
  const direct = { boundary: '普通只读', value: 60, feasibility: 60, confidence: '中' };
  assert.equal(decision(direct, 'A')[0], '可直接试点');
  assert.equal(decision({ ...direct, boundary: '明确禁止' }, 'A')[0], '暂不建议实施');
  assert.equal(decision({ ...direct, boundary: '涉敏或写入' }, 'A')[0], '专项风险评估');
  assert.equal(decision({ ...direct, boundary: '未知' }, 'A')[0], '信息待补充');
  assert.equal(decision(null, 'A')[0], '信息待补充');
  assert.equal(decision(direct, 'C')[0], '信息待补充');
});

test('扣除复核投入，重叠收益保守分摊，缺失工时不计为零', () => {
  const s = { reach: 50, overhead: 20 };
  assert.deepEqual(estimate(null, s), {});
  assert.deepEqual(estimate(100, s, 30), { gross: 50, net: 30 });
  const list = [40, 20, 20].map((net) => ({ sid: 's', aid: 'a', hours: 100, net }));
  allocate(list);
  assert.deepEqual(list.map((v) => v.allocated), [20, 10, 10]);
});

test('相似建议不得循环引用，报告必须覆盖七个章节', () => {
  const rows = [0, 1].map((id) => ({ id, merge: 1 - id, value: 60, feasibility: 65, reason: '同类' }));
  assert.throws(() => validate('screen', { rows }, { refs: [], candidates: [{}, {}] }));
  assert.throws(() => validate('summary', { paragraphs: ['只有概览'] }, {}));
});
