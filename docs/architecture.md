# 技术架构

## 1. 运行形态

应用是单进程 Node.js 服务：

- Express 5 提供 `/api`、静态页面和 SPA 回退；
- 浏览器使用原生 ES Modules，无构建步骤；
- Node 内置 `node:sqlite` 持久化；
- Express 与浏览器共享部分业务规则模块；
- DeepSeek 调用由服务端发起，密钥不进入浏览器。

默认监听 `127.0.0.1:8787`。服务启动时加载 `server/data` 下的岗位、案例和示例 JSON，打开 SQLite，并执行增量建表。

## 2. 代码分层

| 层 | 位置 | 职责 |
| --- | --- | --- |
| 页面入口 | `public/*.html` | 调研、分析、案例详情与旧地址兼容 |
| 前端状态 | `public/js/app.js`、`quick.js` | 路由、自动保存、表单和交互状态 |
| 前端规则 | `public/js/model.js`、`calc.js` | 与后端一致的工时、初筛、完整度、阶段规则和预设描述句转换 |
| 可视化 | `analysis-charts.js`、`cause-map.js`、`centre.js` | 四象限、对比图、知识图谱和报告界面 |
| HTTP 路由 | `server/routes/` | 参数校验、资源聚合、导出和任务触发 |
| 领域服务 | `server/services/` | 调研生命周期、案例、AI 评估、机会模型和工作簿 |
| 持久化 | `server/db.js` | 表结构、WAL、外键、等待超时 |

`server/services/calc.js` 是初筛与时长的后端规则源；`public/js/calc.js` 是浏览器即时反馈镜像。`public/js/model.js` 中的场景与阶段规则同时被后端导入，减少前后端口径漂移。

## 3. 请求与数据流

### 调研保存

1. 浏览器本地更新状态并进入待保存队列。
2. 650 ms 后调用 `PATCH /api/surveys/:id/draft`。
3. 服务端校验当前 `revision`，在一个 `BEGIN IMMEDIATE` 事务中更新调研、活动和需求。
4. 任一子项失败则整体回滚，版本号不前进。
5. 成功后返回完整聚合对象；旧版本再次提交返回 409。

### 提交与修订

提交时执行完整校验并写入状态与快照。修订通过 `POST /api/surveys/:id/reopen`，携带当前 `submittedAt` 防止并发误操作。旧快照进入 `survey_versions`，记录沿用原编号转为草稿，重新提交后重新冻结。

### 分析任务

`GET /api/quick/insights` 根据当前筛选构建报表和待计算任务。浏览器随后调用 `POST /api/quick/insights` 触发后台任务，并轮询 `GET /api/quick/insight-job`。进程内一次只运行一个任务；任务结果与输入摘要写入缓存，后续相同输入复用。

## 4. SQLite 数据模型

| 表组 | 表 | 用途 |
| --- | --- | --- |
| 调研主体 | `surveys`、`activities`、`requirements` | 统一六阶段记录与子资源；在用 AI 场景随 `survey_details` 快照保存 |
| 扩展状态 | `survey_details` | 工作事项、重点场景、工时确认、批次、修订号和计时 |
| 修订历史 | `survey_versions` | 提交快照与重开时间 |
| 人工评审 | `survey_reviews` | 接口、技术、成本的人工评分 |
| 历史迁移 | `quick_surveys`、`quick_settings`、`quick_reviews`、`imported_surveys` | 旧问卷兼容与幂等导入 |
| 案例 | `case_edits` | 本地案例修订覆盖 |
| AI 结果 | `ai_results`、`ai_runs` | 缓存结果、任务进度和 token |
| 人工决策 | `ai_decisions`、`ai_review_log`、`ai_pilots` | 当前决定、历史与试点记录 |

数据库启用 `foreign_keys=ON`、`busy_timeout=5000`、WAL 和 `synchronous=NORMAL`。删除调研会级联清理其活动、需求、详情、版本和分析记录。

示例调研使用独立的内存 SQLite 连接，不写入正式库。旧 `/quick.html` 或 `/classic.html` 地址会重定向到统一页面。

## 5. API 结构

### 基础

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/health` | 存活检查、版本和时间 |
| GET | `/api/ready` | 执行数据库查询后的就绪检查 |
| GET | `/api/meta` | 岗位、字典、阈值、案例数和模型配置状态 |
| GET | `/api/employees/:employeeNo` | 按工号查询既有调研档案中的姓名、部门和岗位；未匹配返回 `{ found: false }` |

### 调研

核心资源为 `/api/surveys`：

- `GET/POST /api/surveys`
- `GET/PATCH/DELETE /api/surveys/:id`
- `PATCH /api/surveys/:id/draft`
- `POST /api/surveys/:id/duplicate`
- `POST /api/surveys/:id/apply-preset`
- `POST /api/surveys/:id/reopen`
- `POST /api/surveys/:id/submit`
- 活动：`/:id/activities`、`/:id/activities/bulk`、`/:id/activities/:aid`
- 需求：`/:id/requirements`、`/:id/requirements/:rid`
- 案例：`/:id/cases`、`/api/cases/:sid`
- 两段式工作流：`/:id/work-items/preview`、`/:id/work-items`、`/:id/activities/preview`、`/:id/activities/generate`
- 旧版拆解兼容：`/:id/breakdown`；新填写界面不再调用
- 需求草案：`/:id/describe-demand`

### 导出与配置

- `GET /api/surveys/export?format=xlsx|summary|activities|requirements|json`
- `GET /api/surveys/:id/export?format=json|md|csv-activities|csv-requirements`
- `/api/quick/settings` 维护基础配置
- `/api/quick/library` 读取和修订内部案例
- `/api/quick/records`、`/report`、`/insights` 和 `/insight-job` 支撑分析界面

错误格式为 `{ "error": { "code", "message", "details" }, "requestId" }`。常用状态码为 400、403、404、409、413、415、422、500、502、503。

## 6. 业务规则

### 工时与初筛

- 年工时上界 = 月发生次数 × 单次分钟 ÷ 60 × 12，保留 1 位小数。
- 工时三项都必须大于 0；数字接口上限为 1,000,000，防止非有限值污染汇总。
- 初筛六项：工时完整、年工时 ≥ 40、不涉敏、数据可得、标准流程、有交付物。
- 候选优先级阈值为 120 h 与 60 h，仅用于初筛，不替代管理决策。

### 场景与提交

- 每个重点场景提交时必须填写痛点、资料、AI 动作和预期结果四段文本；试点评估不再采集，历史快照字段继续兼容。
- 活动新增或修改内容后，后台使用中文二元组相似度为职责自动匹配；独立需求新增或补充内容后，以同样方式自动关联已纳入活动。
- 新调研只根据「日常工作与具体事项」调用 AI 提取 `workItems`，再由确认后的工作事项生成业务活动；活动保存 `workItemIds` 和 `aiGenerated`，不读取岗位模板或案例库。
- 重复拆解工作事项时采用增量追加：后端按规范化标题和中文二元组相似度识别重复项，重复项合并说明与依据并保留原 ID。
- 工作事项预览缓存绑定原文，业务活动预览缓存绑定工作事项 ID 和内容摘要；原文或事项变化后旧预览返回 409。
- 浏览器进入第三阶段时自动串联业务活动预览与确认，不提供第 2 阶段人工确认界面；工作事项签名与已生成活动一致时跳过重复模型调用。
- 在用 AI 场景只采集是否已有 SOP，不再要求 SOP 细则或主要产品形态；智能体与 Skill 分别作答，嵌入业务系统只判断是否嵌入，不采集系统名称或集成方式。
- 第 4 阶段重点活动保存 `sopStatus`，独立需求在 `requirements.has_sop` 保存“有 / 没有 / 不确定”；旧库启动时自动补充缺失列。
- 历史数据若仍标记生产写入，必须提供系统名称及字段表或接口说明；新界面不再采集该字段。
- 提交前同时检查传统字段和扩展场景字段，前后端使用同一规则模块。

### AI 评估与收益

- 价值六维总权重 100，可行性七维总权重 100；每轴已知权重不足 60% 不定位，低于 80% 置信度降为低。
- 单项净节省 = 核定个人年工时 × 替代比例 ×（1 - 复核维护比例），不超过预计改善区间上界。
- 同一活动多条需求按各自净节省占比分摊最大单项净值，避免重复累计。
- 生产写入、敏感数据和模型边界由规则层单独判断，不能靠高评分绕过。

## 7. 安全与隐私

- 所有 API 响应设置 `Cache-Control: no-store`。
- 非 GET/HEAD/OPTIONS 请求若标记为跨站，或 `Origin` 与 `Host` 不一致，返回 403。
- 全局启用 CSP，脚本仅允许同源；前端入口已去除内联脚本。
- JSON 请求体上限 2 MB；解析错误、过大和编码错误有稳定错误码。
- 模型输入会替换姓名、工号、常见邮箱、手机号、令牌样式和长数字串；这只是技术性降低风险，不能替代数据分级和人工脱敏。
- 默认无登录，安全边界依赖本机或带认证的反向代理。

## 8. 扩展约束

- 新增业务字段时同时更新 SQLite 列、行映射、`survey_details` 校验、前端表单和导出。
- 新增计算规则时先改 `server/services/calc.js`，再同步浏览器镜像与测试。
- 新增模型任务时使用输入摘要作为缓存键，保留任务状态、错误处理和明确的数据边界。
- 修改模板 ID 或活动 ID 时必须兼容历史导入、岗位职责关联和快照。
- 修改 API 写方法时保持同源限制、版本冲突、提交冻结和事务语义。
