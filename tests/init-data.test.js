import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, cpSync, symlinkSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from '../server/app.js';

test('升级检查可以重复运行，保留已有调研和草稿内容', t => {
  const dir = mkdtempSync(join(tmpdir(), 'fde-init-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const dbPath = join(dir, 'test.sqlite');
  const ctx = createApp({ dbPath });
  let survey;
  try {
    survey = ctx.service.createSurvey({ integrated: true, profile: { summary: '保留这份草稿' } });
  } finally {
    ctx.close();
  }
  for (let i = 0; i < 2; i++) {
    const run = spawnSync(process.execPath, [fileURLToPath(new URL('../scripts/init-data.mjs', import.meta.url))], {
      env: { ...process.env, FDE_DB_PATH: dbPath }, encoding: 'utf8'
    });
    assert.equal(run.status, 0, run.stderr);
  }
  const after = createApp({ dbPath });
  try {
    assert.equal(after.db.prepare('SELECT COUNT(*) AS n FROM surveys').get().n, 1);
    assert.deepEqual(after.service.aggregate(survey.id), survey);
  } finally {
    after.close();
  }
});

test('独立安装时初始化和备份读取同一项目配置，进程变量可覆盖文件', t => {
  const dir = mkdtempSync(join(tmpdir(), 'fde-config-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const root = fileURLToPath(new URL('../', import.meta.url));
  for (const name of ['scripts', 'server', 'public', 'package.json']) {
    cpSync(join(root, name), join(dir, name), { recursive: true });
  }
  symlinkSync(join(root, 'node_modules'), join(dir, 'node_modules'), 'dir');
  writeFileSync(join(dir, '.env'), 'FDE_DB_PATH=custom/test.sqlite\nFDE_BACKUP_DIR=local-backups\n');
  const run = (script, env = {}) => {
    const result = spawnSync(process.execPath, ['scripts/' + script + '.mjs'], { cwd: dir, env, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
  };
  run('init-data');
  assert.ok(existsSync(join(dir, 'custom/test.sqlite')));
  run('backup-db');
  assert.equal(readdirSync(join(dir, 'local-backups')).length, 1);
  run('init-data', { FDE_DB_PATH: 'override.sqlite' });
  assert.ok(existsSync(join(dir, 'override.sqlite')));
  assert.equal(existsSync(join(dir, 'data/fde-survey.sqlite')), false);
});
