import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server/app.js';
import {
  confirmActivities,
  previewActivities,
  previewWorkItems,
  saveWorkItems
} from '../server/services/breakdown.js';
import { qualityActivities } from '../public/js/activity-quality.js';
import { issues, sceneError } from '../public/js/model.js';

function setup(t) {
  const ctx = createApp({ dbPath: ':memory:' });
  t.after(() => ctx.close());
  return ctx.service;
}

test('官方案例支持离线阅读，内部编辑优先', (t) => {
  const service = setup(t);
  const item = service.matcher.bySid(405);
  assert.equal(new URL(item.src).hostname, 'www.workbuddy.cn');
  assert.ok(item.solution && item.input && item.output);
  service.editCase(405, { solution: '自定义步骤' });
  assert.equal(service.matcher.bySid(405).solution, '自定义步骤');
});

test('V3 先拆工作事项，再自动生成业务活动，重复拆解增量合并', async (t) => {
  const service = setup(t);
  const { id } = service.createSurvey({
    integrated: true,
    role: 'AI产品经理',
    profile: { summary: '' }
  });
  const text = '每天核对开发任务进度，收集延期原因并记录问题；每周汇总进度偏差，形成跟踪清单交给项目负责人复核。';
  const workRequest = async (_, options) => {
    const payload = JSON.parse(JSON.parse(options.body).messages[1].content);
    assert.equal(payload.日常工作与具体事项, text);
    assert.ok(!options.body.includes('岗位预设'));
    return {
      ok: true,
      json: async () => ({
        choices: [{
          message: {
            content: JSON.stringify({
              items: [
                { title: '核对开发任务进度', description: '对照计划核查当前阶段和完成状态', sourceQuote: '每天核对开发任务进度' },
                { title: '记录问题与延期原因', description: '收集延期原因并登记待处理问题', sourceQuote: '收集延期原因并记录问题' }
              ]
            })
          }
        }]
      })
    };
  };
  const work = await previewWorkItems(service, id, text, { key: 'mock', request: workRequest });
  assert.equal(work.items.length, 2);
  assert.ok(work.items.every((item) => item.id.startsWith('wi_')));
  const repeated = await previewWorkItems(service, id, text, { key: 'mock', request: workRequest }, work.items);
  assert.equal(repeated.added, 0);
  assert.equal(repeated.merged, 2);
  assert.deepEqual(repeated.items.map((item) => item.id), work.items.map((item) => item.id));
  await assert.rejects(previewWorkItems(service, id, text, { key: '', request: workRequest }), { status: 503 });

  const saved = saveWorkItems(service, id, work.items);
  assert.equal(saved.form.workItems.length, 2);
  assert.equal(saved.activities.length, 0);
  assert.deepEqual(saved.duties.map((item) => item.name), ['核对开发任务进度', '记录问题与延期原因']);

  const activityRequest = async (_, options) => {
    const payload = JSON.parse(JSON.parse(options.body).messages[1].content);
    assert.equal(payload.工作事项.length, 2);
    return {
      ok: true,
      json: async () => ({
        choices: [{
          message: {
            content: JSON.stringify({
              activities: [{
                name: '开发进度与问题跟踪',
                description: '汇总任务进度、问题与延期原因，形成跟踪清单',
                deliverable: '进度与问题跟踪清单',
                sourceWorkItemIds: work.items.map((item) => item.id)
              }]
            })
          }
        }]
      })
    };
  };
  const preview = await previewActivities(service, id, { key: 'mock', request: activityRequest });
  assert.equal(preview.activities.length, 1);
  assert.equal(preview.activities[0].sourceWorkItemIds.length, 2);
  await assert.rejects(previewActivities(service, id, { key: '', request: activityRequest }), { status: 503 });

  const generated = confirmActivities(service, id, {
    selected: [preview.activities[0].key],
    previewId: preview.previewId
  });
  assert.equal(generated.activities.length, 1);
  assert.equal(generated.activities[0].name, '开发进度与问题跟踪');
  assert.equal(generated.activities[0].aiGenerated, true);
  assert.deepEqual(generated.form.activities[0].workItemIds, work.items.map((item) => item.id));
  assert.deepEqual(generated.activities[0].workItemIds, work.items.map((item) => item.id));
  assert.ok(generated.form.generatedActivitySignature);

  const changed = saveWorkItems(service, id, [
    { ...work.items[0], title: '核对每周开发任务进度' },
    work.items[1]
  ]);
  assert.equal(changed.activities.length, 0, '工作事项变化后旧 AI 生成活动失效');
});

test('质量筛选排除无动作碎片，同名优先保留更完整的活动', () => {
  const a = { name: '核对订单', description: '逐笔比对订单和付款记录' };
  const b = { ...a, deliverable: '差异清单' };
  assert.deepEqual(
    qualityActivities([a, b, ...['知识库', '业务价值', '数据准备度', '可追溯'].map((name) => ({ name, description: name }))]),
    [b]
  );
});

test('V3 重点场景只要求痛点、资料和 AI 动作，不再校验旧字段', () => {
  const activity = {
    included: true,
    focus: true,
    pains: ['人工整理耗时且容易遗漏异常'],
    inputs: ['项目周报、任务记录'],
    actions: ['提取进展、问题和待办并生成初稿'],
    response: '自动生成'
  };
  assert.equal(sceneError(activity), '');
  assert.deepEqual(issues({
    name: '测试',
    employeeNo: 'E1',
    department: '信息部',
    role: 'AI产品经理',
    usage: '偶尔',
    config: { usage: ['偶尔'] },
    workItems: [{ title: '汇总进度' }],
    duties: [{ id: 'wi1' }],
    activities: [{ ...activity, included: true, duty: 'wi1' }],
    aiScenarioUse: '无',
    aiScenarios: []
  })[3], []);
  assert.match(sceneError({ ...activity, inputs: [] }), /用到哪些资料/);
  assert.match(sceneError({ ...activity, actions: [] }), /希望 AI 帮忙做什么/);
});

test('未纳入或缺少交付内容的活动不进入质量盘点', () => {
  const valid = { name: '核对归档清单', description: '按照归档目录核对缺失文件', deliverable: '缺失清单' };
  const invalid = { name: '归档', description: '归档' };
  assert.deepEqual(qualityActivities([valid, invalid]), [valid]);
});
