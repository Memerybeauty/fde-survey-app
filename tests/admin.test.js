import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server/app.js';
import { adminPassword, login } from './admin-helper.js';

async function setup(t, password = adminPassword) {
  const ctx = createApp({ dbPath: ':memory:', adminPassword: password });
  const server = await new Promise(resolve => {
    const instance = ctx.app.listen(0, '127.0.0.1', () => resolve(instance));
  });
  t.after(() => { server.close(); ctx.close(); });
  return 'http://127.0.0.1:' + server.address().port;
}

const session = '/api/admin/session';
function submit(origin, password, headers = {}) {
  return fetch(origin + session, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify({ password })
  });
}

test('管理接口默认拒绝匿名访问，普通填报无需登录', async t => {
  const origin = await setup(t);
  for (const path of ['records', 'settings', 'library', 'report?format=json', 'insights?format=xlsx', 'insight-job']) {
    assert.equal((await fetch(origin + '/api/quick/' + path)).status, 401, path);
  }
  for (const [method, path] of [['PUT','settings'], ['PUT','library/1'], ['POST','score'], ['POST','insights']]) {
    assert.equal((await fetch(origin + '/api/quick/' + path, { method })).status, 401, path);
  }
  assert.equal((await fetch(origin + '/api/surveys/export?format=xlsx')).status, 401);
  assert.equal((await fetch(origin + '/api/meta')).status, 200);
  const survey = await fetch(origin + '/api/surveys', { method: 'POST' }).then(r => r.json());
  const file = await fetch(origin + '/api/surveys/' + survey.id + '/export?format=xlsx');
  assert.equal(file.status, 200);
  assert.equal(Buffer.from(await file.arrayBuffer()).subarray(0, 2).toString(), 'PK');
});

test('共享会话支持两个入口、退出失效、超时失效', async t => {
  const origin = await setup(t);
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const res = await submit(origin, adminPassword, { 'X-Forwarded-Proto': 'https' });
  const cookie = res.headers.get('set-cookie');
  for (const attr of ['Secure', 'HttpOnly', 'SameSite=Strict', 'Path=/api']) assert.ok(cookie.includes(attr));
  assert.ok(!cookie.includes(adminPassword));
  const headers = { cookie: cookie.split(';')[0] };
  for (const path of ['settings', 'report']) {
    assert.equal((await fetch(origin + '/api/quick/' + path, { headers })).status, 200);
  }
  assert.equal((await fetch(origin + session, { headers, method: 'DELETE' })).status, 200);
  assert.equal((await fetch(origin + session, { headers })).status, 401);
  headers.cookie = await login(origin);
  t.mock.timers.tick(7200001);
  assert.equal((await fetch(origin + '/api/quick/settings', { headers })).status, 401);
});

test('空密码锁定管理功能，跨站请求及连续错误受限', async t => {
  const disabled = await setup(t, '');
  assert.equal((await submit(disabled, '')).status, 503);
  assert.equal((await fetch(disabled + '/api/quick/settings')).status, 503);
  assert.equal((await fetch(disabled + '/api/ready')).status, 200);
  const origin = await setup(t);
  assert.equal((await submit(origin, adminPassword, { origin: 'https://example.org' })).status, 403);
  for (let i = 0; i < 5; i++) assert.equal((await submit(origin, '')).status, 401);
  assert.equal((await submit(origin, adminPassword)).status, 429);
});
