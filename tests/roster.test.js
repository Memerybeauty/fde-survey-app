import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from '../server/app.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const roster = JSON.parse(
  fs.readFileSync(path.join(__dirname, '..', 'server', 'data', 'survey-roster.json'), 'utf8')
);

test('调研名单预设覆盖 26 人，部门均为最后一级', () => {
  assert.equal(roster.employees.length, 26);
  assert.equal(new Set(roster.employees.map((item) => item.employeeNo)).size, 26);
  assert.ok(roster.employees.every((item) => item.employeeNo && item.name && item.department));
  assert.ok(roster.employees.every((item) => !item.department.includes('>')));
  assert.equal(roster.employees.filter((item) => !item.role).length, 3);
  assert.deepEqual(roster.employees.find((item) => item.employeeNo === '2026072401'), {
    employeeNo: '2026072401',
    name: '郭赜睿',
    department: 'AI研究室',
    role: 'AI 应用开发工程师'
  });
  assert.deepEqual(roster.employees.find((item) => item.employeeNo === '2024102813'), {
    employeeNo: '2024102813',
    name: '廖智丹',
    department: '信息中心',
    role: '系统运维总监'
  });
});

test('工号查询优先使用调研名单预设，未命中回退历史档案', async (t) => {
  const ctx = createApp({ dbPath: ':memory:' });
  const server = await new Promise((resolve) => {
    const instance = ctx.app.listen(0, '127.0.0.1', () => resolve(instance));
  });
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    ctx.close();
  });
  const base = `http://127.0.0.1:${server.address().port}/api`;
  const get = async (pathname) => (await fetch(base + pathname)).json();

  ctx.service.createSurvey({
    profile: {
      employeeNo: '2026071601',
      name: '旧档案姓名',
      department: '信息中心-AI研究室',
      role: '旧档案岗位'
    }
  });
  assert.deepEqual(await get('/employees/2026071601'), {
    found: true,
    employeeNo: '2026071601',
    name: '李昌富',
    department: 'AI研究室',
    role: 'AI产品经理'
  });

  ctx.service.createSurvey({
    profile: {
      employeeNo: 'EMP-HISTORY-1',
      name: '历史档案填写人',
      department: '信息部',
      role: '系统运维工程师'
    }
  });
  assert.deepEqual(await get('/employees/EMP-HISTORY-1'), {
    found: true,
    employeeNo: 'EMP-HISTORY-1',
    name: '历史档案填写人',
    department: '信息部',
    role: '系统运维工程师'
  });

  assert.deepEqual(await get('/employees/2026032602'), {
    found: true,
    employeeNo: '2026032602',
    name: '刘振宇',
    department: 'AI研究室',
    role: ''
  });
  assert.deepEqual(await get('/employees/EMP-NOT-FOUND'), { found: false });
});
