import { adminPassword, login } from './admin-helper.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { analyze } from '../server/services/analysis.js';
import { buildAiScenariosCsv, buildAnalysisCsv } from '../server/services/export.js';
import { adoptedAnalysis, adoptedSummary } from '../public/js/analysis-charts.js';
import { createApp } from '../server/app.js';
import {
  aiScenarioIssues,
  aiScenarioProgress,
  newAiScenario,
  scenarioError
} from '../public/js/ai-scenarios.js';

const validScenario = () => ({
  ...newAiScenario('sc_test'),
  name: '合同条款审查',
  status: '稳定使用',
  content: '法务上传合同后，AI 标记风险条款并给出修改建议。',
  hasSop: '有完整 SOP',
  isAgent: '否',
  isSkill: '否',
  hardwareSoftware: '否',
  embeddedInSystem: '否'
});

test('在用 AI 场景字段校验覆盖 SOP、智能体、Skill、软硬件与系统嵌入', () => {
  assert.match(scenarioError({ ...validScenario(), name: '' }), /场景名称/);
  assert.match(scenarioError({ ...validScenario(), status: '' }), /使用状态/);
  assert.match(scenarioError({ ...validScenario(), content: '' }), /场景内容/);
  assert.equal(scenarioError(validScenario()), '', '选择有 SOP 也不再要求填写 SOP 细则');
  assert.match(scenarioError({ ...validScenario(), isSkill: '' }), /是否为 Skill/);
  assert.match(scenarioError({ ...validScenario(), isSkill: '待确认' }), /是否为 Skill/);
  assert.equal(scenarioError({ ...validScenario(), embeddedInSystem: '是' }), '');
  assert.equal(scenarioError({
    ...validScenario(),
    isAgent: '是',
    isSkill: '是'
  }), '');
});

test('阶段五必须明确选择有或无在用场景，并有完整场景才计入进度', () => {
  assert.deepEqual(aiScenarioIssues({}), ['请选择当前是否有正在使用的 AI 场景']);
  assert.equal(aiScenarioProgress({ aiScenarioUse: '无' }), true);
  assert.match(aiScenarioIssues({ aiScenarioUse: '有', aiScenarios: [] })[0], /至少添加/);
  assert.equal(aiScenarioProgress({ aiScenarioUse: '有', aiScenarios: [validScenario()] }), true);
  assert.equal(aiScenarioProgress({ aiScenarioUse: '有', aiScenarios: [{ ...validScenario(), hasSop: '' }] }), false);
});

test('API 保存在用 AI 场景，缺失时阻止提交，完整后可从 Markdown / CSV / JSON 导出', async () => {
  const ctx = createApp({ adminPassword, dbPath: ':memory:' });
  const server = await new Promise((resolve) => {
    const instance = ctx.app.listen(0, '127.0.0.1', () => resolve(instance));
  });
  const base = `http://127.0.0.1:${server.address().port}/api`;
  const cookie = await login(new URL(base).origin);
  const call = async (method, path, body) => {
    const res = await fetch(base + path, {
      method,
      headers: body === undefined ? { cookie } : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* CSV / Markdown */ }
    return { status: res.status, text, json };
  };
  try {
    const created = await call('POST', '/surveys', { integrated: true, role: '系统运维工程师' });
    const id = created.json.id;
    let current = (await call('GET', `/surveys/${id}`)).json;
    const { saveWorkItems } = await import('../server/services/breakdown.js');
    saveWorkItems(ctx.service, id, [
      { id: 'wi_monitor', title: '运行监控', description: '监控核心系统运行状态并记录异常' }
    ]);
    ctx.service.addActivity(id, {
      name: '运行监控与异常记录',
      description: '监控核心系统状态，记录告警并跟踪处理',
      deliverable: '运行监控记录',
      included: true
    });
    await call('PATCH', `/surveys/${id}`, {
      profile: {
        employeeNo: 'AI-001', name: '场景填写人', department: '信息部', role: '系统运维工程师'
      }
    });
    current = (await call('GET', `/surveys/${id}`)).json;
    let form = { ...current.form, usage: '每天', skip: '目前暂无改善' };
    const firstSave = await call('PATCH', `/surveys/${id}`, { form });
    assert.equal(firstSave.status, 200);
    current = firstSave.json;
    assert.equal((await call('POST', `/surveys/${id}/submit`)).status, 422);

    const scenario = {
      ...validScenario(),
      linkedActivityId: current.activities.find((a) => a.included)?.id || '',
      isAgent: '是',
      isSkill: '是',
      hardwareSoftware: '是',
      embeddedInSystem: '是'
    };
    form = { ...current.form, aiScenarioUse: '有', aiScenarios: [scenario] };
    const saved = await call('PATCH', `/surveys/${id}`, { form });
    assert.equal(saved.status, 200);
    assert.equal(saved.json.form.aiScenarios[0].name, '合同条款审查');
    assert.equal(saved.json.progress.step5, true);

    const submitted = await call('POST', `/surveys/${id}/submit`);
    assert.equal(submitted.status, 200);
    assert.equal(submitted.json.step, 6);
    assert.deepEqual(submitted.json.progress.completed, [true, true, true, true, true, true]);

    const markdown = await call('GET', `/surveys/${id}/export?format=md`);
    assert.ok(markdown.text.includes('## 六、在用 AI 场景'));
    assert.ok(markdown.text.includes('合同条款审查'));
    assert.ok(markdown.text.includes('是否 Skill：是'));
    assert.doesNotMatch(markdown.text, /系统集成方式|嵌入的业务系统/);
    assert.doesNotMatch(markdown.text, /智能体工作方式/);
    assert.doesNotMatch(markdown.text, /软硬件组成/);

    const csv = await call('GET', `/surveys/${id}/export?format=csv-ai-scenarios`);
    assert.equal(csv.status, 200);
    assert.match(csv.text, /场景名称/);
    assert.match(csv.text, /合同条款审查/);
    assert.match(csv.text, /是否 Skill/);
    assert.match(csv.text, /是否软硬件结合/);
    assert.doesNotMatch(csv.text, /智能体工作方式/);
    assert.doesNotMatch(csv.text, /软硬件组成/);

    const batch = await call('GET', `/surveys/export?format=aiScenarios&status=submitted&q=${id}`);
    assert.equal(batch.status, 200);
    assert.match(batch.text, /合同条款审查/);

    const json = await call('GET', `/surveys/${id}/export?format=json`);
    assert.equal(json.json.form.aiScenarios[0].embeddedInSystem, '是');
    assert.ok(!Object.hasOwn(json.json.form.aiScenarios[0], 'embeddedSystems'));
    assert.ok(!Object.hasOwn(json.json.form.aiScenarios[0], 'agentMode'));
    assert.ok(!Object.hasOwn(json.json.form.aiScenarios[0], 'hardwareDetails'));

    const report = await call('GET', `/quick/report?id=${id}`);
    assert.equal(report.status, 200);
    assert.equal(report.json.在用AI场景.length, 2);
    assert.equal(report.json.在用AI场景[1][3], '合同条款审查');
    assert.equal(report.json.在用AI场景[1][6], '有完整 SOP');
    assert.equal(report.json.在用AI场景[1][8], '是');
    assert.equal(report.json.在用AI场景[1][10], '是');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    ctx.close();
  }
});

test('单份、批量和分析导出区分无、未采集和有但尚未填写明细', () => {
  for (const use of ['无', '', '有']) {
    const form = { id: 's1', aiScenarioUse: use, aiScenarios: [] };
    const agg = { id: form.id, form, profile: {} };
    const report = analyze([form]);
    const [headers, row] = report.在用AI场景;
    assert.equal(row.length, headers.length);
    assert.deepEqual(row.slice(1), [use, ...Array(9).fill('')]);
    assert.equal(buildAiScenariosCsv(agg).split('\r\n')[1], row.slice(1).join(','));
    assert.equal(buildAnalysisCsv([agg], 'aiScenarios').split('\r\n')[1].split(',').slice(7).join(','), row.slice(1).join(','));
    const html = adoptedAnalysis(report);
    assert.match(html, use === '有' ? /尚未填写场景明细/ : use === '无' ? /均选择无/ : /尚无已确认/);
  }
});

test('旧版字段不入库，保留关联信息，分析统计按实际列取值', (t) => {
  const ctx = createApp({ dbPath: ':memory:' });
  t.after(() => ctx.close());
  const { id } = ctx.service.createSurvey({ integrated: true, role: '法务' });
  const form = ctx.service.aggregate(id).form;
  const scenario = { ...validScenario(), linkedActivityId: 'a1', isSkill: '是', embeddedInSystem: '是' };
  form.aiScenarioUse = '有';
  form.aiScenarios = [{ ...scenario, agentMode: '旧工作方式', hardwareDetails: '旧组成' }];
  ctx.service.updateSurvey(id, { form });
  const { payload } = ctx.db.prepare('SELECT payload FROM survey_details WHERE survey=?').get(id);
  assert.deepEqual(JSON.parse(payload).aiScenarios, [scenario]);
  const summary = adoptedSummary(analyze([ctx.service.aggregate(id).form]));
  assert.deepEqual([summary.agentCount, summary.skillCount, summary.hardwareCount, summary.embeddedCount], [0, 1, 0, 1]);
});
