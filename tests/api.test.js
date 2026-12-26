import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server/app.js';

let ctx;
let server;
let base;

before(async () => {
  ctx = createApp({ dbPath: ':memory:' });
  server = await new Promise(resolve => {
    const s = ctx.app.listen(0, '127.0.0.1', () => resolve(s));
  });
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise(resolve => server.close(resolve));
  ctx.close();
});

async function call(method, path, body, headers = {}) {
  const opts = { method, headers: { ...headers } };
  if (body !== undefined) {
    if (typeof body === 'string') {
      opts.headers['content-type'] = 'application/json';
      opts.body = body;
    } else {
      opts.headers['content-type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
  }
  const res = await fetch(base + path, opts);
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: res.status, headers: res.headers, text, json };
}

const api = (method, path, body) => call(method, '/api' + path, body);

async function newFilledSurvey(role = '系统运维工程师') {
  const c = await api('POST', '/surveys', { role });
  const id = c.json.id;
  const u = await api('PATCH', `/surveys/${id}`, {
    profile: {
      employeeNo: 'E001', name: '测试员', department: '信息部', role,
      supervisor: '张主任', summary: '负责系统运维', surveyDate: '2026-12-18',
      tools: ['Excel', '钉钉'], aiTools: ['DeepSeek'], models: ['DeepSeek-V3']
    },
    positioning: '负责公司核心系统的日常运维与稳定性保障',
    duties: [{ name: '系统巡检', desc: '每日检查系统运行状态', deliverable: '巡检日志' }]
  });
  return u.json;
}

test('基础接口：health / meta / SPA 回退 / 404', async () => {
  const h = await api('GET', '/health');
  assert.equal(h.status, 200);
  assert.equal(h.json.ok, true);
  assert.match(h.json.version, /^\d+\.\d+\.\d+$/);
  assert.equal(h.headers.get('cache-control'), 'no-store');
  assert.ok(h.headers.get('x-request-id'));

  const ready = await api('GET', '/ready');
  assert.equal(ready.status, 200);
  assert.equal(ready.json.ready, true);

  const m = await api('GET', '/meta');
  assert.equal(m.status, 200);
  assert.equal(m.json.roles.length, 10);
  assert.deepEqual(m.json.roles.map(r => r.id), [
    'sre', 'content', 'ecommerce', 'generic',
    'consult_deputy', 'consult_oa', 'consult_special', 'consult_mes', 'ops_consultant', 'consult_intern'
  ]);
  assert.ok(m.json.roles.find(r => r.id === 'consult_oa').activityCount === 9);
  assert.ok(m.json.departments.includes('系统运维部'));
  assert.equal(m.json.casesTotal, 698);
  assert.equal(m.json.thresholds.minAnnualHours, 40);
  assert.equal(m.json.thresholds.p0, 120);
  assert.ok(Array.isArray(m.json.categories) && m.json.categories.length > 0);

  const html = await call('GET', '/');
  assert.equal(html.status, 200);
  assert.match(html.headers.get('content-type'), /text\/html/);
  assert.match(html.text, /id="app"/);
  assert.match(html.headers.get('content-security-policy'), /script-src 'self'/);
  assert.equal(html.headers.get('x-frame-options'), 'DENY');
  assert.equal(html.headers.get('x-content-type-options'), 'nosniff');

  const spa = await call('GET', '/some/client/route');
  assert.equal(spa.status, 200);
  assert.match(spa.text, /id="app"/);
  assert.equal((await call('GET', '/missing-asset.js')).status, 404);

  const nf = await api('GET', '/nope');
  assert.equal(nf.status, 404);
  assert.equal(nf.json.error.code, 'NOT_FOUND');
});

test('创建、更新调研；非法参数返回 400', async () => {
  const c = await api('POST', '/surveys', {});
  assert.equal(c.status, 201);
  assert.equal(c.json.status, 'draft');
  assert.equal(c.json.step, 1);
  assert.equal(c.json.activities.length, 0);
  assert.equal(c.json.progress.completed[0], false);

  const s = await newFilledSurvey();
  assert.equal(s.profile.name, '测试员');
  assert.deepEqual(s.profile.tools, ['Excel', '钉钉']);
  assert.equal(s.duties.length, 1);
  assert.equal(s.progress.step1, true);
  assert.equal(s.progress.step2, true);

  const badStep = await api('PATCH', `/surveys/${s.id}`, { step: 9 });
  assert.equal(badStep.status, 400);
  assert.equal(badStep.json.error.code, 'BAD_REQUEST');

  const badBody = await api('PATCH', `/surveys/${s.id}`, { profile: 'x' });
  assert.equal(badBody.status, 400);

  const nf = await api('GET', '/surveys/nope');
  assert.equal(nf.status, 404);
});

test('顾问运维室副主任示例保留工时和场景关联，多次载入相互独立', async () => {
  const count=()=>ctx.db.prepare('SELECT count(*) n FROM surveys').get().n;
  const before=count();
  const pool=async()=> (await api('GET','/quick/report?status=')).json.AI需求池;
  const initial=await pool();
  const r = await api('POST', '/surveys/sample');
  assert.equal(r.status, 201);
  const s = r.json;
  assert.equal(s.status,'draft');
  assert.equal(s.profile.employeeNo,'DEMO001');
  assert.equal(s.profile.role,'顾问运维室副主任');
  assert.equal(s.duties.length,4);
  assert.equal(s.activities.length,2);
  assert.equal(s.form.workItems.length,4);
  assert.equal(s.metrics.includedCount,2);
  assert.equal(s.metrics.candidateCount,0);
  assert.equal(s.metrics.totalAnnualHours,0);
  assert.equal(s.metrics.personalHours,0);
  assert.equal(s.metrics.requirementCount,0);
  assert.equal(s.metrics.completeRequirementCount,0);
  assert.equal(s.requirements.filter(r=>r.focusCard).length,0);
  assert.match(s.profile.summary,/核对开发任务进度/);
  assert.deepEqual(s.progress.completed, [true,true,true,true,false,false]);
  const other=(await api('POST','/surveys/sample')).json;
  assert.notEqual(s.id,other.id);
  assert.ok(other.activities.every(a=>!s.activities.some(b=>b.id===a.id)));
  assert.equal(s.demo,true);
  const path='/surveys/'+s.id;
  const edit=await api('PATCH',path+'/draft',{revision:s.form.revision,survey:{profile:{name:'试填'}},acts:{},reqs:{}});
  assert.equal(edit.json.profile.name,'试填');
  assert.equal((await api('GET','/surveys/'+other.id)).json.profile.name,'示例顾问');
  for(const action of ['submit','duplicate','reopen'])
    assert.equal((await api('POST',path+'/'+action)).status,403);
  assert.equal((await api('GET',path+'/export')).status,403);
  assert.equal(count(),before);
  assert.deepEqual(await pool(),initial);
  assert.equal((await api('GET','/surveys?q='+s.id)).json.total,0);
  assert.equal((await api('DELETE',path)).status,200);
  assert.equal((await api('GET',path)).status,404);
  const real=ctx.service.copySurvey(ctx.service.sample);
  ctx.service.updateSurvey(real.id,{form:{...real.form,aiScenarioUse:'无'}});
  assert.equal((await api('POST','/surveys/'+real.id+'/submit')).status,200);
});

test('岗位预设：非 SRE 岗位可一键补全；未知岗位 404；force 覆盖定位/职责', async () => {
  const c = await api('POST', '/surveys', {});
  const id = c.json.id;
  const meta = await api('GET', '/meta');
  const ecommerce = meta.json.roles.find(r => r.id === 'ecommerce');
  const p = await api('POST', `/surveys/${id}/apply-preset`, { roleId: 'ecommerce' });
  assert.equal(p.status, 200);
  assert.ok(p.json.activities.length > 0);
  assert.ok(p.json.activities.every(a => a.included), '非 SRE 预设活动默认全部纳入，可直接进入第三阶段');
  assert.ok(p.json.metrics.includedCount > 0);
  assert.ok(p.json.positioning.length > 0);
  assert.ok(p.json.duties.length > 0);
  assert.equal(p.json.profile.role, ecommerce.label);

  const before = p.json.activities.length;
  const again = await api('POST', `/surveys/${id}/apply-preset`, { roleId: 'ecommerce' });
  assert.equal(again.status, 200);
  assert.equal(again.json.activities.length, before, '已有活动时不重复生成');

  const forced = await api('POST', `/surveys/${id}/apply-preset`, { roleId: 'content', force: true });
  assert.equal(forced.status, 200);
  assert.equal(forced.json.positioning, meta.json.roles.find(r => r.id === 'content').positioning);

  const nf = await api('POST', `/surveys/${id}/apply-preset`, { roleId: 'unknown-role' });
  assert.equal(nf.status, 404);
});

test('顾问运维室 6 岗位预设：别名匹配、套用后指标与拆解一致', async () => {
  const expect = {
    consult_deputy: { alias: '运维室副主任', acts: 10, cand: 9, all: 508, candH: 472, P: [0, 2, 7], duties: 5 },
    consult_oa: { alias: 'OA 区块顾问', acts: 9, cand: 7, all: 690, candH: 627, P: [2, 2, 3], duties: 5 },
    consult_special: { alias: '专项业务顾问', acts: 10, cand: 8, all: 715, candH: 661, P: [2, 4, 2], duties: 4 },
    consult_mes: { alias: '智能制造顾问', acts: 7, cand: 5, all: 486, candH: 414, P: [1, 3, 1], duties: 3 },
    consult_intern: { alias: '顾问运维室实习生', acts: 7, cand: 0, all: 0, candH: 0, P: [0, 0, 0], duties: 3 },
    ops_consultant: { alias: 'U9 运维', acts: 11, cand: 9, all: 1084, candH: 1012, P: [3, 3, 3], duties: 6 }
  };
  for (const [rid, e] of Object.entries(expect)) {
    const c = await api('POST', '/surveys', { role: e.alias });
    const id = c.json.id;
    assert.equal(c.json.rolePresetId, rid, `${rid} 别名应匹配到预设`);
    const p = await api('POST', `/surveys/${id}/apply-preset`, { roleId: rid });
    assert.equal(p.status, 200);
    const s = p.json;
    if (rid === 'consult_intern') {
      assert.ok(s.activities.every(a => a.monthlyCount === null && a.minutes === null && a.people === null));
    }
    assert.equal(s.duties.length, e.duties);
    assert.equal(s.activities.length, e.acts);
    assert.equal(s.metrics.candidateCount, e.cand);
    assert.equal(Math.round(s.metrics.totalAnnualHours), e.all);
    const candH = s.activities.filter(a => a.isCandidate).reduce((t, a) => t + a.annualHours, 0);
    assert.equal(Math.round(candH), e.candH);
    const P = ['P0', 'P1', 'P2'].map(pr => s.activities.filter(a => a.isCandidate && a.priority === pr).length);
    assert.deepEqual(P, e.P, `${rid} 优先级分布`);
    assert.ok(s.positioning.length > 0);
    assert.equal(s.profile.department, '系统运维部 · 顾问运维室');
    await api('DELETE', `/surveys/${id}`);
  }
});

test('业务活动：新增校验、自动计算、修改、批量纳入、删除解绑需求', async () => {
  const s = await newFilledSurvey();

  const badName = await api('POST', `/surveys/${s.id}/activities`, { name: '   ' });
  assert.equal(badName.status, 422);
  assert.equal(badName.json.error.details[0].field, 'name');

  const badNum = await api('POST', `/surveys/${s.id}/activities`, { name: '巡检', minutes: -5 });
  assert.equal(badNum.status, 422);
  const hugeNum = await api('POST', `/surveys/${s.id}/activities`, { name: '超大工时', minutes: 1e308 });
  assert.equal(hugeNum.status, 422);
  assert.equal(hugeNum.json.error.details[0].field, 'minutes');

  const added = await api('POST', `/surveys/${s.id}/activities`, {
    name: '机房巡检', category: '运维', monthlyCount: 10, minutes: 30, people: 1,
    standardProcess: true, deliverable: '巡检记录', dataForm: 'export', hasSop: true,
    sopSteps: '1. 登录监控 2. 记录指标'
  });
  assert.equal(added.status, 201);
  const act = added.json.activities.find(a => a.name === '机房巡检');
  assert.ok(act);
  assert.equal(act.annualHours, 60);
  assert.equal(act.isCandidate, true);
  assert.equal(act.priority, 'P1');
  assert.equal(act.included, true);
  assert.equal(added.json.metrics.candidateCount, 1);

  // 修改为高工时 + SOP → P0 + 嵌入系统自动化
  const patched = await api('PATCH', `/surveys/${s.id}/activities/${act.id}`, { monthlyCount: 30 });
  const act2 = patched.json.activities.find(a => a.id === act.id);
  assert.equal(act2.annualHours, 180);
  assert.equal(act2.priority, 'P0');
  assert.equal(act2.suggestedForm, '嵌入系统自动化');

  // 标记涉敏 → 退出候选
  const sens = await api('PATCH', `/surveys/${s.id}/activities/${act.id}`, { sensitive: true });
  assert.equal(sens.json.activities.find(a => a.id === act.id).isCandidate, false);
  assert.deepEqual(sens.json.activities.find(a => a.id === act.id).failed, ['notSensitive']);

  // 布尔字段 hasSop / standardProcess 可正常写入（防止列名映射错误）
  const boolPatch = await api('PATCH', `/surveys/${s.id}/activities/${act.id}`, { standardProcess: false, hasSop: true });
  assert.equal(boolPatch.status, 200);
  const actBool = boolPatch.json.activities.find(a => a.id === act.id);
  assert.equal(actBool.hasSop, true);
  assert.equal(actBool.standardProcess, false);
  assert.ok(actBool.failed.includes('standardProcess'));
  await api('PATCH', `/surveys/${s.id}/activities/${act.id}`, { standardProcess: true, hasSop: false });

  // 纳入 / 取消纳入（单条）
  const offOne = await api('PATCH', `/surveys/${s.id}/activities/${act.id}`, { included: false });
  assert.equal(offOne.json.activities.find(a => a.id === act.id).included, false);
  assert.equal(offOne.json.metrics.includedCount, 0);
  const onOne = await api('PATCH', `/surveys/${s.id}/activities/${act.id}`, { included: true });
  assert.equal(onOne.json.metrics.includedCount, 1);

  // 清空工时为 null
  const cleared = await api('PATCH', `/surveys/${s.id}/activities/${act.id}`, { minutes: '' });
  assert.equal(cleared.json.activities.find(a => a.id === act.id).minutes, null);
  assert.equal(cleared.json.metrics.pendingCount, 1);

  // 补齐后关联需求，再删除活动 → 需求解绑但保留
  await api('PATCH', `/surveys/${s.id}/activities/${act.id}`, { minutes: 30, sensitive: false });
  const reqAdded = await api('POST', `/surveys/${s.id}/requirements`, { fromActivityId: act.id });
  const req = reqAdded.json.requirements[0];
  assert.equal(req.activityId, act.id);
  assert.equal(req.complete, true);
  const del = await api('DELETE', `/surveys/${s.id}/activities/${act.id}`);
  assert.equal(del.status, 200);
  assert.equal(del.json.activities.length, 0);
  assert.equal(del.json.requirements[0].activityId, null);
  assert.equal(del.json.requirements[0].activityName, '');

  // 批量纳入/取消
  const c2 = await api('POST', `/surveys/${s.id}/activities`, { name: 'A', monthlyCount: 1, minutes: 10, people: 1, deliverable: 'x' });
  const c3 = await api('POST', `/surveys/${s.id}/activities`, { name: 'B', monthlyCount: 1, minutes: 10, people: 1, deliverable: 'x' });
  assert.equal(c3.json.activities.length, 2);
  const off = await api('POST', `/surveys/${s.id}/activities/bulk`, { included: false });
  assert.equal(off.json.metrics.includedCount, 0);
  assert.equal(off.json.metrics.notIncludedCount, 2);
  const on = await api('POST', `/surveys/${s.id}/activities/bulk`, { included: true });
  assert.equal(on.json.metrics.includedCount, 2);

  const badId = await api('PATCH', `/surveys/${s.id}/activities/nope`, { name: 'x' });
  assert.equal(badId.status, 404);
});

test('AI 需求：从活动生成草稿（带参考案例）、手工新增、修改、删除', async () => {
  const s = await newFilledSurvey();
  const withAct = await api('POST', `/surveys/${s.id}/activities`, {
    name: '月度运行分析报告', category: '运维', monthlyCount: 5, minutes: 60, people: 2,
    deliverable: '运行分析报告', systems: '监控平台', dataUsed: '运行日志', description: '汇总各系统运行指标形成月度报告'
  });
  const act = withAct.json.activities[0];
  assert.equal(act.suggestedForm, '批处理 Agent');

  const draft = await api('POST', `/surveys/${s.id}/requirements`, { fromActivityId: act.id });
  assert.equal(draft.status, 201);
  const r = draft.json.requirements[0];
  assert.equal(r.code, 'R01');
  assert.equal(r.name, '月度运行分析报告批处理助手');
  assert.equal(r.form, '批处理 Agent');
  assert.equal(r.activityId, act.id);
  assert.equal(r.activityName, '月度运行分析报告');
  assert.equal(r.complete, true);
  assert.equal(r.hasSop, '没有');
  assert.ok(r.problem.includes('月度运行分析报告'));
  assert.ok(r.input.includes('监控平台'));
  assert.ok(r.output.includes('运行分析报告'));
  assert.equal(r.refCase, null, '新流程不再自动匹配参考案例');

  const manual = await api('POST', `/surveys/${s.id}/requirements`, {
    name: '手工需求', form: 'AI 助手 / 问答', hasSop: '有', problem: '问题', input: '', output: ''
  });
  assert.equal(manual.status, 201);
  assert.equal(manual.json.requirements.length, 2);
  assert.equal(manual.json.requirements[1].code, 'R02');
  assert.equal(manual.json.requirements[1].complete, false);
  assert.equal(manual.json.requirements[1].threeReady, false);
  assert.equal(manual.json.requirements[1].hasSop, '有');

  const rid = manual.json.requirements[1].id;
  const patched = await api('PATCH', `/surveys/${s.id}/requirements/${rid}`, { input: '输入', output: '输出', activityId: act.id });
  assert.equal(patched.json.requirements[1].complete, true);
  assert.equal(patched.json.requirements[1].activityId, act.id);
  assert.equal(patched.json.metrics.completeRequirementCount, 2);

  const badFrom = await api('POST', `/surveys/${s.id}/requirements`, { fromActivityId: 'nope' });
  assert.equal(badFrom.status, 404);

  const del = await api('DELETE', `/surveys/${s.id}/requirements/${rid}`);
  assert.equal(del.status, 200);
  assert.equal(del.json.requirements.length, 1);
  assert.equal(del.json.requirements[0].code, 'R01');

  const nf = await api('DELETE', `/surveys/${s.id}/requirements/nope`);
  assert.equal(nf.status, 404);
});

test('案例匹配：按活动 / 按岗位回退 / 非法活动', async () => {
  const s = await newFilledSurvey();
  const withAct = await api('POST', `/surveys/${s.id}/activities`, {
    name: '机房巡检记录整理', category: '运维', description: '巡检记录结构化与巡检日报', deliverable: '巡检日报', systems: '监控平台'
  });
  const act = withAct.json.activities[0];
  const byAct = await api('GET', `/surveys/${s.id}/cases?activityId=${act.id}&top=5`);
  assert.equal(byAct.status, 200);
  assert.equal(byAct.json.mode, 'activity');
  assert.equal(byAct.json.total, 698);
  assert.equal(byAct.json.items.length, 5);
  assert.ok(byAct.json.items[0].score >= byAct.json.items[1].score);
  assert.ok(byAct.json.items[0].t && byAct.json.items[0].sid);

  const byRole = await api('GET', `/surveys/${s.id}/cases`);
  assert.equal(byRole.status, 200);
  assert.equal(byRole.json.mode, 'role');
  assert.equal(byRole.json.items.length, 5);

  const bad = await api('GET', `/surveys/${s.id}/cases?activityId=nope`);
  assert.equal(bad.status, 404);
});

test('提交：未完成返回 422 明细；完成后提交成功并冻结只读；复制与删除', async () => {
  const c = await api('POST', '/surveys', {});
  const id = c.json.id;
  const fail = await api('POST', `/surveys/${id}/submit`);
  assert.equal(fail.status, 422);
  assert.equal(fail.json.error.code, 'VALIDATION_FAILED');
  const fields = fail.json.error.details.map(d => d.field);
  assert.deepEqual(fields, ['profile', 'position', 'activities']);

  // 补齐四阶段
  await api('PATCH', `/surveys/${id}`, {
    profile: { employeeNo: 'E9', name: '王五', department: '市场部', role: '内容运营' },
    positioning: '负责公众号与新媒体内容', duties: [{ name: '选题策划', desc: '每周选题', deliverable: '选题表' }], step: 3
  });
  const a = await api('POST', `/surveys/${id}/activities`, {
    name: '每周选题会材料整理', category: '内容', monthlyCount: 4, minutes: 60, people: 1, deliverable: '选题清单'
  });
  const actId = a.json.activities[0].id;
  await api('POST', `/surveys/${id}/requirements`, { fromActivityId: actId });

  const ok = await api('POST', `/surveys/${id}/submit`);
  assert.equal(ok.status, 200);
  assert.equal(ok.json.status, 'submitted');
  assert.ok(ok.json.submittedAt);
  assert.equal(ok.json.step, 6);
  assert.equal(ok.json.progress.step6, true);

  // 只读
  const blockedPatch = await api('PATCH', `/surveys/${id}`, { positioning: '改' });
  assert.equal(blockedPatch.status, 409);
  assert.equal(blockedPatch.json.error.code, 'ALREADY_SUBMITTED');
  const blockedAdd = await api('POST', `/surveys/${id}/activities`, { name: 'x' });
  assert.equal(blockedAdd.status, 409);
  const blockedReq = await api('DELETE', `/surveys/${id}/requirements/nope`);
  assert.equal(blockedReq.status, 409);
  const again = await api('POST', `/surveys/${id}/submit`);
  assert.equal(again.status, 409);
  assert.equal(again.json.error.code, 'ALREADY_SUBMITTED');

  // 复制的为新草稿，活动/需求（含活动关联）一并复制
  const dup = await api('POST', `/surveys/${id}/duplicate`);
  assert.equal(dup.status, 201);
  assert.notEqual(dup.json.id, id);
  assert.equal(dup.json.status, 'draft');
  assert.equal(dup.json.activities.length, 1);
  assert.equal(dup.json.requirements.length, 1);
  const copiedAct = dup.json.activities[0];
  const copiedReq = dup.json.requirements[0];
  assert.equal(copiedReq.activityId, copiedAct.id);
  assert.notEqual(copiedReq.activityId, actId);
  // 副本可编辑
  const dupPatch = await api('PATCH', `/surveys/${dup.json.id}`, { positioning: '新定位' });
  assert.equal(dupPatch.status, 200);

  // 删除原记录，子表级联清除
  const del = await api('DELETE', `/surveys/${id}`);
  assert.equal(del.status, 200);
  assert.equal(del.json.ok, true);
  assert.equal((await api('GET', `/surveys/${id}`)).status, 404);
  const leftActs = ctx.db.prepare('SELECT COUNT(*) AS n FROM activities WHERE survey_id = ?').get(id).n;
  const leftReqs = ctx.db.prepare('SELECT COUNT(*) AS n FROM requirements WHERE survey_id = ?').get(id).n;
  assert.equal(leftActs, 0);
  assert.equal(leftReqs, 0);
  // 副本不受影响
  assert.equal((await api('GET', `/surveys/${dup.json.id}`)).status, 200);
});

test('列表：搜索、状态筛选、总览汇总', async () => {
  const all = await api('GET', '/surveys');
  assert.equal(all.status, 200);
  assert.equal(all.json.total, all.json.items.length);
  assert.ok(all.json.overall.surveys >= all.json.items.length);
  assert.equal(all.json.overall.drafts + all.json.overall.submitted, all.json.overall.surveys);
  const first = all.json.items[0];
  assert.ok(first.metrics && first.progress);

  const byStatus = await api('GET', '/surveys?status=draft');
  assert.ok(byStatus.json.items.every(x => x.status === 'draft'));

  const q = await api('GET', '/surveys?q=测试员');
  assert.ok(q.json.total >= 1);
  assert.ok(q.json.items.every(x => x.profile.name.includes('测试员') || x.profile.role.includes('测试员') || x.id.includes('测试员')));

  const none = await api('GET', '/surveys?q=zzz-no-such');
  assert.equal(none.json.total, 0);
  assert.equal(none.json.overall.totalAnnualHours, 0);
});

test('导出：json / md / csv-activities / csv-requirements 与非法格式', async () => {
  const {id} = ctx.service.copySurvey(ctx.service.sample);

  const json = await call('GET', `/api/surveys/${id}/export?format=json`);
  assert.equal(json.status, 200);
  assert.match(json.headers.get('content-disposition'), /attachment/);
  assert.match(json.headers.get('content-disposition'), /filename\*=UTF-8''/);
  assert.equal(json.json.id, id);
  assert.equal(json.json.activities.length, 10);

  const md = await call('GET', `/api/surveys/${id}/export?format=md`);
  assert.equal(md.status, 200);
  assert.match(md.headers.get('content-type'), /text\/markdown/);
  assert.ok(md.text.startsWith('# 九典 AI 业务调研（FDE 版）· 岗位调研报告'));
  assert.ok(md.text.includes('## 一、填写人与岗位'));
  assert.ok(md.text.includes('## 五、明确的 AI 需求'));
  assert.ok(md.text.includes('## 附录 A：全部业务活动清单'));

  // fetch 的 res.text() 会剥掉 BOM，这里用原始字节确认 UTF-8 BOM（Excel 打开不乱码）
  const rawCsv = await fetch(`${base}/api/surveys/${id}/export?format=csv-activities`);
  const bytes = new Uint8Array(await rawCsv.arrayBuffer());
  assert.deepEqual([...bytes.slice(0, 3)], [0xef, 0xbb, 0xbf]);
  assert.match(rawCsv.headers.get('content-type'), /text\/csv/);

  const csvA = await call('GET', `/api/surveys/${id}/export?format=csv-activities`);
  assert.equal(csvA.status, 200);
  assert.ok(csvA.text.startsWith('序号,业务活动,业务类别'));
  const headerA = csvA.text.split('\r\n')[0].split(',');
  assert.equal(headerA.length, 30);
  assert.equal(headerA.at(-1), 'SOP 细则');
  const linesA = csvA.text.trim().split('\r\n');
  assert.equal(linesA.length, 11);

  const csvR = await call('GET', `/api/surveys/${id}/export?format=csv-requirements`);
  assert.equal(csvR.status, 200);
  assert.ok(csvR.text.startsWith('编号,需求名称,关联活动'));
  const linesR = csvR.text.trim().split('\r\n');
  assert.equal(linesR.length, 7);
  assert.equal(linesR[0].split(',').length, 12);

  const bad = await call('GET', `/api/surveys/${id}/export?format=xml`);
  assert.equal(bad.status, 400);

  const nf = await call('GET', '/api/surveys/nope/export?format=json');
  assert.equal(nf.status, 404);
});

test('非法 JSON 请求体返回 400 BAD_JSON', async () => {
  const r = await call('POST', '/api/surveys', '{bad json');
  assert.equal(r.status, 400);
  assert.equal(r.json.error.code, 'BAD_JSON');
});

test('API 拒绝跨站写入并将超大请求体限制为 413', async () => {
  const crossSite = await call('POST', '/api/surveys', {}, { 'sec-fetch-site': 'cross-site' });
  assert.equal(crossSite.status, 403);
  assert.equal(crossSite.json.error.code, 'CROSS_SITE_BLOCKED');

  const foreignOrigin = await call('POST', '/api/surveys', {}, { origin: 'https://example.invalid' });
  assert.equal(foreignOrigin.status, 403);

  const sameOrigin = await call('POST', '/api/surveys', {}, { origin: base });
  assert.equal(sameOrigin.status, 201);

  const tooLarge = await call('POST', '/api/surveys', JSON.stringify({ text: 'x'.repeat(2 * 1024 * 1024 + 32) }));
  assert.equal(tooLarge.status, 413);
  assert.equal(tooLarge.json.error.code, 'PAYLOAD_TOO_LARGE');
});

test('记录页批量导出按状态和关键词筛选，明细可关联，CSV 防公式', async t => {
  globalThis.document = { documentElement: { dataset: { theme: 'light' } } };
  t.after(() => { delete globalThis.document; });
  const { renderRecords } = await import('../public/js/views/records.js');
  const sample = ctx.service.copySurvey(ctx.service.sample);
  const profile = { department: '分析&A', name: '=SUM(1,2)' };
  await api('PATCH', `/surveys/${sample.id}`, { profile });
  const other = (await api('POST', '/surveys', { profile })).json;
  await api('PATCH', `/surveys/${other.id}`, { profile });
  const records = (await api('GET', '/surveys')).json;
  const html = renderRecords({ records, ui: { recordsQuery: '分析&A', recordsStatus: 'draft' } });
  assert.match(html, /导出筛选结果 · 2 份/);
  const files = {};
  for (const match of html.matchAll(/href="(\/api\/surveys\/export\?[^"]+)"/g)) {
    const url = match[1].replaceAll('&amp;', '&');
    const result = await call('GET', url);
    assert.equal(result.status, 200);
    assert.match(result.headers.get('content-disposition'), /attachment/);
    files[new URL(url, base).searchParams.get('format')] = result;
  }
  assert.deepEqual(files.json.json.map(s => s.id).sort(), [sample.id, other.id].sort());
  assert.equal(files.json.json[0].profile.name, profile.name);
  assert.match(files.summary.text, /"'=SUM\(1,2\)"/);
  assert.ok(files.summary.text.includes(other.id));
  assert.ok(files.activities.text.includes(sample.activities[0].id));
  assert.ok(files.requirements.text.includes(sample.requirements[0].activityId));
  assert.ok(files.requirements.text.includes(sample.id));
  assert.equal((await api('GET', `/surveys/export?q=${sample.id}&status=submitted`)).status, 404);
  assert.equal((await api('GET', '/surveys/export?format=invalid')).status, 400);
  assert.equal((await api('GET', '/surveys/export?status=invalid')).status, 400);
});

test('空白需求不能创建或清空，历史空行不进入汇总及需求池', async()=>{
  const s=(await api('POST','/surveys',{})).json;
  const path='/surveys/'+s.id;
  for(const body of [{},{name:' \u200b ',form:'问答'}])
    assert.equal((await api('POST',path+'/requirements',body)).status,422);
  ctx.db.prepare("INSERT INTO requirements(id,survey_id,seq,created_at,updated_at) VALUES('legacy',?,1,'1','1')").run(s.id);
  const added=await api('POST',path+'/requirements',{name:'测试防空',refCase:{t:'案例',src:'javascript:void(0)'}});
  assert.equal(added.status,201);
  assert.equal(added.json.metrics.requirementCount,1);
  assert.equal(added.json.requirements.length,1);
  assert.equal(added.json.requirements[0].refCase.src,undefined);
  const rid=added.json.requirements[0].id;
  assert.equal((await api('PATCH',path+'/requirements/'+rid,{name:' '})).status,422);
  const report=(await api('GET','/quick/report?status=')).json;
  assert.equal(report.AI需求池.slice(1).filter(row=>row[0]===s.id).length,1);
});

test('批量保存失败整体回滚，成功后拒绝旧版本覆盖',async()=>{
  const s=(await api('POST','/surveys',{})).json;
  const path='/surveys/'+s.id;
  const batch={revision:s.form.revision,survey:{profile:{name:'保存测试'}},acts:{},reqs:{missing:{name:'不存在'}}};
  assert.equal((await api('PATCH',path+'/draft',batch)).status,404);
  const original=(await api('GET',path)).json;
  assert.equal(original.profile.name,s.profile.name);
  assert.equal(original.form.revision,s.form.revision);
  batch.reqs={};
  const saved=await api('PATCH',path+'/draft',batch);
  assert.equal(saved.status,200);
  assert.equal(saved.json.form.revision,batch.revision+1);
  assert.equal((await api('PATCH',path+'/draft',batch)).status,409);
});

test('工号可按既有档案带出姓名、部门和岗位，未知工号不返回他人信息', async () => {
  const created = await api('POST', '/surveys', {
    integrated: true,
    role: '内容运营',
    profile: {
      employeeNo: 'EMP-AUTO-001',
      name: '自动带出测试',
      department: '信息中心-AI研究室',
      role: '内容运营'
    }
  });
  assert.equal(created.status, 201);
  await api('PATCH', `/surveys/${created.json.id}`, {
    profile: {
      employeeNo: 'EMP-AUTO-001',
      name: '自动带出测试',
      department: '信息中心-AI研究室',
      role: '内容运营'
    }
  });
  const found = await api('GET', '/employees/EMP-AUTO-001');
  assert.equal(found.status, 200);
  assert.deepEqual(found.json, {
    found: true,
    employeeNo: 'EMP-AUTO-001',
    name: '自动带出测试',
    department: '信息中心-AI研究室',
    role: '内容运营'
  });
  assert.deepEqual((await api('GET', '/employees/EMP-NOT-FOUND')).json, { found: false });
});

test('职责与需求关联均由后台按内容自动匹配', async () => {
  const created = await api('POST', '/surveys', { integrated: true });
  const id = created.json.id;
  await api('PATCH', `/surveys/${id}`, {
    duties: [
      { id: 'duty-inspect', name: '系统巡检', desc: '每日检查服务器和核心系统运行状态', deliverable: '巡检记录' },
      { id: 'duty-report', name: '月报编制', desc: '汇总各系统运行指标并形成分析报告', deliverable: '月度运行分析报告' }
    ]
  });
  const first = await api('POST', `/surveys/${id}/activities`, {
    name: '编写月度运行分析报告',
    description: '汇总各系统运行指标并形成分析报告',
    deliverable: '月度运行分析报告'
  });
  const reportActivity = first.json.activities.at(-1);
  assert.equal(first.json.form.activities.find((a) => a.id === reportActivity.id).duty, 'duty-report');

  const renamed = await api('PATCH', `/surveys/${id}/activities/${reportActivity.id}`, {
    name: '每日系统巡检',
    description: '检查服务器运行状态并登记巡检记录',
    deliverable: '巡检记录'
  });
  assert.equal(renamed.json.form.activities.find((a) => a.id === reportActivity.id).duty, 'duty-inspect');

  const contract = await api('POST', `/surveys/${id}/activities`, {
    name: '合同条款审查',
    description: '审查合同风险条款并形成审查意见',
    deliverable: '风险条款审查意见'
  });
  const contractActivity = contract.json.activities.at(-1);
  const requirement = await api('POST', `/surveys/${id}/requirements`, {
    name: '合同风险条款核查助手',
    problem: '人工审查合同风险条款耗时，容易漏掉异常条款',
    input: '合同 PDF 与历史审查意见',
    output: '合同风险条款清单'
  });
  const linked = requirement.json.requirements.at(-1);
  assert.equal(linked.activityId, contractActivity.id);
  assert.equal(linked.activityName, '合同条款审查');
});
