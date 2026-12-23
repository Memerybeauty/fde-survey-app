import { createApp } from './app.js';

import { existsSync } from 'node:fs';
const envFile = new URL('../.env',import.meta.url);
if (existsSync(envFile)) process.loadEnvFile(envFile);

const PORT = Number(process.env.PORT) || 8787;
const HOST = process.env.HOST || '127.0.0.1';

const ctx = createApp();
const server = ctx.app.listen(PORT, HOST);
server.on('listening', () => {
  console.log(`\n  九典 AI 业务调研（FDE 版）已启动`);
  console.log(`  → http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}\n`);
});
server.on('error', err => {
  console.error('启动失败', err.message);
  ctx.close();
  process.exitCode = 1;
});

let shuttingDown = false;
function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  const force = setTimeout(() => {
    console.error('服务未在 10 秒内正常退出，正在关闭剩余连接');
    server.closeAllConnections?.();
    process.exit(1);
  }, 10000);
  force.unref();
  server.close(() => {
    clearTimeout(force);
    ctx.close();
    process.exit(0);
  });
  server.closeIdleConnections?.();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
