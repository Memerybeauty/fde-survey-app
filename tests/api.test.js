import { adminPassword, login } from './admin-helper.js';
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server/app.js';
import { saveWorkItems } from '../server/services/breakdown.js';

let ctx;
let server;
let base;

before(async () => {
  ctx = createApp({ adminPassword, dbPath: ':memory:' });
  server = await new Promise((resolve) => {
    const instance = ctx.app.listen(0, '127.0.0.1', () => resolve(instance));
  });
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  ctx.close();
});

async function call(method, path, body, headers = {}) {
  const options = { method, headers: { ...headers } };
  if (body !== undefined) {
    options.headers['content-type'] = 'application/json';
    options.body = typeof body === 'string' ? body : JSON.stringify(body);
  }
  const response = await fetch(base + path, options);
  const text = await response.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* CSV / Markdown */ }
  return { status: response.status, headers: response.headers, text, json };
}
const api = (method, path, body) => call(method, '/api' + path, body);

function createDraft() {
  const { id } = ctx.service.createSurvey({
    integrated: true,
    role: 'AI产品经理',
    profile: {
      employeeNo: 'E001',
      name: '测试员',
      department: '信息中心-AI研究室',
      role: 'AI产品经理',
      summary: '收集AI开发进度并形成跟踪清单'
    }
  });
  saveWorkItems(ctx.service, id, [
    { id: 'wi_progress', title: '汇总AI开发进度', description: '收集项目进展、延期原因和待办事项', sourceQuote: '汇总AI开发进度' }
  ]);
  return id;
}

function createSubmittable() {
  const id = createDraft();
  ctx.service.addActivity(id, {
    name: '汇总AI开发进度',
    description: '收集各项目进度，整理延期原因并形成跟踪清单',
    deliverable: 'AI开发进度跟踪清单',
    monthlyCount: 10,
    minutes: 30,
    included: true
  });
  const current = ctx.service.aggregate(id);
  const form = current.form;
  form.activities[0].workItemIds = ['wi_progress'];
  form.activities[0].aiGenerated = true;
  form.usage = '偶尔';
  form.aiScenarioUse = '无';
  form.aiScenarios = [];
  ctx.service.updateSurvey(id, { form });
  return id;
}

test('基础接口：health / meta / SPA 回退 / 404', async () => {
  const health = await api('GET', '/health');
  assert.equal(health.status, 200);
  assert.equal(health.json.ok, true);
  assert.equal(health.headers.get('cache-control'), 'no-store');
  assert.ok(health.headers.get('x-request-id'));

  const meta = await api('GET', '/meta');
  assert.equal(meta.status, 200);
  assert.equal(meta.json.roles.length, 10);
  assert.ok(meta.json.departments.includes('系统运维部'));
  assert.ok(Array.isArray(meta.json.aiTools) && meta.json.aiTools.length > 0);
  assert.ok(Array.isArray(meta.json.models) && meta.json.models.length > 0);
  assert.ok(Array.isArray(meta.json.usage));
  assert.equal(meta.json.thresholds.p0, 120);
  assert.ok(!Object.hasOwn(meta.json, 'officeTools'));
  assert.ok(meta.json.roles.every((role) => !Object.hasOwn(role, 'duties') && !Object.hasOwn(role, 'activityCount')));

  const page = await call('GET', '/');
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-security-policy'), /script-src 'self'/);
  assert.equal(page.headers.get('x-frame-options'), 'DENY');
  assert.match((await call('GET', '/client/route')).text, /id="app"/);
  assert.equal((await call('GET', '/missing-asset.js')).status, 404);
  assert.equal((await api('GET', '/nope')).json.error.code, 'NOT_FOUND');
});

test('创建调研、按工号带出档案、更新校验与删除', async () => {
  const created = await api('POST', '/surveys', {
    integrated: true,
    profile: {
      employeeNo: 'EMP-AUTO-1',
      name: '自动带出测试',
      department: '信息中心-AI研究室',
      role: 'AI产品经理'
    }
  });
  assert.equal(created.status, 201);
  assert.equal(created.json.status, 'draft');
  assert.equal(created.json.form.config.schemaVersion, 3);
  assert.ok(!Object.hasOwn(created.json.form.config, 'templates'));
  const found = await api('GET', '/employees/EMP-AUTO-1');
  assert.deepEqual(found.json, {
    found: true,
    employeeNo: 'EMP-AUTO-1',
    name: '自动带出测试',
    department: '信息中心-AI研究室',
    role: 'AI产品经理'
  });
  assert.deepEqual((await api('GET', '/employees/EMP-NOT-FOUND')).json, { found: false });
  assert.equal((await api('PATCH', `/surveys/${created.json.id}`, { step: 9 })).status, 400);
  assert.equal((await api('PATCH', `/surveys/${created.json.id}`, { profile: 'x' })).status, 400);
  const removed = await api('DELETE', `/surveys/${created.json.id}`);
  assert.equal(removed.status, 200);
  assert.equal((await api('GET', `/surveys/${created.json.id}`)).status, 404);
});

test('填写人字段仍为必填，但允许改成与预设不一致的内容', async () => {
  const id = createSubmittable();
  const patched = await api('PATCH', `/surveys/${id}`, {
    profile: {
      employeeNo: 'CUSTOM-001',
      name: '手工修改姓名',
      department: '自定义部门',
      role: '自定义岗位'
    }
  });
  assert.equal(patched.status, 200);
  assert.equal(patched.json.profile.name, '手工修改姓名');
  assert.equal(patched.json.profile.employeeNo, 'CUSTOM-001');
  assert.equal(patched.json.profile.department, '自定义部门');
  assert.equal(patched.json.profile.role, '自定义岗位');
  const submitted = await api('POST', `/surveys/${id}/submit`);
  assert.equal(submitted.status, 200);
  assert.equal(submitted.json.profile.name, '手工修改姓名');

  const blank = createSubmittable();
  await api('PATCH', `/surveys/${blank}`, {
    profile: { employeeNo: '', name: '', department: '', role: '' }
  });
  const rejected = await api('POST', `/surveys/${blank}/submit`);
  assert.equal(rejected.status, 422);
  assert.ok(rejected.json.error.details.some((item) => item.field === 'profile'));
});

test('V3 业务活动：预计工时计算、修改、纳入与删除', async () => {
  const id = createDraft();
  const added = await api('POST', `/surveys/${id}/activities`, {
    name: '核对开发进度',
    description: '逐项核对项目计划、进展和延期问题',
    deliverable: '进度问题清单',
    monthlyCount: 10,
    minutes: 30
  });
  assert.equal(added.status, 201);
  const activity = added.json.activities.find((item) => item.name === '核对开发进度');
  assert.equal(activity.annualHours, 60);
  assert.equal(activity.hoursFilled, true);
  assert.equal(activity.included, true);

  const patched = await api('PATCH', `/surveys/${id}/activities/${activity.id}`, { minutes: 45 });
  const updated = patched.json.activities.find((item) => item.id === activity.id);
  assert.equal(updated.annualHours, 90);
  assert.equal(patched.json.metrics.totalAnnualHours, 90);

  const bad = await api('PATCH', `/surveys/${id}/activities/${activity.id}`, { minutes: -1 });
  assert.equal(bad.status, 422);
  const off = await api('PATCH', `/surveys/${id}/activities/${activity.id}`, { included: false });
  assert.equal(off.json.metrics.includedCount, 0);
  const on = await api('PATCH', `/surveys/${id}/activities/${activity.id}`, { included: true });
  assert.equal(on.json.metrics.includedCount, 1);
  const cleared = await api('PATCH', `/surveys/${id}/activities/${activity.id}`, { minutes: '' });
  assert.equal(cleared.json.activities.find((item) => item.id === activity.id).minutes, null);
  assert.equal(cleared.json.metrics.totalAnnualHours, 0);
  const deleted = await api('DELETE', `/surveys/${id}/activities/${activity.id}`);
  assert.equal(deleted.status, 200);
  assert.equal(deleted.json.activities.length, 0);
});

test('V3 AI 需求：手工新增、SOP、完整度、自动关联与删除', async () => {
  const id = createDraft();
  ctx.service.addActivity(id, {
    name: '合同风险条款审查',
    description: '审查合同风险条款并形成审查意见',
    deliverable: '风险条款审查意见',
    monthlyCount: 4,
    minutes: 30
  });
  const added = await api('POST', `/surveys/${id}/requirements`, {
    name: '合同风险条款核查助手',
    hasSop: '没有',
    problem: '人工审查合同风险条款耗时，容易漏掉异常条款',
    input: '合同 PDF 与历史审查意见',
    output: '合同风险条款清单'
  });
  assert.equal(added.status, 201);
  const requirement = added.json.requirements.at(-1);
  assert.equal(requirement.hasSop, '没有');
  assert.equal(requirement.complete, true);
  assert.equal(requirement.activityName, '合同风险条款审查');
  const rid = requirement.id;

  const bad = await api('PATCH', `/surveys/${id}/requirements/${rid}`, { name: ' ' });
  assert.equal(bad.status, 422);
  assert.equal((await api('POST', `/surveys/${id}/requirements`, {})).status, 422);
  const updated = await api('PATCH', `/surveys/${id}/requirements/${rid}`, { acceptance: '抽查 20 条并人工复核' });
  assert.equal(updated.json.requirements.at(-1).acceptance, '抽查 20 条并人工复核');
  assert.equal((await api('DELETE', `/surveys/${id}/requirements/${rid}`)).status, 200);
});

test('V3 提交校验、冻结、复制与修订版本', async () => {
  const incomplete = (await api('POST', '/surveys', { integrated: true })).json;
  const failed = await api('POST', `/surveys/${incomplete.id}/submit`);
  assert.equal(failed.status, 422);
  assert.equal(failed.json.error.code, 'VALIDATION_FAILED');

  const id = createSubmittable();
  const submitted = await api('POST', `/surveys/${id}/submit`);
  assert.equal(submitted.status, 200);
  assert.equal(submitted.json.status, 'submitted');
  assert.equal(submitted.json.step, 6);
  assert.equal(submitted.json.progress.step6, true);

  assert.equal((await api('PATCH', `/surveys/${id}`, { profile: { name: '改' } })).status, 409);
  assert.equal((await api('POST', `/surveys/${id}/activities`, { name: 'x' })).status, 409);
  const copy = await api('POST', `/surveys/${id}/duplicate`);
  assert.equal(copy.status, 201);
  assert.equal(copy.json.status, 'draft');
  assert.equal(copy.json.activities.length, 1);
  assert.equal(copy.json.activities[0].workItemIds.length, 1);

  const reopened = await api('POST', `/surveys/${id}/reopen`, { submittedAt: submitted.json.submittedAt });
  assert.equal(reopened.json.status, 'draft');
  await api('PATCH', `/surveys/${id}`, { profile: { name: '修订后姓名' } });
  const resubmitted = await api('POST', `/surveys/${id}/submit`);
  assert.equal(resubmitted.json.profile.name, '修订后姓名');
  assert.equal(ctx.db.prepare('SELECT count(*) n FROM survey_versions WHERE survey_id=?').get(id).n, 1);
});

test('V3 单个调研导出：JSON / Markdown / CSV 与非法格式', async () => {
  const id = createSubmittable();
  await api('POST', `/surveys/${id}/requirements`, {
    name: '月度报告生成',
    hasSop: '不确定',
    problem: '人工整理月报耗时',
    input: '公开资讯与报告模板',
    output: '月度报告初稿',
    acceptance: '人工复核后发布'
  });
  await api('POST', `/surveys/${id}/submit`);

  const json = await call('GET', `/api/surveys/${id}/export?format=json`);
  assert.equal(json.status, 200);
  assert.equal(json.json.form.config.schemaVersion, 3);
  assert.equal(json.json.activities[0].workItemIds.length, 1);
  const md = await call('GET', `/api/surveys/${id}/export?format=md`);
  assert.match(md.text, /V3/);
  assert.match(md.text, /汇总AI开发进度/);
  assert.match(md.text, /是否有 SOP/);
  assert.doesNotMatch(md.text, /团队年工时上界|产品形态|系统集成方式/);

  const rawCsv = await fetch(`${base}/api/surveys/${id}/export?format=csv-activities`);
  const bytes = new Uint8Array(await rawCsv.arrayBuffer());
  assert.deepEqual([...bytes.slice(0, 3)], [0xef, 0xbb, 0xbf]);
  const activityCsv = await call('GET', `/api/surveys/${id}/export?format=csv-activities`);
  assert.ok(activityCsv.text.replace(/^\ufeff/, '').startsWith('序号,业务活动,工作内容描述'));
  const requirementCsv = await call('GET', `/api/surveys/${id}/export?format=csv-requirements`);
  assert.match(requirementCsv.text, /是否有 SOP/);
  const scenarioCsv = await call('GET', `/api/surveys/${id}/export?format=csv-ai-scenarios`);
  assert.match(scenarioCsv.text, /是否嵌入业务系统/);
  assert.doesNotMatch(scenarioCsv.text, /产品形态|系统集成方式/);
  assert.equal((await api('GET', `/surveys/${id}/export?format=xml`)).status, 400);
});

test('批量导出按状态与关键词筛选，CSV 防公式且 V3 列一致', async () => {
  const id = createSubmittable();
  await api('PATCH', `/surveys/${id}`, { profile: { name: '=SUM(1,2)' } });
  const files = {};
  for (const format of ['summary', 'activities', 'requirements', 'aiScenarios', 'json']) {
    const response = await call('GET', `/api/surveys/export?format=${format}&status=draft&q=${id}`);
    assert.equal(response.status, 200, format);
    files[format] = response;
  }
  assert.equal(files.json.json[0].id, id);
  assert.match(files.summary.text, /"'=SUM\(1,2\)"/);
  assert.ok(files.activities.text.includes('汇总AI开发进度'));
  assert.ok(files.requirements.text.includes('是否有 SOP'));
  assert.ok(files.aiScenarios.text.includes('是否 Skill'));
  assert.equal((await api('GET', '/surveys/export?format=invalid')).status, 400);
  assert.equal((await api('GET', '/surveys/export?status=invalid')).status, 400);
  assert.equal((await api('GET', `/surveys/export?q=${id}&status=submitted`)).status, 404);
});

test('日期为空的需求行不进入分析池，批量保存失败整体回滚', async () => {
  const id = createSubmittable();
  const path = `/surveys/${id}`;
  ctx.db.prepare("INSERT INTO requirements(id,survey_id,seq,created_at,updated_at) VALUES('empty_req',?,1,'1','1')").run(id);
  const current = (await api('GET', path)).json;
  const report = await call('GET', `/api/quick/report?status=&id=${id}`, undefined, { cookie: await login(base) });
  assert.equal(report.json.AI需求池.slice(1).filter((row) => row[0] === id).length, 0);
  const batch = { revision: current.form.revision, survey: { profile: { name: '保存测试' } }, acts: {}, reqs: { missing: { name: '不存在' } } };
  assert.equal((await api('PATCH', path + '/draft', batch)).status, 404);
  const original = (await api('GET', path)).json;
  assert.equal(original.profile.name, current.profile.name);
  batch.reqs = {};
  const saved = await api('PATCH', path + '/draft', batch);
  assert.equal(saved.status, 200);
  assert.equal(saved.json.form.revision, batch.revision + 1);
  assert.equal((await api('PATCH', path + '/draft', batch)).status, 409);
});

test('非法 JSON、跨站写入、超大请求体与同源写保护', async () => {
  const badJson = await call('POST', '/api/surveys', '{bad json');
  assert.equal(badJson.status, 400);
  assert.equal(badJson.json.error.code, 'BAD_JSON');
  const cross = await call('POST', '/api/surveys', {}, { 'sec-fetch-site': 'cross-site' });
  assert.equal(cross.status, 403);
  assert.equal(cross.json.error.code, 'CROSS_SITE_BLOCKED');
  const foreign = await call('POST', '/api/surveys', {}, { origin: 'https://example.invalid' });
  assert.equal(foreign.status, 403);
  const same = await call('POST', '/api/surveys', {}, { origin: base });
  assert.equal(same.status, 201);
  const huge = await call('POST', '/api/surveys', JSON.stringify({ text: 'x'.repeat(2 * 1024 * 1024 + 32) }));
  assert.equal(huge.status, 413);
});

test('记录页按 V3 指标渲染，V3 基础接口不存在旧模板入口', async (t) => {
  globalThis.document = { documentElement: { dataset: { theme: 'light' } } };
  t.after(() => { delete globalThis.document; });
  const { renderRecords } = await import('../public/js/views/records.js');
  const surveyId = createSubmittable();
  const editable = ctx.service.aggregate(surveyId);
  editable.form.times = [70, 210, 270, 200, 165, 95];
  ctx.service.updateSurvey(surveyId, { form: editable.form });
  const survey = ctx.service.aggregate(surveyId);
  const list = await api('GET', '/surveys');
  const item = list.json.items.find((entry) => entry.id === survey.id);
  assert.equal(item.fillSeconds, 1010);
  item.profile.department = '信息中心-AI研究室';
  item.profile.role = 'AI产品经理';
  item.section = '测试科室不应显示';
  item.batch = '测试批次不应显示';
  const html = renderRecords({ records: list.json, ui: {} });
  const tableHtml = html.slice(html.indexOf('<table'), html.indexOf('</table>'));
  const headers = [...tableHtml.matchAll(/<th(?:\s[^>]*)?>([\s\S]*?)<\/th>/g)].map((match) => match[1]);
  assert.match(html, /希望改善/);
  assert.doesNotMatch(html, /候选场景/);
  assert.ok(html.includes(survey.id));
  assert.ok(tableHtml.includes('信息中心-AI研究室'));
  assert.ok(tableHtml.includes('AI产品经理'));
  assert.ok(tableHtml.indexOf('AI产品经理') < tableHtml.indexOf('信息中心-AI研究室'));
  assert.ok(!tableHtml.includes(item.section));
  assert.ok(!tableHtml.includes(item.batch));
  assert.deepEqual(headers, ['填写人', '岗位 / 部门', '状态', '进度', '已纳入', '希望改善', 'AI 需求', '更新时间', '填写时长', '操作']);
  assert.ok(tableHtml.includes("16'50s"));
  assert.doesNotMatch(tableHtml, /预计年工时/);
  assert.match(html, /导出筛选结果/);
  assert.doesNotMatch(html, /按 V3 调研口径导出/);
  assert.doesNotMatch(html, /预计年工时合计/);
  assert.equal((html.match(/class="stat"/g) || []).length, 3);
  assert.equal((await api('POST', `/surveys/${survey.id}/apply-preset`, { roleId: 'sre' })).status, 404);
  assert.equal((await api('POST', `/surveys/${survey.id}/breakdown`, {})).status, 404);
});
