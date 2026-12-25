import test from 'node:test';
import assert from 'node:assert/strict';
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
  sopName: '',
  sopSteps: '',
  productForms: [],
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
  assert.equal(scenarioError({ ...validScenario(), productForms: [] }), '', '不再要求产品形态');
  assert.match(scenarioError({ ...validScenario(), isAgent: '是', agentMode: '' }), /智能体工作方式/);
  assert.match(scenarioError({ ...validScenario(), isSkill: '' }), /是否为 Skill/);
  assert.match(scenarioError({ ...validScenario(), isSkill: '待确认' }), /是否为 Skill/);
  assert.match(scenarioError({
    ...validScenario(),
    isAgent: undefined,
    primaryForm: '智能体（Agent）',
    productForms: ['智能体（Agent）'],
    agentMode: ''
  }), /智能体工作方式/, '旧记录仍可从产品形态识别智能体');
  assert.match(scenarioError({ ...validScenario(), hardwareSoftware: '是', hardwareDetails: '' }), /软硬件组成/);
  assert.equal(scenarioError({ ...validScenario(), embeddedInSystem: '是', embeddedSystems: '', integrationMode: '' }), '', '嵌入业务系统不再要求系统名称或集成方式');
  assert.equal(scenarioError({ ...validScenario(), embeddedInSystem: '是', embeddedSystems: 'OA', integrationMode: '' }), '');
  assert.equal(scenarioError({
    ...validScenario(),
    isAgent: '是',
    isSkill: '是',
    agentMode: '调用工具执行'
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
  const ctx = createApp({ dbPath: ':memory:' });
  const server = await new Promise((resolve) => {
    const instance = ctx.app.listen(0, '127.0.0.1', () => resolve(instance));
  });
  const base = `http://127.0.0.1:${server.address().port}/api`;
  const call = async (method, path, body) => {
    const res = await fetch(base + path, {
      method,
      headers: body === undefined ? {} : { 'content-type': 'application/json' },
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
    await call('POST', `/surveys/${id}/apply-preset`, { roleId: 'sre' });
    let current = (await call('GET', `/surveys/${id}`)).json;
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
      agentMode: '调用工具执行',
      hardwareSoftware: '是',
      hardwareDetails: '高拍仪 + 审查终端',
      embeddedInSystem: '是',
      embeddedSystems: 'OA、合同管理系统',
      integrationMode: 'API 接口',
      toolPlatform: '企业私有化模型 + DeepSeek',
      effect: '单份初审从 20 分钟降到 5 分钟，法务负责最终确认。',
      limitations: '扫描清晰度和条款版本会影响识别准确率。'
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
    assert.ok(markdown.text.includes('调用工具执行'));
    assert.ok(markdown.text.includes('是否 Skill：是'));
    assert.ok(markdown.text.includes('高拍仪 + 审查终端'));
    assert.ok(markdown.text.includes('合同管理系统'));

    const csv = await call('GET', `/surveys/${id}/export?format=csv-ai-scenarios`);
    assert.equal(csv.status, 200);
    assert.match(csv.text, /场景名称/);
    assert.match(csv.text, /合同条款审查/);
    assert.match(csv.text, /是否 Skill/);
    assert.match(csv.text, /软硬件组成/);

    const batch = await call('GET', `/surveys/export?format=aiScenarios&status=submitted&q=${id}`);
    assert.equal(batch.status, 200);
    assert.match(batch.text, /合同条款审查/);

    const json = await call('GET', `/surveys/${id}/export?format=json`);
    assert.equal(json.json.form.aiScenarios[0].embeddedSystems, 'OA、合同管理系统');

    const report = await call('GET', `/quick/report?id=${id}`);
    assert.equal(report.status, 200);
    assert.equal(report.json.在用AI场景.length, 2);
    assert.equal(report.json.在用AI场景[1][3], '合同条款审查');
    assert.deepEqual(report.json.在用AI场景[1][12], []);
    assert.equal(report.json.在用AI场景[1][15], '是');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    ctx.close();
  }
});
