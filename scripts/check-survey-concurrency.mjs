// Local-only exercise. No production database, remote host or real model calls.
import http from 'node:http';
import { duplexPair } from 'node:stream';
import { createApp } from '../server/app.js';
import { newAiScenario } from '../public/js/ai-scenarios.js';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const users = Array.from({ length: 50 }, (_, i) => ({ key: 'LOAD-' + (100 + i), index: i }));
const tasks = ['核对项目进度','整理会议纪要','编写操作手册','汇总客户反馈','分析预算差异',
  '处理业务工单','评审系统需求','验收交付成果','归档培训文件','维护设备台账'];
const extended = process.argv.includes('--extended');
if (extended) tasks.push('发布版本公告','制定巡检计划','评估合同风险','登记发票明细','部署应用服务',
  '培训新入职员工','备份数据库','复核订单金额','跟踪采购进展','解答售后咨询',
  '清洗销售数据','排查网络故障','验证系统权限','设计调查问卷','报送季度统计');
const rounds = extended ? 60 : 5;
const workflowModel = {
  key: 'mock',
  async request(_, options) {
    const input = JSON.parse(JSON.parse(options.body).messages[1].content);
    const result = input.工作事项
      ? { activities: input.工作事项.map(item => ({
          name: item.title, description: item.description, deliverable: item.title + '结果清单',
          sourceWorkItemIds: [item.id]
        })) }
      : { items: tasks.map(title => ({ title, description: '从系统中导出记录并' + title + '后提交主管', sourceQuote: title })) };
    return { ok: true, json: async () => ({ choices: [{ message: { content: JSON.stringify(result) } }] }) };
  }
};

const dir = mkdtempSync(join(tmpdir(), 'fde-50-'));
const ctx = createApp({ dbPath: join(dir, 'test.sqlite'), workflowModel });
const server = http.createServer(ctx.app);
const inProcess = process.argv.includes('--in-process');
const timings = new Map();
let largestDraft = 0;

// A pair of local streams exercises HTTP parsing and Express without binding a TCP port.
function send(options, payload) {
  return new Promise((resolve, reject) => {
    if (inProcess) {
      const [client, peer] = duplexPair();
      server.emit('connection', peer);
      options.createConnection = () => client;
    } else {
      options.port = server.address().port;
    }
    const req = http.request(options, async res => {
      try {
        const chunks = [];
        for await (const chunk of res) chunks.push(chunk);
        resolve({ status: res.statusCode, data: JSON.parse(Buffer.concat(chunks).toString()) });
      } catch (err) { reject(err); }
    });
    req.on('error', reject);
    req.end(payload);
  });
}

async function request(label, path, method = 'GET', body) {
  const start = performance.now();
  const payload = JSON.stringify(body);
  if (path.endsWith('/draft')) largestDraft = Math.max(largestDraft, Buffer.byteLength(payload));
  const { status, data } = await send({
    host: '127.0.0.1', path: '/api/surveys' + path, method, signal: AbortSignal.timeout(15000),
    headers: { 'content-type': 'application/json', connection: 'close' }
  }, payload);
  if (!timings.has(label)) timings.set(label, []);
  timings.get(label).push(performance.now() - start);
  if (status >= 300) throw Error(label + ' ' + status + ' ' + JSON.stringify(data.error));
  return data;
}

async function wave(action) {
  const results = await Promise.allSettled(users.map(action));
  const failed = results.filter(r => r.status === 'rejected');
  if (failed.length) throw Error(failed.length + ' failures: ' + failed[0].reason.stack);
}

async function save(user, label, step, profile) {
  const { id, form } = user.record;
  const revision = form.revision;
  user.record = await request(label, '/' + id + '/draft', 'PATCH', {
    revision, survey: { form, step, profile }, acts: {}, reqs: {}
  });
  assert.equal(user.record.id, id);
  assert.equal(user.record.form.revision, revision + 1);
  assert.equal(user.record.profile.employeeNo, user.key);
}

try {
  console.log(inProcess ? 'In-process HTTP' : 'Loopback TCP', users.length, 'users, activities per user:', tasks.length);
  if (!inProcess) await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  await wave(async user => {
    user.record = await request('create', '', 'POST', { integrated: true });
  });
  assert.equal(new Set(users.map(u => u.record.id)).size, users.length);
  await wave(user => {
    user.record.form.usage = '每周';
    return save(user, 'profile', 2, { employeeNo: user.key, name: user.key, department: '压测',
      role: '项目管理', summary: tasks.join('、') });
  });
  await wave(async user => {
    user.work = await request('mock-work', '/' + user.record.id + '/work-items/preview', 'POST',
      { text: user.record.profile.summary });
  });
  await wave(async user => {
    user.record = await request('work', '/' + user.record.id + '/work-items', 'POST', { items: user.work.items });
  });
  await wave(async user => {
    user.preview = await request('mock-activities', '/' + user.record.id + '/activities/preview', 'POST', {});
  });
  await wave(async user => {
    user.record = await request('generate', '/' + user.record.id + '/activities/generate', 'POST',
      { previewId: user.preview.previewId, selected: user.preview.activities.map(a => a.key) });
    assert.equal(user.record.metrics.includedCount, tasks.length);
    user.record.form.activities.forEach((a, i) => Object.assign(a, { count: 4, minutes: 10 + i, focus: i < 3 }));
  });
  await wave(user => save(user, 'matrix', 3));
  for (let n = 0; n < 10; n++) {
    await wave(user => {
      for (const a of user.record.form.activities.slice(0, 3)) {
        Object.assign(a, { pains: [user.key + '重复核对' + n], inputs: ['系统记录和周报'],
          actions: ['核对差异并交负责人复核'], sopStatus: '不确定', response: '自动生成' });
      }
      return save(user, 'burst-save', 4);
    });
  }
  await wave(async user => {
    await sleep(user.index * 20);
    for (let n = 0; n < rounds; n++) {
      const form = user.record.form;
      form.aiScenarioUse = '有';
      form.aiScenarios = [{ ...newAiScenario(), name: '周报生成', status: '稳定使用', content: user.key + '生成周报' + n }];
      await save(user, 'paced-save', 5);
      if (n + 1 < rounds) await sleep(1000);
    }
  });
  await wave(user => save(user, 'summary', 6));
  await wave(async user => {
    const result = await request('submit', '/' + user.record.id + '/submit', 'POST', {});
    assert.equal(result.status, 'submitted');
  });
  await wave(async user => {
    const data = await request('readback', '/' + user.record.id);
    assert.equal(data.status, 'submitted');
    assert.equal(data.profile.employeeNo, user.key);
    assert.equal(data.form.revision, user.record.form.revision);
    assert.equal(data.form.aiScenarios[0].content, user.key + '生成周报' + (rounds - 1));
    assert.equal(data.metrics.includedCount, tasks.length);
    assert.equal(data.requirements.length, 3);
    assert.ok(data.form.activities.slice(0, 3).every(a => a.pains[0] === user.key + '重复核对9'));
    assert.ok(data.activities.every((a, i) => a.monthlyCount === 4 && a.minutes === 10 + i));
  });
  assert.equal(ctx.db.prepare("SELECT COUNT(*) AS n FROM surveys WHERE status='submitted' AND snapshot_json IS NOT NULL").get().n, 50);
  assert.equal(ctx.db.prepare('PRAGMA quick_check').get().quick_check, 'ok');
  console.log('Verified 50 submissions and database integrity');
} finally {
  console.log('Largest draft bytes:', largestDraft);
  console.log('Total responses:', [...timings.values()].reduce((sum, rows) => sum + rows.length, 0));
  for (const [label, samples] of timings) {
    samples.sort((a, b) => a - b);
    const p = q => Math.round(samples[Math.ceil(samples.length * q) - 1]);
    console.log(label, samples.length, 'p50/p95/max ms', p(.5), p(.95), p(1));
  }
  if (server?.address()) await new Promise(resolve => server.close(resolve));
  ctx.close();
  rmSync(dir, { recursive: true, force: true });
}
