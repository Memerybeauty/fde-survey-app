// Create a consistent SQLite snapshot while the service may still be running.
import '../server/load-env.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const configured = process.env.FDE_DB_PATH || path.join(root, 'data', 'fde-survey.sqlite');
if (configured === ':memory:') throw Error('内存数据库无法备份');
const dbPath = path.resolve(configured);
if (!fs.existsSync(dbPath)) throw Error(`数据库不存在：${dbPath}`);

const backupDir = path.resolve(process.env.FDE_BACKUP_DIR || path.join(root, 'backups'));
fs.mkdirSync(backupDir, { recursive: true });
const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
const target = path.join(backupDir, `fde-survey-${stamp}.sqlite`);
const quote = value => `'${value.replaceAll("'", "''")}'`;
const source = new DatabaseSync(dbPath);
let copy;
try {
  source.exec('PRAGMA busy_timeout = 5000;');
  source.exec(`VACUUM INTO ${quote(target)}`);
  copy = new DatabaseSync(target);
  const check = copy.prepare('PRAGMA quick_check').get().quick_check;
  if (check !== 'ok') throw Error(`备份完整性检查失败：${check}`);
} catch (err) {
  try { copy?.close(); } catch { /* ignore */ }
  try { fs.rmSync(target, { force: true }); } catch { /* ignore */ }
  throw err;
} finally {
  try { source.close(); } catch { /* ignore */ }
}
copy.close();
const bytes = fs.statSync(target).size;
console.log(JSON.stringify({ ok: true, source: dbPath, backup: target, bytes }, null, 2));
