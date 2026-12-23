/**
 * Reset the SQLite database used by the local server.
 * Usage: npm run reset:db   (stops nothing; run while the server is stopped)
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dbPath = process.env.FDE_DB_PATH || path.join(root, 'data', 'fde-survey.sqlite');

let removed = 0;
for (const suffix of ['', '-wal', '-shm']) {
  const file = dbPath + suffix;
  if (fs.existsSync(file)) {
    fs.rmSync(file);
    console.log(`removed ${file}`);
    removed += 1;
  }
}
if (!removed) console.log(`nothing to remove at ${dbPath}`);
console.log('数据库已重置：下次 npm start 会重新建表，示例仅供临时体验。');
