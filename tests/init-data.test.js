import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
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
