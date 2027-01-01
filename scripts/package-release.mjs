// Build a local release archive without publishing to a registry.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'release');
fs.mkdirSync(outDir, { recursive: true });

const packageInfo = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const filename = `${packageInfo.name}-${packageInfo.version}.tgz`;
const archive = path.join(outDir, filename);
const allow = [
  '.env.example',
  '.gitignore',
  'CHANGELOG.md',
  'README.md',
  'package.json',
  'package-lock.json',
  'docs',
  'public',
  'scripts',
  'server',
  'tests'
];
let fileCount;
const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'fde-release-'));
// mkdtemp 默认是 0700，归档根目录必须可被服务账号进入。
fs.chmodSync(stage, 0o755);
try {
  for (const entry of allow) {
    const source = path.join(root, entry);
    if (!fs.existsSync(source)) throw Error(`发布白名单缺少文件：${entry}`);
    fs.cpSync(source, path.join(stage, entry), {
      recursive: true,
      filter(file) {
        const name = path.basename(file);
        if (name === '.DS_Store' || name.startsWith('._')) return false;
        const envFile = /^\.env(?:\..*)?$/i.test(name) && file !== path.join(root, '.env.example');
        const privateFile = /\.(?:sqlite(?:-wal|-shm|-journal)?|db|log|pem|key)$/i.test(name);
        if (fs.lstatSync(file).isSymbolicLink() || envFile || privateFile) {
          throw Error('发布目录包含不应打包的文件：' + path.relative(root, file));
        }
        return true;
      }
    });
  }
  fileCount = countFiles(stage);
  const result = spawnSync('tar', ['-czf', archive, '-C', stage, '.'], { encoding: 'utf8', env: { ...process.env, COPYFILE_DISABLE: '1' } });
  if (result.status !== 0) {
    throw Error(result.stderr || result.stdout || `tar failed with status ${result.status}`);
  }
} finally {
  fs.rmSync(stage, { recursive: true, force: true });
}

function countFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).reduce(
    (count, entry) => count + (entry.isDirectory() ? countFiles(path.join(dir, entry.name)) : 1),
    0
  );
}
const hash = createHash('sha256').update(fs.readFileSync(archive)).digest('hex');
fs.writeFileSync(path.join(outDir, 'SHA256SUMS'), `${hash}  ${filename}\n`);
console.log(JSON.stringify({
  ok: true,
  archive,
  bytes: fs.statSync(archive).size,
  sha256: hash,
  files: fileCount
}, null, 2));
