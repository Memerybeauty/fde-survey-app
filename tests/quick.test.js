import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { unzipSync, strFromU8 } from 'fflate';
import { createApp } from '../server/app.js';
import { units, defaults, workload, total, issues, direction } from '../public/js/model.js';

const ctx = createApp({ dbPath: ':memory:' });
let server;
before(async () => {
  server = await new Promise((resolve) => {
    const s = ctx.app.listen(0, '127.0.0.1', () => resolve(s));
  });
});
after(() => {
  server.close();
  ctx.close();
});
async function call(path, method = 'GET', data, status = 200) {
  const res = await fetch(
    'http://127.0.0.1:' +
      server.address().port +
      '/api/' +
      (path.startsWith('surveys') ? path : 'quick/' + path),
    {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data)
    }
  );
  assert.equal(res.status, status, path);
  return path.includes('format=xlsx') ? unzipSync(new Uint8Array(await res.arrayBuffer())) : res.json();
}
async function fixture() {
  const c = await call('settings'),
    t = c.templates[0];
  const { id } = await call(
    'surveys',
    'POST',
    { integrated: true, role: t.label, profile: { employeeNo: '0009', name: '=SUM(1,2)' } },
    201
  );
  const { form: s } = await call('surveys/' + id + '/apply-preset', 'POST', { roleId: t.id });
  Object.assign(s, { scope: true, signed: true, usage: '每天', step: 4, aiScenarioUse: '无' });
  for (const d of s.duties) d.owner = '主要负责';
  for (const a of s.activities) a.checked = true;
  return s;
}
function choose(a) {
  Object.assign(a, {
    focus: true,
    pains: ['重复劳动'],
    level: '严重',
    steps: ['沟通确认'],
    inputs: ['文档'],
    outputs: ['数据报表'],
    actions: ['整理文档'],
    access: '直接获取',
    risk: '不涉及',
    production: '否',
    rule: '明确',
    goal: '节省时间',
    benefit: '10%～30%',
    response: '本人确认'
  });
}
test('六岗职责关联覆盖 54 项活动，模板无默认风险答案', async () => {
  const c = await call('settings');
  assert.equal(c.templates.flatMap((t) => t.duties).length, 26);
  assert.equal(c.templates.flatMap((t) => t.activities).length, 54);
  for (const t of c.templates)
    for (const a of t.activities) {
      assert.ok(t.duties.some((d) => d.id === a.duty));
      assert.ok(!a.checked && !a.risk);
    }
  await call('settings', 'PUT', { ...c, weeks: 0 }, 400);
});
test('七种周期折算，本人不乘人数，未知与排除不累计', async () => {
  const a = { projects: 4, count: 2, minutes: 30, people: 8 };
  assert.deepEqual(
    units.map((unit) => workload({ ...a, unit }, defaults)),
    [250, 50, 12, 4, 1, 4, 1]
  );
  const s = await fixture(),
    first = s.activities[0],
    h = workload(first, s.config);
  assert.equal(total(s), 508);
  first.source = '待核定';
  assert.equal(total(s), 508 - h);
  first.included = false;
  assert.equal(total(s), 508 - h);
});
test('空工时、跳过原因、版本冲突、冻结与历史表隔离', async () => {
  const s = await fixture(),
    path = 'surveys/' + s.id;
  const submit = path + '/submit';
  await call(submit, 'POST', {}, 422);
  s.skip = '暂无';
  s.activities[0].source = '待核定';
  const updated = await call(path, 'PATCH', { form: s });
  await call(submit, 'POST', {}, 422);
  await call(path, 'PATCH', { form: s }, 409);
  updated.form.activities[0].reason = '需查工单';
  await call(path, 'PATCH', { form: updated.form });
  const done = await call(submit, 'POST', {});
  assert.equal(done.status, 'submitted');
  await call(path, 'PATCH', { form: done.form }, 409);
  assert.equal(ctx.service.listSurveys().items.filter((r) => r.id === s.id).length, 1);
  assert.equal(ctx.db.prepare('select count(*) n from quick_surveys').get().n, 0);
});
test('全部活动均可选为改善场景、风险分流、人工评估、过滤与工作簿内容', async () => {
  const s = await fixture(),
    path = 'surveys/' + s.id;
  assert.ok(s.activities.length > 3);
  s.activities.forEach(choose);
  assert.deepEqual(issues(s)[2], []);
  const a = s.activities[0];
  a.risk = '涉及';
  assert.equal(direction(a), '风险专项评估');
  assert.ok(issues(s)[3].length);
  a.sensitiveTypes = ['财务'];
  s.activities[2].response = '待沟通';
  await call(path, 'PATCH', { form: s });
  await call(path + '/submit', 'POST', {});
  await call('reviews/' + s.id + '/' + a.id, 'PUT', { api: 1, tech: 0.5, cost: 0, note: '测试' });
  const report = 'report?id=' + s.id;
  const tabs = await call(report);
  assert.equal(Object.keys(tabs).length, 13);
  const submitted = await call(path);
  assert.equal(submitted.metrics.focusCount, s.activities.length);
  // One pending response is excluded from scoring, plus one header row.
  assert.equal(tabs.AI机会评估.length, s.activities.length);
  assert.equal(tabs.AI机会评估[1][9], 100);
  assert.equal(tabs.AI机会评估[1][10], '风险专项评估');
  assert.equal(tabs.AI机会评估[2][9], 60);
  const book = await call(report + '&format=xlsx');
  assert.equal(Object.keys(book).filter((k) => k.startsWith('xl/worksheets/')).length, 13);
  const people = strFromU8(book['xl/worksheets/sheet2.xml']);
  assert.match(people, /0009/);
  assert.doesNotMatch(people, /<f>/);
  assert.equal((await call(report + '&status=草稿')).人员画像.length, 1);
});

test('旧草稿与原问卷统一检索、续填、导出和复制，重复初始化不重复导入', async () => {
  const { initialize } = await import('../server/services/integrated.js');
  const app = createApp({ dbPath: ':memory:' });
  const { db, service } = app;
  try {
    const old = service.copySurvey(service.sample);
    const original = JSON.stringify(old.profile);
    const { templates, ...config } = service.settings();
    const t = templates[1];
    const data = {
      ...t,
      role: t.label,
      step: 1,
      id: 'import-test',
      name: '旧草稿',
      employeeNo: '009',
      revision: 2,
      status: '草稿',
      department: '系统运维部',
      section: '顾问运维室',
      batch: '测试批次',
      times: [15, 20, 0, 0, 0],
      systems: [],
      uses: [],
      blocks: [],
      config,
      updatedAt: new Date().toISOString()
    };
    db.prepare('INSERT INTO quick_surveys VALUES(?,?,?)').run(data.id, 2, JSON.stringify(data));
    initialize(service, service.settings);
    initialize(service, service.settings);
    assert.equal(service.listSurveys().total, 2);
    const imported = service.aggregate(data.id);
    assert.equal(imported.step, 2);
    assert.equal(imported.form.seconds, 35);
    assert.equal(imported.activities.length, 9);
    assert.equal(service.listSurveys({ q: '测试批次' }).total, 1);
    imported.form.usage = '每天';
    imported.form.activities[0].unit = '每周';
    imported.form.activities[0].count = 2;
    imported.form.activities[0].minutes = 30;
    imported.form.activities[0].checked = true;
    const updated = service.updateSurvey(data.id, { form: imported.form });
    assert.equal(updated.metrics.personalHours, 50);
    assert.equal(updated.activities[0].monthlyCount, 100 / 12);
    const copy = service.duplicateSurvey(data.id);
    assert.notEqual(copy.activities[0].id, updated.activities[0].id);
    assert.equal(copy.form.activities[0].unit, '每周');
    assert.equal(copy.form.seconds, 0);
    assert.equal(JSON.stringify(service.aggregate(old.id).profile), original);
    service.deleteSurvey(data.id);
    initialize(service, service.settings);
    assert.equal(service.listSurveys().total, 2);
    assert.equal(db.prepare('PRAGMA foreign_key_check').all().length, 0);
  } finally {
    app.close();
  }
});

test('同一份历史调研在记录、分析、Excel 和 JSON 中均可见，历史工时不算个人确认工时', async () => {
  const sample = await call('surveys', 'POST', {role:'系统运维工程师'}, 201);
  const path='surveys/'+sample.id;
  const preset=await call(path+'/apply-preset','POST',{roleId:'sre'});
  assert.ok(preset.activities.some(a=>a.hasSop && a.sopSteps));
  for (const a of preset.activities.slice(0,2)) {
    await call(path+'/activities/'+a.id,'PATCH',{included:true,monthlyCount:10,minutes:30,people:1});
    const created=await call(path+'/requirements','POST',{fromActivityId:a.id},201);
    assert.equal(created.requirements.at(-1).refCase, null);
    sample.metrics=created.metrics;
  }
  const query = '?status=&q=' + sample.id;
  const tabs = await call('report' + query);
  assert.equal(tabs.人员画像[1][0], sample.id);
  assert.equal(tabs.AI需求池.length, 3);
  assert.equal(tabs.工作量分析[1][4], null);
  assert.equal(tabs.工作量分析[1][8], sample.metrics.totalAnnualHours);
  const xlsx = await call('surveys/export?format=xlsx&q=' + sample.id);
  assert.ok(strFromU8(xlsx['xl/worksheets/sheet2.xml']).includes(sample.id));
  const json = await call('surveys/export?format=json&q=' + sample.id);
  assert.equal(json.length, 1);
  assert.equal(json[0].id, sample.id);
});

test('新增岗位可套用，重复名称和丢失已有模板的旧配置被拒绝', async () => {
  const c = await call('settings');
  const t = structuredClone(c.templates[0]);
  t.id = 'custom_test';
  t.label = '自定义岗位';
  const next = { ...c, templates: [...c.templates, t] };
  await call('settings', 'PUT', next);
  await call('settings', 'PUT', c, 400);
  const s = await call('surveys', 'POST', {role: t.label, integrated: true}, 201);
  assert.equal(s.rolePresetId, t.id);
  const applied = await call('surveys/' + s.id + '/apply-preset', 'POST', {roleId:t.id});
  assert.equal(applied.activities.length, t.activities.length);
  assert.equal(applied.positioning, t.positioning);
  const second = await call('surveys', 'POST', { role: t.label, integrated: true }, 201);
  const copy = await call('surveys/' + second.id + '/apply-preset', 'POST', {roleId:t.id});
  assert.notEqual(copy.activities[0].id, applied.activities[0].id);
  t.label = c.templates[0].label;
  await call('settings', 'PUT', next, 400);
});

test('修改案例后重新索引并保留原始链接', async () => {
  const [item] = await call('library');
  const path = 'library/' + item.sid;
  await call(path, 'PUT', {...item,t:''},400);
  await call(path, 'PUT', {...item, solution:[]},400);
  const updated = await call(path, 'PUT', {...item,t:'量子雷达调度验证',src:'invalid',
    solution:'精密陀螺仪巡检',input:'传感记录',output:'故障清单',effect:'现场复核'});
  const match = (await call('cases?q=' + encodeURIComponent('精密陀螺仪巡检')))[0];
  assert.equal(match.sid, item.sid);
  assert.equal(match.output,'故障清单');
  assert.equal(updated.src,item.src);
  assert.equal((await call('cases?q=' + encodeURIComponent(updated.t)))[0].sid,item.sid);
});

test('无模板岗位可预览、部分采纳、去重、空工时提交并保持只读',async () => {
  const s = await call('surveys','POST',{integrated:true,role:'流程专员',profile:{
    employeeNo:'T-020',name:'测试',summary:'每天核对订单，每周输出异常清单'
  }},201);
  const path = 'surveys/'+s.id;
  const preview = await call(path+'/breakdown','POST',{});
  assert.equal(preview.rows.length,2);
  assert.equal((await call(path)).activities.length,0);
  const selected=[preview.rows[1].key];
  const applied=await call(path+'/breakdown','POST',{selected});
  assert.equal(applied.activities.length,1);
  assert.equal(applied.activities[0].deliverable,'异常清单');
  assert.equal(applied.form.activities[0].duty,applied.duties[0].id);
  await call(path+'/breakdown','POST',{selected},409);
  const next=await call(path+'/breakdown','POST',{});
  assert.equal(next.rows.length,1);
  const saved=await call(path+'/breakdown','POST',{selected:[next.rows[0].key]});
  assert.equal(saved.activities.length,2);
  assert.equal(saved.form.activities[1].duty,saved.duties[1].id);
  assert.equal(saved.activities[0].minutes,null);
  await call(path,'PATCH',{form:{...saved.form,usage:'每周',skip:'目前无需改善',aiScenarioUse:'无'}});
  const done=await call(path+'/submit','POST',{});
  assert.equal(done.status,'submitted');
  assert.equal(done.metrics.personalHours,0);
  await call(path+'/breakdown','POST',{},409);
  await call(path+'/activities/'+done.activities[0].id,'PATCH',{minutes:1},409);
  assert.equal((await call(path)).activities[0].minutes,null);
});

test('修改调研沿用原编号，保留旧版本，拒绝过期操作并按最新提交统计一次', async () => {
  const f = await fixture();
  const path = 'surveys/' + f.id;
  f.skip = '目前无需改善';
  await call(path, 'PATCH', {form:f});
  const original = await call(path + '/submit','POST',{});
  const token = {submittedAt: original.submittedAt};
  await call(path + '/reopen','POST',{submittedAt:'old'},409);
  const draft = await call(path + '/reopen','POST',token);
  assert.equal(draft.status,'draft');
  assert.equal(draft.id,original.id);
  assert.equal(draft.submittedAt,null);
  assert.equal(draft.revising,true);
  assert.deepEqual(draft.activities,original.activities);
  assert.deepEqual(draft.duties,original.duties);
  assert.equal((await call('report?id='+f.id)).人员画像.length,1);
  await call(path+'/reopen','POST',token,409);
  await call(path,'PATCH',{form:original.form},409);
  await call(path,'PATCH',{profile:{name:'修改后的姓名'}});
  const done = await call(path+'/submit','POST',{});
  assert.equal(done.profile.name,'修改后的姓名');
  assert.equal(done.status,'submitted');
  assert.equal(done.revising,false);
  assert.equal((await call('report?id='+f.id)).人员画像.length,2);
  await call(path+'/reopen','POST',token,409);
  const old = ctx.db.prepare('SELECT snapshot_json FROM survey_versions WHERE survey_id=?').all(f.id);
  assert.equal(old.length,1);
  assert.equal(JSON.parse(old[0].snapshot_json).profile.name,original.profile.name);
});
