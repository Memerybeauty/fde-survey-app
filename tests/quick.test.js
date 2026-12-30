import { adminPassword, login } from './admin-helper.js';
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { unzipSync, strFromU8 } from 'fflate';
import { createApp } from '../server/app.js';
import { saveWorkItems } from '../server/services/breakdown.js';
import { newAiScenario } from '../public/js/ai-scenarios.js';

const ctx = createApp({ adminPassword, dbPath: ':memory:', sampleSurveyId: 'sv_demo_fixture' });
let server, cookie;
before(async () => {
  server = await new Promise((resolve) => {
    const instance = ctx.app.listen(0, '127.0.0.1', () => resolve(instance));
  });
  cookie = await login('http://127.0.0.1:' + server.address().port);
});
after(() => {
  server.close();
  ctx.close();
});

async function call(path, method = 'GET', data, status = 200) {
  const res = await fetch(
    'http://127.0.0.1:' + server.address().port + '/api/' + (path.startsWith('surveys') ? path : 'quick/' + path),
    {
      method,
      headers: { cookie, 'Content-Type': 'application/json' },
      body: data === undefined ? undefined : JSON.stringify(data)
    }
  );
  assert.equal(res.status, status, path);
  return path.includes('format=xlsx') ? unzipSync(new Uint8Array(await res.arrayBuffer())) : res.json();
}

function scenario() {
  return {
    ...newAiScenario('sc_test'),
    name: '月度报告辅助撰写',
    status: '稳定使用',
    content: '根据资讯清单和模板生成月度报告初稿，由负责人复核。',
    hasSop: '有部分 SOP',
    isAgent: '否',
    isSkill: '是',
    hardwareSoftware: '否',
    embeddedInSystem: '是'
  };
}

function submittedSurvey() {
  const service = ctx.service;
  const { id } = service.createSurvey({
    integrated: true,
    role: 'AI产品经理',
    profile: {
      employeeNo: 'EMP-REPORT-01',
      name: '报告测试',
      department: '信息中心-AI研究室',
      role: 'AI产品经理',
      summary: '收集开发进度并形成跟踪清单'
    }
  });
  saveWorkItems(service, id, [
    { id: 'wi_report', title: '汇总AI开发进度', description: '收集项目进展、延期原因和待办事项', sourceQuote: '汇总AI开发进度' }
  ]);
  service.addActivity(id, {
    name: '汇总AI开发进度',
    description: '收集各项目进度，整理延期原因并形成跟踪清单',
    deliverable: 'AI开发进度跟踪清单',
    monthlyCount: 10,
    minutes: 30,
    included: true
  });
  const survey = service.aggregate(id);
  const form = survey.form;
  form.usage = '偶尔';
  form.aiTools = ['Cursor'];
  form.models = ['GLM'];
  form.aiScenarioUse = '有';
  form.aiScenarios = [scenario()];
  Object.assign(form.activities[0], {
    focus: true,
    pains: ['进度依赖人工收集，延期问题容易遗漏'],
    inputs: ['项目周报、任务看板、会议纪要'],
    actions: ['提取进展、延期原因和待办并汇总'],
    outputs: ['进度跟踪清单和风险摘要，由负责人复核'],
    sopStatus: '不确定',
    response: '自动生成'
  });
  service.updateSurvey(id, { form });
  service.addRequirement(id, {
    name: '月度AI科技发展报告生成',
    hasSop: '不确定',
    problem: '每月人工搜集和整理AI动态耗时，结构一致性难保证',
    input: '公开资讯、行业报告和报告模板',
    output: '月度AI科技发展报告初稿',
    acceptance: '结构完整、来源可追溯、人工复核后定稿'
  });
  service.submit(id);
  return service.aggregate(id);
}

test('V3 基础数据只保留当前调研和分析所需配置', async () => {
  const config = await call('settings');
  assert.equal(config.schemaVersion, 3);
  for (const key of ['aiTools', 'models', 'usage', 'departments', 'roles', 'roleDepartments'])
    assert.ok(Object.hasOwn(config, key), key);
  for (const key of ['templates', 'systems', 'pains', 'steps', 'inputs', 'actions', 'outputs', 'officeTools', 'uses', 'blocks', 'categories', 'roots', 'capabilities', 'technologies', 'dataForms'])
    assert.ok(!Object.hasOwn(config, key), `不应再返回旧字段 ${key}`);
  assert.ok(config.roles.some((role) => role.label === '系统运维工程师'));
  await call('settings', 'PUT', { ...config, days: 0 }, 400);
  await call('settings', 'PUT', { ...config, roleDepartments: { missing: ['不存在'] } }, 400);
  const saved = await call('settings', 'PUT', { ...config, aiTools: [...config.aiTools, '测试工具'] });
  assert.ok(saved.aiTools.includes('测试工具'));
});

test('V3 示例使用工作事项和精简场景字段，不写正式库', async () => {
  const before = ctx.db.prepare('SELECT count(*) n FROM surveys').get().n;
  const sample = await call('surveys/sample', 'POST', {}, 201);
  assert.equal(sample.sampleSource, 'builtin');
  assert.equal(sample.form.workItems.length, 4);
  assert.equal(sample.activities.length, 2);
  assert.equal(sample.metrics.includedCount, 2);
  assert.equal(sample.form.config.schemaVersion, 3);
  assert.ok(!Object.hasOwn(sample.form.config, 'templates'));
  assert.ok(sample.activities.every((activity) => activity.workItemIds?.length && activity.aiGenerated));
  assert.equal(ctx.db.prepare('SELECT count(*) n FROM surveys').get().n, before);
});

test('V3 报告使用工作事项、预计工时、三段需求与精简 AI 场景', async () => {
  const survey = submittedSurvey();
  const tabs = await call('report?id=' + survey.id);
  assert.deepEqual(Object.keys(tabs), ['调研概览', '人员画像', '工作事项', '业务活动明细', '工作量分析', '业务痛点', 'AI需求池', '在用AI场景', '待补充事项', '指标口径']);
  assert.equal(tabs.工作量分析[1][4], 1);
  assert.equal(tabs.工作量分析[1][5], 0);
  assert.equal(tabs.工作量分析[1][6], 60);
  assert.equal(tabs.业务活动明细[1][9], 60);
  assert.deepEqual(tabs.业务活动明细[1][12], ['汇总AI开发进度']);
  assert.equal(tabs.工作事项[1][5][0], '汇总AI开发进度');
  assert.equal(tabs.AI需求池.length, 3);
  assert.equal(tabs.AI需求池[1][8], '不确定');
  assert.equal(tabs.AI需求池[1][9], '独立需求');
  assert.ok(tabs.AI需求池[2].includes('不确定'));
  assert.equal(tabs.AI需求池[2][9], '重点场景');
  assert.equal(tabs.在用AI场景[0].length, 11);
  assert.equal(tabs.在用AI场景[1][3], '月度报告辅助撰写');
  assert.equal(tabs.在用AI场景[1][8], '是');
  assert.equal(tabs.在用AI场景[1][10], '是');
  assert.equal(tabs.待补充事项.length, 1, '预计工时和描述完整时不产生旧版风险/核定提醒');
  const overview = Object.fromEntries(tabs.调研概览.slice(1));
  assert.equal(overview['预计年工时合计'], '60.0');
  assert.equal(overview['完整 AI 需求'], 2);
  assert.equal(overview['在用 AI 场景'], 1);
});

test('V3 Markdown、CSV 和 Excel 分析导出结构一致', async () => {
  const survey = submittedSurvey();
  const markdown = await fetch(`http://127.0.0.1:${server.address().port}/api/surveys/${survey.id}/export?format=md`).then((response) => response.text());
  assert.match(markdown, /V3/);
  assert.match(markdown, /汇总AI开发进度/);
  assert.match(markdown, /是否有 SOP/);
  assert.match(markdown, /月度报告辅助撰写/);
  assert.doesNotMatch(markdown, /团队年工时上界|产品形态|系统集成方式/);

  const activities = await fetch(`http://127.0.0.1:${server.address().port}/api/surveys/${survey.id}/export?format=csv-activities`).then((response) => response.text());
  const activityHeader = activities.replace(/^\ufeff/, '').split('\r\n')[0].split(',');
  assert.deepEqual(activityHeader, ['序号', '业务活动', '工作内容描述', '主要交付成果', '纳入盘点', '希望改善', '月发生次数', '单次耗时(分)', '预计年工时(h)', '工时是否已填', 'AI 生成', '来源工作事项']);

  const requirements = await fetch(`http://127.0.0.1:${server.address().port}/api/surveys/${survey.id}/export?format=csv-requirements`).then((response) => response.text());
  assert.match(requirements, /需求来源/);
  assert.match(requirements, /是否有 SOP/);

  const aiScenarios = await fetch(`http://127.0.0.1:${server.address().port}/api/surveys/${survey.id}/export?format=csv-ai-scenarios`).then((response) => response.text());
  assert.match(aiScenarios, /是否 Skill/);
  assert.doesNotMatch(aiScenarios, /产品形态|系统集成方式/);

  const report = await call('report?id=' + survey.id + '&format=xlsx');
  assert.equal(Object.keys(report).filter((name) => name.startsWith('xl/worksheets/')).length, 10);
  assert.match(strFromU8(report['xl/worksheets/sheet4.xml']), /汇总AI开发进度/);
});

test('V3 修改调研沿用编号并保留旧版本', async () => {
  const survey = submittedSurvey();
  const reopened = await call('surveys/' + survey.id + '/reopen', 'POST', { submittedAt: survey.submittedAt });
  assert.equal(reopened.status, 'draft');
  assert.equal(reopened.id, survey.id);
  await call('surveys/' + survey.id, 'PATCH', { profile: { name: '修改后的姓名' } });
  const submitted = await call('surveys/' + survey.id + '/submit', 'POST', {});
  assert.equal(submitted.status, 'submitted');
  assert.equal(submitted.profile.name, '修改后的姓名');
  const versions = ctx.db.prepare('SELECT count(*) n FROM survey_versions WHERE survey_id=?').get(survey.id).n;
  assert.equal(versions, 1);
});

test('载入指定调研的提交快照，保留业务关联并隔离试填修改', async (t) => {
  const source = submittedSurvey();
  const id = 'sv_demo_fixture';
  source.id = id;
  source.profile.summary = '报告测试每周收集进度';
  source.form.times = [1, 2, 3, 4, 5, 6];
  source.form.aiScenarios[0].linkedActivityId = source.activities[0].id;
  source.requirements.find((item) => !item.focusCard).activityId = source.activities[0].id;
  const snapshot = JSON.stringify(source);
  ctx.db.prepare(`INSERT INTO surveys(id, status, name, created_at, updated_at, snapshot_json)
    VALUES (?, 'draft', '修订中不应展示', '2026-01-01', '2026-01-01', ?)`).run(id, snapshot);
  t.after(() => ctx.service.deleteSurvey(id));

  const load = () => call('surveys/sample', 'POST', {}, 201);
  const sample = await load();
  assert.equal(sample.sampleSource, 'submission');
  assert.match(sample.id, /^demo_/);
  assert.equal(sample.demo, true);
  assert.equal(sample.step, 1);
  assert.equal(sample.status, 'draft');
  assert.equal(sample.form.seconds, 0);
  assert.equal(sample.profile.role, source.profile.role);
  assert.equal(sample.profile.summary, '示例填写人每周收集进度');
  assert.doesNotMatch(JSON.stringify(sample), /报告测试|EMP-REPORT-01|修订中不应展示|sv_demo_fixture/);
  assert.deepEqual(sample.form.workItems, source.form.workItems);
  assert.equal(sample.metrics.totalAnnualHours, 60);
  assert.equal(sample.metrics.focusCount, 1);
  assert.equal(sample.requirements.length, source.requirements.length);
  assert.notEqual(sample.activities[0].id, source.activities[0].id);
  assert.ok(sample.requirements.every((item) => item.activityId === sample.activities[0].id));
  assert.equal(sample.form.aiScenarios[0].linkedActivityId, sample.activities[0].id);
  assert.equal(sample.form.aiScenarios[0].content, scenario().content);
  await call('surveys/' + sample.id, 'PATCH', { profile: { summary: '仅供试填' } });
  await call('surveys/' + sample.id + '/submit', 'POST', {}, 403);
  const another = await load();
  assert.notEqual(another.id, sample.id);
  assert.equal(another.profile.summary, sample.profile.summary);
  assert.equal(ctx.db.prepare('SELECT snapshot_json FROM surveys WHERE id=?').get(id).snapshot_json, snapshot);
});
