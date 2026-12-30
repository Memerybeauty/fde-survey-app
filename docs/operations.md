# 部署与运维

## 1. 支持范围

标准部署是单台服务器上的一个 Node.js 进程加一个 SQLite 文件。适用于部门内或受控网络中的小规模调研；不是多租户 SaaS 架构。

最低环境：

- Node.js 22.13 或更高版本；
- 可写的数据库目录、备份目录和 `.env` 文件权限；
- 浏览器测试另需本机 Google Chrome，或用 `CHROME_PATH` 指定可执行文件。

## 2. 安装与启动

```bash
npm ci
cp .env.example .env
npm run init:data
npm start
```

默认地址为 `http://127.0.0.1:8787`。确认启动：

```bash
curl -fsS http://127.0.0.1:8787/api/health
curl -fsS http://127.0.0.1:8787/api/ready
```

`init:data` 可重复执行，会建缺失表、检查字典与岗位关联、检查案例数量和数据库完整性，不写入示例，也不清空业务记录。

## 3. 环境变量

| 变量 | 默认值 | 运维说明 |
| --- | --- | --- |
| `PORT` | `8787` | 监听端口 |
| `HOST` | `127.0.0.1` | 仅本机访问保持默认；共享前配置认证和网络边界 |
| `FDE_DB_PATH` | `data/fde-survey.sqlite` | 正式数据库路径，需纳入备份 |
| `FDE_SAMPLE_SURVEY_ID` | 留空 | 使用指定调研最近一次提交的快照作为示例。未指定或没有快照时使用内置示例。仅在受控环境设置，填写人身份会替换，业务描述、部门和岗位仍可见，每次重新提交前请复核内容。 |
| `FDE_BACKUP_DIR` | `backups` | SQLite 在线备份输出目录 |
| `FDE_ADMIN_PASSWORD` | 空 | 调研分析与基础数据共用一个固定密码。留空锁定管理功能，修改后重启服务。 |
| `DEEPSEEK_API_KEY` | 空 | 敏感凭据，只在服务端 `.env` 或进程环境设置 |

`.env` 应限制为当前服务用户可读，例如权限 `600`。不要将密钥写入脚本、日志、数据库或发布包。

## 4. 网络与访问控制

默认 `HOST=127.0.0.1` 只允许本机访问。管理密码保护调研分析、基础数据、`/api/quick` 下的接口和记录页含分析评分的批量 Excel。调研填写、查看、修改、删除、普通 CSV 和 JSON 导出仍免登录。单份 Excel 仅导出填报内容，不附加管理评分。共享密码不区分人员和租户。

在服务端环境配置独立的 `FDE_ADMIN_PASSWORD`，不要复用主机密码。验证成功后浏览器通过 HttpOnly Cookie 访问管理接口。会话保存在单进程内存中，2 小时后失效。点击「退出管理」或重启服务会使对应会话失效。每个连接来源 1 分钟内输错 5 次将暂时限制验证。反向代理后的用户可能共用该限制。

升级前配置密码。未配置时管理接口返回 503，填写功能照常运行。本次更新不改表结构，回退到旧版会失去密码保护。

需要局域网或远程访问时：

1. 在应用前放置反向代理，启用 HTTPS、身份认证和最小化访问名单。
2. 限制请求体不超过 2 MB，并关闭不需要的代理超时。
3. 保留应用收到的 `Host` 头，赋值 `proxy_set_header Host $http_host`，否则同源写入校验可能拒绝请求。
4. 使用独立低权限系统账号运行 Node，限制数据库、备份和 `.env` 的文件权限。
5. 不直接把 `8787` 端口暴露到公网。

示例 Nginx 片段：

```nginx
location / {
  auth_basic "FDE Survey";
  auth_basic_user_file /etc/nginx/fde-survey.htpasswd;
  proxy_pass http://127.0.0.1:8787;
  proxy_set_header Host $http_host;
  proxy_set_header X-Forwarded-Proto $scheme;
  client_max_body_size 2m;
}
```

Nginx 前仍应保留应用自身的同源写入校验；认证方式可按组织标准替换为 SSO 网关或 VPN。

## 5. 数据保护与备份

正式数据包括个人姓名、工号、岗位、业务活动、需求、评估和 AI 缓存。数据库、导出和备份都应视为内部敏感资料。

服务运行中可使用 SQLite `VACUUM INTO` 生成一致性备份：

```bash
npm run backup:db
```

脚本会：

- 打开当前 `FDE_DB_PATH`；
- 写入 `backups/fde-survey-<UTC 时间>.sqlite`；
- 对新文件执行 `PRAGMA quick_check`；
- 检查失败时删除不完整目标文件并报错。

建议将备份复制到独立存储并设置保留周期。恢复步骤：

1. 停止服务，确认没有 Node 进程仍在写数据库。
2. 将当前数据库及同目录的 `-wal`、`-shm` 文件移到隔离目录，保留现场。
3. 将已验证的备份复制到 `FDE_DB_PATH`。
4. 执行 `npm run init:data`，确认完整性、外键和记录数。
5. 启动服务，检查 `/api/ready`、记录列表和一份导出。

不要在服务运行时手工替换数据库或删除 `-wal` 文件。

## 6. 升级与发布

升级前：

1. 运行 `npm run backup:db`。
2. 记录当前版本和 `/api/health`。
3. 在测试库执行 `npm test`、`npm run test:browser` 和 `npm audit --omit=dev --registry=https://registry.npmjs.org`。

发布步骤：

```bash
npm ci
npm test
npm run test:browser
npm run release:pack
```

`release/fde-survey-app-2.0.0.tgz` 是本地源码发布包，`release/SHA256SUMS` 记录 SHA-256。`private: true` 表示不会也不应直接执行 `npm publish`。

校验发布包：

```bash
cd release
shasum -a 256 -c SHA256SUMS
```

Git 基线标签为 `v1.0.0` 和 `v2.0.0`。后续版本遵循“备份、停服、替换代码、安装锁定依赖、迁移/检查、启动、烟雾验证”的顺序。当前没有独立迁移框架；`init:data` 会执行幂等建表与兼容检查，涉及破坏性变更时必须单独编写迁移和回滚方案。

## 7. 健康、日志与退出

- `GET /api/health`：进程存活、版本和时间；
- `GET /api/ready`：确认可执行数据库查询；
- 每个响应带 `X-Request-Id`，500 日志包含同一编号，便于定位；
- SIGINT/SIGTERM 会停止接收新连接，关闭空闲连接并等待现有请求；
- 10 秒内未退出时关闭剩余连接并返回非零状态。

异常日志由进程标准输出/错误收集。应用不会主动记录请求正文，但错误堆栈可能包含内部路径，不应把原始日志直接暴露给外部用户。

## 8. DeepSeek 与费用

配置 `DEEPSEEK_API_KEY` 后，以下操作可能产生调用费用：

- 岗位职责智能拆解预览；
- 用自然语言生成需求草案；
- 分析中心自动评分、聚类、机会挖掘、二次筛选和综合报告。

同一分析输入和版本会命中缓存；实现没有定期批量调用，只有用户触发或打开分析页需要补算时运行。示例会话也会对草案和分析发起模型调用。可通过应用元数据返回的配置状态、任务记录和 token 计数排查调用情况。

## 9. 故障排查

| 现象 | 检查顺序 |
| --- | --- |
| 服务无法启动 | 端口占用、`HOST`、数据库目录权限、`.env` 格式、Node 版本 |
| `/ready` 失败 | 数据库路径是否存在、目录权限、磁盘空间、WAL 文件是否可写 |
| 写入返回 403 | 是否从其他站点发起；反向代理是否保留原始 `Host` |
| 保存提示版本冲突 | 另一窗口已修改；保留文字、刷新并核对最新版本 |
| 页面空白或脚本被拦截 | 浏览器控制台是否有 CSP 错误；确认使用最新静态文件并清缓存 |
| 模型功能不可用 | 密钥是否加载、服务是否重启、网络是否可达、日志中的 502/503 错误 |
| Excel 打不开 | 确认下载完整；重新生成并核对扩展名与来源 |
| 数据疑似丢失 | 立即停写，保留数据库及 WAL，使用备份与 `init:data` 检查 |

执行 `npm run reset:db` 会删除数据库及 WAL/SHM 文件，只允许用于可丢弃的开发数据。
